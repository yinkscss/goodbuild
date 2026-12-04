CREATE TABLE "cash_outs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"paycrest_id" text NOT NULL,
	"token" text NOT NULL,
	"amount_to_transfer" text NOT NULL,
	"receive_address" text NOT NULL,
	"valid_until" timestamp with time zone,
	"institution" text NOT NULL,
	"account_last4" text NOT NULL,
	"status" text DEFAULT 'initiated' NOT NULL,
	"deposit_tx_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "daily_completions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"root" text NOT NULL,
	"gd_day" text NOT NULL,
	"day" integer NOT NULL,
	"project_id" uuid,
	"wallet" text NOT NULL,
	"tx_hash" text NOT NULL,
	"deployed" text,
	"streak" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "daily_rewards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"idempotency_key" text NOT NULL,
	"completion_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"root" text NOT NULL,
	"gd_day" text NOT NULL,
	"wallet" text NOT NULL,
	"naira" integer NOT NULL,
	"amount_wei" text NOT NULL,
	"ngn_per_gd" text NOT NULL,
	"status" text DEFAULT 'claimed' NOT NULL,
	"nonce" integer,
	"raw_tx" text,
	"tx_hash" text,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"confirmed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "daily_showcase" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"day" integer NOT NULL,
	"name" text NOT NULL,
	"url" text NOT NULL,
	"description" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app_settings" DROP CONSTRAINT "app_settings_key_known";--> statement-breakpoint
ALTER TABLE "cash_outs" ADD CONSTRAINT "cash_outs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_completions" ADD CONSTRAINT "daily_completions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_completions" ADD CONSTRAINT "daily_completions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_rewards" ADD CONSTRAINT "daily_rewards_completion_id_daily_completions_id_fk" FOREIGN KEY ("completion_id") REFERENCES "public"."daily_completions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_rewards" ADD CONSTRAINT "daily_rewards_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_showcase" ADD CONSTRAINT "daily_showcase_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cash_outs_paycrest" ON "cash_outs" USING btree ("paycrest_id");--> statement-breakpoint
CREATE INDEX "cash_outs_user" ON "cash_outs" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "daily_completions_root_day" ON "daily_completions" USING btree ("root","gd_day");--> statement-breakpoint
CREATE UNIQUE INDEX "daily_completions_tx" ON "daily_completions" USING btree ("tx_hash");--> statement-breakpoint
CREATE INDEX "daily_completions_user" ON "daily_completions" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "daily_rewards_key" ON "daily_rewards" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "daily_rewards_day" ON "daily_rewards" USING btree ("gd_day");--> statement-breakpoint
CREATE UNIQUE INDEX "daily_showcase_user_day" ON "daily_showcase" USING btree ("user_id","day");--> statement-breakpoint
CREATE INDEX "daily_showcase_created" ON "daily_showcase" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "app_settings" ADD CONSTRAINT "app_settings_key_known" CHECK ("app_settings"."key" in ('mainnet_access', 'gas_grants', 'gas_deploy_grants', 'daily_rewards'));