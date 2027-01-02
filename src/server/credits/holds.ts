import "server-only";

import { createHash } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";

import type { Db } from "@/server/db/client";
import { balances, ledgerEntries, turnJobs } from "@/server/db/schema";
import { MARKUP_BPS } from "@/config/model-pricing";
import { chargedMicro, priceFor } from "@/lib/pricing";
import { JOB_WAITS } from "@/server/agent/provider-status";
import { postLedgerEntry } from "./ledger";

/**
 * Paid builds (M3, D49). Free AI comes first (MAINNET_PLAN decision 5). When it's used up, a user
 * with credit gets a `paid` build, and part of their balance is reserved for it when it's queued.
 * Each model call is charged to the ledger as it's recorded, out of that reservation. Before each
 * call the reservation must cover the call's worst case: it's extended from the rest of the balance
 * if it can be, and otherwise the build stops. Whatever is left is returned when the job ends,
 * by the trigger in migration 0012, however the job ends.
 *
 * Lock order, everywhere: a job's row first, then its user's `balances` row. Queueing locks only
 * the balances row and inserts the job, so it never waits on an existing job's row.
 */

/**
 * The least a paid build needs free to start: 10 credits, one daily refill (D123, owner 18 Nov 2026).
 * It was 35 credits (D49), one worst-case call to the strong model on a large project. At 10, a
 * build on the fast model runs (its worst-case call is about 5 credits). A strong-model fix on a small
 * balance used to fail the check and stop the build; since D138 the call is fitted instead (fitCall:
 * the fast model, then a lower output limit), and a build that still can't go on pauses with its files
 * saved as a draft. The checks before each call keep spending safe at any size. PAID_MIN_START_MICRO overrides.
 * The workspace's copy is START_BUILD_MICRO in src/lib/credits-math.ts: keep them the same.
 */
export const PAID_MIN_START_MICRO = 100_000;

/**
 * The most set aside when a paid build is queued: plan section 5 item 5's $1, twice the dearest
 * build on record (D19's $0.50). Less if less is free. The checks before each call keep the spending
 * safe at any size, so this only decides how many builds one balance can have going at once.
 * To be checked against real paid builds (UNVERIFIED): change it with PAID_HOLD_MICRO.
 */
export const PAID_HOLD_MICRO = 1_000_000;

/** Free credit a paid call outside a build needs: well above the dearest upload or visual check. */
export const PAID_MIN_DIRECT_MICRO = 50_000;

/** A payer who can't start a build (plan section 5 item 4). Shown by the existing 402 handling. */
export const OUT_OF_CREDITS_MESSAGE = "You're out of credits. Top up to keep building.";

/** A payer with credit, all of it set aside for builds already queued or running. */
export const CREDIT_HELD_MESSAGE = "Your credit is set aside for builds in progress. Wait for one to finish, then try again.";

/** A paid build stopped because the next call could cost more than is left. */
export const OUT_OF_CREDITS_BUILD_MESSAGE = "This build stopped because your credits ran out. Your project is unchanged. Top up, then retry.";

/** A paid build that ran low after writing files: what it made is saved as a draft (D138). */
export const CREDITS_PAUSED_MESSAGE = "This build paused because your credits ran out. Add credits and it carries on by itself from where it stopped.";

/**
 * D184: how far below zero a build that is already running may go, so a part finishes instead of stopping halfway
 * (owner, 30 Nov 2026: "finish the part"). A new build still needs credit to start (decideStart), so the person tops
 * up between parts. GoodBuild carries this if they never pay. CREDIT_OVERDRAFT_MICRO=0 turns it off.
 */
export function overdraftMicro(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.CREDIT_OVERDRAFT_MICRO ?? 200_000);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Thrown at the safe point before a model call that the user's credit can't cover. */
export class OutOfCreditsError extends Error {
  constructor() {
    super(OUT_OF_CREDITS_BUILD_MESSAGE);
    this.name = "OutOfCreditsError";
  }
}

/** A whole number of micro-USD above zero from the settings, or the default. */
function setting(raw: string | undefined, fallback: number) {
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

export function minStartMicro(env: Record<string, string | undefined>) {
  return setting(env.PAID_MIN_START_MICRO, PAID_MIN_START_MICRO);
}

/** The hold a new paid build aims for. Never below the minimum to start. */
export function holdMicro(env: Record<string, string | undefined>) {
  return Math.max(setting(env.PAID_HOLD_MICRO, PAID_HOLD_MICRO), minStartMicro(env));
}

export interface LockedBalance {
  balanceMicro: number;
  reservedMicro: number;
  /** What a new build or a hold extension can take: the balance less what's already reserved. */
  availableMicro: number;
}

/**
 * Take the user's balances row lock, creating the row if needed, as postLedgerEntry does. Held
 * until the transaction ends. Must come after any job row this transaction locks.
 */
export async function lockBalance(tx: Db, userId: string): Promise<LockedBalance> {
  await tx.insert(balances).values({ userId }).onConflictDoNothing({ target: balances.userId });
  const [row] = await tx.select({ balanceMicro: balances.balanceMicro, reservedMicro: balances.reservedMicro }).from(balances).where(eq(balances.userId, userId)).for("update");
  return { ...row, availableMicro: row.balanceMicro - row.reservedMicro };
}

/** The balance without taking the lock, for checks that don't move money. No row reads as zero. */
export async function readBalance(db: Db, userId: string): Promise<LockedBalance> {
  const [row] = await db.select({ balanceMicro: balances.balanceMicro, reservedMicro: balances.reservedMicro }).from(balances).where(eq(balances.userId, userId)).limit(1);
  const balanceMicro = row?.balanceMicro ?? 0;
  const reservedMicro = row?.reservedMicro ?? 0;
  return { balanceMicro, reservedMicro, availableMicro: balanceMicro - reservedMicro };
}

/** Why this person can't start a build though they have credit: other builds have it set aside (D269). */
export interface CreditsHeld {
  /** The apps whose waiting or running builds hold it, oldest first. */
  projects: string[];
  /** At least one of those builds waits for GoodBuild's own empty AI account (D177), so it isn't their doing. */
  paused: boolean;
}

/** Null when nothing is held, or when enough is left to start another build. Reads only. */
export async function creditsHeld(db: Db, userId: string, env: Record<string, string | undefined> = process.env): Promise<CreditsHeld | null> {
  const balance = await readBalance(db, userId);
  if (balance.reservedMicro <= 0 || balance.availableMicro >= minStartMicro(env)) return null;
  const result = await db.execute(sql`
    SELECT p.name, bool_or(j.status = 'queued' AND ${JOB_WAITS}) AS paused
    FROM turn_jobs j JOIN projects p ON p.id = j.project_id
    WHERE j.user_id = ${userId} AND j.status IN ('queued', 'running') AND j.hold_micro > 0
    GROUP BY p.id, p.name ORDER BY min(j.created_at)`);
  const rows = (Array.isArray(result) ? result : ((result as { rows?: unknown[] }).rows ?? [])) as Array<{ name: string; paused: boolean }>;
  return rows.length ? { projects: rows.map((r) => r.name), paused: rows.some((r) => r.paused) } : null;
}

/** Has this user ever bought credit? Then refusals say they're out of credits, not out of free AI. */
export async function hasPaid(db: Db, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: ledgerEntries.id })
    .from(ledgerEntries)
    .where(and(eq(ledgerEntries.userId, userId), eq(ledgerEntries.kind, "deposit")))
    .limit(1);
  return Boolean(row);
}

/**
 * Characters a token, for the worst case. Below the usual 2.5 (CHARS_PER_TOKEN) because that's an
 * average: hex addresses and non-Latin text pack more tokens into each character.
 */
const WORST_CHARS_PER_TOKEN = 2;
/** Tokens allowed for each image in a request. Claude's largest standard image is about 1,600. */
const IMAGE_TOKENS = 2_000;
/** Per-message framing the providers add, generously. */
const MESSAGE_TOKENS = 10;

interface EstimatedMessage {
  role: string;
  content: string | null | Array<{ type: string; text?: string }>;
  tool_calls?: Array<{ function: { name: string; arguments: string } }>;
  tool_call_id?: string;
}

/**
 * The most a model call could be charged, in micro-USD: every input token at the uncached price
 * (2 characters a token), the full output limit, and the markup. Thinking counts as output, inside the
 * limit (measured for DeepSeek in HARNESS.md, UNVERIFIED for Claude). Priced from the model the tier
 * asks for. A reply naming a model missing from the price table is billed at the strong model's
 * price, which can pass this: the one known way past the estimate (D49).
 */
export function worstCaseCallMicro(model: string, request: { messages: readonly EstimatedMessage[]; tools?: readonly unknown[]; maxTokens: number }): number {
  let chars = request.tools?.length ? JSON.stringify(request.tools).length : 0;
  let images = 0;
  for (const m of request.messages) {
    if (typeof m.content === "string") chars += m.content.length;
    else if (Array.isArray(m.content)) {
      for (const part of m.content) {
        if (part.type === "text") chars += part.text?.length ?? 0;
        else images++;
      }
    }
    for (const c of m.tool_calls ?? []) chars += c.function.name.length + c.function.arguments.length;
    chars += m.tool_call_id?.length ?? 0;
  }
  const inputTokens = Math.ceil(chars / WORST_CHARS_PER_TOKEN) + images * IMAGE_TOKENS + request.messages.length * MESSAGE_TOKENS;
  const p = priceFor(model);
  // Every input token could be a cache write, which costs more than plain input on Anthropic (D152).
  const usd = (inputTokens * Math.max(p.inputPerMTok, p.cacheWritePerMTok ?? 0) + request.maxTokens * p.outputPerMTok) / 1_000_000;
  return chargedMicro(Math.ceil(usd * 1_000_000), MARKUP_BPS);
}

/**
 * Before a paid call: make the job's hold cover `worstMicro`, extending it from the user's free
 * balance if needed. False when even the extension can't cover it: the build must stop. Run in the
 * job's fenced transaction, which has already locked the job's row.
 */
export async function ensureHold(tx: Db, jobId: string, worstMicro: number): Promise<boolean> {
  // Lock order: job row, then balances row. The fence has usually locked this row already.
  const [job] = await tx.select({ userId: turnJobs.userId, holdMicro: turnJobs.holdMicro, funding: turnJobs.funding, status: turnJobs.status }).from(turnJobs).where(eq(turnJobs.id, jobId)).for("update");
  if (!job || job.funding !== "paid") return true;
  if (job.holdMicro >= worstMicro) return true;
  // Stopped or ended while this call waited for the lock: its hold has gone back and can't change
  // (the database refuses it), so no more spending on it.
  if (job.status !== "queued" && job.status !== "running") return false;
  const need = worstMicro - job.holdMicro;
  const balance = await lockBalance(tx, job.userId);
  if (balance.availableMicro < need) return false;
  // The trigger adds the extension to balances.reserved_micro.
  await tx.update(turnJobs).set({ holdMicro: worstMicro }).where(eq(turnJobs.id, jobId));
  return true;
}

/**
 * Keep going while any credit is left (owner, 27 Nov 2026: "it should keep going regardless, when there's
 * no credits, save"). Like ensureHold, but when the rest of the balance can't cover the call's whole worst
 * case, it reserves what it can and lets the call run: the real charge is almost always far below the worst
 * case, and the charge is posted with allowNegative (so the balance may end a little below zero, which
 * plan section 5 item 6 already writes off). False only when the job has nothing held and nothing free to
 * reserve: the person is out of credit, and the build pauses and saves its draft.
 */
export async function ensureHoldKeepGoing(tx: Db, jobId: string, worstMicro: number): Promise<boolean> {
  const [job] = await tx.select({ userId: turnJobs.userId, holdMicro: turnJobs.holdMicro, funding: turnJobs.funding, status: turnJobs.status }).from(turnJobs).where(eq(turnJobs.id, jobId)).for("update");
  if (!job || job.funding !== "paid") return true;
  if (job.holdMicro >= worstMicro) return true;
  if (job.status !== "queued" && job.status !== "running") return false;
  const balance = await lockBalance(tx, job.userId);
  const extend = Math.min(worstMicro - job.holdMicro, Math.max(0, balance.availableMicro));
  if (extend > 0) await tx.update(turnJobs).set({ holdMicro: job.holdMicro + extend }).where(eq(turnJobs.id, jobId));
  // D184: past zero, a running build finishes its part on the overdraft. Nothing more is reserved (the database
  // never lets a hold exceed the balance); the charge is posted below zero, as above.
  return job.holdMicro + extend > 0 || balance.availableMicro + overdraftMicro() > 0;
}

/**
 * What a paid job could spend on its next call: its hold plus the rest of the user's balance that
 * no other build has set aside. Null for a job that isn't paid (nothing to fit). 0 for a job that has
 * ended. Locks the job's row, then the balances row (the usual order). Moves no money.
 */
export async function headroomMicro(tx: Db, jobId: string, options: { overdraft?: boolean } = {}): Promise<number | null> {
  const [job] = await tx.select({ userId: turnJobs.userId, holdMicro: turnJobs.holdMicro, funding: turnJobs.funding, status: turnJobs.status }).from(turnJobs).where(eq(turnJobs.id, jobId)).for("update");
  if (!job || job.funding !== "paid") return null;
  if (job.status !== "queued" && job.status !== "running") return 0;
  const balance = await lockBalance(tx, job.userId);
  // D184: a running build may finish its part on the overdraft.
  return job.holdMicro + Math.max(0, balance.availableMicro + (options.overdraft === false ? 0 : overdraftMicro()));
}

/**
 * The fewest output tokens worth asking for when a call is shrunk to fit the credit left (D138). Below
 * this the build model can't write a file of any size, so the build pauses instead. A call that asks
 * for less than this to begin with (the plan questions) keeps its own limit.
 */
export const MIN_FITTED_OUTPUT_TOKENS = 4_000;

export interface FittedCall {
  tier: "strong" | "cheap";
  maxTokens: number;
}

/**
 * Fit a model call to the credit left (D138), instead of refusing it outright as D49 did:
 * 1. as asked, if its worst case fits;
 * 2. else on the fast model (when `cheaper` allows and the call asked for the strong one);
 * 3. else with a lower output limit, down to MIN_FITTED_OUTPUT_TOKENS.
 * Null when not even that fits: the build pauses there. The worst case is still the D49 estimate, so a
 * fitted call can never be charged more than `headroom`, and the balance still can't go below zero
 * (the provider never writes past the output limit it was given).
 */
export function fitCall(
  request: { tier: "strong" | "cheap"; messages: readonly EstimatedMessage[]; tools?: readonly unknown[]; maxTokens: number },
  headroom: number,
  modelFor: (tier: "strong" | "cheap") => string,
  options: { cheaper: boolean } = { cheaper: true },
): FittedCall | null {
  const worst = (tier: "strong" | "cheap", maxTokens: number) => worstCaseCallMicro(modelFor(tier), { ...request, maxTokens });
  if (worst(request.tier, request.maxTokens) <= headroom) return { tier: request.tier, maxTokens: request.maxTokens };
  const tier = request.tier === "strong" && options.cheaper ? "cheap" : request.tier;
  if (worst(tier, request.maxTokens) <= headroom) return { tier, maxTokens: request.maxTokens };
  const floor = Math.min(MIN_FITTED_OUTPUT_TOKENS, request.maxTokens);
  if (worst(tier, floor) > headroom) return null;
  // The estimate grows with the output limit: find the largest limit that still fits.
  let lo = floor;
  let hi = request.maxTokens;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (worst(tier, mid) <= headroom) lo = mid;
    else hi = mid - 1;
  }
  return { tier, maxTokens: lo };
}

/** One ledger key per usage row, so a replayed or resumed call is never charged twice. */
export function usageKey(callId: string): string {
  return `usage:${callId.length <= 190 ? callId : createHash("sha256").update(callId).digest("hex")}`;
}

/**
 * Record one paid call: insert its usage row and, only if that really inserted a row, charge it.
 * Run in one transaction, so a crash can't leave a saved response unbilled or a charge with no
 * response. The cost is already incurred, so it's posted even if it takes the balance below zero
 * (D46's `allowNegative` for usage): refusing would roll back the saved response with it, and a resume
 * would then pay the provider again. It comes out of the job's hold first. A job that has ended has no
 * hold, so a late charge (the project-name call, which runs beside the build) only lowers the balance.
 * A hold can't race it: both lock the job's row first.
 */
export async function recordPaidUsage(
  db: Db,
  input: { userId: string; jobId?: string | null; callId: string; chargedMicro: number; insertUsage: (tx: Db) => Promise<boolean> },
): Promise<boolean> {
  return db.transaction(async (raw) => {
    const tx = raw as unknown as Db;
    const [job] = input.jobId ? await tx.select({ holdMicro: turnJobs.holdMicro }).from(turnJobs).where(eq(turnJobs.id, input.jobId)).for("update") : [];
    if (!(await input.insertUsage(tx))) return false;
    if (input.chargedMicro <= 0) return true;
    await postLedgerEntry(tx, {
      userId: input.userId,
      kind: "usage",
      amountMicro: -input.chargedMicro,
      idempotencyKey: usageKey(input.callId),
      refType: "usage_event",
      refId: input.callId,
      allowNegative: true,
    });
    if (job && job.holdMicro > 0) {
      await tx
        .update(turnJobs)
        .set({ holdMicro: Math.max(0, job.holdMicro - input.chargedMicro) })
        .where(eq(turnJobs.id, input.jobId!));
    }
    return true;
  });
}

export interface ReservationMismatch {
  userId: string;
  reservedMicro: number;
  openHoldsMicro: number;
}

function rowsOf<T>(result: unknown): T[] {
  // postgres-js returns an array; PGlite returns { rows }.
  return (Array.isArray(result) ? result : ((result as { rows?: T[] }).rows ?? [])) as T[];
}

/**
 * Reconciliation (D49): each user's reserved credit must equal the holds of their queued and
 * running jobs, and no finished job may still hold any. Should always be empty. The worker's regular
 * check corrects the first kind and logs both, and M7's reconciliation can report on it.
 */
export async function findReservationMismatches(db: Db): Promise<ReservationMismatch[]> {
  const rows = rowsOf<{ user_id: string; reserved_micro: string; open_micro: string }>(
    await db.execute(sql`
      SELECT coalesce(b.user_id, h.user_id) AS user_id, coalesce(b.reserved_micro, 0) AS reserved_micro, coalesce(h.total, 0) AS open_micro
      FROM balances b
      FULL JOIN (SELECT user_id, sum(hold_micro) AS total FROM turn_jobs WHERE status IN ('queued', 'running') GROUP BY user_id) h ON h.user_id = b.user_id
      WHERE coalesce(b.reserved_micro, 0) <> coalesce(h.total, 0)
      UNION ALL
      SELECT user_id, 0, sum(hold_micro) FROM turn_jobs WHERE status NOT IN ('queued', 'running') AND hold_micro > 0 GROUP BY user_id`),
  );
  return rows.map((r) => ({ userId: r.user_id, reservedMicro: Number(r.reserved_micro), openHoldsMicro: Number(r.open_micro) }));
}

/**
 * Put each mismatched user's reserved total back to the sum of their open holds (D49). Nothing should
 * ever need this: it's for a hand edit or a bug, because a total that's too high would strand someone's
 * credit. Reading the holds under the balance lock is safe against a hold changing at the same moment:
 * the trigger updates the balances row first, so that change has either committed and is seen here, or
 * is waiting for this lock and will add itself on top. Returns what it changed.
 */
export async function repairReservations(db: Db): Promise<ReservationMismatch[]> {
  const repaired: ReservationMismatch[] = [];
  const users = new Set((await findReservationMismatches(db)).map((m) => m.userId));
  for (const userId of users) {
    await db.transaction(async (raw) => {
      const tx = raw as unknown as Db;
      const { reservedMicro } = await lockBalance(tx, userId);
      const [open] = await tx
        .select({ total: sql<string>`coalesce(sum(${turnJobs.holdMicro}), 0)` })
        .from(turnJobs)
        .where(and(eq(turnJobs.userId, userId), sql`${turnJobs.status} IN ('queued', 'running')`));
      const openHoldsMicro = Number(open?.total ?? 0);
      if (openHoldsMicro === reservedMicro) return;
      await tx.update(balances).set({ reservedMicro: openHoldsMicro, updatedAt: sql`now()` }).where(eq(balances.userId, userId));
      repaired.push({ userId, reservedMicro, openHoldsMicro });
    });
  }
  return repaired;
}
