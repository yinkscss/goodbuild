import { sql } from "drizzle-orm";
import { boolean, check, customType, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { projects, users } from "./schema";

/** Raw bytes (Postgres bytea). */
const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({ dataType: () => "bytea" });

/**
 * The 28-day build (D196, D197).
 *
 * `daily_completions`: one row per finished day, written only after the person's own `GoodBuildDaily.complete`
 * transaction is read from Celo. One per GoodDollar identity (root) per GoodDollar day, and each transaction once.
 */
export const dailyCompletions = pgTable(
  "daily_completions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    root: text("root").notNull(),
    /** GoodDollar day, `2026-12-04` style (days start at noon UTC). */
    gdDay: text("gd_day").notNull(),
    /** Which of the 28 products (1-28). */
    day: integer("day").notNull(),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    wallet: text("wallet").notNull(),
    txHash: text("tx_hash").notNull(),
    /** The product contract deployed in the same transaction, or null for a product without one. */
    deployed: text("deployed"),
    streak: integer("streak").notNull(),
    /** The days that set the level (D267): the streak, or day 28 on again after a miss once day 28 was reached. Null on older rows: the streak. */
    levelDays: integer("level_days"),
    /** When the build landed on Celo (the block's time). Judges the reward window (D258); null on rows before it. */
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("daily_completions_root_day").on(t.root, t.gdDay),
    uniqueIndex("daily_completions_tx").on(t.txHash),
    index("daily_completions_user").on(t.userId),
  ],
);

/**
 * `daily_rewards`: the G$ the rewards wallet sends for a completed day. One per root per GoodDollar day (the unique
 * idempotency key). The signed transaction is saved before broadcast, like gas grants, so a retry resends the same
 * transaction and never pays twice.
 *
 *   claimed      row taken, nothing signed yet
 *   signed       raw transaction saved, broadcast may or may not have happened
 *   confirmed    mined
 *   skipped      not paid: rewards off, over the daily cap, or no price
 *   needs_review unclear after retries or reverted; the owner looks
 */
export const dailyRewards = pgTable(
  "daily_rewards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    idempotencyKey: text("idempotency_key").notNull(),
    /** The counted day this pays; null for a one-off bonus (D209). */
    completionId: uuid("completion_id").references(() => dailyCompletions.id, { onDelete: "restrict" }),
    /** "day" for a day's reward, or the bonus: "vote", "follow_x" (D209). A bonus's key is `daily-bonus:<kind>:<root>`. */
    kind: text("kind").notNull().default("day"),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    root: text("root").notNull(),
    gdDay: text("gd_day").notNull(),
    wallet: text("wallet").notNull(),
    /** Naira the day is worth, and what the person's UBI claim already covered. */
    naira: integer("naira").notNull(),
    /** G$ wei the rewards wallet sends, as a decimal string. */
    amountWei: text("amount_wei").notNull(),
    ngnPerGd: text("ngn_per_gd").notNull(),
    status: text("status").notNull().default("claimed"),
    nonce: integer("nonce"),
    rawTx: text("raw_tx"),
    txHash: text("tx_hash"),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("daily_rewards_key").on(t.idempotencyKey), index("daily_rewards_day").on(t.gdDay)],
);

/** The 28-day showcase: what people chose to show after a day. One entry per person per product. */
export const dailyShowcase = pgTable(
  "daily_showcase",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    day: integer("day").notNull(),
    name: text("name").notNull(),
    url: text("url").notNull(),
    description: text("description").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("daily_showcase_user_day").on(t.userId, t.day), index("daily_showcase_created").on(t.createdAt)],
);

/**
 * `cash_outs`: a Paycrest order to a Nigerian bank. GoodBuild never holds the money: the person's own wallet sends the
 * stablecoin to Paycrest's receive address. This row tracks the order and its webhook status.
 */
export const cashOuts = pgTable(
  "cash_outs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    paycrestId: text("paycrest_id").notNull(),
    token: text("token").notNull(),
    /** Token units the person sends, as Paycrest's decimal string. */
    amountToTransfer: text("amount_to_transfer").notNull(),
    /** Wallet bound to the one-tap call; nullable only for legacy Paycrest orders. */
    wallet: text("wallet"),
    receiveAddress: text("receive_address").notNull(),
    validUntil: timestamp("valid_until", { withTimezone: true }),
    institution: text("institution").notNull(),
    accountLast4: text("account_last4").notNull(),
    status: text("status").notNull().default("initiated"),
    depositTxHash: text("deposit_tx_hash"),
    /** One-tap cash out (D201): the naira asked for and the swap limits the wallet call was given. Null on D197 rows. */
    naira: integer("naira"),
    maxGdIn: text("max_gd_in"),
    usdmMax: text("usdm_max"),
    /** keccak256 of the Paycrest order id, as GoodBuildCashout emits it. */
    orderRef: text("order_ref"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("cash_outs_paycrest").on(t.paycrestId), index("cash_outs_user").on(t.userId)],
);

/**
 * `airtime_orders` (D271): every airtime order Jara priced for us, saved before the wallet is asked to pay, so an order
 * can be found by wallet and followed by the worker when the person closes the page. GoodBuild never holds the G$.
 * `closed_at` is set when Jara delivered or refunded it, or when it was never paid. Only Jara's masked number is kept.
 */
export const airtimeOrders = pgTable(
  "airtime_orders",
  {
    /** Jara's order id (`pa_...`). */
    id: text("id").primaryKey(),
    /** keccak256 of the id: the order as JaraPartnerPay emits it. */
    orderRef: text("order_ref").notNull(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** Lowercased wallet that pays, and gets any refund. */
    wallet: text("wallet").notNull(),
    network: text("network").notNull(),
    phoneMasked: text("phone_masked").notNull(),
    naira: integer("naira").notNull(),
    gdWei: text("gd_wei").notNull(),
    /** Jara's status, as it last told us. */
    status: text("status").notNull(),
    txHash: text("tx_hash"),
    refundHash: text("refund_hash"),
    /** Why the last check didn't move it on. For the owner only, never shown to a person. */
    note: text("note"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** When we first saw the G$ reach Jara. */
    paidAt: timestamp("paid_at", { withTimezone: true }),
    nextCheckAt: timestamp("next_check_at", { withTimezone: true }).notNull(),
    /** When a worker took the order to tell the owner about it. Runs out, so a worker that stops mid-send loses nothing. */
    alertClaimedAt: timestamp("alert_claimed_at", { withTimezone: true }),
    /** When Telegram accepted the message telling the owner it is stuck. */
    alertedAt: timestamp("alerted_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("airtime_orders_ref").on(t.orderRef), index("airtime_orders_wallet").on(t.wallet, t.createdAt), index("airtime_orders_open").on(t.nextCheckAt).where(sql`${t.closedAt} is null`)],
);
export type AirtimeOrderRow = typeof airtimeOrders.$inferSelect;

/**
 * `cashout_accounts` (D201): the bank a person cashes out to, saved once after Paycrest confirms the account name, so
 * every later cash out is one tap. One per person.
 */
export const cashoutAccounts = pgTable("cashout_accounts", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  institution: text("institution").notNull(),
  institutionName: text("institution_name").notNull(),
  accountIdentifier: text("account_identifier").notNull(),
  accountName: text("account_name").notNull(),
  /** Whose bank codes `institution` holds (D210): the two providers' codes differ, so a row only fits its own provider. */
  provider: text("provider").notNull().default("paycrest"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * `streak_cashouts` (D210): one row per cash out of the 28-day build's G$ through GoodCash. The person's wallet signs
 * one `transferAndCall`; GoodCash's status and webhook move `status`. `goodcash_id` is GoodCash's id (unique).
 * Only the bank name, the account name and the last 4 digits are kept here.
 */
export const streakCashouts = pgTable(
  "streak_cashouts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    wallet: text("wallet").notNull(),
    goodcashId: text("goodcash_id").notNull(),
    mode: text("mode").notNull(),
    amountG: text("amount_g").notNull(),
    naira: integer("naira").notNull(),
    status: text("status").notNull().default("awaiting_signature"),
    txHash: text("tx_hash"),
    bankName: text("bank_name").notNull(),
    accountName: text("account_name").notNull(),
    accountLast4: text("account_last4").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("streak_cashouts_goodcash").on(t.goodcashId), index("streak_cashouts_user").on(t.userId, t.createdAt)],
);

/**
 * `daily_sources` (D206): what GoodBuild shipped for one daily project. Written only by the server when the day starts.
 * `contract_hash` is the hash of every file under `contracts/` after the deterministic rename and text edits (never the
 * AI's). The deploy service waives its owner-review gate only while the project's contracts still hash to this, byte for
 * byte. `changes_key` lets a retry of the same day resume the same project instead of starting a second one.
 */
export const dailySources = pgTable("daily_sources", {
  projectId: uuid("project_id").primaryKey().references(() => projects.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  day: integer("day").notNull(),
  contractHash: text("contract_hash").notNull(),
  changesKey: text("changes_key").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type DailyCompletion = typeof dailyCompletions.$inferSelect;
export type DailyReward = typeof dailyRewards.$inferSelect;
export type StreakCashout = typeof streakCashouts.$inferSelect;
export type CashoutAccount = typeof cashoutAccounts.$inferSelect;

/**
 * `daily_votes`: the audit trail of the FlowState vote that rides along with each streak build (D208). One row per
 * completed day. The server only plans the vote; the person's own wallet signs it.
 *
 *   planned    a vote transaction was handed to the browser to sign
 *   noop       the ballot already matched the target, nothing to sign
 *   skipped    not planned (not verified, not registered, simulation refused, ...): `reason` says why
 *   confirmed  the signed transaction was read from Celo and matched the plan
 *   failed     planning or confirming threw: `reason` says what
 */
export const dailyVotes = pgTable(
  "daily_votes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    completionId: uuid("completion_id").notNull().references(() => dailyCompletions.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    wallet: text("wallet").notNull(),
    gdDay: text("gd_day").notNull(),
    status: text("status").notNull(),
    reason: text("reason"),
    /** The wallet's voting power (all its points), as a decimal string. */
    power: text("power"),
    /** The wallet's allocations before: `[{recipient, amount}]`, amounts as strings. */
    before: jsonb("before"),
    /** The `vote()` entries planned, and the final target (every recipient's amount after). */
    planned: jsonb("planned"),
    target: jsonb("target"),
    /** The GoodCash recipient used, or null when the vote went 100% to GoodBuildIt. */
    goodcashRecipient: text("goodcash_recipient"),
    txHash: text("tx_hash"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("daily_votes_completion").on(t.completionId), index("daily_votes_user").on(t.userId)],
);

export type DailyVote = typeof dailyVotes.$inferSelect;

/**
 * `daily_follow_claims` (D209): one row per "I followed GoodBuild on X" screenshot check. The model's verdict and the
 * image's hash are kept for audit. The picture itself is kept only while the owner has a decision to make (a pending
 * claim), and is deleted the moment the owner approves or rejects, or after 14 days.
 *
 *   rejected  the check said no, or the owner did (counts toward the 3 tries a day)
 *   pending   waits for the owner: no AI key, or the model wasn't sure (counts as a try)
 *   error     the check could not run (not counted)
 *   verified  the check or the owner said yes; the ₦200 is paid, or will be on the next claim if rewards were off
 */
export const dailyFollowClaims = pgTable(
  "daily_follow_claims",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    root: text("root").notNull(),
    /** "follow_x" (follow us, once ever) or "share_x" (post about your build, once per GoodDollar day; D216). */
    kind: text("kind").notNull().default("follow_x"),
    status: text("status").notNull(),
    imageHash: text("image_hash").notNull(),
    verdict: text("verdict"),
    /** The screenshot, only while the claim is pending (4 MB at most). Private: read by the admin route only. */
    image: bytea("image"),
    imageType: text("image_type"),
    /** The admin wallet that approved or rejected it. */
    decidedBy: text("decided_by"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("daily_follow_claims_root").on(t.root, t.createdAt), index("daily_follow_claims_hash").on(t.imageHash), index("daily_follow_claims_kind_root").on(t.kind, t.root, t.createdAt)],
);

/**
 * `daily_draws`: the quest a person drew for a GoodDollar day (D253). One per root per day, written the first time the
 * day is shown, so a refresh never changes it. `quest_id` is a quest from the pool of 50; `product_id` is the live
 * 28-day product the day builds (the fallback while the quest's own product isn't ready).
 */
export const dailyDraws = pgTable(
  "daily_draws",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    root: text("root").notNull(),
    gdDay: text("gd_day").notNull(),
    /** The person's own day number, 1 to 28. */
    position: integer("position").notNull(),
    /** ship, own, play, move, connect, grow, show, launch */
    questType: text("quest_type").notNull(),
    questId: text("quest_id").notNull(),
    productId: text("product_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("daily_draws_root_day").on(t.root, t.gdDay)],
);
export type DailyDraw = typeof dailyDraws.$inferSelect;

/**
 * `app_friends`: verified people a builder brought to their app, for the Grow quest (D259, built on D253). A friend
 * counts once they signed in, are GoodDollar face-verified, have voted for GoodBuild on FlowState, and sent
 * `claim("friend")` to GoodBuild's Claims contract from their own wallet (checked on Celo before it is saved).
 *
 * One friend counts once per builder (unique builder + root), never for the builder themself, and for at most
 * `GROW_MAX_BUILDERS_PER_FRIEND` builders in all, so a few people can't trade "friends" between many accounts.
 */
export const appFriends = pgTable(
  "app_friends",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    builderUserId: uuid("builder_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** The app the friend opened, when the link named one. */
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    friendUserId: uuid("friend_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** The friend's GoodDollar identity, lowercase. */
    friendRoot: text("friend_root").notNull(),
    /** Their `claim("friend")` on the Claims contract. */
    txHash: text("tx_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("app_friends_builder_root").on(t.builderUserId, t.friendRoot),
    uniqueIndex("app_friends_tx").on(t.txHash),
    index("app_friends_root").on(t.friendRoot),
  ],
);
export type AppFriend = typeof appFriends.$inferSelect;

/**
 * `daily_bank_settings` (D261): the owner's one row (id 1). The bank repeats every GoodDollar day from `start_day` until
 * the owner changes it. No `start_day` means the reward bank isn't on and the older rules (D258) apply.
 */
export const dailyBankSettings = pgTable("daily_bank_settings", {
  id: integer("id").primaryKey().default(1),
  /** The first GoodDollar day paid from a bank, `2026-12-23` style. */
  startDay: text("start_day"),
  /** Whole G$ each day's bank is. */
  bankGd: integer("bank_gd").notNull().default(100_000),
  /** Whole G$ the pot for Level 5 and up holds each day (D267). 0 = no pot: they share the bank as Level 4. */
  potGd: integer("pot_gd").notNull().default(0),
  /** At the last check: what the next pot needs at most, and what the wallet could put in it. */
  potNeedGd: integer("pot_need_gd").notNull().default(0),
  potReadyGd: integer("pot_ready_gd").notNull().default(0),
  /** The most G$ a day that goes to what was owed before the bank. */
  paybackGd: integer("payback_gd").notNull().default(20_000),
  /** What the wallet could put in the next bank at the last check, so a page never shows money that isn't there. */
  readyGd: integer("ready_gd").notNull().default(0),
  readyAt: timestamp("ready_at", { withTimezone: true }),
  /** The last good price seen, used for the split only when the live price is down. */
  lastNgnPerGd: text("last_ngn_per_gd"),
  lastAlertAt: timestamp("last_alert_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: text("updated_by"),
});

/**
 * `daily_banks` (D261): one GoodDollar day's reward bank. Written when the window opens (1:00 p.m. Lagos) with what the
 * wallet really holds; `funded_gd` only goes up while it is open. The split freezes `share_gd` once and it is never
 * worked out again.
 */
export const dailyBanks = pgTable("daily_banks", {
  gdDay: text("gd_day").primaryKey(),
  /** The owner's amount plus what rolled over. */
  targetGd: integer("target_gd").notNull(),
  fundedGd: integer("funded_gd").notNull(),
  /** open, split */
  state: text("state").notNull().default("open"),
  builders: integer("builders").notNull().default(0),
  shareGd: integer("share_gd").notNull().default(0),
  shareNaira: integer("share_naira").notNull().default(0),
  /** Shared by streak level (D264)? Fixed when the bank opens. If so `share_gd` is a Level 1 share. */
  levels: boolean("levels").notNull().default(false),
  /** The split's total weight, in half parts, on a bank with levels. */
  halfParts: integer("half_parts").notNull().default(0),
  /** The pot for Level 5 and up (D267): on or off is fixed when the bank opens. What isn't used stays in the wallet. */
  potOn: boolean("pot_on").notNull().default(false),
  potTargetGd: integer("pot_target_gd").notNull().default(0),
  potFundedGd: integer("pot_funded_gd").notNull().default(0),
  /** At the split: what everyone in the pot would get in full, and how many they are. */
  potNeedGd: integer("pot_need_gd").notNull().default(0),
  potBuilders: integer("pot_builders").notNull().default(0),
  ngnPerGd: text("ngn_per_gd"),
  /** G$ left by the ₦500 limit or a day with no builders, added to the next bank. */
  rolloverGd: integer("rollover_gd").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  splitAt: timestamp("split_at", { withTimezone: true }),
});
export type DailyBank = typeof dailyBanks.$inferSelect;
export type DailyBankSettings = typeof dailyBankSettings.$inferSelect;

/**
 * `daily_github`: the GitHub challenge (D266). One row per daily app whose code GoodBuild saw in the person's own public
 * repository. Kept apart from `github_repos`, whose row goes when syncing stops: the challenge stays done.
 */
export const dailyGithub = pgTable(
  "daily_github",
  {
    projectId: uuid("project_id").primaryKey().references(() => projects.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** "owner/name" when it was checked. */
    fullName: text("full_name").notNull(),
    /** The GitHub account id that owned it. */
    githubId: text("github_id").notNull(),
    /** The commit GoodBuild wrote and found there. */
    commitSha: text("commit_sha").notNull(),
    /** The person's check-in on Celo for this app, as their browser reported it. It only decides whether the card still offers one. */
    recordedTx: text("recorded_tx"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("daily_github_user").on(t.userId)],
);

/** Dormant until all legacy rewards writers and reserve readers have been migrated together. */
export const rewardWalletOutbox = pgTable("reward_wallet_outbox", {
  id: uuid("id").primaryKey().defaultRandom(),
  intentKey: text("intent_key").notNull(),
  source: text("source").notNull(),
  chainId: integer("chain_id").notNull(),
  sender: text("sender").notNull(),
  recipient: text("recipient").notNull(),
  token: text("token").notNull(),
  amountWei: text("amount_wei").notNull(),
  maxFeeWei: text("max_fee_wei").notNull(),
  nonce: integer("nonce").notNull(),
  rawTx: text("raw_tx").notNull(),
  expectedHash: text("expected_hash").notNull(),
  status: text("status").notNull().default("signed"),
  createdAt: timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
  updatedAt: timestamp("updated_at",{withTimezone:true}).notNull().defaultNow(),
  confirmedAt: timestamp("confirmed_at",{withTimezone:true}),
  receiptLogIndex: integer("receipt_log_index"),
  reviewReason: text("review_reason"),
  authorizedBy: text("authorized_by"),
  authorizationDigest: text("authorization_digest"),
},t=>[
  uniqueIndex("reward_wallet_outbox_intent_unique").on(t.intentKey),
  uniqueIndex("reward_wallet_outbox_nonce_unique").on(t.chainId,t.sender,t.nonce),
  uniqueIndex("reward_wallet_outbox_hash_unique").on(t.expectedHash),
  index("reward_wallet_outbox_pending_idx").on(t.sender,t.status,t.nonce),
  check("reward_wallet_outbox_amount_check",sql`${t.amountWei}~'^[1-9][0-9]{0,77}$' and ${t.maxFeeWei}~'^[1-9][0-9]{0,77}$'`),
  check("reward_wallet_outbox_identity_check",sql`${t.chainId}=42220 and ${t.nonce}>=0 and ${t.sender}~'^0x[0-9a-f]{40}$' and ${t.recipient}~'^0x[0-9a-f]{40}$' and ${t.token}~'^0x[0-9a-f]{40}$' and ${t.expectedHash}~'^0x[0-9a-f]{64}$' and ${t.rawTx}~'^0x[0-9a-f]+$'`),
  check("reward_wallet_outbox_source_check",sql`${t.source} in ('day','bonus','payback','prize') and ${t.status} in ('signed','unknown','observed','review','confirmed')`),
  check("reward_wallet_outbox_owner_check",sql`(${t.source}='prize' and ${t.authorizedBy} is not null and ${t.authorizedBy}~'^0x[0-9a-f]{40}$' and ${t.authorizationDigest} is not null and ${t.authorizationDigest}~'^[0-9a-f]{64}$') or (${t.source}<>'prize' and ${t.authorizedBy} is null and ${t.authorizationDigest} is null)`),
  check("reward_wallet_outbox_receipt_check",sql`(${t.status}='confirmed' and ${t.confirmedAt} is not null and ${t.receiptLogIndex}>=0 and ${t.receiptLogIndex} is not null) or (${t.status}<>'confirmed' and ${t.confirmedAt} is null and ${t.receiptLogIndex} is null)`),
]);
