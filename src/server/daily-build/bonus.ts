import { getAddress, type Address } from "viem";
import { and, eq, inArray, ne, sql } from "drizzle-orm";

import { GOODDOLLAR_MAINNET } from "@/config/gooddollar";
import { gdDayKey, type GoodIdentity } from "@/server/credits/free-grants";
import type { Db } from "@/server/db/client";
import { dailyRewards } from "@/server/db/daily-build-schema";

import type { PayClaim } from "./bank-store";
import { signGdTransfer } from "./payout";
import { dailySettings } from "./rules";
import { checkRewardsLow, REWARDS_SWITCH, sendSigned, settingOn, walletShort, type PayDeps, type PayResult } from "./service";

/**
 * Bonuses (D209), paid from the rewards wallet by the same machinery as a day's reward: the same signer, the same nonce
 * lock, signed and saved before it is broadcast, counted in the day cap, and only while the `daily_rewards` switch is on.
 *
 *   hackathon_post  ₦15   for adding today's daily build to the hackathon. Once per person per GoodDollar day
 *                         (`daily-bonus:hackathon_post:<root>:<day>`). See hackathon-bonus.ts.
 *   follow_x        ₦200  for following GoodBuild on X, once per person ever (`daily-bonus:follow_x:<root>`), after a
 *                         screenshot check. See follow.ts.
 *   share_x         ₦75   for posting on X about their 28-day build and tagging @goodbuildit, once per person per
 *                         GoodDollar day (`daily-bonus:share_x:<root>:<day>`), after a screenshot check (D216). See follow.ts.
 */
export const BONUS_KINDS = ["hackathon_post", "follow_x", "share_x"] as const;
/** Bonuses that can be earned again each GoodDollar day. */
export const DAILY_BONUS_KINDS: readonly BonusKind[] = ["hackathon_post", "share_x"];
export type BonusKind = (typeof BONUS_KINDS)[number];

type Env = Record<string, string | undefined>;
const NAIRA: Record<BonusKind, { env: string; fallback: number }> = {
  hackathon_post: { env: "DAILY_BONUS_HACKATHON_NAIRA", fallback: 15 },
  follow_x: { env: "DAILY_BONUS_FOLLOW_NAIRA", fallback: 200 },
  share_x: { env: "DAILY_BONUS_SHARE_NAIRA", fallback: 75 },
};
export const bonusNaira = (kind: BonusKind, env: Env): number => {
  const raw = env[NAIRA[kind].env];
  const n = Number(raw);
  return raw?.trim() && Number.isFinite(n) && n > 0 ? n : NAIRA[kind].fallback;
};

export interface BonusDeps extends PayDeps {
  readIdentity: (wallet: Address) => Promise<GoodIdentity>;
  now?: Date;
}

export const bonusKey = (kind: BonusKind, root: string, gdDay?: string) => `daily-bonus:${kind}:${root.toLowerCase()}${DAILY_BONUS_KINDS.includes(kind) && gdDay ? `:${gdDay}` : ""}`;

/**
 * Pay a bonus that has already been earned. Idempotent: a second call returns the first one's row (and resends it if it
 * was signed but not mined), never a second payment. A bonus that can't be paid right now (rewards off, no price, over
 * the day cap) is not recorded, so the person can claim again later.
 */
export async function payBonus(db: Db, user: { id: string; wallet: string }, root: string, kind: BonusKind, deps: BonusDeps, earnedOn?: string): Promise<PayResult & { kind: BonusKind; naira: number }> {
  const env = deps.env ?? process.env;
  const naira = bonusNaira(kind, env);
  // A daily bonus the owner approves later still belongs to the day it was earned (`earnedOn`), so it never uses up the next day's.
  const gdDay = earnedOn ?? gdDayKey(deps.now ?? new Date());
  return { kind, ...(await payKeyed(db, { user, root, kind, key: bonusKey(kind, root, gdDay), naira, gdDay }, deps)) };
}

/** A check run inside the rewards lock, before signing, with the G$ wei about to go out: a reason not to pay now, or null. */
export type PayPrecheck = (t: Db, pay: { wei: bigint }) => Promise<string | null>;

/**
 * Send `naira` of G$ from the rewards wallet, once per `key`, with the same lock, switch, price and day cap as every
 * reward. Shared by the bonuses, the referral pay (D217) and the pay-back of old ₦100s (D261). A payment that can't go
 * out now is not recorded. `claim` says what it must leave in the wallet for
 * the reward bank (D261), "other" unless given. `onSigned` runs in the same transaction, once the payment is saved.
 */
export async function payKeyed(
  db: Db,
  input: { user: { id: string; wallet: string }; root: string; kind: string; key: string; naira: number; gdDay: string; claim?: PayClaim; precheck?: PayPrecheck; onSigned?: (t: Db) => Promise<void> },
  deps: PayDeps,
): Promise<PayResult & { naira: number }> {
  const { user, root, kind, key, naira, gdDay } = input;
  const s = dailySettings(deps.env ?? process.env);

  const prepared = await db.transaction(async (raw) => {
    const t = raw as unknown as Db;
    // The same lock as a day's reward: one nonce sequence for the rewards wallet.
    await t.execute(sql`select pg_advisory_xact_lock(hashtext('daily-rewards'))`);
    const [existing] = await t.select().from(dailyRewards).where(eq(dailyRewards.idempotencyKey, key)).limit(1);
    if (existing) return { row: existing, skipped: null };
    if (!(await settingOn(t, REWARDS_SWITCH))) return { row: null, skipped: "rewards_off" };
    if (!deps.signer) return { row: null, skipped: "no_rewards_key" };
    const price = await deps.price(s);
    if (!price) return { row: null, skipped: "no_price" };
    const gd = Math.min(s.payoutMaxGd, Math.round(naira / price));
    if (gd <= 0) return { row: null, skipped: "no_price" };
    const wei = BigInt(gd) * BigInt(10) ** BigInt(18);
    const held = input.precheck ? await input.precheck(t, { wei }) : null;
    if (held) return { row: null, skipped: held };
    // No day limit over everyone (D220). A wallet that can't cover this waits (tried again on the next tap or sweep).
    if (await walletShort(deps, wei, t, input.claim)) return { row: null, skipped: "wallet_low" };
    const [maxRow] = await t.select({ n: sql<number | null>`max(${dailyRewards.nonce})` }).from(dailyRewards);
    const nonce = Math.max(await deps.chain.pendingNonce(deps.signer.address), (maxRow?.n ?? -1) + 1);
    const rawTx = await signGdTransfer(deps.signer, deps.chain, { token: GOODDOLLAR_MAINNET, to: getAddress(user.wallet), amountWei: wei, nonce });
    const [row] = await t
      .insert(dailyRewards)
      .values({ idempotencyKey: key, completionId: null, kind, userId: user.id, root, gdDay, wallet: user.wallet.toLowerCase(), naira, amountWei: wei.toString(), ngnPerGd: String(price), status: "signed", nonce, rawTx })
      .returning();
    await input.onSigned?.(t);
    return { row, skipped: null };
  });

  if (!prepared.row) {
    if (prepared.skipped === "wallet_low") await checkRewardsLow(db, deps);
    return { naira, status: "skipped", amountGd: 0, reason: prepared.skipped ?? undefined };
  }
  const row = prepared.row;
  const amountGd = Number(BigInt(row.amountWei) / BigInt(10) ** BigInt(18));
  if (row.status === "confirmed") return { naira: row.naira, status: "confirmed", amountGd, txHash: row.txHash ?? undefined };
  if (row.status !== "signed") return { naira: row.naira, status: "needs_review", amountGd };
  const sent = await sendSigned(db, row.id, deps);
  await checkRewardsLow(db, deps);
  return { naira: row.naira, ...sent };
}
