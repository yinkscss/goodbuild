import { and, asc, eq, gt, inArray, isNull, sql } from "drizzle-orm";

import { gdDayKey } from "@/server/credits/free-grants";
import { ambassadorAudit as audit, ambassadorEarnings as earnings, ambassadorPayouts as payouts } from "@/server/db/ambassador-schema";
import type { Db } from "@/server/db/client";
import { dailyRewards } from "@/server/db/daily-build-schema";
import { users } from "@/server/db/schema";
import { payKeyed } from "@/server/daily-build/bonus";
import type { PayDeps, PayResult } from "@/server/daily-build/service";

/**
 * Automatic referral pay (D217, amends D179). Each friend who qualifies (verified, then voted: `qualifyAmbassador`)
 * pays the inviter REFERRAL_PAY_NAIRA (₦300) of G$ straight from the rewards wallet. No minimum, no request, no
 * hand-sent G$. It goes through the same machinery as the daily bonuses (`payKeyed`): one payment per earning
 * (`referral-pay:<earningId>`), signed and saved before it is sent, paused with the rewards switch.
 *
 * The human check it replaces is replaced by limits, counted inside the rewards lock so two tabs can't both pass:
 *   REFERRAL_PAY_DAILY_MAX    friends one inviter is paid for per GoodDollar day (10)
 *   REFERRAL_PAY_DAY_FRIENDS  friends paid in all per GoodDollar day (200, D218)
 *   REFERRAL_PAY_BUDGET_NAIRA all referral pay ever (₦300,000)
 * Anything over a limit waits and is paid by a later sweep. Earnings inside a payout the owner already accepted
 * ("processing") or paid are never paid again here; open "requested" payouts are closed and paid this way instead.
 */
type Env = Record<string, string | undefined>;
const num = (raw: string | undefined, fallback: number) => {
  const n = Number(raw);
  return raw?.trim() && Number.isFinite(n) && n >= 0 ? n : fallback;
};
export function referralPaySettings(env: Env = process.env) {
  return {
    naira: num(env.REFERRAL_PAY_NAIRA, 300) || 300,
    dailyMax: num(env.REFERRAL_PAY_DAILY_MAX, 10),
    dayFriends: num(env.REFERRAL_PAY_DAY_FRIENDS, 200),
    budgetNaira: num(env.REFERRAL_PAY_BUDGET_NAIRA, 300_000),
  };
}

/** The owner paused referral pay with REFERRAL_PAY_DAY_FRIENDS=0 (D260). What is earned stays owed. */
export const referralPayPaused = (env: Env = process.env) => referralPaySettings(env).dayFriends <= 0;

export const REFERRAL_KIND = "referral";
export const referralPayKey = (earningId: string) => `referral-pay:${earningId}`;
const LIVE = ["claimed", "signed", "confirmed", "needs_review"];
/** Reasons a payment waits; the sweep stops at one that holds for everyone, and skips past one that holds for one person. */
const STOPS_ALL = new Set(["wallet_low", "rewards_off", "no_rewards_key", "no_price", "referral_day_total", "referral_budget"]);

/** Pay one earning, if it is still owed. Safe to call twice or at once: the second call returns the first one's payment. */
export async function payReferral(db: Db, earningId: string, deps: PayDeps, opts: { payback?: boolean; ownerFunded?: boolean } = {}): Promise<PayResult & { naira: number }> {
  const s = referralPaySettings(deps.env ?? process.env);
  const [e] = await db
    .select({ id: earnings.id, userId: earnings.userId, wallet: users.wallet, root: users.goodidRoot, amountG: earnings.amountG })
    .from(earnings)
    .innerJoin(users, eq(users.id, earnings.userId))
    .where(eq(earnings.id, earningId))
    .limit(1);
  if (!e) return { naira: s.naira, status: "skipped", amountGd: 0, reason: "not_found" };
  if (e.amountG <= 0) return { naira: s.naira, status: "skipped", amountGd: 0, reason: "earned_while_off" };
  if (!e.root) return { naira: s.naira, status: "skipped", amountGd: 0, reason: "inviter_not_verified" };
  const gdDay = gdDayKey(new Date());
  return payKeyed(
    db,
    {
      user: { id: e.userId, wallet: e.wallet },
      root: e.root.toLowerCase(),
      kind: REFERRAL_KIND,
      key: referralPayKey(e.id),
      naira: s.naira,
      gdDay,
      // The owner sent this money for referrals: it goes before a bank that hasn't opened, never out of one that has (D263).
      claim: opts.ownerFunded ? "held" : "other",
      async precheck(t) {
        // Read again under the lock: an earning the owner already took into a payout is not paid twice.
        const [now] = await t.select({ payoutId: earnings.payoutId }).from(earnings).where(eq(earnings.id, e.id)).limit(1);
        if (!now || now.payoutId) return "in_payout";
        const [mine] = await t
          .select({ n: sql<number>`count(*)::int` })
          .from(dailyRewards)
          .where(and(eq(dailyRewards.kind, REFERRAL_KIND), eq(dailyRewards.userId, e.userId), eq(dailyRewards.gdDay, gdDay), inArray(dailyRewards.status, LIVE)));
        if ((mine?.n ?? 0) >= s.dailyMax) return "referral_daily_max";
        // D261: old friend rewards are paid from the pay-back money, which has its own daily limit, while new pay is paused.
        if (opts.payback || opts.ownerFunded) return null;
        const [today] = await t
          .select({ n: sql<number>`count(*)::int` })
          .from(dailyRewards)
          .where(and(eq(dailyRewards.kind, REFERRAL_KIND), eq(dailyRewards.gdDay, gdDay), inArray(dailyRewards.status, LIVE)));
        if ((today?.n ?? 0) >= s.dayFriends) return "referral_day_total";
        const [ever] = await t
          .select({ n: sql<number>`coalesce(sum(${dailyRewards.naira}),0)::int` })
          .from(dailyRewards)
          .where(and(eq(dailyRewards.kind, REFERRAL_KIND), inArray(dailyRewards.status, LIVE)));
        if ((ever?.n ?? 0) + s.naira > s.budgetNaira) return "referral_budget";
        return null;
      },
    },
    deps,
  );
}

/**
 * Close payout requests the owner hasn't accepted yet: they are paid automatically now, at the new rate. Their
 * earnings are freed for the sweep. Accepted ("processing") requests are left for the owner to finish at 5,000 G$.
 */
export async function closeOpenRequests(db: Db, userId?: string): Promise<number> {
  return db.transaction(async (raw) => {
    const tx = raw as unknown as Db;
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('ambassador-accounting'))`);
    const open = await tx
      .select({ id: payouts.id, userId: payouts.userId })
      .from(payouts)
      .where(and(eq(payouts.status, "requested"), userId ? eq(payouts.userId, userId) : undefined));
    for (const p of open) {
      await tx.update(payouts).set({ status: "rejected", reason: "Referral pay is automatic now: each friend is paid to your wallet." }).where(eq(payouts.id, p.id));
      await tx.update(earnings).set({ payoutId: null }).where(eq(earnings.payoutId, p.id));
      await tx.insert(audit).values({ actorId: p.userId, payoutId: p.id, action: "auto_pay", detail: "Closed: referral pay is automatic now (D217)." });
    }
    return open.length;
  });
}

/** Earnings still owed (a friend who joined while pay was off is recorded with nothing owed, D261): not in a payout and not paid by `payReferral` yet. Oldest first. */
export async function owed(db: Db, userId: string | undefined, limit: number) {
  return db
    .select({ id: earnings.id, userId: earnings.userId })
    .from(earnings)
    .leftJoin(dailyRewards, eq(dailyRewards.idempotencyKey, sql`'referral-pay:' || ${earnings.id}::text`))
    .where(and(isNull(earnings.payoutId), isNull(dailyRewards.id), gt(earnings.amountG, 0), userId ? eq(earnings.userId, userId) : undefined))
    .orderBy(asc(earnings.qualifiedAt))
    .limit(limit);
}

/**
 * Pay what is owed, for one inviter or everyone. Stops early when a limit holds for everyone. Never throws. Slow: each payment waits for Celo.
 * `alreadyOwed` is the owner's button (D263): pay friends earned before the pause, while friend pay itself stays paused.
 */
export async function sweepReferralPay(db: Db, deps: PayDeps, opts: { userId?: string; limit?: number; alreadyOwed?: boolean } = {}): Promise<{ paid: number; waiting: number; reason?: string }> {
  let paid = 0;
  let reason: string | undefined;
  try {
    await closeOpenRequests(db, opts.userId);
    const rows = await owed(db, opts.userId, opts.limit ?? 25);
    const fullUp = new Set<string>();
    for (const r of rows) {
      if (fullUp.has(r.userId)) continue;
      const res = await payReferral(db, r.id, deps, { ownerFunded: opts.alreadyOwed });
      if (res.status !== "skipped") paid++;
      else if (res.reason === "referral_daily_max") fullUp.add(r.userId);
      else if (res.reason && STOPS_ALL.has(res.reason)) {
        reason = res.reason;
        break;
      }
    }
    return { paid, waiting: rows.length - paid, reason };
  } catch (error) {
    console.error("[referral-pay] sweep failed", error);
    return { paid, waiting: 0, reason: "error" };
  }
}

/** What the inviter's Referrals page shows about the automatic pay. */
export async function referralPaySummary(db: Db, userId: string, env: Env = process.env) {
  const rows = await db
    .select({ status: dailyRewards.status, naira: dailyRewards.naira, wei: dailyRewards.amountWei })
    .from(dailyRewards)
    .where(and(eq(dailyRewards.kind, REFERRAL_KIND), eq(dailyRewards.userId, userId)));
  const sentRows = rows.filter((r) => r.status === "confirmed" || r.status === "signed");
  const gd = (list: typeof rows) => Number(list.reduce((n, r) => n + BigInt(r.wei), BigInt(0)) / BigInt(10) ** BigInt(18));
  const waiting = (await owed(db, userId, 1000)).length;
  return { paused: referralPayPaused(env), payNaira: referralPaySettings(env).naira, sentGd: gd(sentRows), sentNaira: sentRows.reduce((n, r) => n + r.naira, 0), sentCount: sentRows.length, waitingCount: waiting };
}
