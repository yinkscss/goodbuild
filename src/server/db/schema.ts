import { sql } from "drizzle-orm";
import { bigint, boolean, check, customType, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";

/**
 * Stage 1 schema (D8: project code and chat in our DB; app data on-chain).
 * The credits ledger is at the end of this file (D46), deployments are in deploy-schema.ts.
 */

/** Who pays for a model call or a build (MAINNET_PLAN.md section 5). Older rows are all `free`. */
export const FUNDING_SOURCES = ["free", "paid", "exempt", "platform"] as const;
export type FundingSource = (typeof FUNDING_SOURCES)[number];

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Lowercased 0x address. The user is keyed by wallet (AUTH.md Flow 4). */
  wallet: text("wallet").notNull().unique(),
  /** D10 attestations, captured on first sign-in. */
  ageOk: boolean("age_ok").notNull().default(false),
  countryOk: boolean("country_ok").notNull().default(false),
  attestedAt: timestamp("attested_at", { withTimezone: true }),
  /** "embedded" (email login), "external", or a partner id such as "gooddrops" or "goodcash" (email login through that partner's Magic app, D234, D279). Comes from the browser: never use it for rewards. */
  email: text("email"),
  walletKind: text("wallet_kind").notNull().default("external"),
  /** GoodID root, filled when face verification lands (CREDITS.md §5). */
  goodidRoot: text("goodid_root"),
  /** The code in this person's invite link (D155). Random, made on first ask, never derived from the wallet. */
  referralCode: text("referral_code").unique(),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  /** What the person asked to be called (D204): 1-32 characters. Never the email or wallet, never on-chain. */
  displayName: text("display_name"),
  /** One of avatar-1..8 (D204). Null means the wallet default picture. */
  avatar: text("avatar"),
  /** Show the "Built with GoodBuild" badge on this user's published apps. On unless they turn it off in Settings. */
  showBadge: boolean("show_badge").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  /** Public partner referral link tag, set at account creation only. Never an award or membership claim. */
  signupReferral: text("signup_referral").$type<"gooddrops">(),
}, (t) => [
  check("users_signup_referral_check", sql`${t.signupReferral} is null or ${t.signupReferral} = 'gooddrops'`),
]);

/** Server-side session rows so sign-out and rotation can revoke a cookie. */
export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    chainId: integer("chain_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /** The session this one replaced on rotation. */
    rotatedFrom: uuid("rotated_from"),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    templateId: text("template_id"),
    /** Target chain for deploys (11142220 Celo Sepolia by default). */
    chainId: integer("chain_id").notNull(),
    /** draft | building | ready | needs_fix | deployed */
    status: text("status").notNull().default("draft"),
    /** Latest checkpoint number (0 = template only). */
    currentVersion: integer("current_version").notNull().default(0),
    /** Set while an agent turn runs; one turn per project at a time. */
    turnStartedAt: timestamp("turn_started_at", { withTimezone: true }),
    /** Rolling conversation memory for the agent (src/server/agent/memory.ts). */
    memory: jsonb("memory").$type<{ summary: string; decisions: string[]; upTo: number }>(),
    /** D238: the shared project this one was remixed from. Null once the original is deleted; the names below stay. */
    remixOfProjectId: uuid("remix_of_project_id").references((): AnyPgColumn => projects.id, { onDelete: "set null" }),
    /** D238: the original's name and its creator's display name when it was remixed, kept for the credit line. */
    remixOfName: text("remix_of_name"),
    remixOfCreator: text("remix_of_creator"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => sql`now()`),
  },
  (t) => [index("projects_owner_idx").on(t.ownerId, t.updatedAt), index("projects_remix_of_idx").on(t.remixOfProjectId).where(sql`${t.remixOfProjectId} IS NOT NULL`)],
);

/**
 * D238: a project its owner chose to share. The link code is random (never the project id), and the link
 * shows and remixes only the version saved when the owner shared, so later edits stay private until they
 * share again. Stopping sharing sets `stopped_at`; sharing again makes a new code.
 */
export const projectShares = pgTable(
  "project_shares",
  {
    code: text("code").primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    versionNumber: integer("version_number").notNull(),
    /** Frozen when the owner shares (or moves the link to a newer version): the network, contract mode and uploads that go with those files. */
    chainId: integer("chain_id").notNull(),
    upgradeable: boolean("upgradeable").notNull().default(false),
    assetIds: jsonb("asset_ids").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    stoppedAt: timestamp("stopped_at", { withTimezone: true }),
  },
  (t) => [
    index("project_shares_project_idx").on(t.projectId),
    uniqueIndex("project_shares_live_idx").on(t.projectId).where(sql`${t.stoppedAt} IS NULL`),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    /** user | assistant | system */
    role: text("role").notNull(),
    content: text("content").notNull(),
    /** queued | streaming | done | error. A user prompt starts queued until the agent (M4) picks it up. */
    status: text("status").notNull().default("done"),
    meta: jsonb("meta").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("messages_project_idx").on(t.projectId, t.createdAt)],
);

/** Current working files of a project (generated app + contracts). */
export const projectFiles = pgTable(
  "project_files",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    path: text("path").notNull(),
    content: text("content").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.path] })],
);

/** A checkpoint per prompt (AI_AGENT.md §4): a full snapshot of the files. */
export const versions = pgTable(
  "versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    /** The assistant message that produced it. */
    messageId: uuid("message_id"),
    summary: text("summary").notNull(),
    files: jsonb("files").$type<Record<string, string>>().notNull(),
    /** Set when this version restores an older one. */
    revertedFrom: integer("reverted_from"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("versions_project_number_idx").on(t.projectId, t.number)],
);

/**
 * One row per model call, priced with GoodBuild's table (D13). A money record: the free total (D29)
 * adds these up and M3 debits from them, so deleting a user is refused rather than losing them (D46).
 */
export const usageEvents = pgTable(
  "usage_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    messageId: uuid("message_id"),
    /** Provider call id; unique so a replay can't double count. */
    callId: text("call_id").notNull().unique(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull(),
    outputTokens: integer("output_tokens").notNull(),
    cachedInputTokens: integer("cached_input_tokens").notNull().default(0),
    providerCostMicro: bigint("provider_cost_micro", { mode: "number" }).notNull(),
    chargedMicro: bigint("charged_micro", { mode: "number" }).notNull(),
    markupBps: integer("markup_bps").notNull(),
    funding: text("funding").$type<FundingSource>().notNull().default("free"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("usage_user_idx").on(t.userId, t.createdAt), check("usage_events_funding_check", sql`${t.funding} IN ('free', 'paid', 'exempt', 'platform')`)],
);

/** Raw bytes (Postgres bytea). PGlite and postgres-js both return a Uint8Array/Buffer. */
const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType: () => "bytea",
  fromDriver: (v) => new Uint8Array(v),
});

/**
 * Files the user uploads for a project (logos, images, design references). Bytes live here in
 * development; `AssetStore` (src/server/agent/assets.ts) is the seam for object storage later.
 * Never part of the model's file map: apps reference them by `/assets/<name>`.
 */
export const projectAssets = pgTable(
  "project_assets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    /** File name inside /assets/, e.g. logo.png. Unique per project. */
    name: text("name").notNull(),
    /** logo | image | reference (a design reference is described for the agent, not shipped). */
    kind: text("kind").notNull(),
    mime: text("mime").notNull(),
    bytes: bytea("bytes").notNull(),
    size: integer("size").notNull(),
    width: integer("width"),
    height: integer("height"),
    /** Dominant colours, hex, most dominant first. */
    palette: jsonb("palette").$type<string[]>().notNull().default([]),
    /** Short description for the manifest; for references, a layout spec from the vision model. */
    description: text("description").notNull().default(""),
    /** Message id of the first turn that saw the image itself (null: not yet attached). */
    attachedAt: uuid("attached_message_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("project_assets_name_idx").on(t.projectId, t.name)],
);

/**
 * Background turn jobs (P18). A prompt becomes a queued job; a worker claims it with a lease
 * (FOR UPDATE SKIP LOCKED), runs the agent turn and commits the result. The lease is the only
 * turn lock: at most one running job per project (partial unique index).
 * Mostly a work queue, so jobs still go when their project or user is deleted. A `paid` job is a
 * money record: a trigger refuses to delete it, and that refuses the whole delete (D46).
 */
export const turnJobs = pgTable(
  "turn_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    mode: text("mode").notNull(),
    prompt: text("prompt").notNull(),
    userMessageId: uuid("user_message_id").notNull(),
    retryOfJobId: uuid("retry_of_job_id"),
    baseVersion: integer("base_version").notNull().default(0),
    deliveryIndex: integer("delivery_index"),
    /** Set once the turn has created its assistant message (reused on resume). */
    assistantMessageId: uuid("assistant_message_id"),
    /** queued | running | done | error | stopped | cancelled */
    status: text("status").notNull().default("queued"),
    /** How many times a worker has claimed it (1 = first run; more = resumed after a crash). */
    attempt: integer("attempt").notNull().default(0),
    leaseOwner: text("lease_owner"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    stopRequested: boolean("stop_requested").notNull().default(false),
    /** Saved once after setup: what a resumed run needs instead of redoing setup (runner.ts TurnSetup). */
    setup: jsonb("setup").$type<Record<string, unknown>>(),
    /** Next turn_events seq. */
    nextSeq: integer("next_seq").notNull().default(0),
    error: text("error"),
    /** Who funds this build: decided when the job is created and never changed (D48). Its usage rows take it. */
    funding: text("funding").$type<FundingSource>().notNull().default("free"),
    /**
     * Paid jobs only (D49): credit still reserved for this build while it's queued or running, in
     * micro-USD. Charges come out of it, and it can be extended before a call. A trigger in migration
     * 0012 keeps `balances.reserved_micro` equal to the sum of these, and moves the hold to
     * `releasedMicro` when the job ends, however it ends, so it's returned exactly once.
     */
    holdMicro: bigint("hold_micro", { mode: "number" }).notNull().default(0),
    /** What was left of the hold when the job ended, returned to the user's available credit. */
    releasedMicro: bigint("released_micro", { mode: "number" }).notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    index("turn_jobs_status_idx").on(t.status, t.createdAt),
    index("turn_jobs_project_idx").on(t.projectId, t.createdAt),
    uniqueIndex("turn_jobs_one_running_idx").on(t.projectId).where(sql`status = 'running'`),
    uniqueIndex("turn_jobs_user_message_idx").on(t.userMessageId),
    uniqueIndex("turn_jobs_retry_idx").on(t.retryOfJobId),
    check("turn_jobs_funding_check", sql`${t.funding} IN ('free', 'paid', 'exempt', 'platform')`),
    check("turn_jobs_hold_check", sql`${t.holdMicro} >= 0 AND ${t.releasedMicro} >= 0 AND (${t.funding} = 'paid' OR (${t.holdMicro} = 0 AND ${t.releasedMicro} = 0))`),
  ],
);

/** Unvalidated work never replaces the project's last working checkpoint. */
export const buildDrafts = pgTable("build_drafts", {
  jobId: uuid("job_id").primaryKey().references(() => turnJobs.id, { onDelete: "cascade" }),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  baseVersion: integer("base_version").notNull(),
  files: jsonb("files").$type<Record<string, string>>().notNull(),
  diagnostics: text("diagnostics").notNull().default(""),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export interface DeliveryMilestone {
  id: "interface" | "wallet" | "multiplayer" | "integrations" | "payments";
  title: string;
  acceptance: string[];
}
export interface DeliveryPlan { displayKind?: import("@/lib/contract-kind").ContractKind; ticTacToe?: boolean; goal: string; milestones: DeliveryMilestone[]; completed: number; verified?: string[]; }

export const buildDeliveries = pgTable("build_deliveries", {
  projectId: uuid("project_id").primaryKey().references(() => projects.id, { onDelete: "cascade" }),
  plan: jsonb("plan").$type<DeliveryPlan>().notNull(),
});

/** Fixed, reserved subsidy for one job. Unique keys bound first delivery and repair lineages. */
export const buildSponsorships = pgTable("build_sponsorships", {
  jobId: uuid("job_id").primaryKey(),
  allowanceKey: text("allowance_key").notNull().unique(),
  limitMicro: bigint("limit_micro", { mode: "number" }).notNull(),
  spentMicro: bigint("spent_micro", { mode: "number" }).notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [check("build_sponsorship_amounts", sql`${t.limitMicro} >= 0 AND ${t.spentMicro} >= 0`)]);

/**
 * Each completed model response of a job, committed with its usage rows in one transaction.
 * A resumed run replays these instead of calling the model again (no repeated tool calls, no
 * double billing).
 */
export const turnJobCalls = pgTable(
  "turn_job_calls",
  {
    jobId: uuid("job_id")
      .notNull()
      .references(() => turnJobs.id, { onDelete: "cascade" }),
    idx: integer("idx").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.jobId, t.idx] })],
);

/** The live event stream of a job, numbered, for SSE replay; deleted a while after the job ends. */
export const turnEvents = pgTable(
  "turn_events",
  {
    jobId: uuid("job_id")
      .notNull()
      .references(() => turnJobs.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    event: jsonb("event").$type<Record<string, unknown>>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.jobId, t.seq] })],
);

/**
 * What a ledger entry records. Free AI never appears here: it's counted from usage_events (D28 to D30).
 * deposit: credit bought (+). usage: AI spent (-). refund: credit taken back with money returned (-).
 * adjust: a correction either way, such as a chargeback or a write-off.
 */
export const LEDGER_KINDS = ["deposit", "usage", "refund", "adjust"] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

/**
 * The credits ledger (D46, CREDITS.md section 3). Append-only: triggers in migration 0010 refuse
 * UPDATE, DELETE and TRUNCATE, and only `postLedgerEntry` should write here. All amounts are integer
 * micro-USD. There's no link to projects, so deleting a project can't touch a money record.
 */
export const ledgerEntries = pgTable(
  "ledger_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Posting order. Entries of one user are posted under a lock, so this is their true order. */
    seq: bigint("seq", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    kind: text("kind").$type<LedgerKind>().notNull(),
    amountMicro: bigint("amount_micro", { mode: "number" }).notNull(),
    /** The user's balance straight after this entry. */
    balanceAfterMicro: bigint("balance_after_micro", { mode: "number" }).notNull(),
    /** Set when the caller allowed this entry to take the balance below zero (the rule is in ledger.ts). */
    allowNegative: boolean("allow_negative").notNull().default(false),
    /** What the entry is about, such as "topup" and a reference. Plain text, never a foreign key. */
    refType: text("ref_type"),
    refId: text("ref_id"),
    /** Unique, so a replay can't post twice. For example `topup:<reference>`. */
    idempotencyKey: text("idempotency_key").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("ledger_entries_user_idx").on(t.userId, t.seq),
    check("ledger_entries_kind_sign_check", sql`(${t.kind} = 'deposit' AND ${t.amountMicro} > 0) OR (${t.kind} IN ('usage', 'refund') AND ${t.amountMicro} < 0) OR (${t.kind} = 'adjust' AND ${t.amountMicro} <> 0)`),
    check("ledger_entries_key_check", sql`length(${t.idempotencyKey}) > 0`),
    check("ledger_entries_negative_check", sql`${t.balanceAfterMicro} >= 0 OR ${t.amountMicro} > 0 OR ${t.allowNegative}`),
    check("ledger_entries_allow_negative_check", sql`NOT ${t.allowNegative} OR ${t.kind} IN ('usage', 'adjust')`),
  ],
);

/**
 * The sum of a user's ledger entries, kept for fast reads and locked while posting. A deferred
 * trigger refuses to commit any change that makes it differ from the entries. It may be negative,
 * after a chargeback for example, so there's deliberately no check that it's at least zero.
 */
export const balances = pgTable(
  "balances",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "restrict" }),
    balanceMicro: bigint("balance_micro", { mode: "number" }).notNull().default(0),
    /**
     * Credit reserved for paid builds in progress (D49): the sum of their `turn_jobs.hold_micro`,
     * kept by a trigger. Not a ledger amount: the balance only moves when a charge is posted. What a
     * new build can reserve is `balanceMicro - reservedMicro`.
     */
    reservedMicro: bigint("reserved_micro", { mode: "number" }).notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("balances_reserved_check", sql`${t.reservedMicro} >= 0`)],
);

export type LedgerEntry = typeof ledgerEntries.$inferSelect;
export type TurnJob = typeof turnJobs.$inferSelect;

export type User = typeof users.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type ProjectShare = typeof projectShares.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type Version = typeof versions.$inferSelect;
export type ProjectAsset = typeof projectAssets.$inferSelect;
