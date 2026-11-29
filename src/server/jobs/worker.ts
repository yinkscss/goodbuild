import "server-only";

import { prepareJevRouting, shadowJev } from "./jev-routing";
import { jevMode } from "../agent/jev";
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";

import { eq } from "drizzle-orm";

import type { Db } from "@/server/db/client";
import { buildDeliveries, turnJobs, type TurnJob } from "@/server/db/schema";
import { milestoneName } from "@/lib/plain-words";
import type { ModelClient } from "@/server/agent/model";
import { runTurn } from "@/server/agent/runner";
import { LeaseLostError } from "@/server/agent/turn-progress";
import type { TurnEvent, TurnMode } from "@/lib/turn-types";
import { nameProject } from "@/server/agent/project-name";
import { checkAiAllowance } from "@/server/credits/cap";
import { SPONSORSHIP_EXHAUSTED_MESSAGE, releaseUnusedSponsorship } from "@/server/credits/build-sponsorship";
import { isProviderFundsMessage } from "@/server/agent/model";
import { runProviderChecks } from "@/server/agent/provider-status";
import { MAX_ATTEMPTS, RENEW_MS, appendEvents, checkHolds, claimJob, failJob, jobContext, renewLease, startTurn, sweep } from "./jobs";

/** Jobs one worker runs at once (different projects; one per project is enforced by the DB). */
const CONCURRENCY = 3;
const IDLE_POLL_MS = 1_000;
const FLUSH_MS = 200;

type Listener = () => void;

/**
 * Buffers a job's events and writes them in batches about every 200 ms: consecutive text
 * deltas are merged into one, and the full file map (sent once, at the end) is one row.
 * Done and error events flush at once.
 */
export class EventSink {
  private buffer: Array<TurnEvent | { type: "end" }> = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private writing: Promise<void> = Promise.resolve();

  constructor(
    private readonly write: (events: Array<TurnEvent | { type: "end" }>) => Promise<void>,
    private readonly onWritten: Listener = () => undefined,
  ) {}

  push(e: TurnEvent | { type: "end" }) {
    const last = this.buffer.at(-1);
    if (e.type === "text" && last?.type === "text") last.delta += e.delta;
    else this.buffer.push(e.type === "text" ? { ...e } : e);
    if (e.type === "done" || e.type === "error" || e.type === "end") void this.flush();
    else this.timer ??= setTimeout(() => void this.flush(), FLUSH_MS);
  }

  flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const batch = this.buffer;
    this.buffer = [];
    this.writing = this.writing.then(async () => {
      if (!batch.length) return;
      await this.write(batch).catch((e) => console.warn(`[worker] couldn't save ${batch.length} events: ${(e as Error).message}`));
      this.onWritten();
    });
    return this.writing;
  }
}

export interface WorkerOptions {
  getDb: () => Promise<Db>;
  model: () => ModelClient;
  /** Cheap model with no thinking, to name a project on its first build. Without it, none is named. */
  namer?: () => ModelClient;
  concurrency?: number;
  /** Tests: don't probe AI providers or read balances on each tick. */
  skipProviderChecks?: boolean;
  /** Turn checks (tests). */
  deps?: Partial<Parameters<typeof runTurn>[0]>;
}

/**
 * The background turn worker (P18). Claims jobs with a lease, renews it every 5 s, turns a stop
 * request into an abort, streams events into turn_events and hands the runner a fenced job
 * context. A job whose worker died is claimed again after its lease expires and resumes from
 * its saved progress; after MAX_ATTEMPTS it ends with Retry.
 */
export class TurnWorker {
  readonly id = `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;
  private running = new Set<string>();
  private stopped = false;
  private wake: (() => void) | null = null;
  private listeners = new Map<string, Set<Listener>>();
  private lastSweep = 0;
  /** From when the worker started, so it can pick up crashed builds before anything counts them as stuck. */
  private lastHoldCheck = Date.now();
  private lastProviderCheck = 0;
  private loop: Promise<void> | null = null;

  constructor(private readonly opts: WorkerOptions) {}

  start() {
    this.loop ??= this.run();
    return this;
  }

  /** Something was queued: look now instead of at the next poll. */
  kick() {
    this.wake?.();
  }

  /** In-process listeners (the events route) hear about new events without waiting to poll. */
  onEvents(jobId: string, fn: Listener): () => void {
    let set = this.listeners.get(jobId);
    if (!set) this.listeners.set(jobId, (set = new Set()));
    set.add(fn);
    return () => set.delete(fn);
  }

  async stop() {
    this.stopped = true;
    this.kick();
    await this.loop;
  }

  /** Claim and run jobs until stopped. Exposed for tests: one pass claims what it can. */
  async tick(): Promise<TurnJob[]> {
    const db = await this.opts.getDb();
    if (Date.now() - this.lastSweep > 60_000) {
      this.lastSweep = Date.now();
      await sweep(db).catch(() => undefined);
    }
    if (Date.now() - this.lastHoldCheck > 60_000) {
      this.lastHoldCheck = Date.now();
      await checkHolds(db).catch((e) => console.warn(`[worker] the check on holds failed: ${(e as Error).message}`));
    }
    // D177: probe a paused AI account and read DeepSeek's balance. Each check is claimed in the database, so
    // across all workers it runs once per interval; this only decides how often this one asks.
    if (!this.opts.skipProviderChecks && Date.now() - this.lastProviderCheck > 30_000) {
      this.lastProviderCheck = Date.now();
      await runProviderChecks(db).catch((e) => console.warn(`[worker] provider check failed: ${(e as Error).message}`));
    }
    const started: TurnJob[] = [];
    while (this.running.size < (this.opts.concurrency ?? (Number(process.env.TURN_CONCURRENCY) || CONCURRENCY))) {
      const job = await claimJob(db, this.id);
      if (!job) break;
      this.running.add(job.id);
      started.push(job);
      console.log(`[worker] ${this.id} claimed job ${job.id} (project ${job.projectId.slice(0, 8)}, attempt ${job.attempt})`);
      void this.runJob(db, job).finally(() => {
        this.running.delete(job.id);
        this.kick();
      });
    }
    return started;
  }

  /** Wait until every job this worker started has finished (tests). */
  async idle(): Promise<void> {
    while (this.running.size) await new Promise((r) => setTimeout(r, 20));
  }

  /** Best effort, beside the build: it must never hold up or fail the turn. */
  private async nameIfFirstBuild(db: Db, job: TurnJob, model: ModelClient) {
    try {
      const jobs = await db.select({ id: turnJobs.id }).from(turnJobs).where(eq(turnJobs.projectId, job.projectId)).limit(2);
      if (jobs.length > 1) return;
      await nameProject(db, model, { projectId: job.projectId, userId: job.userId, prompt: job.prompt, messageId: job.userMessageId, funding: job.funding, jobId: job.id });
    } catch (e) {
      console.warn(`[worker] couldn't name project ${job.projectId}: ${(e as Error).message}`);
    }
  }

  private async run() {
    while (!this.stopped) {
      try {
        await this.tick();
      } catch (e) {
        console.warn(`[worker] ${(e as Error).message}`);
      }
      await new Promise<void>((resolve) => {
        // Not unref'd: this timer is the standalone worker's only guaranteed handle. postgres-js
        // recycles each connection every 30 to 60 minutes; in the gap with none open an unref'd
        // timer let the event loop drain and the process exit 0 (restarted by Docker, 9 Nov 2026).
        const t = setTimeout(resolve, IDLE_POLL_MS);
        this.wake = () => {
          clearTimeout(t);
          resolve();
        };
      });
      this.wake = null;
    }
  }

  private async runJob(db: Db, job: TurnJob) {
    const notify = () => this.listeners.get(job.id)?.forEach((fn) => fn());
    const sink = new EventSink((events) => appendEvents(db, job.id, events), notify);
    if (job.attempt > MAX_ATTEMPTS) {
      await failJob(db, job, "This build was interrupted too many times. Retry to run it again.");
      sink.push({ type: "error", message: "This build was interrupted too many times. Retry to run it again." });
      sink.push({ type: "end" });
      await sink.flush();
      return;
    }
    // A queued follow-up may have been overtaken by the build ahead of it. A resumed build may finish.
    if (job.attempt === 1) {
      const allowance = await checkAiAllowance(db, { userId: job.userId, startingJobId: job.id, funding: job.funding, mode: job.mode });
      if (!allowance.allowed) {
        await failJob(db, job, allowance.message);
        sink.push({ type: "error", message: allowance.message });
        sink.push({ type: "end" });
        await sink.flush();
        return;
      }
    }
    if (job.attempt === 1 && job.funding !== "platform" && this.opts.namer) void this.nameIfFirstBuild(db, job, this.opts.namer());
    const controller = new AbortController();
    let lost = false;
    const lease = setInterval(() => {
      void renewLease(db, job, this.id)
        .then((r) => {
          if (!r) {
            lost = true;
            controller.abort();
          } else if (r.stopRequested && !controller.signal.aborted) controller.abort();
        })
        .catch(() => undefined);
    }, RENEW_MS);
    lease.unref?.();
    try {
      const ctx = await jobContext(db, job, this.id, controller.signal);
      // A stop requested before the first renewal.
      if (job.stopRequested) controller.abort();
      // A job stopped before it started goes straight to runTurn, which records it as stopped.
      if (!controller.signal.aborted) await prepareJevRouting(db, job, ctx);
      if (jevMode() === "shadow" && process.env.TYPESAFE_API_KEY) void shadowJev(db, job, undefined, controller.signal);
      const record = await runTurn(
        { db, model: this.opts.model(), ...this.opts.deps, job: ctx },
        { projectId: job.projectId, userId: job.userId, mode: job.mode as TurnMode, userMessageId: job.userMessageId },
        (e) => sink.push(e),
      );
      if (!lost) {
        await continueOnCredits(db, job, record);
        await holdAfterProviderFunds(db, job, record);
        await continueMilestones(db, job, record);
      }
    } catch (e) {
      if (!(e instanceof LeaseLostError) && !lost) {
        console.warn(`[worker] job ${job.id} failed: ${(e as Error).message}`);
        await failJob(db, job, "The build failed to start. Retry to run it again.").catch(() => undefined);
        sink.push({ type: "error", message: "The build failed to start. Retry to run it again." });
      }
    } finally {
      clearInterval(lease);
      // A worker that lost its lease must not write: the new owner streams from here on.
      if (!lost) sink.push({ type: "end" });
      await sink.flush();
    }
  }
}

/**
 * A sponsored build whose free allowance ran out partway carries on, unasked, on the person's credits (owner,
 * 23 Nov 2026: "don't ask, don't pause, just keep working"). A job keeps one funding source for life (the
 * database refuses a change), so the rest runs as a credit-funded continuation from the saved draft. It is
 * queued before this job's stream ends, so the workspace attaches to it straight away. With no credits,
 * startTurn refuses and the card stays as it was. Returns whether a continuation was queued.
 */
export async function continueOnCredits(db: Db, job: Pick<TurnJob, "id" | "projectId" | "userId" | "funding">, record: { status: string; error?: string }, env: Record<string, string | undefined> = process.env): Promise<boolean> {
  if (job.funding !== "platform" || record.status !== "error" || record.error !== SPONSORSHIP_EXHAUSTED_MESSAGE) return false;
  try {
    const started = await startTurn(db, { projectId: job.projectId, userId: job.userId, mode: "build", retryOfJobId: job.id, useCredits: true }, env);
    return "job" in started;
  } catch (e) {
    console.warn(`[worker] job ${job.id} couldn't continue on credits: ${(e as Error).message}`);
    return false;
  }
}

/**
 * D182: a build that delivers one part of the plan starts the next part by itself, so a request reads as one build
 * from the person's side (owner, 29 Nov 2026). Each part is still its own build, charged on its own, and stops at
 * the first one that doesn't pass. It doesn't start behind a message the person queued, and with no credits
 * startTurn refuses and the "Next" line stays as it was. AUTO_CONTINUE_MILESTONES=0 turns it off.
 */
export async function continueMilestones(
  db: Db,
  job: Pick<TurnJob, "id" | "projectId" | "userId" | "mode">,
  record: { status: string; delivery?: { advanced?: boolean } },
  env: Record<string, string | undefined> = process.env,
): Promise<boolean> {
  if (env.AUTO_CONTINUE_MILESTONES === "0" || job.mode !== "build" || record.status !== "ready" || !record.delivery?.advanced) return false;
  const [saved] = await db.select({ plan: buildDeliveries.plan }).from(buildDeliveries).where(eq(buildDeliveries.projectId, job.projectId));
  const next = saved?.plan.milestones[saved.plan.completed];
  if (!next) return false;
  try {
    const started = await startTurn(db, { projectId: job.projectId, userId: job.userId, mode: "build", prompt: milestoneName(next.id, next.title), continueDelivery: true, action: "next_milestone" }, env);
    return "job" in started;
  } catch (e) {
    console.warn(`[worker] job ${job.id} couldn't start the next milestone: ${(e as Error).message}`);
    return false;
  }
}

/**
 * A build that failed because GoodBuild's AI account was empty (D177) and spent nothing is queued again, once, to
 * start on its own when the account works: its free allowance moves to the re-run, or a credit build sets credit
 * aside again (nothing is charged). If it can't be (a re-run that failed again, other builds waiting, no credits),
 * an unspent free allowance is given back as in D166 and the card stays. Returns whether a re-run was queued.
 */
export async function holdAfterProviderFunds(
  db: Db,
  job: Pick<TurnJob, "id" | "projectId" | "userId" | "funding" | "retryOfJobId">,
  record: { status: string; error?: string; chargedMicro?: number; sponsoredMicro?: number },
  env: Record<string, string | undefined> = process.env,
): Promise<boolean> {
  if (record.status !== "error" || !isProviderFundsMessage(record.error ?? "")) return false;
  const release = async () => {
    if (job.funding === "platform") await releaseUnusedSponsorship(db, job.id).catch(() => false);
    return false;
  };
  if ((record.chargedMicro ?? 0) > 0 || (record.sponsoredMicro ?? 0) > 0) return release();
  // A held request runs once: a re-run (or a retry of an empty-account failure) that fails again isn't held again.
  if (job.retryOfJobId) {
    const [prior] = await db.select({ error: turnJobs.error }).from(turnJobs).where(eq(turnJobs.id, job.retryOfJobId));
    if (prior && isProviderFundsMessage(prior.error ?? "")) return release();
  }
  try {
    const started = await startTurn(db, { projectId: job.projectId, userId: job.userId, mode: "build", retryOfJobId: job.id, held: true }, env);
    if ("job" in started) return true;
  } catch (e) {
    console.warn(`[worker] job ${job.id} couldn't be held for later: ${(e as Error).message}`);
  }
  return release();
}

const g = globalThis as unknown as { __gbTurnWorker?: TurnWorker };

/** The process's worker, started once (hot reload re-imports modules; the singleton survives). */
export function ensureWorker(opts: WorkerOptions): TurnWorker {
  g.__gbTurnWorker ??= new TurnWorker(opts).start();
  return g.__gbTurnWorker;
}

export function currentWorker(): TurnWorker | undefined {
  return g.__gbTurnWorker;
}
