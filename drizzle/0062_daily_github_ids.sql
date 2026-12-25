-- These rows only help an interrupted try find its repository again. Without GitHub's id for it they can't, so they go;
-- nothing on GitHub changes, and the app gets another repository name.
DELETE FROM "github_attempts";--> statement-breakpoint
ALTER TABLE "github_attempts" ADD COLUMN "repo_id" text NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_github" ADD COLUMN "recorded_tx" text;