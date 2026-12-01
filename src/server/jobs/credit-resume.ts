import { desc, eq, sql } from "drizzle-orm";

import type { Db } from "@/server/db/client";
import { buildDeliveries, messages, turnJobs, type TurnJob } from "@/server/db/schema";
import { milestoneName } from "@/lib/plain-words";
import { startTurn } from "./jobs";

/**
 * Start the plan's next part on its own (D182). False when there is none or it can't start; with `markWaiting`, a
 * refusal for credits is saved on the finished build's reply (`waiting: "credits"`, D184), so the workspace shows
 * "Add credits" and the part starts by itself once they land (resumeAfterCredit).
 */
export async function startNextMilestone(
  db: Db,
  job: Pick<TurnJob, "id" | "projectId" | "userId" | "assistantMessageId"> & { userMessageId?: string },
  env: Record<string, string | undefined> = process.env,
  opts: { markWaiting?: boolean } = {},
): Promise<boolean> {
  const [saved] = await db.select({ plan: buildDeliveries.plan }).from(buildDeliveries).where(eq(buildDeliveries.projectId, job.projectId));
  const next = saved?.plan.milestones[saved.plan.completed];
  if (!next) return false;
  try {
    // D190: the next part thinks if the part before it was asked to.
    const [asked] = job.userMessageId ? await db.select({ meta: messages.meta }).from(messages).where(eq(messages.id, job.userMessageId)) : [];
    const think = (asked?.meta as { think?: boolean } | null)?.think === true;
    const started = await startTurn(db, { projectId: job.projectId, userId: job.userId, mode: "build", prompt: milestoneName(next.id, next.title), continueDelivery: true, action: "next_milestone", ...(think ? { think: true } : {}) }, env);
    if ("job" in started) return true;
    if (opts.markWaiting && job.assistantMessageId) {
      await db
        .update(messages)
        .set({ meta: sql`coalesce(${messages.meta}, '{}'::jsonb) || ${JSON.stringify({ waiting: "credits", waitingFor: milestoneName(next.id, next.title) })}::jsonb` })
        .where(eq(messages.id, job.assistantMessageId));
    }
    return false;
  } catch (e) {
    console.warn(`[credits] job ${job.id} couldn't start the next part: ${(e as Error).message}`);
    return false;
  }
}

/** How recently a build must have stopped for a top-up to carry it on by itself. */
export const RESUME_WINDOW_MS = 6 * 60 * 60_000;

/**
 * D184: credits just landed for this person, so what was waiting on them carries on, with nothing to press. Only their
 * newest build is looked at, if it stopped in the last six hours: one that stopped for credits is retried from its saved files, and a finished part whose
 * next part couldn't start starts it. Safe to call any number of times: a retry that exists already is reused, and a
 * build that is queued or running blocks a new one. Never throws.
 */
export async function resumeAfterCredit(db: Db, userId: string, env: Record<string, string | undefined> = process.env): Promise<boolean> {
  try {
    const [job] = await db.select().from(turnJobs).where(eq(turnJobs.userId, userId)).orderBy(desc(turnJobs.createdAt)).limit(1);
    if (!job || job.mode !== "build" || !job.assistantMessageId) return false;
    // Only a build that stopped recently: a top-up made days later, to start something new, mustn't spend itself on it.
    if (!job.finishedAt || Date.now() - job.finishedAt.getTime() > RESUME_WINDOW_MS) return false;
    const [reply] = await db.select({ meta: messages.meta }).from(messages).where(eq(messages.id, job.assistantMessageId));
    const meta = (reply?.meta ?? {}) as { paused?: string; waiting?: string };
    if (job.status === "error" && meta.paused === "credits") {
      const started = await startTurn(db, { projectId: job.projectId, userId, mode: "build", retryOfJobId: job.id, useCredits: true }, env);
      return "job" in started;
    }
    if (job.status === "done" && meta.waiting === "credits") return startNextMilestone(db, job, env);
    return false;
  } catch (e) {
    console.warn(`[credits] couldn't resume after a top-up for ${userId}: ${(e as Error).message}`);
    return false;
  }
}
