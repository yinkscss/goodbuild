CREATE TABLE "reward_wallet_outbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"intent_key" text NOT NULL,
	"source" text NOT NULL,
	"chain_id" integer NOT NULL,
	"sender" text NOT NULL,
	"recipient" text NOT NULL,
	"token" text NOT NULL,
	"amount_wei" text NOT NULL,
	"max_fee_wei" text NOT NULL,
	"nonce" integer NOT NULL,
	"raw_tx" text NOT NULL,
	"expected_hash" text NOT NULL,
	"status" text DEFAULT 'signed' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"confirmed_at" timestamp with time zone,
	"receipt_log_index" integer,
	"review_reason" text,
	CONSTRAINT "reward_wallet_outbox_amount_check" CHECK ("reward_wallet_outbox"."amount_wei"~'^[1-9][0-9]{0,77}$' and "reward_wallet_outbox"."max_fee_wei"~'^[1-9][0-9]{0,77}$'),
	CONSTRAINT "reward_wallet_outbox_identity_check" CHECK ("reward_wallet_outbox"."chain_id"=42220 and "reward_wallet_outbox"."nonce">=0 and "reward_wallet_outbox"."sender"~'^0x[0-9a-f]{40}$' and "reward_wallet_outbox"."recipient"~'^0x[0-9a-f]{40}$' and "reward_wallet_outbox"."token"~'^0x[0-9a-f]{40}$' and "reward_wallet_outbox"."expected_hash"~'^0x[0-9a-f]{64}$' and "reward_wallet_outbox"."raw_tx"~'^0x[0-9a-f]+$'),
	CONSTRAINT "reward_wallet_outbox_source_check" CHECK ("reward_wallet_outbox"."source" in ('day','bonus','payback','prize') and "reward_wallet_outbox"."status" in ('signed','unknown','observed','review','confirmed')),
	CONSTRAINT "reward_wallet_outbox_receipt_check" CHECK (("reward_wallet_outbox"."status"='confirmed' and "reward_wallet_outbox"."confirmed_at" is not null and "reward_wallet_outbox"."receipt_log_index">=0 and "reward_wallet_outbox"."receipt_log_index" is not null) or ("reward_wallet_outbox"."status"<>'confirmed' and "reward_wallet_outbox"."confirmed_at" is null and "reward_wallet_outbox"."receipt_log_index" is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "reward_wallet_outbox_intent_unique" ON "reward_wallet_outbox" USING btree ("intent_key");--> statement-breakpoint
CREATE UNIQUE INDEX "reward_wallet_outbox_nonce_unique" ON "reward_wallet_outbox" USING btree ("chain_id","sender","nonce");--> statement-breakpoint
CREATE UNIQUE INDEX "reward_wallet_outbox_hash_unique" ON "reward_wallet_outbox" USING btree ("expected_hash");--> statement-breakpoint
CREATE INDEX "reward_wallet_outbox_pending_idx" ON "reward_wallet_outbox" USING btree ("sender","status","nonce");--> statement-breakpoint
CREATE FUNCTION reward_wallet_outbox_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN RAISE EXCEPTION 'reward wallet intent cannot be removed'; END IF;
  IF (NEW.intent_key,NEW.source,NEW.chain_id,NEW.sender,NEW.recipient,NEW.token,NEW.amount_wei,NEW.max_fee_wei,NEW.nonce,NEW.raw_tx,NEW.expected_hash,NEW.created_at)
     IS DISTINCT FROM (OLD.intent_key,OLD.source,OLD.chain_id,OLD.sender,OLD.recipient,OLD.token,OLD.amount_wei,OLD.max_fee_wei,OLD.nonce,OLD.raw_tx,OLD.expected_hash,OLD.created_at)
  THEN RAISE EXCEPTION 'reward wallet intent fields are immutable'; END IF;
  IF OLD.status='confirmed' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'confirmed reward wallet receipt is immutable'; END IF;
  IF OLD.status='review' AND NEW.status<>'review' THEN RAISE EXCEPTION 'reward wallet review hold is immutable'; END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER reward_wallet_outbox_guard BEFORE UPDATE OR DELETE ON reward_wallet_outbox FOR EACH ROW EXECUTE FUNCTION reward_wallet_outbox_immutable();
--> statement-breakpoint
CREATE TRIGGER reward_wallet_outbox_guard_truncate BEFORE TRUNCATE ON reward_wallet_outbox FOR EACH STATEMENT EXECUTE FUNCTION reward_wallet_outbox_immutable();
