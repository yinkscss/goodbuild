CREATE TABLE "streak_cashouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"wallet" text NOT NULL,
	"goodcash_id" text NOT NULL,
	"mode" text NOT NULL,
	"amount_g" text NOT NULL,
	"naira" integer NOT NULL,
	"status" text DEFAULT 'awaiting_signature' NOT NULL,
	"tx_hash" text,
	"bank_name" text NOT NULL,
	"account_name" text NOT NULL,
	"account_last4" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"paid_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "cashout_accounts" ADD COLUMN "provider" text DEFAULT 'paycrest' NOT NULL;--> statement-breakpoint
ALTER TABLE "streak_cashouts" ADD CONSTRAINT "streak_cashouts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "streak_cashouts_goodcash" ON "streak_cashouts" USING btree ("goodcash_id");--> statement-breakpoint
CREATE INDEX "streak_cashouts_user" ON "streak_cashouts" USING btree ("user_id","created_at");