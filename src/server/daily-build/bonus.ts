import { getAddress, type Address } from "viem";
import { and, eq, inArray, sql } from "drizzle-orm";

import { GOODDOLLAR_MAINNET } from "@/config/gooddollar";
import { gdDayKey, type GoodIdentity } from "@/server/credits/free-grants";
import type { Db } from "@/server/db/client";
import { dailyRewards } from "@/server/db/daily-build-schema";

import { signGdTransfer } from "./payout";
import { dailyBuildEnabled, dailySettings } from "./rules";
import { checkRewardsLow, DailyError, REWARDS_SWITCH, sendSigned, settingOn, verifiedRoot, type PayDeps, type PayResult } from "./service";
import { hasRecordedVote } from "./vote-bonus";

/**
 * One-off bonuses (D209), paid from the rewards wallet by the same machinery as a day's reward: the same signer, the
 * same nonce lock, signed and saved before it is broadcast, counted in the day cap, one row per person ever
 * (`daily-bonus:<kind>:<root>`), and only while the `daily_rewards` switch is on.
 *
 *   vote       ₦50   for voting in the GoodBuild hackathon. Checked against the vote the server recorded.
 *   follow_x   ₦200  for following GoodBuild on X. X's follow list isn't checkable without its paid API, so this one is
 *                    on trust: one per verified person, ever.
 */
export const BONUS_KINDS = ["vote", "follow_x"] as const;
export type BonusKind = (typeof BONUS_KINDS)[number];
export const isBonusKind = (v: unknown): v is BonusKind => BONUS_KINDS.includes(v as BonusKind);

type Env = Record<string, string | undefined>;
const bonusNaira = (kind: BonusKind, env: Env): number => {
  const raw = kind === "vote" ? env.DAILY_BONUS_VOTE_NAIRA : env.DAILY_BONUS_FOLLOW_NAIRA;
  const n = Number(raw);
  return raw?.trim() && Number.isFinite(n) && n > 0 ? n : kind === "vote" ? 50 : 200;
};

export interface BonusDeps extends PayDeps {
  readIdentity: (wallet: Address) => Promise<GoodIdentity>;
  now?: Date;
}

export const bonusKey = (kind: BonusKind, root: string) => `daily-bonus:${kind}:${root.toLowerCase()}`;

/** The vote bonus (D209): for a verified person with a recorded hackathon vote. The follow bonus is in follow.ts. */
export async function claimVoteBonus(db: Db, user: { id: string; wallet: string }, deps: BonusDeps) {
  const env = deps.env ?? process.env;
  if (!dailyBuildEnabled(env)) throw new DailyError("off", "The 28-day build isn't open yet.");
  const now = deps.now ?? new Date();
  const root = await verifiedRoot(db, user, deps.readIdentity, now);
  if (!(await hasRecordedVote(db, user.id, root))) throw new DailyError("not_voted", "Vote in the GoodBuild hackathon first, then claim this.");
  return payBonus(db, user, root, "vote", deps);
}

/**
 * Pay a bonus that has already been earned. Idempotent: a second call returns the first one's row (and resends it if it
 * was signed but not mined), never a second payment. A bonus that can't be paid right now (rewards off, no price, over
 * the day cap) is not recorded, so the person can claim again later.
 */
export async function payBonus(db: Db, user: { id: string; wallet: string }, root: string, kind: BonusKind, deps: BonusDeps): Promise<PayResult & { kind: BonusKind; naira: number }> {
  const env = deps.env ?? process.env;
  const now = deps.now ?? new Date();
  const s = dailySettings(env);
  const naira = bonusNaira(kind, env);
  const key = bonusKey(kind, root);
  const gdDay = gdDayKey(now);

  const prepared = await db.transaction(async (raw) => {
    const t = raw as unknown as Db;
    // The same lock as a day's reward: one nonce sequence, and the day cap is counted exactly.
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
    const sent = await t.select({ wei: dailyRewards.amountWei }).from(dailyRewards).where(and(eq(dailyRewards.gdDay, gdDay), inArray(dailyRewards.status, ["claimed", "signed", "confirmed", "needs_review"])));
    const dayTotal = sent.reduce((sum, r) => sum + BigInt(r.wei), BigInt(0));
    if (dayTotal + wei > BigInt(s.dayCapGd) * BigInt(10) ** BigInt(18)) return { row: null, skipped: "day_cap" };
    const [maxRow] = await t.select({ n: sql<number | null>`max(${dailyRewards.nonce})` }).from(dailyRewards);
    const nonce = Math.max(await deps.chain.pendingNonce(deps.signer.address), (maxRow?.n ?? -1) + 1);
    const rawTx = await signGdTransfer(deps.signer, deps.chain, { token: GOODDOLLAR_MAINNET, to: getAddress(user.wallet), amountWei: wei, nonce });
    const [row] = await t
      .insert(dailyRewards)
      .values({ idempotencyKey: key, completionId: null, kind, userId: user.id, root, gdDay, wallet: user.wallet.toLowerCase(), naira, amountWei: wei.toString(), ngnPerGd: String(price), status: "signed", nonce, rawTx })
      .returning();
    return { row, skipped: null };
  });

  if (!prepared.row) return { kind, naira, status: "skipped", amountGd: 0, reason: prepared.skipped ?? undefined };
  const row = prepared.row;
  const amountGd = Number(BigInt(row.amountWei) / BigInt(10) ** BigInt(18));
  if (row.status === "confirmed") return { kind, naira, status: "confirmed", amountGd, txHash: row.txHash ?? undefined };
  if (row.status !== "signed") return { kind, naira, status: "needs_review", amountGd };
  const sent = await sendSigned(db, row.id, deps);
  await checkRewardsLow(db, deps);
  return { kind, naira, ...sent };
}
