ALTER TABLE "daily_banks" ADD COLUMN "levels" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_banks" ADD COLUMN "half_parts" integer DEFAULT 0 NOT NULL;