CREATE TABLE "app_friends" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"builder_user_id" uuid NOT NULL,
	"project_id" uuid,
	"friend_user_id" uuid NOT NULL,
	"friend_root" text NOT NULL,
	"tx_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "checkin_events" DROP CONSTRAINT "checkin_events_kind_known";--> statement-breakpoint
ALTER TABLE "app_friends" ADD CONSTRAINT "app_friends_builder_user_id_users_id_fk" FOREIGN KEY ("builder_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_friends" ADD CONSTRAINT "app_friends_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_friends" ADD CONSTRAINT "app_friends_friend_user_id_users_id_fk" FOREIGN KEY ("friend_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "app_friends_builder_root" ON "app_friends" USING btree ("builder_user_id","friend_root");--> statement-breakpoint
CREATE UNIQUE INDEX "app_friends_tx" ON "app_friends" USING btree ("tx_hash");--> statement-breakpoint
CREATE INDEX "app_friends_root" ON "app_friends" USING btree ("friend_root");--> statement-breakpoint
ALTER TABLE "checkin_events" ADD CONSTRAINT "checkin_events_kind_known" CHECK ("checkin_events"."kind" in ('refill', 'welcome', 'verified', 'deploy', 'hello', 'approve', 'vote', 'friend'));