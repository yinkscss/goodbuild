CREATE TABLE IF NOT EXISTS "daily_draws" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"root" text NOT NULL,
	"gd_day" text NOT NULL,
	"position" integer NOT NULL,
	"quest_type" text NOT NULL,
	"quest_id" text NOT NULL,
	"product_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "daily_draws_root_day" ON "daily_draws" USING btree ("root","gd_day");
