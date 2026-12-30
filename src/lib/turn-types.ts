/**
 * Agent turn events and the record stored on each assistant message. Shared by the
 * server runner and the workspace UI (which replays the same events from the stream).
 */
export interface FileChange {
  path: string;
  op: "create" | "edit" | "delete" | "rename";
  added: number;
  removed: number;
  diff: string;
  from?: string;
}

export type TurnMode = "build" | "plan";

export interface Step {
  id: string;
  label: string;
  detail?: string;
  status: "running" | "done" | "error";
  /** The step this one is part of (a fix attempt's edits and checks): shown indented under it. */
  parent?: string;
  /** The plan step this work is for (D164): an index into the turn's plan, or the plan's length for "checking it works". */
  plan?: number;
}

/** One answer choice on a plan question. For a palette question the id is the palette's id. */
export interface PlanOption {
  id: string;
  label: string;
  detail?: string;
  recommended?: boolean;
}

export interface PlanQuestion {
  topic?: string;
  id: string;
  kind: "choice" | "palette";
  question: string;
  /** One to three words, for the summary list. */
  label: string;
  /** Several options can apply together. */
  multiple: boolean;
  options: PlanOption[];
}

export interface PlanAnswer {
  /** Ids of the options picked. */
  picks: string[];
  /** Their own words, from "Other". */
  other?: string;
}

/** The plan-first questions (D32), stored on the turn that asked them, with answers as they come. */
/** A game's pitch from the planner (D93), shown with the plan and given to the builder as the spec. */
export interface GameBrief {
  name: string;
  pitch: string;
  /** What you do over and over: "dodge, collect, survive". */
  loop: string;
  lose: string;
  harder: string;
  extras: string[];
  /** What kind of game (D115): things coming at you, moves on a board, or questions and turns. */
  style?: "action" | "puzzle" | "turns";
  /** The GoodBuild game template the first build starts from (D114), by id, and its name for the plan card. */
  template?: string;
  templateName?: string;
  /** D186: the one thing that makes it different from other games like it. */
  twist?: string;
  /** D186: how it looks and moves, in one line. */
  look?: string;
  /** D186: the moments that should feel good (a hit, a combo, a near miss). */
  feel?: string[];
  /** D186: two other takes on the same request, offered on the "Which version?" card. */
  alternatives?: GameConcept[];
}

/** D186: one take on a game, as the planner pitched it. The chosen one replaces the brief's own fields. */
export interface GameConcept {
  name: string;
  pitch: string;
  loop?: string;
  twist?: string;
  look?: string;
  style?: "action" | "puzzle" | "turns";
  template?: string;
  templateName?: string;
}

export interface PlanIntake {
  summary: string;
  questions: PlanQuestion[];
  answers: Record<string, PlanAnswer>;
  /** A game: the planner's pitch for it. */
  game?: GameBrief;
  /** A game whose request already asked for a leaderboard, so the card wasn't shown. */
  leaderboard?: boolean;
  /** Asked by Plan mode (D103): finishing the card drafts the plan, not the build. */
  for?: "plan";
}

export type TurnEvent =
  | { type: "start"; messageId: string; mode: TurnMode }
  | { type: "text"; delta: string }
  /** Replace the turn's text (used to drop a reply that repeated an earlier one). */
  | { type: "text_set"; text: string }
  | { type: "plan"; summary: string; steps: string[] }
  /** Next steps the user can click (Lovable-style chips), from the suggest_next tool. */
  | { type: "suggestions"; items: string[] }
  /** Plan-first questions for the person to answer; the turn ends after this (D32). */
  | { type: "questions"; intake: PlanIntake }
  | { type: "step"; step: Step }
  | { type: "log"; line: string }
  | { type: "file"; change: FileChange }
  | { type: "files"; files: Record<string, string> }
  | { type: "version"; number: number }
  | {
      type: "usage";
      chargedMicro: number;
      totalChargedMicro: number;
      /** Per-call detail, for evals and cost debugging. */
      model?: string;
      inputTokens?: number;
      outputTokens?: number;
      cachedInputTokens?: number;
    }
  | { type: "done"; status: "ready" | "needs_fix" | "answered" | "stopped"; summary: string }
  /** After a resumed run replays its saved progress: the turn so far, replacing what the client had (P18). */
  | { type: "snapshot"; text: string; record: TurnRecord }
  /** The job is waiting in the queue behind another turn (P18). */
  | { type: "queued"; position: number }
  | { type: "error"; message: string }
  /** Sent instead of a turn when one is already running for the project. */
  | { type: "busy" };

/** What an assistant message stores in `meta`, so the chat re-renders exactly after reload. */
export interface TurnRecord {
  kind: "turn";
  mode: TurnMode;
  plan?: { summary: string; steps: string[] };
  /** Clickable next steps shown under the reply. */
  suggestions?: string[];
  /** D184: this part finished, and the next one waits for credits (it starts by itself once they land). */
  waiting?: "credits";
  /** The waiting part's plain name ("Payments on Celo"). */
  waitingFor?: string;
  /** Plan-first questions and their answers (D32). */
  intake?: PlanIntake;
  steps: Step[];
  log: string[];
  changes: FileChange[];
  version?: number;
  chargedMicro: number;
  sponsoredMicro?: number;
  /** Credits handed back because the server refused the change for milestone scope and nothing was built (D153). */
  refundedMicro?: number;
  /**
   * D188, D189: a failed build's refund. "failed": refunded (refundedMicro, all or part of it). "streak": not refunded,
   * the last failures on this project were. "daily": not refunded, today's refunds are used up.
   */
  refundReason?: "failed" | "streak" | "daily";
  jobId?: string;
  draftSaved?: boolean;
  /** advanced: this build delivered a milestone that wasn't delivered before (D182 starts the next one from it). */
  delivery?: { title: string; remaining: string[]; demo: boolean; advanced?: boolean };
  /**
   * A finished build's end in plain words (D164): a one-sentence headline, what the person can do now (the
   * builder's short list from suggest_next), and what comes later. A milestone build fills in what it knows.
   */
  outcome?: { headline?: string; works: string[]; later?: string; /** The rest of the reply after the headline. */ detail?: string };
  status: "ready" | "needs_fix" | "answered" | "error" | "stopped";
  checks?: { errors: number; warnings: number };
  contracts?: Array<{ name: string; file: string; bytecodeBytes: number }>;
  error?: string;
  /** Why a needs_fix build stopped before its checks were done: "credits", it paused when the credit ran low and its files are a draft (D138). */
  paused?: "credits";
  /** Screenshot review of the preview right after this build (P17 visual check). */
  visualCheck?: VisualCheck;
  /** The builder's own look at the page on the server (D87). When it is here, the browser's visual check isn't run. */
  review?: PageReview;
  /** The second reader's look at contracts that hold money (D284): what is still open, for the contracts with this hash. */
  contractReview?: { hash: string; open: string[] };
  /** Tokens this build used, by step and model (D162). */
  tokens?: TokenRow[];
}

/** One step's tokens on one model (D162). */
export interface TokenRow {
  step: string;
  model: string;
  calls: number;
  input: number;
  cached: number;
  output: number;
}

export interface PageReview {
  /** Nothing needed fixing. */
  ok: boolean;
  /** What it saw, at most five. */
  issues: string[];
  /** The builder fixed them and the checks still pass. False: the page is as it was, and the person can ask. */
  fixed: boolean;
}

export interface VisualCheck {
  ok: boolean;
  /** Concrete visible defects, at most four. */
  issues: string[];
  /** Preview width the screenshot was taken at. */
  width: number;
  chargedMicro: number;
}

