CREATE TABLE "github_attempts" (
	"project_id" uuid PRIMARY KEY NOT NULL,
	"full_name" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "github_attempts" ADD CONSTRAINT "github_attempts_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- An older link under a name GitHub has since given out again points at a repository that was deleted or renamed. Only the
-- newest link can be right. This removes GoodBuild's note of the old one; nothing on GitHub changes, and the app can be linked again.
DELETE FROM "github_repos" a USING "github_repos" b WHERE lower(a."full_name") = lower(b."full_name") AND (a."created_at", a."project_id") < (b."created_at", b."project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "github_repos_full_name_unique" ON "github_repos" USING btree (lower("full_name"));