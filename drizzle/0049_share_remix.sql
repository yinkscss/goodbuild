CREATE TABLE "project_shares" (
	"code" text PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"version_number" integer NOT NULL,
	"chain_id" integer NOT NULL,
	"upgradeable" boolean DEFAULT false NOT NULL,
	"asset_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"stopped_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "remix_of_project_id" uuid;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "remix_of_name" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "remix_of_creator" text;--> statement-breakpoint
ALTER TABLE "project_shares" ADD CONSTRAINT "project_shares_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "project_shares_project_idx" ON "project_shares" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "project_shares_live_idx" ON "project_shares" USING btree ("project_id") WHERE "project_shares"."stopped_at" IS NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_remix_of_project_id_projects_id_fk" FOREIGN KEY ("remix_of_project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "projects_remix_of_idx" ON "projects" USING btree ("remix_of_project_id") WHERE "projects"."remix_of_project_id" IS NOT NULL;