import { check, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

import { users } from "./schema";

/**
 * One row per network-fee top-up the gas wallet sends to a GoodDollar-verified person (D41, D124, D157, D213).
 *
 * Vote grants (`reason = hackathon_vote`): `goodid_root` is unique among them, so a person gets one
 * however many wallets or tabs they use; the insert decides who wins a race. Deploy grants
 * (`reason = deploy`, D157): many per person, at most one per `plan_key` (project, chain, source, day).
 * Dollar-coin grants (`reason = fee_coin`, D214) send USDm instead of CELO, for MiniPay, which pays fees only in dollar coins; their amount_wei is USDm units.
 * Check-in grants (`reason = checkin`, D240): one per person (`plan_key = checkin`), just enough CELO for one on-chain check-in.
 * Payment grants (`reason = payment`, D213) are idempotent per cashout/airtime operation. Both kinds share this table so one lock and one nonce sequence cover everything the gas wallet signs. The signed transaction is saved before it is broadcast, so a crash or an
 * unclear answer resends the SAME transaction (same nonce: it can land only once), never a new payment.
 *
 *   claimed      row taken, nothing signed yet. A crash here leaves nothing on-chain; the next try re-signs.
 *   signed       raw transaction saved, broadcast may or may not have happened.
 *   confirmed    mined successfully.
 *   needs_review unclear after retries, or mined but reverted. Never retried automatically; the owner looks.
 */
export const gasGrants = pgTable(
  "gas_grants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    goodidRoot: text("goodid_root").notNull(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    /** Lowercased session wallet that received it. Never taken from the request. */
    wallet: text("wallet").notNull(),
    reason: text("reason").notNull(),
    /** Deploy grants only: `<project>:<chain>:<sourceHash>:<UTC day>`. Makes a repeated prepare idempotent. */
    planKey: text("plan_key"),
    status: text("status").notNull().default("claimed"),
    /** Wei, as a decimal string. */
    amountWei: text("amount_wei"),
    nonce: integer("nonce"),
    txHash: text("tx_hash"),
    rawTx: text("raw_tx"),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  },
  (t) => [
    check("gas_grants_status_known", sql`${t.status} in ('claimed', 'signed', 'confirmed', 'needs_review')`),
    check("gas_grants_reason_known", sql`${t.reason} in ('hackathon_vote', 'deploy', 'payment', 'fee_coin', 'checkin')`),
    index("gas_grants_created_idx").on(t.createdAt),
    uniqueIndex("gas_grants_vote_root_unique").on(t.goodidRoot).where(sql`${t.reason} = 'hackathon_vote'`),
    uniqueIndex("gas_grants_plan_unique").on(t.goodidRoot, t.planKey).where(sql`${t.planKey} is not null`),
    index("gas_grants_root_day_idx").on(t.goodidRoot, t.createdAt),
    check("gas_grants_plan_key_check", sql`(${t.reason} in ('deploy', 'payment', 'fee_coin', 'checkin')) = (${t.planKey} is not null)`),
  ],
);

export type GasGrant = typeof gasGrants.$inferSelect;

/** What the browser can report about one check-in (D244). */
export const CHECKIN_EVENT_KINDS = ["refill", "welcome", "verified", "deploy", "hello", "approve", "vote", "friend", "github"] as const;
export type CheckInEventKind = (typeof CHECKIN_EVENT_KINDS)[number];
/** `shown` and `snoozed` are the welcome-back card; the rest end one check-in attempt. */
export const CHECKIN_OUTCOMES = ["shown", "snoozed", "confirmed", "refused", "skipped", "failed"] as const;
export type CheckInOutcome = (typeof CHECKIN_OUTCOMES)[number];
/** Where an attempt stopped: no claims contract, the chain switch, the fee read, the fee top-up, the balance after it, sending, or the receipt. */
export const CHECKIN_STEPS = ["claims", "chain", "fee_read", "fee_cover", "funding", "send", "receipt"] as const;
export type CheckInStep = (typeof CHECKIN_STEPS)[number];

/**
 * One row per check-in the browser saw happen or not happen (D244). D240 shipped with every failure swallowed, so for two
 * days nobody could tell that the 194 uncounted people never reached a check-in at all. Reported by the browser, so it is
 * evidence of what people saw, never proof of a transaction: the chain is the record of what was sent.
 */
export const checkinEvents = pgTable(
  "checkin_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    outcome: text("outcome").notNull(),
    step: text("step"),
    /** The page it happened on (path only, no query). */
    page: text("page"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("checkin_events_kind_known", sql`${t.kind} in ('refill', 'welcome', 'verified', 'deploy', 'hello', 'approve', 'vote', 'friend', 'github')`),
    check("checkin_events_outcome_known", sql`${t.outcome} in ('shown', 'snoozed', 'confirmed', 'refused', 'skipped', 'failed')`),
    check("checkin_events_step_known", sql`${t.step} is null or ${t.step} in ('claims', 'chain', 'fee_read', 'fee_cover', 'funding', 'send', 'receipt')`),
    index("checkin_events_user_created_idx").on(t.userId, t.createdAt),
    index("checkin_events_created_idx").on(t.createdAt),
  ],
);
