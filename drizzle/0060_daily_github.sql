CREATE TABLE "daily_github" (
	"project_id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"full_name" text NOT NULL,
	"github_id" text NOT NULL,
	"commit_sha" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "checkin_events" DROP CONSTRAINT "checkin_events_kind_known";--> statement-breakpoint
ALTER TABLE "daily_github" ADD CONSTRAINT "daily_github_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_github" ADD CONSTRAINT "daily_github_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "daily_github_user" ON "daily_github" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "checkin_events" ADD CONSTRAINT "checkin_events_kind_known" CHECK ("checkin_events"."kind" in ('refill', 'welcome', 'verified', 'deploy', 'hello', 'approve', 'vote', 'friend', 'github'));