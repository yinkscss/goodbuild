ALTER TABLE "daily_bank_settings" ADD COLUMN "pot_gd" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_bank_settings" ADD COLUMN "pot_need_gd" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_bank_settings" ADD COLUMN "pot_ready_gd" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_banks" ADD COLUMN "pot_on" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_banks" ADD COLUMN "pot_target_gd" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_banks" ADD COLUMN "pot_funded_gd" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_banks" ADD COLUMN "pot_need_gd" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_banks" ADD COLUMN "pot_builders" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_completions" ADD COLUMN "level_days" integer;