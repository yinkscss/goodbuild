CREATE TABLE "contract_activity" (
	"chain_id" integer NOT NULL,
	"address" text PRIMARY KEY NOT NULL,
	"transactions" integer DEFAULT 0 NOT NULL,
	"other_transactions" integer DEFAULT 0 NOT NULL,
	"wallets" integer DEFAULT 0 NOT NULL,
	"other_wallets" integer DEFAULT 0 NOT NULL,
	"last_tx_at" timestamp with time zone,
	"capped" boolean DEFAULT false NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "deployments" ADD COLUMN "verify_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "deployments" ADD COLUMN "verify_checked_at" timestamp with time zone;