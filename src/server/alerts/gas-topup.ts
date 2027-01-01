import { and, gte, inArray, lt } from "drizzle-orm";
import { formatEther, type Address, type Hex } from "viem";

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
const TOKEN_TRANSFER_GAS = BigInt(120_000);
type Receipt = (hash: Hex) => Promise<"success" | "reverted" | null>;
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
export async function gasForecast(db: Db, now: Date, maxFeePerGas: bigint, receipt?: Receipt): Promise<GasForecast | null> {
  const today = Math.floor((now.getTime() - NOON_MS) / DAY_MS);
  const rows = await db
    .select({ createdAt: gasGrants.createdAt, wei: gasGrants.amountWei, reason: gasGrants.reason, status: gasGrants.status, hash: gasGrants.txHash })
    .from(gasGrants)
    .where(and(gte(gasGrants.createdAt, new Date((today - LOOK_BACK_DAYS) * DAY_MS + NOON_MS)), lt(gasGrants.createdAt, now), inArray(gasGrants.status, ["signed", "confirmed"])));
  const confirmed = rows.filter((r) => r.status === "confirmed");
  // Signed rows are persisted before broadcast. Only include them once the chain confirms they landed.
  // Bound concurrent receipt reads; no re-broadcast or status changes from this read-only forecast.
  if (receipt) {
    const pending = rows.filter((r) => r.status === "signed" && r.hash && /^0x[0-9a-fA-F]{64}$/.test(r.hash));
    for (let i = 0; i < pending.length; i += 8) {
      const batch = pending.slice(i, i + 8);
      const statuses = await Promise.all(batch.map((r) => receipt(r.hash as Hex).catch(() => null)));
      confirmed.push(...batch.filter((_, j) => statuses[j] === "success"));
    }
  }
  const days = new Map<number, { total: bigint; fees: number }>();
  for (const row of confirmed) {
    const day = Math.floor((row.createdAt.getTime() - NOON_MS) / DAY_MS);
    const token = row.reason === "fee_coin";
    // USDm principal never counts toward CELO. Its ERC-20 transfer still consumes CELO gas.
    const cost = (token ? BigInt(0) : BigInt(row.wei ?? "0")) + (token ? TOKEN_TRANSFER_GAS : TRANSFER_GAS) * maxFeePerGas;
    const previous = days.get(day) ?? { total: BigInt(0), fees: 0 };
    days.set(day, { total: previous.total + cost, fees: previous.fees + 1 });
  }
  const busiest = [...days].filter(([, v]) => v.total > BigInt(0)).sort((a, b) => a[1].total > b[1].total ? -1 : a[1].total < b[1].total ? 1 : b[0] - a[0])[0];
  if (!busiest) return null;
  return { targetCelo: upTo01(Number(formatEther(busiest[1].total))), day: new Date(busiest[0] * DAY_MS + NOON_MS), fees: busiest[1].fees };
}

/** The next 1:00 p.m. in Lagos. */
const nextOpening = (now: Date) => new Date(Math.floor((now.getTime() - NOON_MS) / DAY_MS + 1) * DAY_MS + NOON_MS);

export const gasToAdd = (f: GasForecast, balanceWei: bigint) => Math.max(0, upTo01(f.targetCelo - Number(formatEther(balanceWei))));

/** One more sentence for the "low" and "out of CELO" alerts. Never throws: they still go out without it. */
export async function gasAdvice(db: Db, balanceWei: bigint, maxFeePerGas: bigint, now: Date, receipt?: Receipt): Promise<string> {
  try {
    const f = await gasForecast(db, now, maxFeePerGas, receipt);
    const at = ` Checked at ${lagosTime(now)} on ${lagosDay(now)}, Nigeria time.`;
    if (!f) return ` No confirmed spending was available in the last 7 days, so there is no estimate of how much to add.${at}`;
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
  deps: { address: Address; balance: () => Promise<bigint>; maxFeePerGas: () => Promise<bigint>; receipt?: Receipt; send: SendAlert },
  now = new Date(),
  env: Env = process.env,
): Promise<boolean> {
  const opensAt = nextOpening(now);
  if (now.getTime() < opensAt.getTime() - ALERT_BEFORE_MS) return false;
  const [balanceWei, maxFeePerGas] = await Promise.all([deps.balance(), deps.maxFeePerGas()]);
  const f = await gasForecast(db, now, maxFeePerGas, deps.receipt);
  // Nothing to go by: only the low line speaks, on the next top-up.
  if (!f || gasToAdd(f, balanceWei) <= SLACK_CELO) return false;
  return alertWalletLow(db, { wallet: balanceWei < gasLowWei(env) ? "gas" : "gas_morning", low: true, message: gasTopUpMessage(deps.address, balanceWei, f, opensAt, now), send: deps.send, now });
}
