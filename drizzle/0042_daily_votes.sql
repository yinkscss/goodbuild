CREATE TABLE "daily_votes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"completion_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"wallet" text NOT NULL,
	"gd_day" text NOT NULL,
	"status" text NOT NULL,
	"reason" text,
	"power" text,
	"before" jsonb,
	"planned" jsonb,
	"target" jsonb,
	"goodcash_recipient" text,
	"tx_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "daily_votes" ADD CONSTRAINT "daily_votes_completion_id_daily_completions_id_fk" FOREIGN KEY ("completion_id") REFERENCES "public"."daily_completions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_votes" ADD CONSTRAINT "daily_votes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "daily_votes_completion" ON "daily_votes" USING btree ("completion_id");--> statement-breakpoint
CREATE INDEX "daily_votes_user" ON "daily_votes" USING btree ("user_id");