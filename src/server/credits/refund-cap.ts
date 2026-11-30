import "server-only";

import { and, eq, gte, inArray, sql } from "drizzle-orm";

import type { Db } from "@/server/db/client";
import { ledgerEntries, turnJobs, versions } from "@/server/db/schema";
import { errorCause, type ErrorCause } from "@/server/reports/funnel";

/**
 * D189: how much of a failed paid build is given back (D188), so "pay only for parts that work" can't be farmed by
 * pressing "Fix it for me" on something that can't work. In order:
 * 1. GoodBuild's own fault (the AI provider down or out of funds, a lost connection, a timeout, a stall, an
 *    interruption): always all of it, with no cap and not counted against the others.
 * 2. The streak: at most REFUND_STREAK_MAX (2) failures in a row are refunded on one project. A build that works there
 *    (a new version) starts the count again.
 * 3. The day: at most REFUND_DAILY_MAX_MICRO (100 credits) refunded to one person in 24 hours; the refund that reaches
 *    it is partly refunded.
 * Everything is read from the ledger and versions, so it holds across workers and restarts.
 */
export const SERVICE_REFUND = "service_refund";
export const FAILED_PART_REFUND = "failed_part_refund";

const OURS: ReadonlySet<ErrorCause> = new Set(["ai_account_empty", "ai_unavailable", "connection", "timeout", "stalled", "interrupted"]);

export type RefundDecision = {
  amountMicro: number;
  /** full: all of it. ours: GoodBuild's fault, all of it. partial: what was left of today's refunds. streak / daily: nothing. */
  kind: "full" | "ours" | "partial" | "streak" | "daily";
};

export function refundSettings(env: Record<string, string | undefined> = process.env) {
  const n = (raw: string | undefined, fallback: number) => {
    const v = raw?.trim() ? Number(raw) : NaN;
    return Number.isFinite(v) && v >= 0 ? Math.floor(v) : fallback;
  };
  return { streakMax: n(env.REFUND_STREAK_MAX, 2), dailyMicro: n(env.REFUND_DAILY_MAX_MICRO, 1_000_000) };
}

/** Whether a failure is GoodBuild's fault, from its error message (the funnel report's buckets). */
export function isOurFault(errorMessage: string | null | undefined): boolean {
  return Boolean(errorMessage) && OURS.has(errorCause(errorMessage));
}

/** Read-only: decides, and the caller posts the entry in the same transaction. */
export async function refundDecision(
  tx: Db,
  input: { userId: string; projectId: string; chargedMicro: number; errorMessage?: string | null; now?: Date },
  env: Record<string, string | undefined> = process.env,
): Promise<RefundDecision> {
  const charged = Math.max(0, input.chargedMicro);
  if (isOurFault(input.errorMessage)) return { amountMicro: charged, kind: "ours" };
  const { streakMax, dailyMicro } = refundSettings(env);

  // Failures refunded on this project since its newest version (or ever, before the first one works).
  const [latest] = await tx.select({ at: sql<string | null>`max(${versions.createdAt})` }).from(versions).where(eq(versions.projectId, input.projectId));
  const since = latest?.at ? new Date(latest.at) : new Date(0);
  const jobs = tx.select({ id: sql<string>`${turnJobs.id}::text` }).from(turnJobs).where(and(eq(turnJobs.projectId, input.projectId), gte(turnJobs.createdAt, since)));
  const [streak] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(ledgerEntries)
    .where(and(eq(ledgerEntries.refType, FAILED_PART_REFUND), inArray(ledgerEntries.refId, jobs)));
  if (Number(streak?.n ?? 0) >= streakMax) return { amountMicro: 0, kind: "streak" };

  const dayAgo = new Date((input.now ?? new Date()).getTime() - 24 * 60 * 60_000);
  const [used] = await tx
    .select({ total: sql<number>`coalesce(sum(${ledgerEntries.amountMicro}), 0)::bigint` })
    .from(ledgerEntries)
    .where(and(eq(ledgerEntries.userId, input.userId), eq(ledgerEntries.refType, FAILED_PART_REFUND), gte(ledgerEntries.createdAt, dayAgo)));
  const left = Math.max(0, dailyMicro - Number(used?.total ?? 0));
  if (left <= 0) return { amountMicro: 0, kind: "daily" };
  return charged <= left ? { amountMicro: charged, kind: "full" } : { amountMicro: left, kind: "partial" };
}
