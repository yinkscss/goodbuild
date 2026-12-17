CREATE TABLE "checkin_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"outcome" text NOT NULL,
	"step" text,
	"page" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "checkin_events_kind_known" CHECK ("checkin_events"."kind" in ('refill', 'welcome', 'verified', 'deploy', 'hello', 'approve')),
	CONSTRAINT "checkin_events_outcome_known" CHECK ("checkin_events"."outcome" in ('shown', 'snoozed', 'confirmed', 'refused', 'skipped', 'failed')),
	CONSTRAINT "checkin_events_step_known" CHECK ("checkin_events"."step" is null or "checkin_events"."step" in ('claims', 'chain', 'fee_read', 'fee_cover', 'funding', 'send', 'receipt'))
);
--> statement-breakpoint
ALTER TABLE "checkin_events" ADD CONSTRAINT "checkin_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "checkin_events_user_created_idx" ON "checkin_events" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "checkin_events_created_idx" ON "checkin_events" USING btree ("created_at");