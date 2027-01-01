import { sql } from "drizzle-orm";
import { bigint, check, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { users } from "./schema";

/**
 * Hackathon registrations (D98, D99). One row per human: unique on the GoodDollar identity root, so
 * linked wallets and second accounts of the same person can't register twice. Also unique per
 * account. The credit itself lives in the ledger; these columns only point at its entries.
 */
export const hackathonRegistrations = pgTable(
  "hackathon_registrations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hackathon: text("hackathon").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    /** Lowercased GoodDollar root, read from the Identity contract at claim time. */
    goodidRoot: text("goodid_root").notNull(),
    /** Lowercased wallet that claimed. */
    wallet: text("wallet").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    startEntryId: uuid("start_entry_id"),
    startMicro: bigint("start_micro", { mode: "number" }).notNull().default(0),
    deployEntryId: uuid("deploy_entry_id"),
    deployMicro: bigint("deploy_micro", { mode: "number" }).notNull().default(0),
    deployGrantedAt: timestamp("deploy_granted_at", { withTimezone: true }),
    /** Unspent grant removed after the deadline (a negative ledger adjust), and when. */
    expiredEntryId: uuid("expired_entry_id"),
    expiredMicro: bigint("expired_micro", { mode: "number" }).notNull().default(0),
    expiredAt: timestamp("expired_at", { withTimezone: true }),
    /** Random invite code (D136), made when the builder first asks for their link. Never derived from the wallet or user id. */
    referralCode: text("referral_code"),
  },
  (t) => [uniqueIndex("hackathon_registrations_referral_code").on(t.referralCode), uniqueIndex("hackathon_registrations_root_unique").on(t.hackathon, t.goodidRoot), uniqueIndex("hackathon_registrations_user_unique").on(t.hackathon, t.userId)],
);

export type HackathonRegistration = typeof hackathonRegistrations.$inferSelect;

/**
 * Claims that were refused because the identity was already used or the budget was spent: the
 * admin page shows these as attempts to claim twice. Not-verified refusals aren't kept (no root).
 */
export const hackathonRefusals = pgTable(
  "hackathon_refusals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hackathon: text("hackathon").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    goodidRoot: text("goodid_root").notNull(),
    wallet: text("wallet").notNull(),
    code: text("code").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("hackathon_refusals_idx").on(t.hackathon, t.createdAt)],
);

export type HackathonRefusal = typeof hackathonRefusals.$inferSelect;

/** Contact and onboarding progress are saved before verification or a credit claim. */
export const hackathonParticipants = pgTable("hackathon_participants", {
  id: uuid("id").primaryKey().defaultRandom(),
  hackathon: text("hackathon").notNull(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  flowstate: text("flowstate").notNull().default("pending"),
  flowstateClaimAt: timestamp("flowstate_claim_at", { withTimezone: true }),
  flowstateTxHash: text("flowstate_tx_hash"),
  flowstateVotedAt: timestamp("flowstate_voted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [uniqueIndex("hackathon_participants_user_unique").on(t.hackathon, t.userId)]);

export const hackathonEntries = pgTable("hackathon_entries", {
  id: uuid("id").primaryKey().defaultRandom(),
  hackathon: text("hackathon").notNull(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  alias: text("alias").notNull(),
  title: text("title").notNull(),
  pitch: text("pitch").notNull(),
  liveUrl: text("live_url").notNull().default(""),
  sourceUrl: text("source_url").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [uniqueIndex("hackathon_entries_user_unique").on(t.hackathon, t.userId)]);

export const hackathonApprovals = pgTable("hackathon_approvals", {
  id: uuid("id").primaryKey().defaultRandom(),
  entryId: uuid("entry_id").notNull().references(() => hackathonEntries.id, { onDelete: "cascade" }),
  goodidRoot: text("goodid_root").notNull(),
  /**
   * D250: the approver's `claim("approve")` on GoodBuild's Claims contract, checked on Celo before it is saved. It is what
   * makes the approval count on the GoodDollar Builders board. Null for approvals from before D250, for judges, and when
   * the tap stopped on GoodBuild's side (those people are asked again by the win-back card).
   */
  txHash: text("tx_hash"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("hackathon_approvals_entry_root_idx").on(t.entryId, t.goodidRoot),
  index("hackathon_approvals_root_entry_idx").on(t.goodidRoot, t.entryId),
  uniqueIndex("hackathon_approvals_tx_unique").on(t.txHash),
]);

/**
 * FlowState vote state per account (D126), for everyone who votes through GoodBuild's dialog, with or
 * without an email or a hackathon signup. Holds the eligibility-claim rate limit and the confirmed vote.
 * A hackathon participant row, when there is one, gets the same vote copied onto it for the CSV and claims.
 */
export const flowstateVoters = pgTable("flowstate_voters", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  claimAt: timestamp("claim_at", { withTimezone: true }),
  txHash: text("tx_hash"),
  votedAt: timestamp("voted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * One row per published project per day, taken by the worker just after midnight West Africa Time
 * (D134). Comparing today's rank with the latest earlier snapshot gives the up arrows on the
 * leaderboard. `day` is the WAT date, YYYY-MM-DD.
 */
export const hackathonRankSnapshots = pgTable(
  "hackathon_rank_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hackathon: text("hackathon").notNull(),
    day: text("day").notNull(),
    entryId: uuid("entry_id").notNull().references(() => hackathonEntries.id, { onDelete: "cascade" }),
    rank: integer("rank").notNull(),
    approvals: integer("approvals").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("hackathon_rank_snapshots_day_entry").on(t.hackathon, t.day, t.entryId)],
);

/**
 * Referrals (D136). One row per invited builder, made in the same call that registers them. Paid
 * once the invited builder has made a real Celo deploy: the invited builder always gets the bonus,
 * the inviter gets it up to a per-person limit. Unique per invited identity and per invited account.
 */
export const hackathonReferrals = pgTable(
  "hackathon_referrals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hackathon: text("hackathon").notNull(),
    referrerUserId: uuid("referrer_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    refereeUserId: uuid("referee_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    /** Lowercased GoodDollar root of the invited builder. */
    refereeRoot: text("referee_root").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    settledAt: timestamp("settled_at", { withTimezone: true }),
    refereeEntryId: uuid("referee_entry_id"),
    refereeMicro: bigint("referee_micro", { mode: "number" }).notNull().default(0),
    referrerEntryId: uuid("referrer_entry_id"),
    referrerMicro: bigint("referrer_micro", { mode: "number" }).notNull().default(0),
  },
  (t) => [
    uniqueIndex("hackathon_referrals_referee_root").on(t.hackathon, t.refereeRoot),
    uniqueIndex("hackathon_referrals_referee_user").on(t.hackathon, t.refereeUserId),
    index("hackathon_referrals_referrer").on(t.hackathon, t.referrerUserId),
  ],
);


/** Final rank 11–20 awards. Award fields are written once at the verified close; only request and receipt fields change. */
export const hackathonPrizeAwards = pgTable("hackathon_prize_awards", {
  id: uuid("id").primaryKey().defaultRandom(),
  hackathon: text("hackathon").notNull(),
  entryId: uuid("entry_id").notNull().references(() => hackathonEntries.id, { onDelete: "restrict" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  wallet: text("wallet").notNull(),
  goodidRoot: text("goodid_root").notNull(),
  rank: integer("rank").notNull(),
  title: text("title").notNull(),
  alias: text("alias").notNull(),
  approvals: integer("approvals").notNull(),
  rankGd: integer("rank_gd").notNull(),
  approvalRateGd: integer("approval_rate_gd").notNull(),
  approvalGd: integer("approval_gd").notNull(),
  totalGd: integer("total_gd").notNull(),
  snapshotHash: text("snapshot_hash").notNull(),
  frozenAt: timestamp("frozen_at", { withTimezone: true }).notNull(),
  frozenBy: uuid("frozen_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  requestedAt: timestamp("requested_at", { withTimezone: true }),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  paidTxHash: text("paid_tx_hash"),
  paidLogIndex: integer("paid_log_index"),
  paidBy: uuid("paid_by").references(() => users.id, { onDelete: "restrict" }),
}, t => [
  uniqueIndex("hackathon_prize_awards_rank_unique").on(t.hackathon, t.rank),
  uniqueIndex("hackathon_prize_awards_entry_unique").on(t.hackathon, t.entryId),
  uniqueIndex("hackathon_prize_awards_user_unique").on(t.hackathon, t.userId),
  uniqueIndex("hackathon_prize_awards_root_unique").on(t.hackathon, t.goodidRoot),
  uniqueIndex("hackathon_prize_awards_wallet_unique").on(t.hackathon, t.wallet),
  uniqueIndex("hackathon_prize_awards_receipt_unique").on(t.paidTxHash, t.paidLogIndex),
  check("hackathon_prize_awards_amount_check", sql`${t.rank} between 11 and 20 and ${t.rankGd}=16100 and ${t.approvals}>=0 and ${t.approvalRateGd}>=0 and ${t.approvalGd}=${t.approvals}*${t.approvalRateGd} and ${t.totalGd}=${t.rankGd}+${t.approvalGd}`),
  check("hackathon_prize_awards_receipt_check", sql`(${t.paidAt} is null and ${t.paidTxHash} is null and ${t.paidLogIndex} is null and ${t.paidBy} is null) or (${t.requestedAt} is not null and ${t.paidAt} is not null and ${t.paidTxHash} is not null and ${t.paidLogIndex} is not null and ${t.paidLogIndex}>=0 and ${t.paidBy} is not null)`),
]);
