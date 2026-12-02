import { bigint, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { users } from "./schema";

/**
 * "Claim today" (D194): one row per GoodDollar identity per GoodDollar day. The person's own wallet sent a
 * check-in to GoodBuildClaims and the server read it from the chain before this row was written.
 * `root` and `gd_day` are unique together, so one human gets one claim a day whatever wallets they use;
 * `tx_hash` is unique, so one transaction can't pay twice.
 */
export const dailyClaims = pgTable(
  "daily_claims",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    /** Lowercased GoodDollar root. */
    root: text("root").notNull(),
    /** GoodDollar day this claim counts for, `2026-12-02` (the day that began at noon UTC on that date). */
    gdDay: text("gd_day").notNull(),
    wallet: text("wallet").notNull(),
    txHash: text("tx_hash").notNull(),
    /** Consecutive GoodDollar days, this one included. */
    streak: integer("streak").notNull(),
    /** Claim days in all, this one included. Sets the level. */
    lifetimeDays: integer("lifetime_days").notNull(),
    /** Streak freezes held after this claim. */
    freezes: integer("freezes").notNull().default(0),
    /** True when a freeze covered the one day missed before this claim. */
    usedFreeze: integer("used_freeze").notNull().default(0),
    creditsMicro: bigint("credits_micro", { mode: "number" }).notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("daily_claims_root_day").on(t.root, t.gdDay),
    uniqueIndex("daily_claims_tx").on(t.txHash),
    index("daily_claims_user").on(t.userId),
  ],
);

export type DailyClaim = typeof dailyClaims.$inferSelect;
