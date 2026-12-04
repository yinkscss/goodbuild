CREATE TABLE "cashout_accounts" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"institution" text NOT NULL,
	"institution_name" text NOT NULL,
	"account_identifier" text NOT NULL,
	"account_name" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cash_outs" ADD COLUMN "naira" integer;--> statement-breakpoint
ALTER TABLE "cash_outs" ADD COLUMN "max_gd_in" text;--> statement-breakpoint
ALTER TABLE "cash_outs" ADD COLUMN "usdm_max" text;--> statement-breakpoint
ALTER TABLE "cash_outs" ADD COLUMN "order_ref" text;--> statement-breakpoint
ALTER TABLE "cashout_accounts" ADD CONSTRAINT "cashout_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;