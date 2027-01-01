ALTER TABLE "reward_wallet_outbox" ADD COLUMN "authorized_by" text;--> statement-breakpoint
ALTER TABLE "reward_wallet_outbox" ADD COLUMN "authorization_digest" text;--> statement-breakpoint
ALTER TABLE "reward_wallet_outbox" ADD CONSTRAINT "reward_wallet_outbox_owner_check" CHECK (("reward_wallet_outbox"."source"='prize' and "reward_wallet_outbox"."authorized_by" is not null and "reward_wallet_outbox"."authorized_by"~'^0x[0-9a-f]{40}$' and "reward_wallet_outbox"."authorization_digest" is not null and "reward_wallet_outbox"."authorization_digest"~'^[0-9a-f]{64}$') or ("reward_wallet_outbox"."source"<>'prize' and "reward_wallet_outbox"."authorized_by" is null and "reward_wallet_outbox"."authorization_digest" is null));
--> statement-breakpoint
CREATE OR REPLACE FUNCTION reward_wallet_outbox_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN RAISE EXCEPTION 'reward wallet intent cannot be removed'; END IF;
  IF (NEW.intent_key,NEW.source,NEW.chain_id,NEW.sender,NEW.recipient,NEW.token,NEW.amount_wei,NEW.max_fee_wei,NEW.nonce,NEW.raw_tx,NEW.expected_hash,NEW.created_at,NEW.authorized_by,NEW.authorization_digest)
     IS DISTINCT FROM (OLD.intent_key,OLD.source,OLD.chain_id,OLD.sender,OLD.recipient,OLD.token,OLD.amount_wei,OLD.max_fee_wei,OLD.nonce,OLD.raw_tx,OLD.expected_hash,OLD.created_at,OLD.authorized_by,OLD.authorization_digest)
  THEN RAISE EXCEPTION 'reward wallet intent fields are immutable'; END IF;
  IF OLD.status='confirmed' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'confirmed reward wallet receipt is immutable'; END IF;
  IF OLD.status='review' AND NEW.status<>'review' THEN RAISE EXCEPTION 'reward wallet review hold is immutable'; END IF;
  RETURN NEW;
END;
$$;
