import { and, gte, inArray, lt, ne, sql } from "drizzle-orm";
import { formatEther, type Address } from "viem";

import type { Db } from "@/server/db/client";
import { gasGrants } from "@/server/db/gas-grant-schema";

import { alertWalletLow, gasLowWei, type SendAlert } from "./wallet-low";
import { ALERT_BEFORE_MS, lagosDay, lagosTime } from "./words";

/**
 * How much CELO to add to the gas wallet (D285), from what it really sent lately. Always called an estimate: nobody
 * knows how many people will build tomorrow, and a day the wallet ran empty shows less than people needed.
 */
type Env = Record<string, string | undefined>;
const DAY_MS = 86_400_000;
/** Nearly everyone builds in the hour after 1:00 p.m. Lagos (12:00 UTC), so a day here runs from noon to noon UTC. */
const NOON_MS = DAY_MS / 2;
const LOOK_BACK_DAYS = 7;
/** What sending one top-up costs the gas wallet itself. */
const TRANSFER_GAS = BigInt(21_000);
/** Just topped up and a few people have built since: this little under the target isn't worth a message. */
const SLACK_CELO = 2;

export interface GasForecast {
  /** CELO one day needs, going by the busiest day of the last week. Rounded up to 0.1. */
  targetCelo: number;
  /** When that busiest day started, and how many network fees it paid. */
  day: Date;
  fees: number;
}

const upTo01 = (n: number) => Math.ceil(n * 10 - 1e-9) / 10;
const celo = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: 1 })} CELO`;

/** Null when nothing was sent in the last 7 days: there is nothing to go by, so no number is given. */
export async function gasForecast(db: Db, now: Date, maxFeePerGas: bigint): Promise<GasForecast | null> {
  const today = Math.floor((now.getTime() - NOON_MS) / DAY_MS);
  const day = sql<number>`floor((extract(epoch from ${gasGrants.createdAt}) - ${NOON_MS / 1000}) / ${DAY_MS / 1000})::int`;
  const rows = await db
    .select({ day, wei: sql<string>`coalesce(sum(${gasGrants.amountWei}::numeric), 0)::text`, fees: sql<number>`count(*)::int` })
    .from(gasGrants)
    // Dollar-coin grants are in USDm, not CELO. A top-up that never landed spent nothing.
    .where(and(gte(gasGrants.createdAt, new Date((today - LOOK_BACK_DAYS) * DAY_MS + NOON_MS)), lt(gasGrants.createdAt, now), ne(gasGrants.reason, "fee_coin"), inArray(gasGrants.status, ["signed", "confirmed"])))
    .groupBy(sql`1`);
  const days = rows.map((r) => ({ ...r, total: BigInt(r.wei) + BigInt(r.fees) * TRANSFER_GAS * maxFeePerGas })).filter((r) => r.total > BigInt(0));
  if (!days.length) return null;
  const busiest = days.reduce((a, b) => (b.total > a.total ? b : a));
  return { targetCelo: upTo01(Number(formatEther(busiest.total))), day: new Date(busiest.day * DAY_MS + NOON_MS), fees: busiest.fees };
}

/** The next 1:00 p.m. in Lagos. */
const nextOpening = (now: Date) => new Date(Math.floor((now.getTime() - NOON_MS) / DAY_MS + 1) * DAY_MS + NOON_MS);

export const gasToAdd = (f: GasForecast, balanceWei: bigint) => Math.max(0, upTo01(f.targetCelo - Number(formatEther(balanceWei))));

/** One more sentence for the "low" and "out of CELO" alerts. Never throws: they still go out without it. */
export async function gasAdvice(db: Db, balanceWei: bigint, maxFeePerGas: bigint, now: Date): Promise<string> {
  try {
    const f = await gasForecast(db, now, maxFeePerGas);
    const at = ` Checked at ${lagosTime(now)} on ${lagosDay(now)}, Nigeria time.`;
    if (!f) return ` No network fees were paid in the last 7 days, so there is no estimate of how much to add.${at}`;
    const add = gasToAdd(f, balanceWei);
    if (add <= 0) return at;
    const opensAt = nextOpening(now);
    return ` Add about ${celo(add)} now, and before ${lagosTime(opensAt)} on ${lagosDay(opensAt)} at the latest. Target: ${celo(f.targetCelo)} (estimate, from the busiest day of the last week).${at}`;
  } catch (error) {
    console.error("[alerts] gas estimate failed:", (error as Error).message);
    return "";
  }
}

export function gasTopUpMessage(address: Address, balanceWei: bigint, f: GasForecast, opensAt: Date, now: Date): string {
  return [
    `GoodBuild: top up the gas wallet before ${lagosTime(opensAt)} today (${lagosDay(opensAt)}, Nigeria time).`,
    `Add about ${celo(gasToAdd(f, balanceWei))} (estimate)\nto ${address}`,
    `This wallet pays people's network fees when they build. At ${lagosTime(now)} it had ${Number(formatEther(balanceWei)).toFixed(2)} CELO.`,
    `Target: ${celo(f.targetCelo)}, what the busiest day of the last week used (${f.fees} ${f.fees === 1 ? "fee" : "fees"}, from ${lagosTime(f.day)} on ${lagosDay(f.day)}). If the wallet ran out that day, people needed more than this.`,
  ].join("\n\n");
}

/**
 * From 9:00 a.m. to 1:00 p.m. Lagos, before the rush: is there enough for a busy day? One message a morning. A wallet
 * already under the low line shares that alert's 6 hours, so the owner never gets both. A balance that can't be read
 * throws, and the next minute tries again: it is never taken for an empty wallet.
 */
export async function checkGasTopUp(
  db: Db,
  deps: { address: Address; balance: () => Promise<bigint>; maxFeePerGas: () => Promise<bigint>; send: SendAlert },
  now = new Date(),
  env: Env = process.env,
): Promise<boolean> {
  const opensAt = nextOpening(now);
  if (now.getTime() < opensAt.getTime() - ALERT_BEFORE_MS) return false;
  const [balanceWei, maxFeePerGas] = await Promise.all([deps.balance(), deps.maxFeePerGas()]);
  const f = await gasForecast(db, now, maxFeePerGas);
  // Nothing to go by: only the low line speaks, on the next top-up.
  if (!f || gasToAdd(f, balanceWei) <= SLACK_CELO) return false;
  return alertWalletLow(db, { wallet: balanceWei < gasLowWei(env) ? "gas" : "gas_morning", low: true, message: gasTopUpMessage(deps.address, balanceWei, f, opensAt, now), send: deps.send, now });
}
