CREATE TABLE "hackathon_prize_awards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hackathon" text NOT NULL,
	"entry_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"wallet" text NOT NULL,
	"goodid_root" text NOT NULL,
	"rank" integer NOT NULL,
	"title" text NOT NULL,
	"alias" text NOT NULL,
	"approvals" integer NOT NULL,
	"rank_gd" integer NOT NULL,
	"approval_rate_gd" integer NOT NULL,
	"approval_gd" integer NOT NULL,
	"total_gd" integer NOT NULL,
	"snapshot_hash" text NOT NULL,
	"frozen_at" timestamp with time zone NOT NULL,
	"frozen_by" uuid NOT NULL,
	"requested_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"paid_tx_hash" text,
	"paid_log_index" integer,
	"paid_by" uuid,
	CONSTRAINT "hackathon_prize_awards_amount_check" CHECK ("hackathon_prize_awards"."rank" between 11 and 20 and "hackathon_prize_awards"."rank_gd"=16100 and "hackathon_prize_awards"."approvals">=0 and "hackathon_prize_awards"."approval_rate_gd">=0 and "hackathon_prize_awards"."approval_gd"="hackathon_prize_awards"."approvals"*"hackathon_prize_awards"."approval_rate_gd" and "hackathon_prize_awards"."total_gd"="hackathon_prize_awards"."rank_gd"+"hackathon_prize_awards"."approval_gd"),
	CONSTRAINT "hackathon_prize_awards_receipt_check" CHECK (("hackathon_prize_awards"."paid_at" is null and "hackathon_prize_awards"."paid_tx_hash" is null and "hackathon_prize_awards"."paid_log_index" is null and "hackathon_prize_awards"."paid_by" is null) or ("hackathon_prize_awards"."requested_at" is not null and "hackathon_prize_awards"."paid_at" is not null and "hackathon_prize_awards"."paid_tx_hash" is not null and "hackathon_prize_awards"."paid_log_index" is not null and "hackathon_prize_awards"."paid_log_index">=0 and "hackathon_prize_awards"."paid_by" is not null))
);
--> statement-breakpoint
ALTER TABLE "hackathon_prize_awards" ADD CONSTRAINT "hackathon_prize_awards_entry_id_hackathon_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."hackathon_entries"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hackathon_prize_awards" ADD CONSTRAINT "hackathon_prize_awards_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hackathon_prize_awards" ADD CONSTRAINT "hackathon_prize_awards_frozen_by_users_id_fk" FOREIGN KEY ("frozen_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hackathon_prize_awards" ADD CONSTRAINT "hackathon_prize_awards_paid_by_users_id_fk" FOREIGN KEY ("paid_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "hackathon_prize_awards_rank_unique" ON "hackathon_prize_awards" USING btree ("hackathon","rank");--> statement-breakpoint
CREATE UNIQUE INDEX "hackathon_prize_awards_entry_unique" ON "hackathon_prize_awards" USING btree ("hackathon","entry_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hackathon_prize_awards_user_unique" ON "hackathon_prize_awards" USING btree ("hackathon","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hackathon_prize_awards_root_unique" ON "hackathon_prize_awards" USING btree ("hackathon","goodid_root");--> statement-breakpoint
CREATE UNIQUE INDEX "hackathon_prize_awards_wallet_unique" ON "hackathon_prize_awards" USING btree ("hackathon","wallet");--> statement-breakpoint
CREATE UNIQUE INDEX "hackathon_prize_awards_receipt_unique" ON "hackathon_prize_awards" USING btree ("paid_tx_hash","paid_log_index");--> statement-breakpoint
-- Hand-written: award identity and amount never change after the audited freeze.
CREATE FUNCTION "keep_hackathon_prize_award"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'Final prize awards cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF (to_jsonb(NEW) - ARRAY['requested_at','paid_at','paid_tx_hash','paid_log_index','paid_by'])
     IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['requested_at','paid_at','paid_tx_hash','paid_log_index','paid_by']) THEN
    RAISE EXCEPTION 'Final prize award fields are immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.requested_at IS NOT NULL AND NEW.requested_at IS DISTINCT FROM OLD.requested_at THEN
    RAISE EXCEPTION 'The original claim request must be retained' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.requested_at IS NOT NULL AND NEW.requested_at < NEW.frozen_at THEN
    RAISE EXCEPTION 'Claim request predates the award freeze' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.paid_at IS NOT NULL AND to_jsonb(NEW) IS DISTINCT FROM to_jsonb(OLD) THEN
    RAISE EXCEPTION 'Confirmed prize receipts are immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.paid_at IS NOT NULL AND (OLD.requested_at IS NULL OR NEW.paid_at < date_trunc('second',NEW.requested_at)) THEN
    RAISE EXCEPTION 'A receipt must follow the original claim request' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "hackathon_prize_award_guard" BEFORE UPDATE OR DELETE ON "hackathon_prize_awards" FOR EACH ROW EXECUTE FUNCTION "keep_hackathon_prize_award"();
--> statement-breakpoint
CREATE TRIGGER "hackathon_prize_award_no_truncate" BEFORE TRUNCATE ON "hackathon_prize_awards" FOR EACH STATEMENT EXECUTE FUNCTION "keep_hackathon_prize_award"();
