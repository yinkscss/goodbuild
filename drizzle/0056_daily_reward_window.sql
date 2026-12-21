ALTER TABLE "daily_completions" ADD COLUMN IF NOT EXISTS "finished_at" timestamp with time zone;
--> statement-breakpoint
-- D258: day rewards held before the reward window are not paid in full. Each becomes ₦100, added to the person's next
-- in-window reward. A reason outside HELD_REASONS, so the held-payout sweep never pays them after a top-up.
UPDATE "daily_rewards" SET "error" = 'held_stipend', "naira" = 100 WHERE "kind" = 'day' AND "status" = 'skipped' AND "error" IN ('wallet_low', 'day_cap');
