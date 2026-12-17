import "server-only";

import { and, count, gte, isNotNull, sql } from "drizzle-orm";

import type { Db } from "@/server/db/client";
import { checkinEvents } from "@/server/db/gas-grant-schema";
import { users } from "@/server/db/schema";

/**
 * Who the GoodData S5 dashboard can't see (D244; step 0 of docs/S5_COUNTING_PLAN.md). The dashboard counts a wallet only
 * when it sends a transaction to, or receives one from, an address registered on FlowState project 189. This compares our
 * GoodDollar-verified people with every transaction on those addresses since the season started, so the gap is a number
 * we can watch every week, not an estimate made once.
 */

export const S5_START = new Date("2026-11-01T00:00:00Z");
export const S5_PROJECT_ID = 189;
export const S5_COUNCIL = "0x889e0aadaa3f8b28a794ef70da147827c620a590";

export interface ChainTx {
  from: string;
  to: string | null;
  timeStamp: string;
}

/** Every wallet that sent to or received from a registered address since `since`. Contract creations have no `to`. */
export function countedWallets(txs: Iterable<ChainTx>, registered: Iterable<string>, since = S5_START): Set<string> {
  const ours = new Set([...registered].map((a) => a.toLowerCase()));
  const start = Math.floor(since.getTime() / 1000);
  const seen = new Set<string>();
  for (const t of txs) {
    if (Number(t.timeStamp) < start) continue;
    const from = t.from.toLowerCase();
    const to = t.to?.toLowerCase() ?? "";
    if (ours.has(from) && to) seen.add(to);
    if (to && ours.has(to)) seen.add(from);
  }
  for (const a of ours) seen.delete(a);
  return seen;
}

export interface VerifiedPerson {
  wallet: string;
  walletKind: string;
  lastSeenAt: Date | null;
  verifiedAt: Date | null;
}

export interface UncountedReport {
  verified: number;
  counted: number;
  uncounted: number;
  uncountedByKind: Record<string, number>;
  uncountedSeenLast7Days: number;
  uncountedVerifiedLast7Days: number;
  checkIns: { kind: string; outcome: string; step: string | null; n: number }[];
}

export function buildUncountedReport(people: VerifiedPerson[], counted: Set<string>, checkIns: UncountedReport["checkIns"], now = new Date()): UncountedReport {
  const weekAgo = now.getTime() - 7 * 86_400_000;
  const missing = people.filter((p) => !counted.has(p.wallet.toLowerCase()));
  const byKind: Record<string, number> = {};
  for (const p of missing) byKind[p.walletKind] = (byKind[p.walletKind] ?? 0) + 1;
  return {
    verified: people.length,
    counted: people.length - missing.length,
    uncounted: missing.length,
    uncountedByKind: byKind,
    uncountedSeenLast7Days: missing.filter((p) => p.lastSeenAt && p.lastSeenAt.getTime() >= weekAgo).length,
    uncountedVerifiedLast7Days: missing.filter((p) => p.verifiedAt && p.verifiedAt.getTime() >= weekAgo).length,
    checkIns,
  };
}

export async function loadVerifiedPeople(db: Db): Promise<VerifiedPerson[]> {
  return db
    .select({ wallet: users.wallet, walletKind: users.walletKind, lastSeenAt: users.lastSeenAt, verifiedAt: users.verifiedAt })
    .from(users)
    .where(and(isNotNull(users.verifiedAt), isNotNull(users.goodidRoot)));
}

/** The last week of check-in reports from browsers (D244), grouped. */
export async function loadCheckInSummary(db: Db, now = new Date()): Promise<UncountedReport["checkIns"]> {
  const since = new Date(now.getTime() - 7 * 86_400_000);
  const rows = await db
    .select({ kind: checkinEvents.kind, outcome: checkinEvents.outcome, step: checkinEvents.step, n: count() })
    .from(checkinEvents)
    .where(gte(checkinEvents.createdAt, since))
    .groupBy(checkinEvents.kind, checkinEvents.outcome, checkinEvents.step)
    .orderBy(sql`count(*) desc`);
  return rows.map((r) => ({ ...r, n: Number(r.n) }));
}

export function formatUncounted(r: UncountedReport): string {
  const pct = r.verified ? Math.round((r.uncounted / r.verified) * 100) : 0;
  const lines = [
    `GoodDollar-verified people: ${r.verified}`,
    `Counted on the S5 dashboard: ${r.counted}`,
    `Not counted: ${r.uncounted} (${pct}%)`,
    `  by wallet: ${Object.entries(r.uncountedByKind).map(([k, n]) => `${k} ${n}`).join(", ") || "none"}`,
    `  signed in during the last 7 days: ${r.uncountedSeenLast7Days}`,
    `  verified during the last 7 days: ${r.uncountedVerifiedLast7Days}`,
    "",
    "Check-ins reported by browsers, last 7 days:",
    ...(r.checkIns.length ? r.checkIns.map((c) => `  ${c.kind} ${c.outcome}${c.step ? ` at ${c.step}` : ""}: ${c.n}`) : ["  none"]),
  ];
  return lines.join("\n");
}
