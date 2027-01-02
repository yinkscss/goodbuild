import { wants } from "./jev";
import "server-only";
import { modelMode, type ModelMode } from "@/lib/model-modes";

import { and, asc, eq } from "drizzle-orm";

import { isTestFile } from "@/lib/deploy/test-file";
import { templateBriefFor } from "@/config/page-template-data";
import { designTemplateFiles } from "./design-templates";
import { templateImageFiles } from "./template-images";
import { TEMPLATE_MENU_NOTE, TEMPLATE_MINIPAY_NOTE, gameTemplateById, withGameTemplate } from "./game-templates";
import type { Db } from "@/server/db/client";
import { buildDeliveries, buildDrafts, messages, projects } from "@/server/db/schema";
import { liveValueIssues } from "./live-check";
import { checkApp, checkContracts, formatIssues, mentionsGd, mentionsNativeCelo, type CheckIssue, type CheckReport, type ContractCheckOptions } from "./checks";
import { runContractTests } from "./contract-tests";
import { createHash } from "node:crypto";

import { detectKits, kitById, kitGuideName, kitsOf, withKit, withKitHelpers } from "./kits";
import { matchesShippedSource } from "@/server/daily-build/shipped";
import { SHOP_WORDS } from "./kits/game-shop";
import { parseReview, reviewFixMessage, reviewPrompt, REVIEW_MAX_TOKENS, worthReviewing } from "./review";
import { runCheck, runCheckEnabled } from "./run-check";
import { typeCheck, typeCheckMode, type TypeCheckMode } from "./type-check";
import { dbAssetStore, type AssetStore } from "./asset-store";
import { ASSETS_MODULE, assetManifest, assetsModule, reviewImage, visionImage } from "./assets";
import { HISTORY_WINDOW, memoryBlock, updateMemory, type Memory, type MemoryMessage } from "./memory";
import { MODEL_IDS, TIER_FOR, ModelInterruptedError, ModelUnavailableError, ProviderFundsError, type ChatMessage, type Effort, type ModelClient, type ModelEvent, type ModelTier, type ToolCall, type UserPart } from "./model";
import { INTAKE_MAX_TOKENS, INTAKE_PROMPT, PLAN_ASK_TOOL_NAME, askedJustBefore, fallbackIntake, intakeTools, intakeContext, isGameRequest, latestIntake, parseIntake, parsePlanQuestions, planBrief } from "./plan-intake";
import { BUILD_TOOLS, SPEC_TOOLS, V2_BUILD_TOOLS, contextWithPicks, planTools, systemPrompt } from "./prompt";
import { CONTRACT_WORK, SPEC_LAST_ROUNDS, SPEC_MAX_ROUNDS, V2_LIMITS, usesHarnessV2 } from "./harness";
import { acceptanceSummary, formatFlowResults, type FlowResult } from "./acceptance";
import { SPEC_PATH, readSpec, specRequest, type AppSpec } from "./spec";
import { TEMPLATE_REFUSAL, goodBuildContextFile, isTemplatePath, templateFiles, templatesBrief, templatesFor, type ContractTemplate } from "./contract-templates";
import { capResult, requestView } from "./request-view";
import { readRange } from "./codebase";
import { aiCreditsConfig } from "./ai-credits";
import { fixContext, reviewFixContext, testFixContext } from "./focused";
import { aboutThisApp, contractReviewMessage, contractReviewPrompt, creditsReviewer, findingText, holdsMoney, openText, parseContractReview, reviewedHash, savedContractReview, type ContractReviewer } from "./contract-review";
import { lostTests, strengthMessage, testStrength, UNMEASURED, weakSpots } from "./test-strength";
import { addTokens, formatTokenReport } from "./token-report";
import { checkpoint, claimTurn, loadFiles, recordUsage, releaseTurn } from "./store";
import { decideFunding } from "@/server/credits/cap";
import { alertProviderFunds } from "./provider-alert";
import { pauseProvider, providerOf } from "./provider-status";
import { FAILED_PART_REFUND, SERVICE_REFUND, refundDecision } from "@/server/credits/refund-cap";
import { CREDITS_PAUSED_MESSAGE, OutOfCreditsError, ensureHold, ensureHoldKeepGoing, fitCall, headroomMicro, worstCaseCallMicro, MIN_FITTED_OUTPUT_TOKENS } from "@/server/credits/holds";
import { fillMiniApp, type MiniAppInfo } from "./kits/mini-app";
import { formatCredits } from "@/lib/credits-math";
import { postLedgerEntry } from "@/server/credits/ledger";
import { deploymentsBlock, loadDeployedAddresses } from "@/server/deploy/addresses";
import { isUpgradeableProject, liveStorage, upgradeChecksFor } from "@/server/deploy/upgradeable";
import { upgradeableRules } from "./upgradeable-rules";
import { PLATFORM_DIR, contractModule, contractsIndex, isStarterApp, starterFiles, withStarterHelpers } from "./template";
import {
  LeaseLostError,
  ResumeFailedError,
  TURN_SETUP_VERSION,
  TurnStoppedError,
  directJob,
  type LoggedUsage,
  type SavedMessage,
  type TurnJobContext,
  type TurnSetup,
} from "./turn-progress";
import { deliveryContext, milestoneAllows, scopeRefusal } from "./delivery";
import { milestoneName } from "@/lib/plain-words";
import { SponsorshipExhaustedError, sponsorshipCanCall } from "@/server/credits/build-sponsorship";
import type { DeliveryPlan } from "@/server/db/schema";
import { Workspace, type FileChange } from "./workspace";
import { requestGithubSync } from "@/server/github/sync";

import { applyPalette, ensureReadable, paletteById } from "@/lib/palettes";
import { withLogoIcon } from "./logo-icon";
import type { PlanIntake, Step, TurnEvent, TurnMode, TurnRecord } from "@/lib/turn-types";

export type { Step, TurnEvent, TurnMode, TurnRecord };

export interface TurnDeps {
  db: Db;
  model: ModelClient;
  checkContracts?: typeof checkContracts;
  checkApp?: typeof checkApp;
  /** Opens the built app in a headless browser (D67). Default: the real one where the server turns it on, otherwise none. */
  runCheck?: typeof runCheck;
  /** TypeScript over the app (D68). Default: the real one on servers with the run check, otherwise none. */
  typeCheck?: typeof typeCheck;
  /** "fix" (the default, D162) gives type errors one fix attempt, then notes them; "warn" only notes them; "enforce" blocks on them. */
  typeCheckMode?: TypeCheckMode;
  /** The builder looks at screenshots of the finished page and fixes what it sees (D87). Default: on (D162). Needs the run check. */
  review?: boolean;
  /** Measure the contract tests and add what they miss (D280). On unless CONTRACT_TEST_STRENGTH=off. */
  testStrength?: boolean;
  /** Reads contracts that hold money for ways to lose it (D284). Default: the G$ credits' reviewer, where it is set up. */
  contractReviewer?: ContractReviewer | null;
  /** Uploaded assets (default: the DB store). */
  assets?: AssetStore;
  /** The background job running this turn (P18). Without one the turn runs directly (tests). */
  job?: TurnJobContext;
  now?: () => Date;
}

/** Kits harness v2 leaves to the builder's add_kit instead of turning on by request words (D152). */
const V2_OPTIONAL_KITS = ["motion", "dashboard"];

/** Design-reference images sent with one turn (each is described in text for later turns). */
const MAX_IMAGES_PER_TURN = 2;

export interface TurnInput {
  projectId: string;
  userId: string;
  mode: TurnMode;
  /** The user message to answer (queued by POST /turns or the landing page). */
  userMessageId?: string;
  /** Or a new prompt (direct runs: tests, scripts). */
  prompt?: string;
  /** Direct runs: ask the plan-first questions. Queued turns carry this on their message (D32). */
  intake?: boolean;
}

/** Fix attempts per build. Later attempts only run while errors keep dropping (see fixProgress) and the fix spend stays under FIX_BUDGET_MICRO. */
export const MAX_FIX_ATTEMPTS = 5;
/** The most the auto-fix loop may charge on one build (micro-USD, what the person pays), so a hard failure can't run up the bill. */
export const FIX_BUDGET_MICRO = 300_000;
/** Stop after this many attempts in a row that didn't bring the error count below its best so far. */
const MAX_STALLED_ATTEMPTS = 2;
/**
 * Model calls in one build, and tool rounds in one pass (D82). A game with a contract, its tests and a kit's
 * files (live check, entry-fee game) used the old 30 and 16 before it could finish fixing a compile error, and
 * money contracts now need exploit tests too. What bounds the cost is not these counts: a paid build checks its
 * hold before every call (D49), and a free or exempt build stops at FREE_BUILD_CEILING_MICRO.
 */
const MAX_CALLS = 50;
const MAX_TOOL_ROUNDS_PER_PHASE = 20;
/**
 * The most one build on free AI (or an exempt wallet) may charge before it stops (D82). Free allowance is only
 * checked when a build starts, so without this a long build could run well past it. About three times the
 * dearest build seen (RESERVED_PER_BUILD_MICRO) and the same as a paid build's hold. When it is reached the
 * build stops working, writes its reply and saves what it made (no more fix attempts). A hard stop at twice the
 * ceiling catches any call that slips past. Change it with FREE_BUILD_CEILING_MICRO in the environment.
 */
export const FREE_BUILD_CEILING_MICRO = 1_000_000;

export function freeBuildCeilingMicro(env: Record<string, string | undefined> = process.env): number {
  const value = Number(env.FREE_BUILD_CEILING_MICRO);
  return Number.isSafeInteger(value) && value > 0 ? value : FREE_BUILD_CEILING_MICRO;
}
/** How often the builder may ask for the checks in one turn (the run_checks tool, D68). Each costs seconds of server time. */
export const MAX_TOOL_CHECKS = 3;
const MAX_TOKENS = 16_000;
/** The MiniPay kit's app details (D138: filled from the plan). */
const MINI_APP_FILE = "src/minipay/app.ts";

export class TurnBusyError extends Error {
  constructor() {
    super("A build is already running for this project.");
  }
}

/**
 * One agent turn (AI_AGENT.md §2): plan, tool edits, checks with up to 3 auto-fix
 * attempts, durable recovery drafts and a validated checkpoint. Streams events as it goes and persists the chat, files, version
 * and usage. Never throws after the turn starts (except when its job lease is lost): failures
 * end as an error record the user can retry.
 *
 * Resumable (P18): setup is saved once, every model response is committed with its usage, and
 * a resumed run replays those responses (emitting nothing) before going live again with a
 * `snapshot` event. Stop is checked between rounds, before compiling and before tests.
 */
export async function runTurn(deps: TurnDeps, input: TurnInput, emit: (e: TurnEvent) => void): Promise<TurnRecord> {
  const { db } = deps;
  const job = deps.job ?? directJob(db);
  const model = checkedAgainstHold(deps.model, job);
  const compileWith = deps.checkContracts ?? checkContracts;
  // The saved turn setup only says "upgradeable" (it has to stay JSON); the checks are wired here.
  const compile: typeof checkContracts = (files, options = {}) => compileWith(files, options.upgradeable ? { ...options, upgradeChecks: upgradeChecksFor(db, input.projectId) } : options);
  const lintWith = deps.checkApp ?? checkApp;
  let assetNames: string[] = [];
  // Harness v2 (D152): the vetted packages are addable, so the import check's hints say so.
  let packagesV2 = false;
  const lint = (files: Record<string, string>) => lintWith(files, { assets: assetNames, ...(packagesV2 ? { v2: true } : {}) });
  const openWith = deps.runCheck ?? (runCheckEnabled() ? runCheck : undefined);
  let chainId: number | undefined;
  /** v2 (D152): the run check also runs the spec's acceptance flows; set once the setup says v2. */
  let acceptanceOn = false;
  /** The flows' results from the latest run check, for run_checks to show when they fail. */
  let lastAcceptance: FlowResult[] | undefined;
  const open = openWith ? async (files: Record<string, string>) => {
    const flows = acceptanceOn ? readSpec(files)?.acceptance ?? [] : [];
    const result = await openWith(files, { assets: assetNames, chainId, ...(delivery && job.deliveryIndex !== undefined ? { delivery: { id: delivery.milestones[job.deliveryIndex].id, goal: delivery.goal, ticTacToe:delivery.ticTacToe, verifyWallet: walletDelivered(delivery) } } : {}), ...(flows.length ? { acceptance: { flows } } : {}) });
    runtimeRan = result.ran;
    lastAcceptance = result.acceptance;
    // Acceptance flows never block a build (owner, 21 Nov 2026): a flow the planner got wrong can't send the
    // builder into fixes it can't make. The builder sees the failures in run_checks and run_acceptance.
    if (result.acceptance) log(`acceptance: ${acceptanceSummary(result.acceptance)}${result.acceptance.some((r) => r.status === "fail") ? " (not blocking)" : ""}`);
    deliveryVerified = result.deliveryVerified === true;
    walletChecked = result.walletVerified === true;
    return result;
  } : undefined;
  // The review runs wherever the run check does (D162): on DeepSeek it is cheap, and there is no setting.
  const strengthOn = deps.testStrength ?? process.env.CONTRACT_TEST_STRENGTH !== "off";
  const contractReviewer = deps.contractReviewer === undefined ? creditsReviewer() : deps.contractReviewer;
  const reviewOn = (deps.review ?? true) && Boolean(openWith);
  const typesMode = deps.typeCheckMode ?? (deps.typeCheck ? "fix" : typeCheckMode());
  /** "fix" (D162): type errors block until one fix attempt has had them, then they are notes and never block. */
  let typeFixesLeft = 1;
  const types = typesMode === "off" ? undefined : { run: deps.typeCheck ?? typeCheck, get enforce() { return typesMode === "enforce" || (typesMode === "fix" && typeFixesLeft > 0); } };
  /** A report with its type errors moved to notes once their one fix attempt has run (D162). */
  const settleTypes = (r: CheckReport): CheckReport => {
    if (typesMode !== "fix" || typeFixesLeft > 0) return r;
    const typed = r.errors.filter((e) => e.source === "types");
    if (!typed.length) return r;
    const errors = r.errors.filter((e) => e.source !== "types");
    return { ...r, ok: errors.length === 0, errors, notes: [...(r.notes ?? []), ...typed] };
  };

  if (!job.lockHeld && !(await claimTurn(db, input.projectId, input.userId))) throw new TurnBusyError();
  // Every usage row of the turn takes the job's funding (D48).
  const funding = job.funding ?? (await decideFunding(db, input.userId));
  // A build on free AI or an exempt wallet stops working at this much (D82); paid builds are checked per call (D49).
  const ceilingMicro = freeBuildCeilingMicro();
  let ceilingNoted = false;
  const atFreeCeiling = () => {
    if (funding === "paid" || record.chargedMicro < ceilingMicro) return false;
    if (!ceilingNoted) log("! this build reached the most one build may spend on free AI; stopping and saving what it made");
    ceilingNoted = true;
    return true;
  };

  const saved = job.resume?.setup ?? null;
  const replayLog = saved ? (job.resume?.calls ?? []) : [];
  // While replaying logged responses nothing is emitted: the client gets one snapshot after.
  let replaying = replayLog.length > 0;
  const out = (e: TurnEvent) => {
    if (!replaying) emit(e);
  };

  const record: TurnRecord = { kind: "turn", mode: input.mode, steps: [], log: [], changes: [], chargedMicro: 0, status: "error" };
  /** Tool calls refused for milestone scope. A build turn that changed nothing because of them is refunded (D153). */
  let scopeRefused = 0;
  /** The turn's workspace, once there is one: the refund needs it on every way a turn ends, the error path included. */
  let turnWs: Workspace | undefined;
  /** Whether a scope refund was committed: a rolled-back one must not still show on the turn. */
  let refundCommitted = false;
  /**
   * D153: a paid build turn the server refused for milestone scope, which changed no files, is refunded,
   * however it ended (answered, after the checks, or with an error). Sets the record before `finish` saves
   * it; `settleRefund` drops the claim if the transaction holding the credit rolled back.
   */
  const scopeRefund = async (tx: Db, ended?: "error", errorMessage?: string) => {
    if (input.mode !== "build" || funding !== "paid" || refundCommitted || record.chargedMicro <= 0) return;
    const id = job.jobId ?? record.jobId ?? "turn";
    if (scopeRefused > 0 && turnWs && !turnWs.changed()) {
      record.refundedMicro = record.chargedMicro;
      await postLedgerEntry(tx, { userId: input.userId, kind: "adjust", amountMicro: record.chargedMicro, idempotencyKey: `scope-refund:${id}`, refType: "scope_refund", refId: job.jobId ?? undefined });
      return;
    }
    // D188: people pay only for parts that work. A build that ends with errors or fails is given back what it cost,
    // within D189's cap. Not a build paused for credits: its work carries on from the draft.
    if (record.paused || (ended !== "error" && record.status !== "needs_fix")) return;
    const decision = await refundDecision(tx, { userId: input.userId, projectId: input.projectId, chargedMicro: record.chargedMicro, errorMessage: ended === "error" ? errorMessage : undefined });
    record.refundReason = decision.kind === "streak" || decision.kind === "daily" ? decision.kind : "failed";
    if (decision.amountMicro <= 0) return;
    record.refundedMicro = decision.amountMicro;
    const ours = decision.kind === "ours";
    await postLedgerEntry(tx, { userId: input.userId, kind: "adjust", amountMicro: decision.amountMicro, idempotencyKey: `${ours ? "service-refund" : "failed-part-refund"}:${id}`, refType: ours ? SERVICE_REFUND : FAILED_PART_REFUND, refId: job.jobId ?? undefined });
  };
  const settleRefund = (committed: boolean) => {
    if (committed && record.refundedMicro) refundCommitted = true;
    else if (!refundCommitted) {
      delete record.refundedMicro;
      delete record.refundReason;
    }
  };
  let assistantId = "";
  let finalStatus = "draft";
  let text = "";
  const stopIfRequested = () => {
    if (job.signal?.aborted) throw new TurnStoppedError();
  };

  /** While a fix attempt runs, the steps it takes are shown under it. */
  let stepParent: string | undefined;
  /**
   * Which plan step the work is on (D164), so the person sees the plan as a checklist. It only moves forward:
   * a file whose name matches a later plan step moves it there, and the checks after the build move it to
   * GoodBuild's own last step, "checking it works" (index = the plan's length).
   */
  let planCursor = 0;
  /** What the builder said works now, and what doesn't yet, from suggest_next (D164). */
  let builderSaid: { works?: string[]; later?: string; completion?: "complete" | "remaining" } = {};
  const step = (input: Step) => {
    const i = record.steps.findIndex((x) => x.id === input.id);
    const parent = input.parent ?? (i >= 0 ? record.steps[i].parent : undefined) ?? (stepParent && stepParent !== input.id ? stepParent : undefined);
    const planned = input.plan ?? (i >= 0 ? record.steps[i].plan : undefined) ?? (record.plan?.steps.length && input.id !== "plan" && record.mode !== "plan" ? planCursor : undefined);
    const s = { ...input, ...(parent ? { parent } : {}), ...(planned !== undefined ? { plan: planned } : {}) };
    if (i >= 0) record.steps[i] = s;
    else record.steps.push(s);
    out({ type: "step", step: s });
  };
  const log = (line: string) => {
    record.log.push(line);
    out({ type: "log", line });
  };

  let images: UserPart[] = [];
  let workspace: Workspace | undefined;
  let delivery: DeliveryPlan | undefined;
  let budgetStopped = false;
  let draftPersisted = false;
  let runtimeRan = false;
  let deliveryVerified = false;
  /** A later build's run check connected a wallet to an earlier wallet milestone (D162). */
  let walletChecked = false;
  let savePausedDraft: (() => Promise<boolean>) | undefined;
  const persistDraft = async (diagnostics = "") => {
    if (!workspace || !job.jobId || input.mode !== "build") return;
    const files = { ...workspace.files };
    await job.commit(async (tx) => {
      await tx.insert(buildDrafts).values({ jobId: job.jobId!, projectId: input.projectId, baseVersion: job.baseVersion ?? 0, files, diagnostics })
        .onConflictDoUpdate({ target: buildDrafts.jobId, set: { files, diagnostics, updatedAt: new Date() } });
    });
    draftPersisted = true;
  };
  try {
    // ---- Setup: done once; a resumed run restores it instead (memory call and all) ----
    let setup: TurnSetup;
    if (saved) {
      // Known before validating, so an unusable save still ends on the right message with Retry.
      assistantId = saved.assistantId || job.resume?.assistantMessageId || "";
      finalStatus = saved.priorStatus || "draft";
      if (saved.v !== TURN_SETUP_VERSION || !saved.assistantId || !saved.baseFiles) throw new ResumeFailedError("the saved progress is from an older version of GoodBuild.");
      setup = saved;
      Object.assign(record, structuredClone(setup.recordAtStart));
      text = setup.text;
      record.jobId = job.jobId;
    emit({ type: "start", messageId: assistantId, mode: input.mode });
      images = await loadImages(deps.assets ?? dbAssetStore(db), input.projectId, setup.imageAssetIds);
      if (images.length !== setup.imageAssetIds.length) throw new ResumeFailedError("a design reference this build used was deleted.");
    } else {
      setup = await runSetup();
    }
    assetNames = setup.assetNames;
    chainId = setup.chainId;
    packagesV2 = setup.harness === "v2" && input.mode === "build";
    const ws = new Workspace(setup.baseFiles, { v2: packagesV2, typedSpec: Boolean(setup.decision) });
    turnWs = ws;
    workspace = ws;
    if (job.deliveryIndex !== undefined) delivery = (await db.select().from(buildDeliveries).where(eq(buildDeliveries.projectId, input.projectId)))[0]?.plan;
    const firstBuild = setup.firstBuild;
    const contractOptions = setup.contractOptions;
    if (saved) log(`↻ resumed after an interruption (attempt ${job.resume?.attempt ?? 2}), replaying ${replayLog.length} saved ${replayLog.length === 1 ? "response" : "responses"}`);

    const intake = setup.intake === true;
    // Harness v2 (D152): spec, contracts and front end by different models, the builder checks its own work.
    const v2 = setup.harness === "v2" && input.mode === "build" && !intake;
    const limits = v2 ? V2_LIMITS : { maxCalls: MAX_CALLS, maxRounds: MAX_TOOL_ROUNDS_PER_PHASE, checkBudgetMs: 0 };
    acceptanceOn = v2;
    let convo: ChatMessage[] = [{ role: "system", content: intake ? INTAKE_PROMPT : systemPrompt(input.mode, setup.canAsk === true, v2) }, ...rehydrate(setup.prefix, images)];
    // The tools of the phase that is running (v2's spec call has its own).
    let tools = intake ? intakeTools(setup.request, setup.decision) : input.mode === "plan" ? planTools(setup.canAsk === true) : v2 ? V2_BUILD_TOOLS : BUILD_TOOLS;
    /** v2: where the running phase began. Older file bodies and long results are trimmed from what is sent (requestView). */
    let trimBefore = 0;
    let specWritten = false;

    let calls = 0;
    let callIdx = 0;
    const replies: string[] = [];
    // Set by each model call: the response stopped at the output-token limit, so any tool
    // call it was writing (usually a big create_file) was lost.
    let cutOff = false;
    let cutAtLimit = false;
    /** v2: a check's long output keeps its start and end as it is recorded (D162). */
    const capped = (text: string) => (v2 ? capResult(text) : text);
    /** v2: calls of the front-end phase so far. Design-reference pictures go to the spec step and the first of them (D162). */
    let frontEndCalls = 0;
    const picturesWanted = () => stage === "spec" || (stage === "build" && frontEndCalls === 0);
    /** The step the next model calls serve, for the token report (D162). */
    let stage = intake ? "plan questions" : input.mode === "plan" ? "plan" : "build";
    /** How hard DeepSeek thinks in the running phase (D165): the first plan high, later plans and contracts low. */
    let effort: Effort | undefined;

    /** Replay is over: tell the client the turn's state so far, then stream live again. */
    const goLive = () => {
      if (!replaying) return;
      replaying = false;
      emit({ type: "snapshot", text, record: structuredClone(record) });
    };

    // quiet: a fix pass. Its text goes to the model's history but not to the user, so the
    // first pass's reply (and its follow-up questions) stays the last thing they read; the
    // auto-fix steps already show what happened.
    // side: a question of its own (the review's screenshots), not part of the build's conversation. It is
    // saved and replayed like any other call, so a resumed build doesn't ask or pay for it twice.
    let sideReply = "";
    /**
     * D138: on a paid build, fit the call to what the person has left instead of refusing it: the fast
     * model if the strong one's worst case doesn't fit, then a lower output limit. Pauses (OutOfCreditsError)
     * only when not even that fits. The hold check in checkedAgainstHold still runs on the fitted call.
     */
    const fitToCredit = async <R extends { tier: ModelTier; messages: ChatMessage[]; tools?: unknown[]; maxTokens: number; strictClaude?: boolean }>(asked: R): Promise<R> => {
      const jobId = job.jobId;
      if (funding !== "paid" || !jobId) return asked;
      const room = await job.commit((tx) => headroomMicro(tx, jobId, { overdraft: !asked.strictClaude }));
      if (room === null) return asked;
      // Keep going while any credit is left: if not even the smallest call fits its worst case, run it small
      // on the fast model anyway (the real charge is far below the worst case). Pause only at zero.
      const fit = fitCall(asked, room, (t) => MODEL_IDS[t], { cheaper: !asked.strictClaude }) ?? (!asked.strictClaude && room > 0 ? { tier: "cheap" as const, maxTokens: Math.min(MIN_FITTED_OUTPUT_TOKENS, asked.maxTokens) } : null);
      if (!fit) {
        log(`! credits are used up: ${formatCredits(room)} left`);
        throw new OutOfCreditsError();
      }
      if (fit.tier !== asked.tier) log(`! credits are low (${formatCredits(room)} left): this step uses the fast model instead`);
      if (fit.maxTokens < asked.maxTokens) log(`! credits are low (${formatCredits(room)} left): this step's reply is limited to ${fit.maxTokens.toLocaleString("en-US")} tokens`);
      return fit.tier === asked.tier && fit.maxTokens === asked.maxTokens ? asked : { ...asked, tier: fit.tier, maxTokens: fit.maxTokens };
    };
    const callModel = async (tier: ModelTier, quiet = false, wrapUp = false, side?: { messages: ChatMessage[]; maxTokens: number }) => {
      if (side) quiet = true;
      stopIfRequested();
      if (++calls > limits.maxCalls) throw new Error("This build used too many steps. Try a smaller change.");
      const idx = callIdx++;
      const logged = replayLog[idx];
      if (logged && (logged.tier !== tier || logged.convoLen !== convo.length)) {
        throw new ResumeFailedError("the saved progress no longer matches this build's steps.");
      }
      if (!logged) goLive();
      if (!logged && funding !== "paid" && record.chargedMicro >= 2 * ceilingMicro) {
        throw new Error("This build reached the most one build can spend on free AI. Try a smaller change, or ask for it in two steps.");
      }
      let replyText = "";
      const toolCalls: ToolCall[] = [];
      const textBefore = text;
      cutOff = false;
      cutAtLimit = false;
      const onText = (d: string) => {
        if (quiet) {
          replyText += d;
          return;
        }
        // Separate replies from different calls with a blank line.
        const delta = !replyText && text && !text.endsWith("\n") ? `\n\n${d.replace(/^\s+/, "")}` : d;
        replyText += d;
        text += delta;
        out({ type: "text", delta });
      };
      const onDone = (finishReason: string | null) => {
        // "length": stopped at the output limit. "tool-calls" with no call that reached us:
        // the call was malformed or dropped on the way. Either way the work isn't done.
        cutAtLimit = finishReason === "length";
        cutOff = cutAtLimit || (/^tool[-_]calls$/.test(finishReason ?? "") && toolCalls.length === 0);
      };
      const addUsage = (u: LoggedUsage) => {
        if (funding === "platform") record.sponsoredMicro = (record.sponsoredMicro ?? 0) + u.chargedMicro;
        else record.chargedMicro += u.chargedMicro;
        addTokens((record.tokens ??= []), stage, u);
        out({ type: "usage", chargedMicro: funding === "platform" ? 0 : u.chargedMicro, totalChargedMicro: record.chargedMicro, model: u.model, inputTokens: u.inputTokens, outputTokens: u.outputTokens, cachedInputTokens: u.cachedInputTokens });
      };

      if (logged) {
        for (const d of logged.deltas) onText(d);
        toolCalls.push(...logged.toolCalls);
        onDone(logged.finishReason);
        for (const u of logged.usage) addUsage(u);
      } else {
        const deltas: string[] = [];
        const convoLen = convo.length;
        let finishReason: string | null = null;
        let usage: Array<Extract<ModelEvent, { type: "usage" }>> = [];
        // One retry when the provider fails mid-response (e.g. the SDK couldn't parse a chunk):
        // nothing from the failed attempt has been executed, so drop its partial text and calls.
        // A side call (the review reads pictures) only runs on the model it asked for; build, fix and
        // wrap-up calls are fitted to the credit left (D138). The saved call keeps the tier it was asked
        // for, so a resumed build replays it however it was fitted.
        const choiceMessages = side ? side.messages : v2 ? requestView(convo, trimBefore, { dropImages: !picturesWanted() }) : convo;
        const hasImages = choiceMessages.some((m) => m.role === "user" && Array.isArray(m.content) && m.content.some((p) => p.type === "image"));
        const strictClaude = !side && !hasImages && !intake && input.mode === "build" && setup.modelMode === "advanced";
        if (strictClaude && funding !== "paid") throw new Error("Advanced requires a credit-funded build.");
        const selectedTier = !side && !hasImages && setup.modelMode === "fast" ? "cheap" : strictClaude ? "strong" : tier;
        const asked = side
          ? { tier, messages: side.messages, maxTokens: side.maxTokens }
          : { tier: selectedTier, messages: choiceMessages, tools, maxTokens: intake ? INTAKE_MAX_TOKENS : MAX_TOKENS, ...(strictClaude ? { strictClaude: true } : {}), ...(intake || (selectedTier === "cheap" && !setup.think) ? { noThinking: true } : {}), ...(v2 && selectedTier === "strong" ? { cacheTail: true } : {}), ...(effort && selectedTier === "cheap" && !intake && setup.think ? { effort } : {}) };
        const ask = side ? asked : await fitToCredit(asked);
        for (let attempt = 0; ; attempt++) {
          try {
            for await (const ev of model.stream({ ...ask, signal: job.signal })) {
              if (ev.type === "text") {
                deltas.push(ev.delta);
                onText(ev.delta);
              } else if (ev.type === "tool_call") {
                toolCalls.push(ev.call);
              } else if (ev.type === "done") {
                finishReason = ev.finishReason;
                onDone(ev.finishReason);
              } else if (ev.type === "usage") {
                usage.push(ev);
              }
            }
            break;
          } catch (error) {
            stopIfRequested();
            // An empty provider account fails every attempt the same way: no point retrying.
            if (strictClaude || attempt >= 1 || !(error instanceof ModelUnavailableError) || error instanceof ModelInterruptedError || error instanceof ProviderFundsError) throw error;
            log("! the AI provider failed mid-response; retrying once");
            replyText = "";
            deltas.length = 0;
            toolCalls.length = 0;
            usage = [];
            cutOff = false;
            cutAtLimit = false;
            if (!quiet && text !== textBefore) {
              text = textBefore;
              out({ type: "text_set", text });
            }
          }
        }
        // The response and its usage are committed together: after this, a crash replays the
        // response instead of asking (and paying) the model again. A crash before it re-asks,
        // and that unfinished call is not billed (P18; M6 should account for it).
        const priced = await job.commit(async (tx) => {
          const rows: LoggedUsage[] = [];
          for (const [n, ev] of usage.entries()) {
            const callId = ev.callId || `${assistantId}:${idx}:${n}`;
            const cost = await recordUsage(tx, {
              userId: input.userId,
              projectId: input.projectId,
              messageId: assistantId,
              callId,
              model: ev.model,
              inputTokens: ev.inputTokens,
              outputTokens: ev.outputTokens,
              cachedInputTokens: ev.cachedInputTokens,
              cacheWriteTokens: ev.cacheWriteTokens,
              funding,
              jobId: job.jobId,
            });
            rows.push({ model: ev.model, inputTokens: ev.inputTokens, outputTokens: ev.outputTokens, cachedInputTokens: ev.cachedInputTokens, callId, chargedMicro: cost.chargedMicro });
          }
          await job.saveCall(tx, idx, { tier, convoLen, deltas, toolCalls: [...toolCalls], finishReason, usage: rows });
          return rows;
        });
        for (const u of priced) addUsage(u);
      }
      if (side) {
        // Its answer goes to whoever asked, never into the build's conversation.
        sideReply = replyText;
        return toolCalls;
      }
      // A reply that repeats one already shown in this turn (models often restate the
      // summary after a fix) is dropped from what the user sees, live and saved.
      if (quiet) {
        // Nothing was shown.
      } else if (!wrapUp && input.mode === "build" && toolCalls.length && !onlySuggestions(toolCalls) && replyText.trim()) {
        // Narration before tool calls ("I'll start by planning this out.") isn't the reply;
        // the steps already show the work. Keep it in the model's history only.
        text = textBefore;
        out({ type: "text_set", text });
      } else if (replyText.trim() && isRepeat(replyText, replies)) {
        text = textBefore;
        out({ type: "text_set", text });
      } else if (replyText.trim()) {
        replies.push(replyText);
      }
      convo.push({
        role: "assistant",
        content: replyText || null,
        ...(toolCalls.length
          ? { tool_calls: toolCalls.map((c) => ({ id: c.id, type: "function" as const, function: { name: c.name, arguments: c.arguments } })) }
          : {}),
      });
      return toolCalls;
    };

    /**
     * The contract reviewer's answer (D284), saved in the same list as the build's own calls, so a resumed build replays it.
     * No usage row: GoodBuild's credits pay for it. An empty answer is saved when nobody answered.
     */
    const askReviewer = async (prompt: string): Promise<string> => {
      stopIfRequested();
      calls++;
      const idx = callIdx++;
      const logged = replayLog[idx];
      if (logged) {
        if (logged.tier !== "strong" || logged.convoLen !== convo.length) throw new ResumeFailedError("the saved progress no longer matches this build's steps.");
        return logged.deltas.join("");
      }
      goLive();
      const answer = (await contractReviewer?.(prompt, job.signal)) ?? "";
      stopIfRequested();
      await job.commit((tx) => job.saveCall(tx, idx, { tier: "strong", convoLen: convo.length, deltas: answer ? [answer] : [], toolCalls: [], finishReason: null, usage: [] }));
      return answer;
    };

    /** Record next-step chips from suggest_next. Fix passes (quiet) don't change them. */
    const takeSuggestions = (items: string[] | undefined, quiet: boolean, said?: { works?: string[]; later?: string; completion?: "complete" | "remaining" }) => {
      if (!items?.length || quiet) return;
      // The latest accepted reply speaks for the build, even when it leaves the list out (D164).
      builderSaid = { completion:said?.completion, works: said?.works, later: said?.later };
      record.suggestions = items;
      out({ type: "suggestions", items });
    };

    /** Let the model work until it stops calling tools. False when it ran out of rounds. */
    const failures = new Map<string, number>();
    let idleRounds = 0;
    let lastRoundKey = "";
    const phase = async (tier: ModelTier, quiet = false, opts: PhaseOptions = {}) => {
      // v2: everything before this phase is sent trimmed, and stays byte-stable while the phase runs.
      if (v2) trimBefore = convo.length;
      /** Where each round of this pass began, for the rolling trim below. */
      const roundStarts: number[] = [];
      for (let round = 0; round < (opts.maxRounds ?? limits.maxRounds); round++) {
        stopIfRequested();
        roundStarts.push(convo.length);
        // v2 (D162): a long pass trims its own older rounds too. Every TRIM_EVERY rounds, file text written more
        // than KEEP_ROUNDS rounds ago becomes a note (the files hold it) and long results keep their ends. The
        // trim point only moves in steps, so the prefix stays the same between steps and the cache keeps hitting.
        if (v2 && round > 0 && round % TRIM_EVERY === 0) trimBefore = Math.max(trimBefore, roundStarts[round - KEEP_ROUNDS]);
        // Out of free spend: end the pass the way running out of rounds does, so the reply and the save still happen.
        if (atFreeCeiling() || calls >= limits.maxCalls - 2) {
          budgetStopped = true;
          log("· saving progress with calls reserved for validation and final reporting");
          return false;
        }
        const beforeRound = filesKey(ws.files);
        const toolCalls = await callModel(tier, quiet);
        if (stage === "build") frontEndCalls++;
        if (cutOff) {
          // Not finished: the model was mid-write. Run whatever calls did complete, then
          // ask it to continue in smaller pieces (below), instead of ending the pass.
          log(cutAtLimit ? "! a response hit the output limit; asking for smaller files" : "! a response ended without a usable tool call; asking for smaller files");
        }
        if (!toolCalls.length && !cutOff) return true;
        // The final reply arrives with suggest_next: that ends the pass, no extra round.
        const final = onlySuggestions(toolCalls);
        let ended = false;
        for (const call of toolCalls) {
          // The model-call number keeps step ids unique even if a provider repeats a tool call
          // id across calls (replayed and live calls after a resume, say).
          const stepId = `tool:${calls}:${call.id}`;
          // Only the tools this step offers run, checked before any of them is handled. In v2 that is the step's
          // own list (write_spec belongs to the spec step alone); v1 never offers write_spec.
          if (v2 ? !tools.some((t) => t.function.name === call.name) : call.name === "write_spec") {
            convo.push({ role: "tool", tool_call_id: call.id, content: `Error: ${call.name} isn't available in this step.` });
            continue;
          }
          // Plan mode can't edit; a refused edit attempt isn't worth showing as a failed step.
          const label = input.mode === "plan" ? null : toolLabel(call);
          // An edit is shown once it has changed a file (D162): a failed edit the builder retries, a refused one
          // and one that changed nothing are part of the work, not steps the person needs to read.
          const shownWhenChanged = EDIT_TOOLS.includes(call.name);
          if (label && !shownWhenChanged) step({ id: stepId, label, status: "running" });
          if (call.name === "run_checks") {
            convo.push({ role: "tool", tool_call_id: call.id, content: capped(await checkForTheBuilder()) });
            continue;
          }
          // v2's own checks (D152): the builder runs the tests and opens the app itself.
          if (v2 && call.name === "run_tests") {
            convo.push({ role: "tool", tool_call_id: call.id, content: capped(await testsForTheBuilder(stringArg(call, "filter"))) });
            continue;
          }
          if (v2 && call.name === "open_app") {
            convo.push({ role: "tool", tool_call_id: call.id, content: capped(await openForTheBuilder(stringArg(call, "route"))) });
            continue;
          }
          if (v2 && call.name === "run_acceptance") {
            convo.push({ role: "tool", tool_call_id: call.id, content: capped(await acceptanceForTheBuilder(stringArg(call, "flow"))) });
            continue;
          }
          // Plan mode's own questions (D103): shown as cards, and the turn ends so the answers can start the plan.
          if (call.name === PLAN_ASK_TOOL_NAME) {
            const asked = input.mode === "plan" && setup.canAsk && !record.intake ? parsePlanQuestions(call.arguments) : null;
            if (!asked) {
              convo.push({ role: "tool", tool_call_id: call.id, content: "Error: no questions were shown. Call set_plan with your best plan instead." });
              continue;
            }
            record.intake = asked;
            if (!text.trim()) {
              text = "A couple of quick questions first, so the plan fits.";
              out({ type: "text_set", text });
            }
            out({ type: "questions", intake: asked });
            convo.push({ role: "tool", tool_call_id: call.id, content: "The questions are on the user's screen. Stop here." });
            continue;
          }
          let args: Record<string, unknown> = {};
          try { const parsed = JSON.parse(call.arguments); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) args = parsed; } catch { /* Workspace reports malformed arguments. */ }
          const allowed = !delivery || job.deliveryIndex === undefined || milestoneAllows(delivery, job.deliveryIndex, call.name, args);
          // v2: a phase may only write its own files (contracts in the contracts phase, the front end after it).
          // add_kit writes the kit's starter files, so they pass the same gate.
          const kitPaths = call.name === "add_kit" ? Object.keys(kitById(String(args.name ?? "").trim())?.files ?? {}) : [];
          const gated = opts.gate && (EDIT_TOOLS.includes(call.name) || call.name === "add_kit") ? [args.path, args.from, args.to, ...kitPaths].map((p) => (typeof p === "string" ? opts.gate!(p) : null)).find(Boolean) : null;
          if (!gated && !allowed) scopeRefused++;
          const outcome = gated ? { ok: false, result: `Error: ${gated}` } : allowed ? ws.execute(call.name, call.arguments, input.mode) : { ok: false, result: scopeRefusal(delivery!, job.deliveryIndex!, args) };
          const path = String(args.path ?? call.name);
          if (!outcome.ok && ["edit_file", "create_file"].includes(call.name)) {
            const count = (failures.get(path) ?? 0) + 1;
            failures.set(path, count);
            if (count >= 2 && ws.files[path] !== undefined) {
              outcome.result += repeatedEditNote(ws.files[path], v2);
              log(`· repeated edit failure in ${path}; supplied current contents and requested a different strategy`);
            }
          } else if (outcome.change) failures.delete(path);
          if (call.name === "write_spec" && outcome.ok) specWritten = true;
          if (opts.endOn === call.name && outcome.ok) ended = true;
          if (outcome.guides?.length) log(`guides: ${outcome.guides.join(", ")}`);
          if (outcome.access) log(`· ${outcome.access}`);
          takeSuggestions(outcome.suggestions, quiet, outcome);
          // v2: the spec's plan card stays; the builder's own set_plan only loads its guides.
          if (outcome.plan && !(specWritten && call.name === "set_plan")) {
            record.plan = outcome.plan;
            out({ type: "plan", ...outcome.plan });
            step({ id: "plan", label: "Plan", detail: outcome.plan.summary || `${outcome.plan.steps.length} steps`, status: "done" });
          }
          if (outcome.change) {
            if (record.plan && planCursor < record.plan.steps.length) {
              const matched = writtenPlanStep(record.plan.steps, outcome.change.path, args.step);
              planCursor = Math.max(planCursor, matched ?? planCursor);
            }
            record.changes.push(outcome.change);
            out({ type: "file", change: outcome.change });
            log(`→ ${outcome.change.op === "delete" ? "deleted" : "wrote"} ${outcome.change.path}`);
          }
          if (!outcome.ok) log(`· ${call.name}${args.path ? ` ${String(args.path)}` : ""} didn't apply: ${outcome.result.replace(/^Error:\s*/, "").split("\n")[0].slice(0, 200)}`);
          if (label && (!shownWhenChanged || outcome.change)) {
            step({
              id: stepId,
              label,
              status: outcome.ok ? "done" : "error",
              detail: outcome.ok ? changeDetail(outcome.change) : plainToolFailure(outcome.result),
            });
          }
          convo.push({ role: "tool", tool_call_id: call.id, content: call.name === "search_code" ? capped(outcome.result) : outcome.result });
        }
        await persistDraft();
        const roundKey = JSON.stringify(toolCalls.map((c) => [c.name, c.arguments]));
        const editsOnly = toolCalls.length > 0 && toolCalls.every((c) => ["edit_file", "create_file"].includes(c.name));
        if (filesKey(ws.files) === beforeRound && !final && input.mode === "build" && (editsOnly || roundKey === lastRoundKey)) idleRounds++;
        else idleRounds = 0;
        lastRoundKey = roundKey;
        if (idleRounds >= 4 || [...failures.values()].some((n) => n >= 4)) {
          log("· no progress after repeated tool attempts; saving the draft instead of repeating them");
          budgetStopped = true;
          return false;
        }
        if (ended) return true;
        if (cutOff) {
          convo.push({
            role: "user",
            content:
              "Your last response hit the output limit and was cut off, so the file you were writing was lost. Continue the work in smaller pieces: one file per create_file call, under about 250 lines each (split big contracts and pages into several files or components), and keep going until everything is written.",
          });
          continue;
        }
        if (final || record.intake) return true;
      }
      log("! stopped: too many tool rounds in one pass");
      return false;
    };

    /**
     * v2 (D162): run one job in a conversation of its own (a fix attempt, the fix after the visual check), then go
     * back to the build's conversation. Built only from the files and the checks, so a resumed build builds the
     * same messages and its saved calls still line up.
     */
    const focused = async <T>(context: string | ChatMessage[], run: () => Promise<T>): Promise<T> => {
      // A turn saved before D162 resumes in the conversation it began with, so its saved calls still line up.
      if (!setup.focused) {
        if (typeof context === "string") convo.push({ role: "user", content: context });
        else convo.push(context[context.length - 1]);
        return run();
      }
      const main = convo;
      const mainTrim = trimBefore;
      convo = [convo[0], ...(typeof context === "string" ? [{ role: "user" as const, content: context }] : context)];
      try {
        return await run();
      } finally {
        convo = main;
        trimBefore = mainTrim;
      }
    };

    // The person's colours stay, whatever the model wrote to the page (D32). The MiniPay kit's MINI_APP
    // placeholders are filled from the plan here too (D138), before any check can ask a model to do it.
    const keepTheme = () => {
      const info = ws.files[MINI_APP_FILE];
      if (info !== undefined && setup.appInfo) {
        const filled = fillMiniApp(info, setup.appInfo);
        if (filled !== info) {
          ws.files[MINI_APP_FILE] = filled;
          log(`· filled in MINI_APP from the plan ("${setup.appInfo.name}")`);
        }
      }
      const html = ws.files["public/index.html"];
      if (html === undefined) return;
      const palette = paletteById(setup.paletteId);
      if (palette) ws.files["public/index.html"] = applyPalette(html, palette);
      else if (setup.customColours) ws.files["public/index.html"] = ensureReadable(html);
    };

    /**
     * The run_checks tool (D68): the same checks GoodBuild runs at the end, on the files as they are
     * now, so the builder can fix its own mistakes while it still has the work in mind (and on the
     * build model, not the dearer fix model). The result is kept: if nothing changes afterwards, the
     * end of the turn uses it instead of checking the same files twice.
     */
    let toolChecks = 0;
    /** v2: milliseconds the builder's own checks have taken this turn (their budget replaces the count of 3). */
    let checkMs = 0;
    let checked: { key: string; report: CheckReport } | undefined;
    /** The last checks run this turn, for a draft's contract modules (D138). */
    let latestReport: CheckReport | undefined;
    const checkForTheBuilder = async (): Promise<string> => {
      if (input.mode === "plan") return "Error: plan mode can't run the checks.";
      if (v2 && checkMs >= limits.checkBudgetMs) return CHECK_BUDGET_USED;
      if (!v2 && toolChecks >= MAX_TOOL_CHECKS) return `You have already run the checks ${MAX_TOOL_CHECKS} times this turn. Finish the work and reply; GoodBuild checks everything again when you're done.`;
      toolChecks++;
      keepTheme();
      log(v2 ? `· run_checks (${toolChecks})` : `· run_checks (${toolChecks} of ${MAX_TOOL_CHECKS})`);
      const started = Date.now();
      lastAcceptance = undefined;
      const report = await runChecks(ws.files, compile, lint, step, log, `check${toolChecks}`, contractOptions, runContractTests, stopIfRequested, open, types);
      checkMs += Date.now() - started;
      checked = { key: filesKey(ws.files), report };
      latestReport = report;
      const found = [...report.errors, ...(report.notes ?? [])];
      // Failing flows don't block (D152), but the builder sees them and can fix them.
      const flowsFailing = ((lastAcceptance as FlowResult[] | undefined) ?? []).filter((r) => r.status === "fail");
      if (flowsFailing.length) return `${found.length ? `The checks found problems:\n${formatIssues(found)}\n\n` : ""}These acceptance flows from the spec fail (they show what doesn't work yet; fix the app, then run_acceptance):\n${formatFlowResults(flowsFailing)}`;
      if (!found.length) return "All checks pass. Don't run them again unless you edit more files.";
      // D163: inside a fix, or once type errors have had their one attempt, notes are information, not work. In the
      // first live run a fix step chased a type note it couldn't fix for over eight minutes.
      if (report.ok && (stage === "fix" || stage === "visual fix" || (typesMode === "fix" && typeFixesLeft === 0))) {
        return `Nothing blocks the build: the checks that matter pass. These are notes for information only. Don't spend more steps on them; finish and reply:\n${formatIssues(found)}`;
      }
      return `${report.ok ? "Nothing blocks the build, but these are worth fixing" : "The checks found problems"}. Fix them with edit_file (read a file before editing it), then run_checks again if you changed more than a line or two:\n${formatIssues(found)}`;
    };
    /** The checks on the files as they are, or the builder's own last check if nothing changed since. */
    const checkNow = async (attempt: number | string): Promise<CheckReport> => {
      if (checked && checked.key === filesKey(ws.files)) {
        log("· checks: nothing changed since the builder's last check, using that result");
        return settleTypes(checked.report);
      }
      latestReport = settleTypes(await runChecks(ws.files, compile, lint, step, log, attempt, contractOptions, runContractTests, stopIfRequested, open, types));
      return latestReport;
    };

    /** Platform-owned contract modules: ABIs the front end imports (addresses come in M5). */
    const writeContractModules = async (r: CheckReport) => {
      if (!r.contracts.length) return;
      const names = r.contracts.map((c) => c.name);
      // Deployed addresses live in the deployments table (P3), so a rebuild never wipes them (M5).
      const deployed = await loadDeployedAddresses(db, input.projectId, Object.fromEntries(r.contracts.map((c) => [c.name, c.abi])));
      for (const c of r.contracts) ws.files[`${PLATFORM_DIR}${c.name}.ts`] = contractModule(c.name, c.abi, deployed[c.name] ?? {});
      ws.files[`${PLATFORM_DIR}index.ts`] = contractsIndex(names);
      record.contracts = r.contracts.map(({ name, file, bytecodeBytes }) => ({ name, file, bytecodeBytes }));
    };

    /** v2's run_tests (D152): compile, then the contract tests in the local EVM, with each result and its revert reason. */
    const testsForTheBuilder = async (filter: string): Promise<string> => {
      if (checkMs >= limits.checkBudgetMs) return CHECK_BUDGET_USED;
      if (!hasContractsIn(ws.files)) return "There are no contracts in this project yet.";
      const started = Date.now();
      try {
        stopIfRequested();
        const compiled = await compile(ws.files, contractOptions);
        if (!compiled.ok) {
          log(`· run_tests: ${plural(compiled.errors.length, "compile error")}`);
          return `The contracts don't compile yet. Fix these, then run_tests again:\n${formatIssues(compiled.errors)}`;
        }
        await writeContractModules(compiled);
        if (!compiled.tests?.length) {
          log("· run_tests: compiled, no tests yet");
          return `Compiled ${compiled.contracts.map((c) => c.name).join(", ")} with no errors. There are no tests yet: write contracts/test/<Name>.t.sol (read_guide "contract-tests"), then run_tests.`;
        }
        stopIfRequested();
        const { results, issues, untested } = await runContractTests(compiled);
        if (!results.length) return `The tests didn't run:\n${formatIssues(issues)}`;
        const wanted = filter.trim().toLowerCase();
        const shown = wanted ? results.filter((r) => `${r.contract}.${r.test}`.toLowerCase().includes(wanted)) : results;
        const passed = shown.filter((r) => r.ok).length;
        log(`· run_tests${wanted ? ` "${filter.trim()}"` : ""}: ${passed} of ${shown.length} passed`);
        const lines = shown.map((r) => `${r.ok ? "pass" : "FAIL"} ${r.contract}.${r.test}${r.ok ? "" : `: ${r.reason ?? "reverted"}`}`);
        const advice = passed < shown.length ? " Fix the contract when it misbehaves; change a test only when its expectation is wrong, and never delete or weaken a check to pass." : "";
        // D280: said once the tests pass, so a failing test is always the first thing to fix.
        const gaps = !wanted && passed === shown.length && untested?.length ? `\nNo passing test calls these successfully yet, so add one for each: ${untested.flatMap((u) => u.functions.map((f) => `${u.contract}.${f}`)).join(", ")}.` : "";
        return `${passed} of ${shown.length} tests passed${wanted && shown.length !== results.length ? ` (${results.length} in all)` : ""}.${advice}\n${lines.join("\n")}${gaps}`;
      } finally {
        checkMs += Date.now() - started;
      }
    };

    /** The project as the browser checks open it: its contracts' ABI modules added, or why it can't be opened yet. */
    const filesToOpen = async (): Promise<{ files: Record<string, string> } | { problem: string }> => {
      keepTheme();
      let compiledContracts: CheckReport["contracts"] = [];
      if (hasContractsIn(ws.files)) {
        stopIfRequested();
        const compiled = await compile(ws.files, contractOptions);
        if (!compiled.ok) return { problem: `The contracts don't compile, so the app can't be opened with them. Fix these first (run_tests shows them too):\n${formatIssues(compiled.errors)}` };
        compiledContracts = compiled.contracts;
      }
      const app = lint(ws.files);
      if (!app.ok) return { problem: `The app can't be built yet. Fix these first:\n${formatIssues(app.errors)}` };
      stopIfRequested();
      return { files: withContractModules(ws.files, compiledContracts) };
    };

    /** v2's run_acceptance (D152): the spec's flows against the built app, with the failing step and what the page showed. */
    const acceptanceForTheBuilder = async (only: string): Promise<string> => {
      if (!openWith) return "run_acceptance isn't available on this server. Use run_checks.";
      const flows = readSpec(ws.files)?.acceptance ?? [];
      if (!flows.length) return "The spec has no acceptance flows to run.";
      if (checkMs >= limits.checkBudgetMs) return CHECK_BUDGET_USED;
      const started = Date.now();
      try {
        const ready = await filesToOpen();
        if ("problem" in ready) return ready.problem;
        const result = await openWith(ready.files, { assets: assetNames, chainId, acceptance: { flows, only } });
        if (!result.ran || !result.acceptance) return `The flows couldn't run here (${result.note}). Use run_checks instead.`;
        log(`· run_acceptance${only ? ` "${only}"` : ""}: ${acceptanceSummary(result.acceptance)}`);
        const crashes = result.issues.length ? `The app also had problems when it opened:\n${formatIssues(result.issues)}\n\n` : "";
        return `${crashes}${formatFlowResults(result.acceptance)}`;
      } finally {
        checkMs += Date.now() - started;
      }
    };

    /** v2's open_app (D152): the built app in the run check's browser, its errors and an outline of the page. */
    const openForTheBuilder = async (route: string): Promise<string> => {
      if (!openWith) return "open_app isn't available on this server. Use run_checks: it checks the imports, syntax and types.";
      if (checkMs >= limits.checkBudgetMs) return CHECK_BUDGET_USED;
      const started = Date.now();
      try {
        const ready = await filesToOpen();
        if ("problem" in ready) return ready.problem;
        const result = await openWith(ready.files, { assets: assetNames, chainId, outline: { route } });
        log(`· open_app${route ? ` ${route}` : ""}: ${result.note} (${(result.ms / 1000).toFixed(1)}s)`);
        if (!result.ran) return `The app couldn't be opened here (${result.note}). Use run_checks instead.`;
        const problems = result.issues.length ? `Problems:\n${formatIssues(result.issues)}` : "No crashes or console errors.";
        return `${problems}\n\nWhat the page shows at phone width:\n${result.outline ?? "(nothing could be read)"}`;
      } finally {
        checkMs += Date.now() - started;
      }
    };

    /**
     * D138: a paid build that can't afford its next step keeps what it wrote. Saved as a version like a
     * build that ends with errors (needs_fix), marked paused, so the preview and code show it and Continue
     * picks up from these files instead of starting over. Nothing written: nothing to save (false).
     */
    savePausedDraft = async () => {
      if (input.mode !== "build" || (!ws.changed() && !job.draft)) return false;
      keepTheme();
      if (latestReport) await writeContractModules(latestReport);
      record.status = "needs_fix";
      record.paused = "credits";
      record.error = CREDITS_PAUSED_MESSAGE;
      record.changes = ws.netChanges().filter((c) => !c.path.startsWith(PLATFORM_DIR));
      log("■ paused: credits ran low; what this build made is saved as a draft");
      await persistDraft(CREDITS_PAUSED_MESSAGE);
      record.draftSaved = draftPersisted;
      record.jobId = job.jobId;
      await job.commit(async (tx) => {
        if (!job.jobId) record.version = await checkpoint(tx, { projectId: input.projectId, files: ws.files, summary: "Draft: paused when credits ran low", messageId: assistantId });
        await finish(tx, assistantId, text, record);
        await markImagesAttached(tx, setup);
        if (job.lockHeld) await releaseTurn(tx, input.projectId, "needs_fix");
        await job.complete(tx, "error", CREDITS_PAUSED_MESSAGE);
      });
      finalStatus = "needs_fix";
      requestGithubSync(deps.db, input.projectId);
      emit({ type: "snapshot", text, record: structuredClone(record) });
      if (!job.jobId) { emit({ type: "files", files: ws.files }); emit({ type: "version", number: record.version! }); }
      emit({ type: "done", status: "needs_fix", summary: firstLine(text) || "Draft saved." });
      return true;
    };

    /**
     * v2 (D152, D165): the spec call writes the plan and acceptance flows; when the spec has contracts and the
     * delivery scope allows them, the contracts phase writes and tests them from GoodBuild's templates, and they are
     * compiled before the front end is written. Returns the front end's write rule: no contracts/ once they
     * have been written in their own phase.
     */
    const specAndContracts = async (): Promise<PhaseOptions["gate"]> => {
      const hasContracts = hasContractsIn(ws.files);
      const contractsAllowed = !delivery || job.deliveryIndex === undefined || delivery.milestones[job.deliveryIndex]?.id === "payments";
      const wantSpec = wantsSpec({ spec: readSpec(ws.files), milestone: job.deliveryIndex !== undefined, contractsAllowed, hasContracts, firstBuild: setup.firstBuild, request: setup.request, contractChange:setup.decision ? setup.decision.signals.payments === "requested" : undefined });
      if (!wantSpec || atFreeCeiling()) return undefined;
      step({ id: "spec", label: "Planning the app", status: "running" });
      tools = SPEC_TOOLS;
      convo.push({ role: "user", content: specRequest(hasContracts, contractsAllowed) });
      stage = "spec";
      // D165: the app's first plan thinks hard; a later one (a new milestone's contracts, a contract change) lightly.
      effort = readSpec(ws.files) ? "low" : "high";
      await phase(TIER_FOR.spec, true, { endOn: "write_spec", maxRounds: SPEC_MAX_ROUNDS });
      if (!specWritten && !atFreeCeiling()) {
        log("! spec: still reading after the spec step's rounds; asked to write it now");
        convo.push({ role: "user", content: "You have read enough. Call write_spec now with what you know; don't read any more files." });
        await phase(TIER_FOR.spec, true, { endOn: "write_spec", maxRounds: SPEC_LAST_ROUNDS });
      }
      effort = undefined;
      stage = "build";
      tools = V2_BUILD_TOOLS;
      const spec = specWritten ? readSpec(ws.files) : null;
      if (!spec) {
        log("! spec: the planner wrote no spec; building from the request");
        step({ id: "spec", label: "Planning the app", detail: "skipped", status: "done" });
        convo.push({ role: "user", content: "The spec step ended without a spec. Build from the request as usual." });
        return undefined;
      }
      log(`spec: ${plural(spec.pages.length, "page")}, ${plural(spec.contracts.length, "contract")}${spec.contracts.length ? ` (${spec.contracts.map((c) => c.name).join(", ")})` : ""}, ${plural(spec.acceptance.length, "acceptance flow")}`);
      step({ id: "spec", label: "Planning the app", detail: spec.summary.slice(0, 140), status: "done" });
      let contractsWritten = false;
      if (spec.contracts.length && contractsAllowed && !atFreeCeiling()) {
        step({ id: "contracts", label: "Writing the contracts", status: "running" });
        log("phase: contracts (fast model, from GoodBuild's templates)");
        // D165: GoodBuild's audited templates go in first, so DeepSeek configures them instead of writing money code.
        // An upgradeable project's contracts can't have constructors, so it keeps writing its own (D33).
        const templates = contractOptions?.upgradeable ? [] : templatesFor(spec);
        convo.push({ role: "user", content: contractsPhaseMessage(spec, templates) });
        stage = "contracts";
        // Its own conversation (D162): the request and project context, and the contracts to write. The spec
        // step's rounds and the pictures stay out, and the front end then doesn't re-read the contract work.
        for (const t of templates) for (const [path, body] of Object.entries(templateFiles(t))) ws.files[path] = body;
        // D255: every non-upgradeable app's contracts can inherit GoodBuildContext, templates or not.
        if (!contractOptions?.upgradeable) Object.assign(ws.files, goodBuildContextFile());
        if (templates.length) log(`contracts: templates ${templates.map((t) => t.id).join(", ")}`);
        // Measured live (D165): with the templates, "low" wrote working contracts in 14 to 44 s; "high" thought for
        // up to 16K tokens and once wrote nothing; thinking off made compile errors in all three tries.
        effort = "low";
        await focused([...convo.slice(1, 1 + setup.prefix.length), { role: "user", content: contractsPhaseMessage(spec, templates) }], () =>
          phase(TIER_FOR.contracts, true, { gate: (p) => (p.startsWith("contracts/") ? (isTemplatePath(p) ? TEMPLATE_REFUSAL : null) : CONTRACTS_ONLY) }),
        );
        effort = undefined;
        stage = "build";
        contractsWritten = true;
        // Compiled now, so the front end imports the real ABI instead of guessing it.
        let detail = "no contract files were written";
        if (hasContractsIn(ws.files)) {
          stopIfRequested();
          const compiled = await compile(ws.files, contractOptions);
          if (compiled.contracts.length) await writeContractModules(compiled);
          detail = compiled.ok ? `${compiled.contracts.map((c) => c.name).join(", ")} compiled` : `${plural(compiled.errors.length, "error")} left for the checks`;
        }
        step({ id: "contracts", label: "Writing the contracts", detail, status: "done" });
      }
      log("phase: front end (fast model)");
      convo.push({ role: "user", content: frontEndPhaseMessage(spec, contractsWritten ? Object.keys(ws.files).filter((p) => p.startsWith(PLATFORM_DIR) && !p.endsWith("index.ts")).map((p) => p.slice(PLATFORM_DIR.length, -3)) : []) });
      return contractsWritten ? (p) => (p.startsWith("contracts/") ? FRONT_END_NO_CONTRACTS : null) : undefined;
    };

    // Plan first (D32): one call and no tool rounds. The answers start the next turn, so nothing
    // waits on a job or a worker. An unusable reply gets fixed questions, not a paid second try.
    if (intake) {
      const replied = await callModel(TIER_FOR.plan);
      const asked = replied.find((c) => c.name === "ask_questions");
      const parsed = asked ? parseIntake(asked.arguments, setup.request, setup.decision) : null;
      // Plain words with no tool call are the model answering a question or refusing: leave those be.
      if (parsed || asked || cutOff || !text.trim()) {
        record.intake = parsed ?? fallbackIntake(setup.request, setup.decision);
        if (!text.trim()) {
          text = "A few quick questions so I build the right thing.";
          out({ type: "text_set", text });
        }
        out({ type: "questions", intake: record.intake });
      }
    }
    // v2 (D152, D165): the spec call, then the contracts, before the front end is written. All on DeepSeek.
    let uiGate: PhaseOptions["gate"];
    if (v2) uiGate = await specAndContracts();
    const finished = intake || (await phase(input.mode === "plan" ? TIER_FOR.plan : TIER_FOR.build, false, { gate: uiGate }));
    if ((!finished || !text.trim()) && calls < limits.maxCalls - 1 && !atFreeCeiling()) {
      // Out of tool rounds, or the pass ended with nothing shown (its reply came with a tool
      // call and was dropped as narration): ask once for the reply, so the user gets a
      // summary and follow-ups instead of an empty message. Tools stay declared (some
      // providers require it once the history has tool calls) but any calls are not run.
      convo.push({ role: "user", content: "Stop editing: you've used all your tool steps for this pass. Reply to the user now, as instructed (suggest_next is the only tool you may still call)." });
      stage = "reply";
      const extra = await callModel(input.mode === "plan" ? TIER_FOR.plan : TIER_FOR.build, false, true);
      stage = "build";
      for (const call of extra) {
        if (call.name === "suggest_next") {
          let args: Record<string, unknown> = {};
          try { const parsed = JSON.parse(call.arguments); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) args = parsed; } catch { /* Workspace reports malformed arguments. */ }
          const allowed = !delivery || job.deliveryIndex === undefined || milestoneAllows(delivery, job.deliveryIndex, call.name, args);
          if (!allowed) scopeRefused++;
          const outcome = allowed ? ws.execute(call.name, call.arguments, input.mode) : { ok: false, result: scopeRefusal(delivery!, job.deliveryIndex!, args) };
          const path = String(args.path ?? call.name);
          if (!outcome.ok && ["edit_file", "create_file"].includes(call.name)) {
            const count = (failures.get(path) ?? 0) + 1;
            failures.set(path, count);
            if (count >= 2 && ws.files[path] !== undefined) {
              outcome.result += repeatedEditNote(ws.files[path], v2);
              log(`· repeated edit failure in ${path}; supplied current contents and requested a different strategy`);
            }
          } else if (outcome.change) failures.delete(path);
          takeSuggestions(outcome.suggestions, false, outcome);
          convo.push({ role: "tool", tool_call_id: call.id, content: outcome.result });
        } else {
          convo.push({ role: "tool", tool_call_id: call.id, content: "Not run: no tool steps left in this pass." });
        }
      }
      if (!text.trim() && record.plan?.summary) {
        text = record.plan.summary;
        out({ type: "text_set", text });
      }
    }

    // D138: a big build (a game reshaped from a template, say) can end its pass with the plan half done and
    // say so ("it isn't finished yet, still to come are..."). Checking it then fails on missing parts, or a
    // fix pass patches the half-built app. Instead, build again on the same model, up to MORE_BUILD_PASSES
    // times, while the builder's own reply says work is left. Each pass is fitted to the credit left like
    // any call, and a free build still stops at its ceiling.
    if (input.mode === "build" && !intake && !delivery && finished) {
      const passes = moreBuildPasses();
      for (let pass = 1; pass <= passes; pass++) {
        const last = replies.at(-1);
        if (!last || !(setup.decision && builderSaid.completion ? builderSaid.completion === "remaining" : soundsUnfinished(last)) || atFreeCeiling()) break;
        stopIfRequested();
        log(`· the builder said the plan isn't finished; building the rest (pass ${pass + 1})`);
        step({ id: `more:${pass}`, label: "Building the rest of the plan", detail: `pass ${pass + 1} of ${passes + 1}`, status: "running" });
        convo.push({ role: "user", content: MORE_BUILD_MESSAGE });
        const replied = replies.length;
        const textBefore = text;
        const done = await phase(TIER_FOR.build, false, { gate: uiGate });
        const fresh = replies.length > replied ? replies.at(-1)! : "";
        // What they read is the latest summary, not "it isn't finished yet" followed by it.
        if (fresh.trim()) {
          text = fresh.trim();
          out({ type: "text_set", text });
        } else if (text !== textBefore) {
          out({ type: "text_set", text });
        }
        step({ id: `more:${pass}`, label: "Building the rest of the plan", detail: fresh && !(setup.decision && builderSaid.completion ? builderSaid.completion === "remaining" : soundsUnfinished(fresh)) ? "done" : `pass ${pass + 1} of ${passes + 1}`, status: "done" });
        if (!done || !fresh) break;
      }
    }

    // The user's house style: no em dashes in what they read (the prompt asks too; models slip).
    const styled = tidyReply(text);
    if (styled !== text) {
      text = styled;
      out({ type: "text_set", text });
    }

    // Plan mode, or a build-mode question answered without touching files (not a first
    // build, which must still seed and check the starter): nothing to check or save.
    // A project whose page is still the starter sentence is not finished, so a build
    // turn runs the checks and the fix loop even when the model only replied.
    const unfinished = isStarterApp(ws.files["src/App.tsx"]);
    if (input.mode === "plan" || (!firstBuild && !ws.changed() && !unfinished)) {
      goLive();
      stopIfRequested();
      for (const line of formatTokenReport(record.tokens ?? [])) log(line);
      record.status = "answered";
      await job.commit(async (tx) => {
        await scopeRefund(tx);
        await finish(tx, assistantId, text, record);
        await markImagesAttached(tx, setup);
        if (job.lockHeld) await releaseTurn(tx, input.projectId, finalStatus);
        await job.complete(tx, "done");
      }).then(() => settleRefund(true), (e) => { settleRefund(false); throw e; });
      // The live view takes the refund from the record: "done" carries only the status.
      if (record.refundedMicro) emit({ type: "snapshot", text, record: structuredClone(record) });
      emit({ type: "done", status: "answered", summary: text.trim() });
      return record;
    }

    keepTheme();
    // The preview has shown the starter page since the turn began. Hand it what was written
    // before the checks and auto-fix, which can take minutes. A copy, so later edits don't
    // change this event while it waits to be saved. The checkpoint emit below still follows.
    emit({ type: "files", files: { ...ws.files } });
    // Checks and auto-fix (up to MAX_FIX_ATTEMPTS). Stops on the same errors twice, on two attempts in a row without progress, or at the fix budget.
    if (record.plan?.steps.length) planCursor = record.plan.steps.length;
    let report = await checkNow(0);
    let previous = "";
    const initialErrors = report.errors.length;
    let attemptsUsed = 0;
    let stoppedEarly = false;
    let stopNote = "";
    const fixStartMicro = record.chargedMicro;
    let progress = { best: report.errors.length, stalls: 0 };
    /** v2 (D162): when the same problems come back, one more attempt starts fresh and tries another way. */
    let triedAnotherWay = false;
    let beforeAttempt: Record<string, string> | undefined;
    for (let attempt = 1; !report.ok && attempt <= MAX_FIX_ATTEMPTS; attempt++) {
      const issues = formatIssues(report.errors);
      const same = issues === previous;
      if (same && (!v2 || triedAnotherWay)) {
        log(v2 ? "! the same errors came back after trying another way, stopping" : "! the same errors came back after a fix, stopping");
        stoppedEarly = true;
        if (v2) stopNote = "the same problem came back after two different tries";
        break;
      }
      if (record.chargedMicro - fixStartMicro >= FIX_BUDGET_MICRO) {
        log("! the fix budget for this build is used up, stopping");
        stoppedEarly = true;
        stopNote = "the fix budget for one build was used up";
        break;
      }
      if (atFreeCeiling()) {
        stoppedEarly = true;
        stopNote = "this build reached the most one build may spend on free AI";
        break;
      }
      if (same) {
        triedAnotherWay = true;
        log("! the same errors came back after a fix; trying once more, another way");
      }
      previous = issues;
      attemptsUsed = attempt;
      step({ id: `fix:${attempt}`, label: `Fixing errors (attempt ${attempt} of ${MAX_FIX_ATTEMPTS})`, detail: v2 ? `${plural(report.errors.length, "problem")} to fix${same ? ", trying another way" : ""}` : `${plural(report.errors.length, "error")} to fix: ${firstIssue(report.errors)}`, status: "running" });
      if (v2) for (const e of report.errors.slice(0, 3)) log(`· to fix: ${firstIssue([e])}`);
      // Type errors get this one attempt (D162); whatever is left of them afterwards is noted, not blocking.
      if (typesMode === "fix" && report.errors.some((e) => e.source === "types")) {
        typeFixesLeft = 0;
        checked = undefined;
      }
      const fixWith = v2 ? fixTierV2(same) : fixTier(attempt, report.errors);
      if (v2) log(`· fix attempt ${attempt} on the ${fixWith === "cheap" ? "fast" : "strong"} model${same ? " (the same problems came back), started fresh" : ""}`);
      stepParent = `fix:${attempt}`;
      const startFiles = { ...ws.files };
      try {
        stage = "fix";
        if (v2) {
          // A conversation of its own (D162): the problems and the files they name, not the whole build so far.
          const context = fixContext({ request: setup.request, summary: readSpec(ws.files)?.summary, issues, errors: report.errors, files: ws.files, ...(same && beforeAttempt ? { before: beforeAttempt } : {}) });
          await focused(context, () => phase(fixWith, true, { maxRounds: FIX_MAX_ROUNDS }));
        } else {
          convo.push({
            role: "user",
            content: `GoodBuild's checks failed. Fix these errors with edit_file. A [runtime] error is what happened when GoodBuild opened the built app in a browser, and a [types] error is TypeScript's: read the named file before changing it. If a contract test fails, decide whether the contract or the test is wrong: fix the contract when it misbehaves; change a test only when its expectation is mistaken, and never delete or weaken a check just to make it pass. Then stop with a very short note (the user sees the fix steps, not this note):\n${issues}`,
          });
          await phase(fixWith, true);
        }
        report = await checkNow(attempt);
      } finally {
        stepParent = undefined;
      }
      beforeAttempt = startFiles;
      if (calls >= limits.maxCalls - 2 || budgetStopped) { stoppedEarly = true; stopNote = "saved at this milestone's work limit"; break; }
      step({
        id: `fix:${attempt}`,
        label: `Fixing errors (attempt ${attempt} of ${MAX_FIX_ATTEMPTS})`,
        detail: report.ok ? "all checks pass" : v2 ? `${plural(report.errors.length, "problem")} left` : `${plural(report.errors.length, "error")} left: ${firstIssue(report.errors)}`,
        status: report.ok ? "done" : "error",
      });
      progress = fixProgress(progress.best, progress.stalls, report.errors.length);
      if (!report.ok && progress.stalls >= MAX_STALLED_ATTEMPTS) {
        log("! two fix attempts in a row made no progress, stopping");
        stoppedEarly = true;
        stopNote = "two attempts in a row made no progress";
        break;
      }
    }
    // The review (D87): the checks pass, so look at the page. Screenshots on a phone and a computer go
    // to the strong model, what it lists goes to the build model for one pass, and the result is kept
    // only if the checks still pass. It never leaves the build worse than it found it.
    if (reviewOn && openWith && report.ok && worthReviewing(firstBuild, ws.netChanges()) && record.chargedMicro - fixStartMicro < FIX_BUDGET_MICRO && !atFreeCeiling()) {
      stopIfRequested();
      keepTheme();
      step({ id: "review", label: "Looking at the page", status: "running" });
      // A resumed build that already asked has the answer saved: no need for the pictures again.
      const answered = replayLog[callIdx] !== undefined;
      const { parts: shots, pictures } = answered ? { parts: [], pictures: undefined } : await screenshots(openWith, ws.files, report, { assets: assetNames, chainId });
      if (!answered && shots.length < 2) {
        log("· review: skipped, no screenshots of the page");
        step({ id: "review", label: "Looking at the page", detail: "skipped", status: "done" });
      } else {
        const direction = record.plan?.summary;
        stage = "review";
        const ask = () => callModel(TIER_FOR.review, true, false, { messages: [{ role: "user", content: [{ type: "text", text: reviewPrompt({ request: setup.request, direction, pictures }) }, ...shots] }], maxTokens: REVIEW_MAX_TOKENS });
        // D281: only DeepSeek reads pictures. When its account is empty and the AI credits are carrying the build, the look
        // is skipped rather than failing a finished app. An empty answer is saved in its place, so a resumed build still lines up.
        try {
          await ask();
        } catch (error) {
          if (!(error instanceof ProviderFundsError) || !aiCreditsConfig()) throw error;
          const idx = callIdx - 1;
          await job.commit((tx) => job.saveCall(tx, idx, { tier: TIER_FOR.review, convoLen: convo.length, deltas: [], toolCalls: [], finishReason: null, usage: [] }));
          sideReply = "";
          log("· review: skipped, DeepSeek has no balance for reading pictures");
        }
        const verdict = parseReview(sideReply);
        if (!verdict) {
          log(`· review: the reply couldn't be used (${sideReply.length} chars), nothing changed`);
          step({ id: "review", label: "Looking at the page", detail: "couldn't tell", status: "done" });
        } else if (verdict.ok) {
          record.review = { ok: true, issues: [], fixed: false };
          log("✓ review: the page looks right on a phone and a computer");
          step({ id: "review", label: "Looking at the page", detail: "looks right on a phone and a computer", status: "done" });
        } else {
          for (const i of verdict.issues) log(`! review: ${i}`);
          step({ id: "review", label: "Looking at the page", detail: `${plural(verdict.issues.length, "thing")} to fix: ${verdict.issues[0].slice(0, 110)}`, status: "done" });
          step({ id: "review:fix", label: "Fixing what it saw", status: "running" });
          const before = { ...ws.files };
          const beforeKey = filesKey(before);
          // What the browser check said about these files, restored with them if the fixes are rolled back.
          const verifiedBefore = { runtimeRan, deliveryVerified, walletChecked, lastAcceptance };
          stage = "visual fix";
          if (v2) await focused(reviewFixContext({ request: setup.request, message: reviewFixMessage(verdict.issues), files: ws.files, changed: ws.netChanges().map((c) => c.path) }), () => phase(TIER_FOR.build, true, { gate: uiGate }));
          else {
            convo.push({ role: "user", content: reviewFixMessage(verdict.issues) });
            await phase(TIER_FOR.build, true, { gate: uiGate });
          }
          keepTheme();
          const untouched = filesKey(ws.files) === beforeKey;
          const after = untouched ? report : await checkNow("review");
          if (!untouched && after.ok) {
            report = after;
            record.review = { ok: false, issues: verdict.issues, fixed: true };
            log(`✓ review: fixed ${plural(verdict.issues.length, "thing")}, and the checks still pass`);
            step({ id: "review:fix", label: "Fixing what it saw", detail: `${plural(verdict.issues.length, "thing")} fixed`, status: "done" });
          } else {
            // A fix that breaks a check isn't worth a second round of fixing: the page goes back to how it was.
            for (const path of Object.keys(ws.files)) delete ws.files[path];
            Object.assign(ws.files, before);
            ({ runtimeRan, deliveryVerified, walletChecked, lastAcceptance } = verifiedBefore);
            checked = undefined;
            record.review = { ok: false, issues: verdict.issues, fixed: false };
            log(untouched ? "· review: the builder changed nothing" : "! review: the fixes broke a check, so the page was left as it was");
            step({ id: "review:fix", label: "Fixing what it saw", detail: untouched ? "nothing was changed" : "left as it was: the fixes broke a check", status: "done" });
          }
        }
      }
    }
    // How good are the contract tests? (D280) The model that wrote the contract wrote them too, so measure: which functions
    // did no passing test call, and which deliberate mistakes did none notice? What they miss goes to the build model for one
    // pass, kept only if the checks still pass. It comes after the review, so a turn saved before D280 still lines up.
    let strengthCut = false;
    const contractChanged = ws.netChanges().some((c) => c.op !== "delete" && c.path.startsWith("contracts/") && c.path.endsWith(".sol"));
    const testsMatter = contractOptions.mainnet === true || Object.keys(ws.files).some((p) => p.startsWith("contracts/") && isTestFile(p));
    if (v2 && strengthOn && report.ok && contractChanged && testsMatter && calls < limits.maxCalls - 4 && !budgetStopped && record.chargedMicro - fixStartMicro < FIX_BUDGET_MICRO && !atFreeCeiling()) {
      stopIfRequested();
      const label = "Checking how good the contract tests are";
      step({ id: "strength", label, status: "running" });
      // This step is extra: the build already passed. If it breaks (a compiler that won't start, a model that is down, credits
      // that run out), the build finishes as it was. No model call comes after it, so a resumed build still lines up.
      const carryOn = (error: unknown) => {
        if (error instanceof LeaseLostError || error instanceof TurnStoppedError || error instanceof ResumeFailedError || job.signal?.aborted) throw error;
        console.error("[strength]", error);
      };
      const found = await testStrength(ws.files, contractOptions, { stop: stopIfRequested }).catch((error) => {
        carryOn(error);
        return UNMEASURED;
      });
      const missed = weakSpots(found);
      if (!missed) {
        log(found.measured ? `✓ contract tests: every function is tested${found.tried ? `, and they caught all ${plural(found.tried, "deliberate mistake")}` : ""}` : "· contract tests: couldn't be measured, nothing changed");
        step({ id: "strength", label, detail: found.measured ? "nothing is missing" : "skipped", status: "done" });
      } else {
        for (const u of found.untested) log(`! contract tests: nothing tests ${u.functions.map((f) => `${u.contract}.${f}`).join(", ")}`);
        for (const m of found.survived) log(`! contract tests: nothing noticed when ${m.what} (${m.file.split("/").pop()}:${m.line})`);
        step({ id: "strength", label, detail: `${plural(missed, "gap")} found`, status: "done" });
        step({ id: "strength:fix", label: "Adding the missing contract tests", status: "running" });
        const before = { ...ws.files };
        const beforeKey = filesKey(before);
        const verifiedBefore = { runtimeRan, deliveryVerified, walletChecked, lastAcceptance };
        const goBack = () => {
          for (const path of Object.keys(ws.files)) delete ws.files[path];
          Object.assign(ws.files, before);
          ({ runtimeRan, deliveryVerified, walletChecked, lastAcceptance } = verifiedBefore);
          checked = undefined;
        };
        stage = "contract tests";
        stepParent = "strength:fix";
        let after: CheckReport;
        let untouched: boolean;
        let cutShort = false;
        try {
          await focused(testFixContext({ request: setup.request, message: strengthMessage(found), files: ws.files }), () => phase(TIER_FOR.build, true, { maxRounds: FIX_MAX_ROUNDS }));
          keepTheme();
          untouched = filesKey(ws.files) === beforeKey;
          after = untouched ? report : await checkNow("strength");
        } catch (error) {
          carryOn(error);
          untouched = false;
          after = { ...report, ok: false };
          cutShort = true;
          strengthCut = true;
          for (const s of record.steps.filter((x) => x.parent === "strength:fix" && x.status === "running")) step({ ...s, status: "done" });
        } finally {
          stepParent = undefined;
        }
        // A test that was there and is gone is a weaker project, however green it is.
        const lost = untouched ? [] : lostTests(before, ws.files);
        if (!untouched && after.ok && !lost.length) {
          report = after;
          log("✓ contract tests: the missing ones were added, and every check still passes");
          step({ id: "strength:fix", label: "Adding the missing contract tests", detail: "added, and they all pass", status: "done" });
        } else {
          goBack();
          log(untouched ? "· contract tests: the builder changed nothing" : `! contract tests: ${lost.length ? `the builder removed ${lost.slice(0, 3).join(", ")}` : cutShort ? "this step was cut short" : "the new ones didn't pass"}, so the files were left as they were`);
          step({ id: "strength:fix", label: "Adding the missing contract tests", detail: untouched ? "nothing was changed" : cutShort ? "left as it was: this step was cut short" : "left as it was: the new tests didn't pass", status: "done" });
        }
      }
    }
    // A second reader for contracts that hold people's money (D284). The model that wrote the contract also wrote its tests, so
    // both can share one wrong idea. A stronger model, paid with GoodBuild's own credits and never charged to the person, looks
    // for ways to lose money. What it reports gets one repair pass, kept only if every check still passes, and then a second
    // look. It comes last, and is skipped when the step before it was cut short, so a resumed build's saved calls line up.
    if (v2 && contractReviewer && !strengthCut && report.ok && contractChanged && holdsMoney(ws.files, report.custody) && calls < limits.maxCalls - 4 && !budgetStopped && !(await matchesShippedSource(db, input.projectId, ws.files))) {
      const label = "Checking for ways the contract could lose money";
      const known = await savedContractReview(db, input.projectId, ws.files);
      const look = async () => {
        const answer = parseContractReview(await askReviewer(contractReviewPrompt(ws.files, setup.request)));
        return answer && aboutThisApp(answer, ws.files);
      };
      if (!known) step({ id: "money", label, status: "running" });
      const found = known ? null : await look();
      if (known) {
        // Only its tests changed, or it is back to how it was: the answer is the same, so don't pay for it again.
        record.contractReview = { hash: reviewedHash(ws.files), open: known };
        log("· contract review: these contracts were already looked at");
      } else if (!found) {
        log("· contract review: no answer, so the usual checks stand");
        step({ id: "money", label, detail: "skipped", status: "done" });
      } else if (!found.length) {
        record.contractReview = { hash: reviewedHash(ws.files), open: [] };
        log("✓ contract review: nothing found");
        step({ id: "money", label, detail: "nothing found", status: "done" });
      } else {
        // null: repaired, and nobody could look again. Nothing is recorded then, so the next build that changes a contract asks.
        let open: typeof found | null = found;
        for (const f of found) log(`! contract review: ${findingText(f)}`);
        step({ id: "money", label, detail: `${plural(found.length, "thing")} to look at`, status: "done" });
        if (record.chargedMicro - fixStartMicro < FIX_BUDGET_MICRO && !atFreeCeiling()) {
          const fixLabel = "Making the contract safer";
          step({ id: "money:fix", label: fixLabel, status: "running" });
          const before = { ...ws.files };
          const beforeKey = filesKey(before);
          const verifiedBefore = { runtimeRan, deliveryVerified, walletChecked, lastAcceptance };
          stage = "contract review";
          stepParent = "money:fix";
          let after = report;
          let untouched = true;
          let cutShort = false;
          try {
            await focused(testFixContext({ request: setup.request, message: contractReviewMessage(found), files: ws.files }), () => phase(TIER_FOR.build, true, { maxRounds: FIX_MAX_ROUNDS }));
            keepTheme();
            untouched = filesKey(ws.files) === beforeKey;
            if (!untouched) after = await checkNow("money");
          } catch (error) {
            if (error instanceof LeaseLostError || error instanceof TurnStoppedError || error instanceof ResumeFailedError || job.signal?.aborted) throw error;
            console.error("[contract-review]", error);
            cutShort = true;
            for (const s of record.steps.filter((x) => x.parent === "money:fix" && x.status === "running")) step({ ...s, status: "done" });
          } finally {
            stepParent = undefined;
          }
          if (!cutShort && !untouched && after.ok && !lostTests(before, ws.files).length) {
            report = after;
            const again = reviewedHash(ws.files) === reviewedHash(before) ? found : await look();
            open = again;
            log(!open ? "· contract review: repaired, every check passes, and no second answer" : open.length ? `! contract review: ${plural(open.length, "thing")} still open` : "✓ contract review: fixed, and every check still passes");
            step({ id: "money:fix", label: fixLabel, detail: open?.length ? `${plural(open.length, "thing")} still to look at` : "fixed, and every check still passes", status: "done" });
          } else {
            for (const path of Object.keys(ws.files)) delete ws.files[path];
            Object.assign(ws.files, before);
            ({ runtimeRan, deliveryVerified, walletChecked, lastAcceptance } = verifiedBefore);
            checked = undefined;
            log(`! contract review: ${untouched && !cutShort ? "the builder changed nothing" : "the repair didn't pass the checks, so the files were left as they were"}`);
            step({ id: "money:fix", label: fixLabel, detail: untouched && !cutShort ? "nothing was changed" : "left as it was: the changes didn't pass the checks", status: "done" });
          }
        }
        if (open) record.contractReview = { hash: reviewedHash(ws.files), open: open.map(openText) };
      }
    }
    keepTheme();
    // Replayed everything without reaching a new model call (a crash during the last checks).
    goLive();
    if (initialErrors > 0) {
      const detail = report.ok ? `Fixed ${plural(initialErrors, "error")} on attempt ${attemptsUsed} of ${MAX_FIX_ATTEMPTS}` : stoppedEarly ? `Failed after ${plural(attemptsUsed, "attempt")}: ${stopNote || `the same ${report.errors.length === 1 ? "error" : "errors"} came back`}` : `Failed after ${plural(attemptsUsed, "attempt")}: ${plural(report.errors.length, "error")} left`;
      step({ id: "autofix", label: report.ok ? "Auto-fix: fixed" : "Auto-fix: failed", detail, status: report.ok ? "done" : "error" });
      log(`${report.ok ? "✓" : "✗"} ${detail.toLowerCase()}`);
    }
    // A milestone whose browser check ran and failed doesn't replace the working version. One whose check couldn't
    // run at all (the checker was down or busy) is saved and marked as needing verification (D162, owner, 21 Nov
    // 2026): nothing is wrong with the app, and the person can't fix our server. A later build checks it again.
    if (delivery && job.deliveryIndex !== undefined && !runtimeRan && report.ok) log("· the browser check couldn't run, so this milestone is saved and marked as needing verification");
    if (delivery && job.deliveryIndex !== undefined && ((runtimeRan && ["interface", "wallet"].includes(delivery.milestones[job.deliveryIndex].id) && !deliveryVerified) || isStarterApp(ws.files["src/App.tsx"]))) {
      report = { ...report, ok: false, errors: [...report.errors, { file: "src/App.tsx", source: "runtime", message: !deliveryVerified && !isStarterApp(ws.files["src/App.tsx"]) ? "The milestone's browser acceptance has not passed; progress is saved for recovery." : "The first interface is still the starter app." }] };
    }
    /** Milestones this build proved in the browser: its own, and an earlier wallet milestone a check connected to. */
    const provedNow =
      delivery && job.deliveryIndex !== undefined && report.ok
        ? [
            ...(deliveryVerified ? [delivery.milestones[job.deliveryIndex].id] : []),
            ...(walletChecked ? ["wallet"] : []),
            // A first interface saved while the checker was down is proved once a later build opens the app cleanly.
            ...(runtimeRan && delivery.milestones.slice(0, delivery.completed).some((m) => m.id === "interface") ? ["interface"] : []),
          ]
        : [];
    await writeContractModules(report);
    for (const line of formatTokenReport(record.tokens ?? [])) log(line);
    record.checks = { errors: report.errors.length, warnings: report.warnings.length };
    record.status = report.ok ? "ready" : "needs_fix";
    const endStatus = record.status;
    /** The builder's own words, before GoodBuild fills in a default or a milestone's summary (D164). */
    const ownReply = text.replace(/\s+/g, " ").trim();

    if (!text.trim()) {
      text = report.ok ? "Your working version is saved. You can continue with the next change." : "Your progress is saved for recovery. The checks found issues to fix.";
      out({ type: "text_set", text });
    }
    let summary = firstLine(text) || (report.ok ? "Build updated." : "Build has errors to fix.");
    const save = (ws.changed() || firstBuild) && (report.ok || !job.jobId);
    await persistDraft(formatIssues(report.errors));
    record.draftSaved = Boolean(job.jobId && !report.ok);
    record.jobId = job.jobId;
    if (delivery && job.deliveryIndex !== undefined) {
      const index = job.deliveryIndex;
      const verified = [...new Set([...(delivery.verified ?? []), ...provedNow])];
      const remaining = delivery.milestones.flatMap((m, i) => i > index || !verified.includes(m.id) ? [`${m.title}${report.ok && i <= index && !verified.includes(m.id) ? " (needs verification)" : ""}`] : []);
      record.delivery = { title: delivery.milestones[index].title, remaining, demo: delivery.milestones[index].id !== "payments", ...(report.ok && index >= delivery.completed ? { advanced: true } : {}) };
      // D164: plain words. The milestone's technical state stays in record.delivery and the log.
      const milestone = delivery.milestones[index];
      const later = delivery.milestones.slice(index + 1);
      if (report.ok) {
        record.outcome = milestoneOutcome({ id: milestone.id, checked: deliveryVerified, later: later.map((m) => m.id), works: builderSaid.works });
        // The builder's reply (deploy details such as constructor arguments) stays, under the milestone's headline.
        if (ownReply) record.outcome.detail = ownReply;
        text = [record.outcome.headline, ownReply, record.outcome.later].filter(Boolean).join(" ");
      } else text = "Your files are saved. This part still needs a fix before it replaces your working version.";
      record.suggestions = report.ok && later.length ? later.slice(0, 2).map((m) => milestoneName(m.id, m.title)) : undefined;
      out({ type: "text_set", text });
    }
    // D164: a finished build with the builder's list of what works shows a headline and that list.
    if (report.ok && !record.outcome && builderSaid.works?.length) {
      const headline = firstSentence(text).slice(0, 200);
      // The rest of the reply (deploy details such as constructor arguments) shows under the headline.
      const detail = text.replace(/\s+/g, " ").trim().slice(headline.length).trim();
      record.outcome = { headline, works: builderSaid.works, ...(detail ? { detail } : {}), ...(builderSaid.later ? { later: builderSaid.later } : {}) };
    }
    summary = firstLine(text) || summary;
    emit({ type: "snapshot", text, record: structuredClone(record) });
    if (save) record.changes = ws.netChanges().filter((c) => !c.path.startsWith(PLATFORM_DIR));
    stopIfRequested();
    // One transaction: the checkpoint, the final message, the reference images marked as seen,
    // the turn lock and the job's end state. A crash after it leaves a finished job, never a
    // job that runs again.
    await job.commit(async (tx) => {
      await scopeRefund(tx);
      if (report.ok && delivery && job.deliveryIndex !== undefined) await tx.update(buildDeliveries).set({ plan: { ...delivery, completed: Math.max(delivery.completed, job.deliveryIndex + 1), verified: [...new Set([...(delivery.verified ?? []), ...provedNow])] } }).where(eq(buildDeliveries.projectId, input.projectId));
      if (save) record.version = await checkpoint(tx, { projectId: input.projectId, files: ws.files, summary, messageId: assistantId });
      await finish(tx, assistantId, text, record);
      await markImagesAttached(tx, setup);
      if (job.lockHeld) await releaseTurn(tx, input.projectId, endStatus);
      await job.complete(tx, "done");
    }).then(() => settleRefund(true), (e) => { settleRefund(false); throw e; });
    if (record.refundedMicro) emit({ type: "snapshot", text, record: structuredClone(record) });
    finalStatus = endStatus;
    if (save) {
      requestGithubSync(deps.db, input.projectId);
      emit({ type: "files", files: ws.files });
      emit({ type: "version", number: record.version! });
    }
    emit({ type: "done", status: record.status, summary });
    return record;
  } catch (error) {
    if (error instanceof LeaseLostError) throw error; // another worker owns the job now
    replaying = false;
    if (error instanceof TurnStoppedError || job.signal?.aborted) {
      // Stop: nothing is saved to the project (edits discarded); usage already recorded stays.
      record.status = "stopped";
      log("■ stopped by you; the working version is unchanged and the last recovery draft is preserved");
      record.jobId = job.jobId;
      record.draftSaved = draftPersisted;
      await endWith("stopped").catch(rethrowLease);
      emit({ type: "done", status: "stopped", summary: text.trim() });
      return record;
    }
    if (error instanceof OutOfCreditsError && savePausedDraft && assistantId) {
      // D138: keep what it made. If even the draft can't be saved, fall through to the plain stop.
      const drafted = await savePausedDraft().catch((e) => {
        rethrowLease(e);
        return false;
      });
      if (drafted) return record;
      delete record.paused;
    }
    const message =
      error instanceof ResumeFailedError
        ? `This build was interrupted and couldn't continue: ${error.message} Retry to run it again.`
        : error instanceof ModelUnavailableError
          ? error.message
          : error instanceof Error
            ? error.message
            : "The build failed unexpectedly.";
    if (error instanceof ProviderFundsError) {
      // D177: pause new builds for every worker; the first pause tells the owner. If the pause can't be written,
      // fall back to D166's per-worker alert. The worker then holds this build for later or gives its allowance back.
      const paused = await pauseProvider(db, providerOf(message), message).then(() => true, () => false);
      if (!paused) alertProviderFunds(message);
    }
    await persistDraft(message).catch(rethrowLease);
    record.jobId = job.jobId;
    record.draftSaved = draftPersisted;
    record.status = "error";
    record.error = message;
    emit({ type: "snapshot", text, record: structuredClone(record) });
    if (assistantId) {
      await endWith("error", message).catch(rethrowLease);
      if (record.refundedMicro) emit({ type: "snapshot", text, record: structuredClone(record) });
    } else
      await job
        .commit(async (tx) => {
          if (job.lockHeld) await releaseTurn(tx, input.projectId, finalStatus);
          await job.complete(tx, "error", message);
        })
        .catch(rethrowLease);
    emit({ type: "error", message });
    return record;
  } finally {
    if (!job.lockHeld) await releaseTurn(db, input.projectId, finalStatus).catch(() => undefined);
  }

  async function endWith(status: "stopped" | "error", message?: string) {
    await job.commit(async (tx) => {
      if (status === "error") await scopeRefund(tx, "error", message);
      await finish(tx, assistantId, text, record);
      if (job.lockHeld) await releaseTurn(tx, input.projectId, finalStatus);
      await job.complete(tx, status, message);
    }).then(() => settleRefund(true), (e) => { settleRefund(false); throw e; });
  }

  /** First run: record the prompt, create the reply, build the context. Saved once. */
  async function runSetup(): Promise<TurnSetup> {
    const [project] = await db.select().from(projects).where(eq(projects.id, input.projectId)).limit(1);
    // A resumed-before-setup run sees "building"; the status from before the turn is unknown
    // then, and "draft" is the safe fallback.
    finalStatus = project.status === "building" ? "draft" : project.status;

    // The user's message: answer a queued one, or record the new prompt.
    let request = input.prompt?.trim() ?? "";
    let userMessageId = input.userMessageId;
    let isIntake = input.intake === true;
    let think = false;
    let choice: ModelMode = "auto";
    if (userMessageId) {
      const [m] = await db
        .select()
        .from(messages)
        .where(and(eq(messages.id, userMessageId), eq(messages.projectId, input.projectId)))
        .limit(1);
      request = m?.content ?? request;
      isIntake = isIntake || (m?.meta as { intake?: boolean } | null)?.intake === true;
      think = (m?.meta as { think?: boolean } | null)?.think === true;
      choice = modelMode(m?.meta?.modelMode);
      // The chat is ordered by time: a prompt queued behind other turns moves to the moment
      // its own turn starts, so its reply sits right under it (seen live with 3 queued prompts).
      await db.update(messages).set({ status: "done", createdAt: new Date() }).where(eq(messages.id, userMessageId));
    } else {
      const [m] = await db
        .insert(messages)
        .values({ projectId: input.projectId, role: "user", content: request, status: "done", meta: { mode: input.mode } })
        .returning({ id: messages.id });
      userMessageId = m.id;
    }

    // The reply message: reused when an earlier attempt of this job already created it.
    const existing = job.resume?.assistantMessageId;
    if (existing) {
      assistantId = existing;
      await db.update(messages).set({ content: "", status: "streaming", meta: record as unknown as Record<string, unknown> }).where(eq(messages.id, existing));
    } else {
      assistantId = await job.commit(async (tx) => {
        const [assistant] = await tx
          .insert(messages)
          .values({ projectId: input.projectId, role: "assistant", content: "", status: "streaming", meta: record as unknown as Record<string, unknown> })
          .returning({ id: messages.id });
        await job.setAssistant(tx, assistant.id);
        return assistant.id;
      });
    }
    record.jobId = job.jobId;
    if (job.decision && job.decision.chargedMicro) {
      const {model,response,chargedMicro} = job.decision;
      addTokens((record.tokens ??= []),"classification",{model,inputTokens:response.usage.input_tokens,outputTokens:response.usage.output_tokens,cachedInputTokens:0});
      if(funding==="platform") record.sponsoredMicro=(record.sponsoredMicro??0)+(chargedMicro??0);
      else record.chargedMicro+=chargedMicro??0;
      emit({type:"usage",chargedMicro: funding==="platform" ? 0 : chargedMicro??0,totalChargedMicro:record.chargedMicro,model,inputTokens:response.usage.input_tokens,outputTokens:response.usage.output_tokens,cachedInputTokens:0});
    }
    emit({ type: "start", messageId: assistantId, mode: input.mode });

    let files = job.draft?.baseVersion === project.currentVersion ? job.draft.files : await loadFiles(db, input.projectId);
    const firstBuild = project.currentVersion === 0;
    files = withKitHelpers(Object.keys(files).length === 0 ? starterFiles(project.chainId) : withStarterHelpers(files, project.chainId));
    if (firstBuild && !isIntake) Object.assign(files, templateImageFiles(project.templateId));
    // Uploaded assets: the platform-owned module is refreshed before the workspace snapshot,
    // so a new upload alone doesn't count as an edit.
    const assetStore = deps.assets ?? dbAssetStore(db);
    const assets = await assetStore.list(input.projectId);
    const names = assets.filter((a) => a.kind !== "reference").map((a) => a.name);
    if (assets.length) files[ASSETS_MODULE] = assetsModule(assets);
    else delete files[ASSETS_MODULE];

    // Plan first (D32): the request and nothing else. No project files, history or images, so the
    // questions stay cheap; the images wait, unattached, for the build.
    if (isIntake) {
      const result: TurnSetup = {
        v: TURN_SETUP_VERSION,
        ...(job.decision ? {decision:job.decision} : {}),
        assistantId,
        userMessageId,
        request,
        firstBuild,
        intake: true,
        ...(choice !== "auto" ? { modelMode: choice } : {}),
        priorStatus: finalStatus,
        assetNames: names,
        chainId: project.chainId,
        contractOptions: {},
        baseFiles: files,
        prefix: [{ role: "user", content: intakeContext(request, assets, job.decision) }],
        imageAssetIds: [],
        recordAtStart: structuredClone(record),
        text,
      };
      await job.commit((tx) => job.saveSetup(tx, result));
      return result;
    }

    // The plan's answers carry into every later turn. The first build also gets the palette, in
    // place before the model reads the page.
    const chat = await db.select({ id: messages.id, role: messages.role, meta: messages.meta }).from(messages).where(eq(messages.projectId, input.projectId)).orderBy(asc(messages.createdAt));
    const latest = latestIntake(chat);
    const brief = planBrief(latest, firstBuild);
    const appInfo = input.mode === "build" ? miniAppInfo(latest, project.name) : undefined;
    // Harness v2 (D152) is every build's harness. Decided here and saved with the setup, so a turn that began
    // on v1 before this shipped resumes on v1.
    const v2 = input.mode === "build" && usesHarnessV2();
    // Plan mode may ask its own questions, but never twice in a row (D103). This turn's own messages are already in the chat.
    const canAsk = input.mode === "plan" && !askedJustBefore(chat.filter((m) => m.id !== assistantId && m.id !== userMessageId));
    const chosenPalette = firstBuild ? paletteById(brief.paletteId) : undefined;
    if (chosenPalette && files["public/index.html"] !== undefined) files["public/index.html"] = applyPalette(files["public/index.html"], chosenPalette);
    // D176: an uploaded logo is the tab icon unless the app already sets one.
    if (input.mode === "build" && files["public/index.html"] !== undefined) files["public/index.html"] = withLogoIcon(files["public/index.html"], assets);

    // Kits (D71): one the request clearly asks for is on before the builder starts, so its packages and
    // starter files are there even if the builder forgets to ask. In place before the workspace
    // snapshot, like an upload's module, so it doesn't count as an edit by itself.
    const all = await conversation(db, input.projectId, [userMessageId, assistantId]);
    // On a first build the request is often just "Start building" (the plan-first questions came first, D32),
    // so what the person asked for is in their earlier messages: those words count too. Later turns go by
    // the request alone, so a word from long ago doesn't turn a kit on.
    const kitWords = [request, brief.answerWords, ...(firstBuild ? all.filter((m) => m.role === "user").map((m) => m.content) : [])].join("\n");
    const scopedDelivery = job.deliveryIndex !== undefined ? (await db.select().from(buildDeliveries).where(eq(buildDeliveries.projectId, input.projectId)))[0]?.plan : undefined;
    const localOnly = scopedDelivery && scopedDelivery.milestones[job.deliveryIndex!]?.id !== "payments";
    if (localOnly && firstBuild) {
      // Keep legacy contract work in its source draft; it must not block the first local interface.
      for (const path of Object.keys(files)) if (path.startsWith("contracts/") || path.startsWith(PLATFORM_DIR)) delete files[path];
    }
    // v2 (D152): capability kits (motion, dashboard) are the builder's choice, not turned on by request words.
    const intent = job.decision;
    const kitFeatures = { "game-2d":"game", "three-d":"threeD", "mini-app":"miniPay", "dao-vault":"vault", "dashboard":"dashboard", "motion":"motion" } as const;
    const candidates = () => intent ? Object.entries(kitFeatures)
      .filter(([,feature])=>intent.signals[feature] === "requested")
      .map(([id])=>kitById(id)!).filter(k=>k && !kitsOf(files).some(active=>active.id === k.id)) : detectKits(kitWords, files);
    const newKits = input.mode === "build" ? candidates().filter((k) => (!localOnly || !Object.keys(k.files).some((p) => p.startsWith("contracts/"))) && !(v2 && V2_OPTIONAL_KITS.includes(k.id))) : [];
    // A Yes to the plan's MiniPay question (D88) turns the MiniPay kit on, whatever its words.
    const miniAppKit = kitById("mini-app");
    if (input.mode === "build" && intent?.signals.miniPay !== "excluded" && brief.miniPay && miniAppKit && !kitsOf(files).includes(miniAppKit) && !newKits.includes(miniAppKit)) newKits.push(miniAppKit);
    // A game with a leaderboard that works in MiniPay (D93): MiniPay allows no sign-in signature, so its
    // players post to the leaderboard contract. That means a deploy, so only these games get it.
    const willHave = (id: string) => kitsOf(files).some((k) => k.id === id) || newKits.some((k) => k.id === id);
    // A game template (D114): on the first build, the plan's pick brings a working game and the kits it needs.
    // Before the board and shop rules below, which ask whether the games kit will be on.
    const gameTemplate = input.mode === "build" && firstBuild && !job.draft ? gameTemplateById(brief.gameTemplate) : undefined;
    for (const id of gameTemplate?.kits ?? []) {
      const kit = kitById(id);
      if (kit && !willHave(id)) newKits.push(kit);
    }
    // A 3D game (D113) gets the game kit too: its probe, building blocks, sound, leaderboard and shop work in a
    // Scene3D the same way, so "a 3D maze game" isn't left without them just because its words missed the 2D list.
    const game2dKit = kitById("game-2d");
    if (input.mode === "build" && game2dKit && willHave("three-d") && !willHave("game-2d") && wants(intent, "game", () => isGameRequest(kitWords))) newKits.push(game2dKit);
    const boardKit = kitById("game-board");
    if (input.mode === "build" && intent?.signals.leaderboard !== "excluded" && brief.leaderboard && boardKit && willHave("game-2d") && willHave("mini-app") && !willHave("game-board")) newKits.push(boardKit);
    // A game that sells things (D95): the tested G$ shop, by the words of the request or the plan's answers.
    const shopKit = kitById("game-shop");
    if (input.mode === "build" && shopKit && willHave("game-2d") && !willHave("game-shop") && wants(intent, "shop", () => SHOP_WORDS.test(kitWords))) newKits.push(shopKit);
    // A gallery template is a designed page (D60): it gets the motion kit (D84) whatever its words say.
    const motionKit = kitById("motion");
    if (input.mode === "build" && firstBuild && motionKit && templateBriefFor(project.templateId) && !newKits.includes(motionKit)) newKits.push(motionKit);
    if (localOnly) for (let n = newKits.length - 1; n >= 0; n--) if (Object.keys(newKits[n].files).some((p) => p.startsWith("contracts/"))) newKits.splice(n, 1);
    for (const kit of newKits) files = withKit(files, kit);
    if (newKits.length) log(`kits: turned on ${newKits.map((k) => k.id).join(", ")} for this request`);
    if (gameTemplate) {
      files = withGameTemplate(files, localOnly ? { ...gameTemplate, kits: gameTemplate.kits.filter((id) => !Object.keys(kitById(id)?.files ?? {}).some((p) => p.startsWith("contracts/"))) } : gameTemplate);
      log(`game template: started from ${gameTemplate.id}`);
    }
    if (firstBuild && !job.draft) Object.assign(files, designTemplateFiles(project.templateId));
    const kitsOn = kitsOf(files);
    const kitsBlock = kitsOn.length
      ? [
          `Kits on for this project: ${kitsOn.map((k) => `${k.id} (${k.title})`).join(", ")}. Their packages are installed and their starter files are in the project. Follow each kit's guide (read_guide ${kitsOn.map((k) => `"${kitGuideName(k.id)}"`).join(", ")}).`,
          ...newKits.map((k) => `<guide name="${kitGuideName(k.id)}">\n${k.guide}\n</guide>`),
        ].join("\n\n")
      : "";

    const history: ChatMessage[] = all.slice(-HISTORY_WINDOW).map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
    let memoryResult: { fallback: boolean; outputTokens: number; chars: number } | null = null;
    // The memory call's usage and the new memory are committed together: a crash in between
    // re-runs the call on resume, unbilled the first time, never billed twice.
    const memoryUsage: Array<Extract<ModelEvent, { type: "usage" }>> = [];
    const memory = await updateMemory(model, (project.memory as Memory | null) ?? null, all, (ev) => void memoryUsage.push(ev), (r) => (memoryResult = r));
    const advanced = memory.upTo > ((project.memory as Memory | null)?.upTo ?? 0);
    if (memoryUsage.length || advanced) await job.commit(async (tx) => {
      for (const [n, ev] of memoryUsage.entries()) {
        const cost = await recordUsage(tx, {
          userId: input.userId,
          projectId: input.projectId,
          messageId: assistantId,
          callId: ev.callId || `${assistantId}:memory:${n}`,
          model: ev.model,
          inputTokens: ev.inputTokens,
          outputTokens: ev.outputTokens,
          cachedInputTokens: ev.cachedInputTokens,
          cacheWriteTokens: ev.cacheWriteTokens,
          funding,
          jobId: job.jobId,
        });
        if (funding === "platform") record.sponsoredMicro = (record.sponsoredMicro ?? 0) + cost.chargedMicro;
        else record.chargedMicro += cost.chargedMicro;
        addTokens((record.tokens ??= []), "memory", ev);
      }
      if (advanced) await tx.update(projects).set({ memory }).where(eq(projects.id, input.projectId));
    });
    if (advanced) {
      // Output tokens and fallback are logged so empty replies (thinking on) can be measured.
      // Assigned in the callback above, which TypeScript can't see.
      const r = memoryResult as { fallback: boolean; outputTokens: number; chars: number } | null;
      const how = r ? `; model reply ${r.chars} chars, ${r.outputTokens} output tokens${r.fallback ? ", unusable: kept the user's words instead" : ""}` : "";
      log(`memory: ${memory.upTo} older messages summarised, ${memory.decisions.length} decisions kept${how}`);
    }

    const upgradeable = await isUpgradeableProject(db, input.projectId);
    const ctx = contextWithPicks({
      relevantFiles: intent?.reusedFrom ? undefined : intent?.relevantFiles,
      files,
      request,
      // Evals only: shrink the budget to exercise search on a mid-size project (HARNESS.md).
      budgetChars: Number(process.env.GOODBUILD_CONTEXT_BUDGET) || undefined,
      recent: await lastChanged(db, input.projectId, assistantId),
      history: history.map((m) => String(m.content)).join("\n"),
      lastSuggestions: await lastSuggestions(db, input.projectId, assistantId),
      assets: assetManifest(assets),
      memory: memoryBlock(memory),
      deployments: [upgradeable ? upgradeableRules(await liveStorage(db, project)) : "", deploymentsBlock(await loadDeployedAddresses(db, input.projectId), { upgradeable })].filter(Boolean).join("\n\n"),
      plan: [scopedDelivery && job.deliveryIndex !== undefined ? deliveryContext(scopedDelivery, job.deliveryIndex) : "", job.draft?.diagnostics ? `Previous attempt diagnostics: ${job.draft.diagnostics}` : "", brief.text, firstBuild ? templateBriefFor(project.templateId) : "", gameTemplate ? `${gameTemplate.brief}\n${TEMPLATE_MENU_NOTE}\n${TEMPLATE_MINIPAY_NOTE}` : "", kitsBlock].filter(Boolean).join("\n\n"),
      targetChain: project.chainId === 42220 ? "Celo Mainnet (42220)" : project.chainId === 11142220 ? "Celo Sepolia (11142220)" : `Unsupported chain ${project.chainId}`,
    });
    log(`context: ${ctx.picks.length} of ${Object.keys(files).length} files in full (${ctx.picks.map((p) => p.path.split("/").pop()).join(", ")})`);
    // Design references the model hasn't seen yet go in as images, once; the manifest keeps
    // their text spec for later turns. They are marked seen only when this turn commits, so a
    // stopped or failed turn shows them again next time.
    const fresh = (await assetStore.unattached(input.projectId)).slice(0, MAX_IMAGES_PER_TURN);
    images = await loadImages(assetStore, input.projectId, fresh.map((a) => a.id));
    if (images.length) log(`attached ${plural(images.length, "design reference")}: ${fresh.map((a) => a.name).join(", ")}`);
    const imageAssetIds = images.length ? fresh.map((a) => a.id) : [];

    // G$ anywhere in this project's prompts means the G$ ERC-20, never native CELO.
    const userText = [request, brief.answerWords, ...history.filter((m) => m.role === "user").map((m) => String(m.content))].join("\n");
    const prefix: SavedMessage[] = [
      // History messages are plain text (built above from message content).
      ...(history as SavedMessage[]),
      { role: "user", content: imageAssetIds.length ? [{ type: "text", text: ctx.text }, ...imageAssetIds.map((assetId) => ({ type: "asset-image" as const, assetId }))] : ctx.text, cache: true },
    ];
    if (v2) log("harness: v2 (D152)");
    const result: TurnSetup = {
      v: TURN_SETUP_VERSION,
        ...(job.decision ? {decision:job.decision} : {}),
      assistantId,
      userMessageId,
      request,
      firstBuild,
      ...(canAsk ? { canAsk } : {}),
      ...(input.mode === "build" && chosenPalette ? { paletteId: chosenPalette.id } : {}),
      ...(input.mode === "build" && firstBuild && brief.customColours ? { customColours: true } : {}),
      priorStatus: finalStatus,
      assetNames: names,
      chainId: project.chainId,
      contractOptions: { ...(project.chainId === 42220 ? { mainnet: true } : {}), gdToken: intent?.signals.gd === "excluded" ? false : intent?.signals.gd === "requested" || mentionsGd(userText), allowNative: intent?.signals.native === "excluded" ? false : intent?.signals.native === "requested" || mentionsNativeCelo(userText), ...(upgradeable ? { upgradeable } : {}), ...(v2 ? { allowRequire: true } : {}) },
      baseFiles: files,
      prefix,
      imageAssetIds,
      recordAtStart: structuredClone(record),
      text,
      ...(appInfo ? { appInfo } : {}),
      ...(v2 ? { harness: "v2" as const, focused: true as const } : {}),
      ...(think ? { think: true } : {}),
      ...(choice !== "auto" ? { modelMode: choice } : {}),
    };
    await job.commit((tx) => job.saveSetup(tx, result));
    return result;
  }

  async function markImagesAttached(tx: Db, s: TurnSetup) {
    if (!s.imageAssetIds.length) return;
    await (deps.assets ?? dbAssetStore(tx)).markAttached(input.projectId, s.imageAssetIds, assistantId);
  }
}

/** Whether a wallet milestone is done (verified or not): later builds then check the wallet still connects (D162). */
function walletDelivered(plan: DeliveryPlan): boolean {
  return Boolean(plan.verified?.includes("wallet") || plan.milestones.slice(0, plan.completed).some((m) => m.id === "wallet"));
}

/** What a phase may do (D152): which files it may write, a tool that ends it, its own round limit. */
interface PhaseOptions {
  /** A reason to refuse writing this path, or null to allow it. */
  gate?: (path: string) => string | null;
  /** A tool whose success ends the phase (the spec call ends at write_spec). */
  endOn?: string;
  maxRounds?: number;
}

const EDIT_TOOLS = ["create_file", "edit_file", "delete_file", "rename_file"];
/** v2 (D163): rounds one fix attempt may take. A fix is a few edits and a check; more means it is going round in circles. */
const FIX_MAX_ROUNDS = 12;
/** v2's rolling trim inside one pass (D162): every this many rounds... */
const TRIM_EVERY = 8;
/** ...everything but the last this many rounds is trimmed. */
const KEEP_ROUNDS = 4;
const CHECK_BUDGET_USED = "The check time for this turn is used up. Finish the work and reply; GoodBuild checks everything again when you're done.";
const CONTRACTS_ONLY = "This is the contracts phase: write only files under contracts/ (the contracts, contracts/test/ and contracts/deploy.json). The front end is written next.";
const FRONT_END_NO_CONTRACTS = "The contracts were written and tested in the contracts phase, so contracts/ can't change now. If a contract needs a change, say what in your reply.";

function hasContractsIn(files: Record<string, string>): boolean {
  return Object.keys(files).some((p) => p.startsWith("contracts/") && p.endsWith(".sol"));
}

function stringArg(call: ToolCall, name: string): string {
  try {
    const v = (JSON.parse(call.arguments || "{}") as Record<string, unknown>)[name];
    return typeof v === "string" ? v : "";
  } catch {
    return "";
  }
}

function contractsPhaseMessage(spec: AppSpec, templates: ContractTemplate[]): string {
  const brief = templatesBrief(templates);
  return `CONTRACTS. Write the contracts in the spec, and nothing else yet: contracts/<Name>.sol for each; contracts/test/<Name>.t.sol for each one that holds, moves, sells or swaps value (read_guide "contract-tests"), with a test for every invariant, a test for every function people can call, and a fuzz test (one that takes an amount) for the money going in and out; and contracts/deploy.json. Then run_tests, and fix until every test passes. Fix the contract when it misbehaves; change a test only when its expectation is wrong. When they pass, stop with a one-line note: another model writes the front end next, from the spec and the compiled ABI.

${brief ? `\n${brief}\n` : ""}
Contracts in the spec:
${JSON.stringify(spec.contracts, null, 2)}`;
}

function frontEndPhaseMessage(spec: AppSpec, contractNames: string[]): string {
  const contracts = contractNames.length
    ? `\nThe contracts are written, tested and compiled: import { <Name>Abi, <Name>Address } from "./contracts" for ${contractNames.join(", ")} (read src/contracts/<Name>.ts for the exact functions). Don't change contracts/; if one is wrong, say so in your reply.`
    : "";
  return `FRONT END. Build what the spec describes, completely: every page, element and flow, in its visual direction.${contracts}
The acceptance flows in the spec will be run in a real browser against what you build, so use the wording and roles they name. Check your work with open_app (each page) and run_acceptance before you reply.

The spec (${SPEC_PATH}):
${JSON.stringify(spec, null, 2).slice(0, 12_000)}`;
}

/**
 * Whether a v2 turn runs the spec step (D152). The planner plans once per app (owner, 21 Nov 2026): a later
 * milestone reuses the spec and plans again only when it brings contracts the spec doesn't have yet. Outside
 * milestones, a change to the contracts re-plans.
 */
export function wantsSpec(o: { spec: AppSpec | null; milestone: boolean; contractsAllowed: boolean; hasContracts: boolean; firstBuild: boolean; contractChange?: boolean; request: string }): boolean {
  const contractChange = o.hasContracts && (o.contractChange ?? CONTRACT_WORK.test(o.request));
  if (!o.spec) return o.milestone || o.firstBuild || contractChange;
  return o.milestone ? o.contractsAllowed && !o.spec.contracts.length : contractChange;
}

/**
 * v2's fixes since D165 (owner, 21 Nov 2026: "Sonnet is crazy expensive", "for stubborn build errors, we can
 * activate" it): DeepSeek fixes everything first. Only when the same problems came back after its fix does the
 * one fresh, different-way attempt go to Sonnet. That attempt happens at most once a build (the fix loop stops
 * on a second repeat), so a build pays for one Sonnet fix at most.
 */
export function fixTierV2(sameProblemsAgain: boolean): ModelTier {
  return sameProblemsAgain ? TIER_FOR.stubborn : TIER_FOR.build;
}

/**
 * On a paid job, every live model call is checked first (D49): its hold must cover the most the call
 * could be charged, extended from the rest of the balance if it can be. Otherwise the build stops here,
 * before paying for a call it can't cover, and ends like any failed build, which returns the hold. It
 * wraps the client so that nothing can miss it: the build, fix and wrap-up calls, the memory call and a
 * retry. Saved responses replayed after a crash never reach the model, so they never reach this.
 */
function checkedAgainstHold(model: ModelClient, job: TurnJobContext): ModelClient {
  if (!["paid", "platform"].includes(job.funding ?? "") || !job.jobId) return model;
  const jobId = job.jobId;
  return {
    async *stream(request) {
      const worst = worstCaseCallMicro(MODEL_IDS[request.tier], request);
      if (job.funding === "platform") {
        if (!(await job.commit((tx) => sponsorshipCanCall(tx, jobId, worst)))) throw new SponsorshipExhaustedError();
      } else if (!(await job.commit((tx) => request.strictClaude ? ensureHold(tx, jobId, worst) : ensureHoldKeepGoing(tx, jobId, worst)))) throw new OutOfCreditsError();
      yield* model.stream({ ...request, ...(job.funding === "platform" ? { noRetries: true } : {}) });
    },
  };
}

function rethrowLease(error: unknown): never | void {
  if (error instanceof LeaseLostError) throw error;
}

/** Design references as model image parts (rasterised for the vision call). */
async function loadImages(store: AssetStore, projectId: string, ids: string[]): Promise<UserPart[]> {
  const out: UserPart[] = [];
  for (const id of ids) {
    const full = await store.get(projectId, id);
    if (full) out.push({ type: "image", ...(await visionImage(full.bytes, full.mime)) });
  }
  return out;
}

/** Saved messages back to model messages: asset references become the images loaded for them. */
function rehydrate(prefix: SavedMessage[], images: UserPart[]): ChatMessage[] {
  let next = 0;
  return prefix.map((m) => {
    if (m.role !== "user" || typeof m.content === "string") return m as ChatMessage;
    const content: UserPart[] = m.content.map((p) => (p.type === "asset-image" ? images[next++] : p)).filter(Boolean);
    return { ...m, content };
  });
}

async function runChecks(
  files: Record<string, string>,
  compile: typeof checkContracts,
  lint: typeof checkApp,
  step: (s: Step) => void,
  log: (l: string) => void,
  /** A fix attempt's number, or a name for a check the builder asked for: it keeps the step ids apart. */
  attempt: number | string,
  contractOptions: ContractCheckOptions = {},
  runTests: typeof runContractTests = runContractTests,
  /** Stop point: solc and the test EVM can't be interrupted mid-run, so check before each. */
  stopIfRequested: () => void = () => undefined,
  /** The run check (D67), when this server has it on. */
  open?: (files: Record<string, string>) => ReturnType<typeof runCheck>,
  /** The type check (D68), when this server has it on. */
  types?: { run: typeof typeCheck; enforce: boolean },
): Promise<CheckReport> {
  const suffix = attempt ? `:${attempt}` : "";
  const hasContracts = Object.keys(files).some((p) => p.startsWith("contracts/") && p.endsWith(".sol"));
  let contracts: CheckReport = { ok: true, errors: [], warnings: [], contracts: [] };
  if (hasContracts) {
    stopIfRequested();
    step({ id: `compile${suffix}`, label: "Compiling contracts", status: "running" });
    contracts = await compile(files, contractOptions);
    const version = contracts.compilerVersion?.split("+")[0] ?? "";
    for (const c of contracts.contracts) log(`✓ solc ${version} · ${c.name} · ${(c.bytecodeBytes / 1024).toFixed(1)} kB bytecode`);
    for (const e of contracts.errors.slice(0, 3)) log(`✗ ${e.file.split("/").pop()}${e.line ? `:${e.line}` : ""} ${e.message}`);
    step({
      id: `compile${suffix}`,
      label: `Compiling with solc ${version || "0.8.28"}`,
      detail: contracts.ok
        ? `0 errors · ${plural(contracts.warnings.length, "warning")}`
        : `${plural(contracts.errors.length, "error")}: ${firstIssue(contracts.errors)}`,
      status: contracts.ok ? "done" : "error",
    });
  }
  if (hasContracts && contracts.ok && contracts.tests?.length) {
    stopIfRequested();
    step({ id: `test${suffix}`, label: "Testing contracts", status: "running" });
    const { results, issues } = await runTests(contracts);
    const passed = results.filter((r) => r.ok).length;
    for (const r of results) log(`${r.ok ? "✓" : "✗"} ${r.contract}.${r.test}${r.ok ? "" : `: ${r.reason}`}`);
    if (!results.length) for (const i of issues) log(`✗ ${i.message}`);
    contracts = { ...contracts, ok: issues.length === 0, errors: [...contracts.errors, ...issues] };
    step({
      id: `test${suffix}`,
      label: "Testing contracts",
      detail: issues.length ? `${plural(issues.length, "failure")}: ${issues[0].message.slice(0, 120)}` : `${plural(passed, "test")} passed in a local EVM`,
      status: issues.length ? "error" : "done",
    });
  }
  stopIfRequested();
  step({ id: `app${suffix}`, label: "Checking the app", status: "running" });
  const app = lint(files);
  for (const e of app.errors.slice(0, 3)) log(`✗ ${e.file.split("/").pop()}${e.line ? `:${e.line}` : ""} ${e.message}`);
  if (app.ok) log("✓ app checks passed");
  step({
    id: `app${suffix}`,
    label: "Checking the app",
    detail: app.ok ? "imports and syntax ok" : `${plural(app.errors.length, "error")}: ${firstIssue(app.errors)}`,
    status: app.ok ? "done" : "error",
  });
  // Type-check and open the app only once everything before them passes: a build that doesn't
  // compile can't run, and those errors are cheaper to fix first. The two run side by side.
  let runtime: CheckIssue[] = [];
  let typed: CheckIssue[] = [];
  if ((open || types) && contracts.ok && app.ok) {
    stopIfRequested();
    // The app imports its contracts' ABIs from platform modules that are written at the end of the
    // turn. The checks get them now, with no addresses, as the app is before anything is deployed.
    const withContracts = withContractModules(files, contracts.contracts);
    if (types) step({ id: `types${suffix}`, label: "Checking types", status: "running" });
    if (open) step({ id: `run${suffix}`, label: "Opening the app", status: "running" });
    const [typeResult, runResult] = await Promise.all([types?.run(withContracts), open?.(withContracts)]);
    if (typeResult && types) {
      typed = typeResult.issues;
      log(`${!typeResult.ran ? "·" : typed.length ? (types.enforce ? "✗" : "!") : "✓"} type check: ${typeResult.note}${typed.length && !types.enforce ? ", noted, not blocking" : ""} (${(typeResult.ms / 1000).toFixed(1)}s)`);
      for (const e of typed.slice(0, 3)) log(`${types.enforce ? "✗" : "!"} ${e.file.split("/").pop()}${e.line ? `:${e.line}` : ""} ${e.message.slice(0, 200)}`);
      step({
        id: `types${suffix}`,
        label: "Checking types",
        detail: !typeResult.ran ? "skipped" : typed.length ? `${plural(typed.length, "type error")}${types.enforce ? `: ${firstIssue(typed)}` : " noted"}` : "types are consistent",
        status: typed.length && types.enforce ? "error" : "done",
      });
    }
    if (runResult) {
      runtime = runResult.issues;
      log(`${!runResult.ran ? "·" : runtime.length ? "✗" : "✓"} run check: ${runResult.note} (${(runResult.ms / 1000).toFixed(1)}s)`);
      for (const e of runtime.slice(0, 3)) log(`✗ ${e.file.split("/").pop()} ${e.message}`);
      step({
        id: `run${suffix}`,
        label: "Opening the app",
        detail: !runResult.ran ? "skipped" : runtime.length ? `${plural(runtime.length, "problem")}: ${firstIssue(runtime)}` : "it runs",
        status: runtime.length ? "error" : "done",
      });
    }
  }
  const blocking = types?.enforce ? typed : [];
  // The live-values rule (D159): notes for the builder, never blocking.
  const live = liveValueIssues(files);
  if (live.length) {
    log(`! live values: ${plural(live.length, "note")}, not blocking`);
    for (const e of live.slice(0, 3)) log(`! ${e.file.split("/").pop()}${e.line ? `:${e.line}` : ""} ${e.message.slice(0, 160)}`);
  }
  const notes = [...(typed.length && !types?.enforce ? typed : []), ...live];
  return {
    ok: contracts.ok && app.ok && runtime.length === 0 && blocking.length === 0,
    errors: [...contracts.errors, ...app.errors, ...blocking, ...runtime],
    warnings: contracts.warnings,
    contracts: contracts.contracts,
    compilerVersion: contracts.compilerVersion,
    // Where the contracts take in other people's money (D284 reads it).
    ...(contracts.custody?.length ? { custody: contracts.custody } : {}),
    // Type errors in "warn" mode and live-value notes: shown to the builder when it asks, never held against the build.
    ...(notes.length ? { notes } : {}),
  };
}

/** The app as the checks see it: with its contracts' ABI modules, which are otherwise written at the end of the turn. */
function withContractModules(files: Record<string, string>, contracts: CheckReport["contracts"]): Record<string, string> {
  const out = { ...files };
  for (const c of contracts) out[`${PLATFORM_DIR}${c.name}.ts`] = contractModule(c.name, c.abi, {});
  if (contracts.length) out[`${PLATFORM_DIR}index.ts`] = contractsIndex(contracts.map((c) => c.name));
  return out;
}

/**
 * The finished page at phone and computer width, as images for the review (D87), and what each one
 * shows. A 2D game's phone pictures are its start screen and a moment into play (D93). Empty when the
 * run check couldn't take them.
 */
async function screenshots(open: typeof runCheck, files: Record<string, string>, report: CheckReport, options: { assets: string[]; chainId?: number }): Promise<{ parts: UserPart[]; pictures?: string[] }> {
  const result = await open(withContractModules(files, report.contracts), { ...options, screenshots: true });
  if (!result.ran || result.issues.length || !result.screenshots?.length) return { parts: [] };
  const parts: UserPart[] = [];
  // High detail (D162): the reviewer judges text size and contrast.
  for (const shot of result.screenshots) parts.push({ type: "image", ...(await reviewImage(shot.png, shot.width)), detail: "high" });
  const game = result.screenshots.some((s) => s.shows);
  const pictures = game
    ? result.screenshots.map((s) => (s.shows === "start" ? "the game's start screen on a phone (375px), before Play" : s.shows === "playing" ? "the same game on a phone about two seconds after Play, while it runs" : `the page ${s.width}px wide (a computer), later on`))
    : undefined;
  return { parts, pictures };
}

/** A fingerprint of the project's files, to tell whether anything changed between two checks. */
function filesKey(files: Record<string, string>): string {
  const hash = createHash("sha256");
  for (const path of Object.keys(files).sort()) hash.update(path).update("\0").update(files[path]).update("\0");
  return hash.digest("hex");
}

/**
 * The chips on the latest earlier reply. They aren't in the reply text, so the context
 * block names them and "yes" or "the second one" has a referent. (Put in the user-side
 * context, not appended to the assistant's history, so the model doesn't copy the format.)
 */
async function lastSuggestions(db: Db, projectId: string, exclude: string): Promise<string[]> {
  const rows = await db.select().from(messages).where(eq(messages.projectId, projectId)).orderBy(asc(messages.createdAt));
  const last = rows.filter((m) => m.role === "assistant" && m.id !== exclude).at(-1);
  return (last?.meta as { suggestions?: string[] } | null)?.suggestions ?? [];
}

/** Every user prompt and assistant reply with text, oldest first (the window and memory split it). */
async function conversation(db: Db, projectId: string, exclude: string[]): Promise<MemoryMessage[]> {
  const rows = await db.select().from(messages).where(eq(messages.projectId, projectId)).orderBy(asc(messages.createdAt));
  return rows
    .filter((m) => !exclude.includes(m.id) && (m.role === "user" || m.role === "assistant") && m.content.trim() && !["queued", "cancelled"].includes(m.status))
    .map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));
}

/** Files the previous turn changed: likely what a follow-up is about. */
async function lastChanged(db: Db, projectId: string, exclude: string): Promise<string[]> {
  const rows = await db.select().from(messages).where(eq(messages.projectId, projectId)).orderBy(asc(messages.createdAt));
  const last = rows.filter((m) => m.role === "assistant" && m.id !== exclude).at(-1);
  return ((last?.meta as { changes?: FileChange[] } | null)?.changes ?? []).map((c) => c.path);
}

async function finish(db: Db, id: string, text: string, record: TurnRecord) {
  const status = record.status === "error" ? "error" : record.status === "stopped" ? "stopped" : "done";
  await db
    .update(messages)
    .set({ content: text.trim(), status, meta: record as unknown as Record<string, unknown> })
    .where(eq(messages.id, id));
}

/** Extra build passes when the builder says the plan isn't finished (D138). MORE_BUILD_PASSES overrides; 0 turns it off. */
export const MORE_BUILD_PASSES = 2;

export function moreBuildPasses(env: Record<string, string | undefined> = process.env): number {
  const raw = env.MORE_BUILD_PASSES;
  const value = Number(raw);
  return raw !== undefined && raw !== "" && Number.isSafeInteger(value) && value >= 0 ? Math.min(value, 5) : MORE_BUILD_PASSES;
}

const MORE_BUILD_MESSAGE =
  "Your last reply says the work isn't finished. Keep building now: write every part of the plan that is still missing, one file per create_file call, under about 250 lines each. Don't redo what's already written. When everything in the plan is written, reply to the user as instructed with what the app does now. If everything was already written, reply in one line that it's done.";

/**
 * A reply that says the plan isn't done yet (D138): "it isn't finished yet", "still to come are...", "the next
 * pass will add...". Phrases about the person's own next steps ("once you deploy") don't count.
 */
export function soundsUnfinished(reply: string): boolean {
  const t = reply.replace(/[’‘]/g, "'");
  return /\b(?:isn't|is not|aren't|are not|not yet|wasn't)\s+(?:yet\s+)?(?:finished|done|complete|ready|built|written)\b|\bstill to (?:come|do|build|write)\b|\b(?:next|another|second|following|later)\s+(?:pass|step|turn|round of work)\s+(?:will|to)\b|\b(?:still|yet) (?:need|needs|have|has) to (?:be )?(?:write|written|build|built|add|added|wire|wired)\b|\bhaven't (?:yet )?(?:written|built|added|wired)\b|\b(?:the )?remaining (?:parts|pieces|files|work|screens|pages)\b|\bpartially (?:built|done|written)\b|\bwork in progress\b/i.test(t);
}

/**
 * The app's name and one line for the MiniPay kit's MINI_APP (D138), from the plan card: a game's own name
 * and pitch, else the project's name and what the planner understood. Undefined with no usable name.
 */
export function miniAppInfo(intake: PlanIntake | null, projectName: string | null | undefined): MiniAppInfo | undefined {
  const game = intake?.game;
  const named = projectName && projectName !== "Untitled build" ? projectName : "";
  const name = (game?.name || named).trim();
  if (!name) return undefined;
  const tagline = firstSentence(game?.pitch || intake?.summary || "");
  const howTo = game ? ["Open the game in MiniPay.", "Tap Play to start a round.", sentence(game.loop)].filter(Boolean) : undefined;
  return { name, tagline, ...(howTo ? { howTo } : {}) };
}

function firstSentence(text: string): string {
  const t = text.trim().replace(/\s+/g, " ");
  const m = /^.+?[.!?](?=\s|$)/.exec(t);
  return (m ? m[0] : t).slice(0, 140);
}

/** "dodge, collect, survive" → "Dodge, collect, survive." */
function sentence(text: string): string {
  const t = text.trim().replace(/[.!?]+$/, "");
  return t ? `${t.charAt(0).toUpperCase()}${t.slice(1)}.` : "";
}

/**
 * D19 amendment: when the only failures are contract tests, the cheap model gets the first
 * fix attempt (TIER_FOR.testFix); anything else, or a later attempt, goes to TIER_FOR.fix.
 * A compile error inside a test file (contracts/test/) counts as a test failure (second D19
 * amendment, HARNESS.md E5: Sonnet's fix of one was $0.20 of a $0.26 build).
 */
export function fixTier(attempt: number, errors: CheckIssue[]): ModelTier {
  // Third D19 amendment (D68): type errors alone also get the cheap model first. They name the line and say what is wrong.
  const onlyTypes = errors.length > 0 && errors.every((i) => i.source === "types");
  // D138: missing kit wiring and placeholders ("paths": a footer, a route, MINI_APP) say exactly what to add.
  const onlySimple = errors.length > 0 && errors.every((i) => i.source === "types" || i.source === "paths");
  return attempt === 1 && (onlyTestFailures(errors) || onlyTypes || onlySimple) ? TIER_FOR.testFix : TIER_FOR.fix;
}

/** Every remaining error is a contract test failing or a test file that won't compile: nothing is wrong with the contract or the app themselves. */
export function onlyTestFailures(errors: CheckIssue[]): boolean {
  return errors.length > 0 && errors.every((i) => i.source === "test" || (i.source === "solc" && isTestFile(i.file)));
}

/** Track the best error count and how many attempts in a row failed to beat it. */
export function fixProgress(best: number, stalls: number, errorsNow: number): { best: number; stalls: number } {
  return errorsNow < best ? { best: errorsNow, stalls: 0 } : { best, stalls: stalls + 1 };
}

function onlySuggestions(calls: ToolCall[]): boolean {
  return calls.length > 0 && calls.every((c) => c.name === "suggest_next");
}

/** Words in a name: "GoalCard.tsx" → ["goal", "card"], "/my-goals" → ["my", "goals"]. Plurals lose their "s". */
/**
 * A milestone build's end in plain words (D164): a headline, what works (the builder's own list when it gave one)
 * and what comes later. The next step is the first suggestion, shown as the "Next" button.
 */
export function milestoneOutcome(o: { id: string; checked: boolean; later: string[]; works?: string[] }): { headline: string; works: string[]; later?: string; detail?: string } {
  const what = o.id === "interface" ? "Your app's screens are built" : o.id === "wallet" ? "Connecting a wallet works" : o.id === "multiplayer" ? "Playing with others is built" : o.id === "integrations" ? "Sign-in and saved data are built" : o.id === "payments" ? "Payments on Celo are built" : "This part is built";
  const headline = `${what}. ${o.checked ? "Try it in the preview." : "GoodBuild will try it again in a browser on your next change."}`;
  const names = o.later.map((id) => { const n = milestoneName(id); return n.charAt(0).toLowerCase() + n.slice(1); });
  const payments = o.later.includes("payments");
  const later = names.length
    ? `${names.join(", ").replace(/^./, (c) => c.toUpperCase())} ${names.length === 1 ? "comes" : "come"} next.${payments ? " Payments are off until then." : ""}`
    : o.id === "payments" ? "To take real payments, deploy your contract and sign from your wallet." : undefined;
  return { headline, works: o.works ?? [], ...(later ? { later } : {}) };
}

function nameWords(text: string): string[] {
  return text
    .replace(/\.[a-z]+$/i, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !["use", "app", "index", "main", "page", "the", "and", "for", "src", "components", "pages", "hooks", "lib"].includes(w))
    .map((w) => w.replace(/s$/, ""));
}

/**
 * The plan step a file write belongs to: the number the builder gave, else the step the file's name matches.
 * The name match stays on when Jev decided the build (D172): builders often leave the number out, and without it
 * the checklist sat on step 1 for the whole build.
 */
export function writtenPlanStep(steps: string[], path: string, given: unknown): number | undefined {
  const n = typeof given === "number" && Number.isInteger(given) && given > 0 && given <= steps.length ? given - 1 : undefined;
  return n ?? planStepFor(steps, path);
}

/**
 * The plan step a file belongs to (D164), by its name: "GoalList.tsx" matches "Goals: add and list savings goals".
 * Only the part before a step's colon (a page's route or a contract's name) or its first five words count, so
 * a file isn't matched to a step that merely mentions it. Undefined when nothing matches.
 */
export function planStepFor(steps: string[], path: string): number | undefined {
  const file = new Set(nameWords(path.split("/").pop() ?? path));
  if (!file.size) return undefined;
  const contract = /\.sol$/i.test(path);
  const at = steps.findIndex((s) => {
    const head = s.includes(":") ? s.slice(0, s.indexOf(":")) : s.split(/\s+/).slice(0, 5).join(" ");
    // A spec's contract step ("SavingsGoals: …") doesn't take the front end's files.
    if (s.includes(":") && !contract && /^[A-Z][a-z0-9]+[A-Z]\w*$/.test(head)) return false;
    return nameWords(head).some((w) => file.has(w));
  });
  return at < 0 ? undefined : at;
}

function toolLabel(call: ToolCall): string | null {
  let args: Record<string, unknown> = {};
  try {
    args = JSON.parse(call.arguments || "{}");
  } catch {
    /* label without args */
  }
  const path = typeof args.path === "string" ? args.path : "";
  const base = path.split("/").pop() ?? path;
  switch (call.name) {
    case "create_file":
    case "edit_file":
      return `Writing ${base}`;
    case "delete_file":
      return `Deleting ${base}`;
    case "read_guide":
      return `Reading the ${String(args.name ?? "")} guide`;
    case "rename_file":
      return `Renaming ${String(args.from ?? "").split("/").pop()}`;
    case "add_dependency":
      return `Adding ${String(args.name ?? "package")}`;
    case "add_kit":
      return `Adding the ${String(args.name ?? "")} kit`;
    default:
      return null; // set_plan, reads and listings aren't shown as steps
  }
}

/**
 * After a second failed edit of one file: its current text, so the next edit copies real lines. v2 (D162) sends a
 * long file's first lines numbered, not all of it: the note is re-sent with every later call of the pass.
 */
export function repeatedEditNote(file: string, v2: boolean): string {
  const advice = "Switch to a different search block or replace this file once with create_file. Do not repeat the failed edit.";
  if (!v2 || file.length <= 8_000) return `\nRepeated edit failure. Current file:\n${file}\nRead these exact contents. ${advice}`;
  const lines = file.split("\n");
  return `\nRepeated edit failure. The file has ${lines.length} lines; its first 120 are below. Read the part you are changing with read_file start_line and end_line and copy it exactly. ${advice}\n${readRange(file, 1, 120)}`;
}

/** What a person reads when a tool didn't work (D162): plain words; the build log keeps the details. */
export function plainToolFailure(result: string): string {
  if (/^Refused by the server/.test(result)) return "not part of this step, so it was skipped";
  if (/isn't on the allowed list/i.test(result)) return "that package isn't available, so the builder uses another way";
  return "didn't work the first time, so the builder tries another way";
}

function changeDetail(change?: FileChange): string | undefined {
  if (!change) return undefined;
  if (change.op === "delete") return "removed";
  if (change.op === "rename") return `from ${change.from}`;
  return `+${change.added}${change.removed ? ` −${change.removed}` : ""}`;
}

function firstLine(text: string): string {
  return text.trim().split(/\n+/)[0]?.slice(0, 300) ?? "";
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** "TipJar.sol:34 Expected ';'" for step details, kept short. */
function firstIssue(issues: CheckIssue[]): string {
  const e = issues[0];
  if (!e) return "";
  const where = `${e.file.split("/").pop()}${e.line ? `:${e.line}` : ""}`;
  const text = e.message.length > 90 ? `${e.message.slice(0, 89)}…` : e.message;
  return `${where} ${text}`;
}

/** A reply as people read it (D162): no em dashes, and no empty code boxes a model left behind. */
export function tidyReply(text: string): string {
  const lines = text.split("\n");
  const kept: string[] = [];
  let dropped = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*```[\w-]*\s*$/.test(lines[i])) {
      // A fence that opens a block: find where it closes. Only a block with nothing but blank lines in it goes.
      let j = i + 1;
      while (j < lines.length && !/^\s*```\s*$/.test(lines[j])) j++;
      if (j < lines.length && lines.slice(i + 1, j).every((l) => !l.trim())) {
        dropped = true;
        i = j;
        continue;
      }
      kept.push(...lines.slice(i, Math.min(j + 1, lines.length)));
      i = j;
      continue;
    }
    kept.push(lines[i]);
  }
  const out = dropped ? kept.join("\n").replace(/\n{3,}/g, "\n\n").trim() : text;
  return plainDashes(out);
}

/** Em dashes in a reply become commas (a spaced or unspaced dash between words). Replies only, never files. */
export function plainDashes(text: string): string {
  return text.replace(/\s*—\s*/g, ", ").replace(/, ,/g, ",");
}

function normalise(t: string): string {
  return t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Same text as an earlier reply, or contained in one (ignoring case, spacing, punctuation). */
export function isRepeat(reply: string, earlier: string[]): boolean {
  const r = normalise(reply);
  if (r.length < 12) return false;
  return earlier.some((e) => {
    const n = normalise(e);
    return n === r || n.includes(r);
  });
}
