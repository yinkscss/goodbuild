-- Preserve original migration history. Require an exact post-request timestamp at the database boundary.
CREATE OR REPLACE FUNCTION "keep_hackathon_prize_award"() RETURNS trigger LANGUAGE plpgsql AS $$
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
  IF NEW.paid_at IS NOT NULL AND (OLD.requested_at IS NULL OR NEW.paid_at < NEW.requested_at) THEN
    RAISE EXCEPTION 'A receipt must follow the original claim request' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
