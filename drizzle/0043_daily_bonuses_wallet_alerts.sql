CREATE TABLE "wallet_alerts" (
	"wallet" text PRIMARY KEY NOT NULL,
	"last_alert_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "daily_follow_claims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"root" text NOT NULL,
	"status" text NOT NULL,
	"image_hash" text NOT NULL,
	"verdict" text,
	"image" "bytea",
	"image_type" text,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "daily_rewards" ALTER COLUMN "completion_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_rewards" ADD COLUMN "kind" text DEFAULT 'day' NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_follow_claims" ADD CONSTRAINT "daily_follow_claims_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "daily_follow_claims_root" ON "daily_follow_claims" USING btree ("root","created_at");--> statement-breakpoint
CREATE INDEX "daily_follow_claims_hash" ON "daily_follow_claims" USING btree ("image_hash");