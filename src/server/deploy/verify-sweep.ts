import "server-only";

import { and, eq, inArray, isNotNull, or } from "drizzle-orm";

import { CELO_MAINNET_ID } from "@/config/gooddollar";
import type { Db } from "@/server/db/client";
import { deployments, type Deployment } from "@/server/db/deploy-schema";
import { verifyDeployment } from "./verify";

/** Retries per contract. The waits double from one hour: 1, 2, 4, 8, 16 and 32 hours, then it stops. */
export const MAX_VERIFY_ATTEMPTS = 6;
/** Contracts retried per run, so one run stays short and Sourcify isn't flooded. */
export const VERIFY_BATCH = 5;
/** A new deploy has its own check just after it lands (AFTER_DEPLOY); the sweep leaves it alone this long. */
const FRESH_MS = 15 * 60_000;
const HOUR = 3_600_000;

/** When a row may be retried next: never before its own check settles, then after 1, 2, 4… hours. */
export function nextRetryAt(d: Pick<Deployment, "createdAt" | "verifyAttempts" | "verifyCheckedAt">): Date {
  if (!d.verifyCheckedAt) return new Date(new Date(d.createdAt).getTime() + FRESH_MS);
  return new Date(new Date(d.verifyCheckedAt).getTime() + HOUR * 2 ** Math.max(0, d.verifyAttempts - 1));
}

/**
 * Retry source verification for mainnet contracts left pending or failed (D213). The check just after a deploy
 * can miss when Sourcify's node lags the chain or Sourcify is down, and nothing tried again. Each retry is
 * recorded, so a contract that truly doesn't match stops after MAX_VERIFY_ATTEMPTS. A 28-day pointer app (D252) has no
 * sources of its own: it is retried until its master is verified on Sourcify.
 */
export async function sweepUnverified(db: Db, opts: { fetch?: typeof fetch; now?: Date; batch?: number } = {}): Promise<{ retried: number; verified: number }> {
  const now = opts.now ?? new Date();
  const candidates = await db
    .select()
    .from(deployments)
    .where(and(eq(deployments.chainId, CELO_MAINNET_ID), inArray(deployments.verifyStatus, ["pending", "failed"]), or(isNotNull(deployments.stdJsonInput), isNotNull(deployments.master))))
    .orderBy(deployments.createdAt)
    .limit(200);
  const due = candidates.filter((d) => d.verifyAttempts < MAX_VERIFY_ATTEMPTS && nextRetryAt(d) <= now).slice(0, opts.batch ?? VERIFY_BATCH);

  let verified = 0;
  for (const d of due) {
    const out = await verifyDeployment(db, d, opts.fetch ?? fetch).catch(() => null);
    if (out?.verifyStatus === "verified") verified++;
    await db
      .update(deployments)
      .set({ verifyAttempts: d.verifyAttempts + 1, verifyCheckedAt: now })
      .where(eq(deployments.id, d.id));
  }
  return { retried: due.length, verified };
}
