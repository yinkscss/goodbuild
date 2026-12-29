import { sql } from "drizzle-orm";
import { boolean, integer, pgTable, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

/** The one X account the daily posts go to (D278). Always row 1. */
export const xAccount = pgTable("x_account", {
  id: integer("id").primaryKey().default(1),
  xUserId: text("x_user_id"),
  username: text("username"),
  /** X swaps this for a new one each time it is used. Encrypted (src/server/github/crypto.ts, purpose "x-token-v1"). Null: not connected. */
  refreshEnc: text("refresh_enc"),
  /** The owner's switch. Off until they press Start. */
  posting: boolean("posting").notNull().default(false),
  /** The last problem told to the owner, "<Lagos day>:<problem>", so it is told once a day. */
  lastAlert: text("last_alert"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * sending: X was asked, no answer yet. sent: it is on X. unclear: X may or may not have it, so nothing more goes out
 * until the owner says. refused: X said no, so it is not on X and may be tried on another day. skipped: the owner's choice.
 */
export const X_POST_STATUSES = ["sending", "sent", "unclear", "refused", "skipped"] as const;
export type XPostStatus = (typeof X_POST_STATUSES)[number];

export const xPosts = pgTable(
  "x_posts",
  {
    id: serial("id").primaryKey(),
    /** The folder name in docs/updates. */
    postId: text("post_id").notNull(),
    /** The day in Lagos it went out, "2027-01-05". Null when skipped. */
    day: text("day"),
    status: text("status", { enum: X_POST_STATUSES }).notNull(),
    tweetId: text("tweet_id"),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // The database, not the code, makes sure of one post a day and each post once.
    uniqueIndex("x_posts_day_unique").on(t.day),
    uniqueIndex("x_posts_post_unique").on(t.postId).where(sql`${t.status} <> 'refused'`),
  ],
);
export type XPostRow = typeof xPosts.$inferSelect;
