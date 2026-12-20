import "server-only";

import { and, asc, eq, isNull, sql } from "drizzle-orm";

import { MICRO_PER_CREDIT } from "@/lib/credits-math";
import { postLedgerEntry } from "@/server/credits/ledger";
import type { Db } from "@/server/db/client";
import { hackathonApprovals } from "@/server/db/hackathon-schema";

/**
 * D249 win-back: approvals saved before approving became the on-chain tap (or whose tap stopped on GoodBuild's side) never
 * reached the GoodDollar Builders board. On 20 Dec 2026, 148 verified people had approved and about 45 had never touched a
 * registered GoodBuild contract any other way. Each of them sees a "Confirm your approvals" card: one `claim("approve")`
 * from their own wallet, checked on Celo by the caller, is attached to their oldest untapped approval, and the first one
 * earns a thank-you in credits, once per person (GoodDollar root).
 *
 * Works after the hackathon closes too: a tap needs no open approvals.
 */

const num = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return v !== undefined && v.trim() !== "" && Number.isFinite(n) && n >= 0 ? n : fallback;
};

/** Credits for confirming, once per person. 0 turns the thank-you off. */
export const approvalThanksCredits = (env: Record<string, string | undefined> = process.env) => num(env.APPROVAL_TAP_THANKS_CREDITS, 10);

export const thanksKey = (root: string) => `approval-tap-thanks:${root.toLowerCase()}`;

/** This person's approvals with no tap yet. */
export async function untappedApprovals(db: Db, root: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(hackathonApprovals)
    .where(and(eq(hackathonApprovals.goodidRoot, root.toLowerCase()), isNull(hackathonApprovals.txHash)));
  return row?.n ?? 0;
}

export type WinBackResult = { attached: boolean; left: number; thanksCredits: number };

/**
 * Attach an already-checked tap to this person's oldest untapped approval and pay the thank-you once. Idempotent: a hash
 * already attached changes nothing, and the thank-you's ledger key is per person.
 */
export async function attachApprovalTap(db: Db, input: { userId: string; root: string; txHash: string; env?: Record<string, string | undefined> }): Promise<WinBackResult> {
  const root = input.root.toLowerCase();
  const hash = input.txHash.toLowerCase();
  return db.transaction(async (raw) => {
    const tx = raw as unknown as Db;
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`hackathon:approve:${root}`}))`);
    const [used] = await tx.select({ id: hackathonApprovals.id }).from(hackathonApprovals).where(eq(hackathonApprovals.txHash, hash)).limit(1);
    if (used) return { attached: false, left: await untappedApprovals(tx, root), thanksCredits: 0 };
    const [oldest] = await tx
      .select({ id: hackathonApprovals.id })
      .from(hackathonApprovals)
      .where(and(eq(hackathonApprovals.goodidRoot, root), isNull(hackathonApprovals.txHash)))
      .orderBy(asc(hackathonApprovals.createdAt))
      .limit(1);
    if (!oldest) return { attached: false, left: 0, thanksCredits: 0 };
    await tx.update(hackathonApprovals).set({ txHash: hash }).where(eq(hackathonApprovals.id, oldest.id));
    let thanksCredits = 0;
    const credits = approvalThanksCredits(input.env);
    if (credits > 0) {
      const posted = await postLedgerEntry(tx, {
        userId: input.userId,
        kind: "adjust",
        amountMicro: credits * MICRO_PER_CREDIT,
        idempotencyKey: thanksKey(root),
        refType: "approval_tap",
        refId: root,
      });
      if (!posted.replayed) thanksCredits = credits;
    }
    return { attached: true, left: await untappedApprovals(tx, root), thanksCredits };
  });
}
