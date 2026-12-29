CREATE TABLE "x_account" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"x_user_id" text,
	"username" text,
	"refresh_enc" text,
	"posting" boolean DEFAULT false NOT NULL,
	"last_alert" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "x_posts" (
	"id" serial PRIMARY KEY NOT NULL,
	"post_id" text NOT NULL,
	"day" text,
	"status" text NOT NULL,
	"tweet_id" text,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "x_posts_day_unique" ON "x_posts" USING btree ("day");--> statement-breakpoint
CREATE UNIQUE INDEX "x_posts_post_unique" ON "x_posts" USING btree ("post_id") WHERE "x_posts"."status" <> 'refused';