CREATE TABLE "daily_bank_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"start_day" text,
	"bank_gd" integer DEFAULT 100000 NOT NULL,
	"payback_gd" integer DEFAULT 20000 NOT NULL,
	"ready_gd" integer DEFAULT 0 NOT NULL,
	"ready_at" timestamp with time zone,
	"last_ngn_per_gd" text,
	"last_alert_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text
);
--> statement-breakpoint
CREATE TABLE "daily_banks" (
	"gd_day" text PRIMARY KEY NOT NULL,
	"target_gd" integer NOT NULL,
	"funded_gd" integer NOT NULL,
	"state" text DEFAULT 'open' NOT NULL,
	"builders" integer DEFAULT 0 NOT NULL,
	"share_gd" integer DEFAULT 0 NOT NULL,
	"share_naira" integer DEFAULT 0 NOT NULL,
	"ngn_per_gd" text,
	"rollover_gd" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"split_at" timestamp with time zone
);
