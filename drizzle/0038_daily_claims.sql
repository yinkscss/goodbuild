CREATE TABLE "daily_claims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"root" text NOT NULL,
	"gd_day" text NOT NULL,
	"wallet" text NOT NULL,
	"tx_hash" text NOT NULL,
	"streak" integer NOT NULL,
	"lifetime_days" integer NOT NULL,
	"freezes" integer DEFAULT 0 NOT NULL,
	"used_freeze" integer DEFAULT 0 NOT NULL,
	"credits_micro" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "daily_claims" ADD CONSTRAINT "daily_claims_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "daily_claims_root_day" ON "daily_claims" USING btree ("root","gd_day");--> statement-breakpoint
CREATE UNIQUE INDEX "daily_claims_tx" ON "daily_claims" USING btree ("tx_hash");--> statement-breakpoint
CREATE INDEX "daily_claims_user" ON "daily_claims" USING btree ("user_id");