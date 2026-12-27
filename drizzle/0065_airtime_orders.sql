CREATE TABLE "airtime_orders" (
	"id" text PRIMARY KEY NOT NULL,
	"order_ref" text NOT NULL,
	"user_id" uuid NOT NULL,
	"wallet" text NOT NULL,
	"network" text NOT NULL,
	"phone_masked" text NOT NULL,
	"naira" integer NOT NULL,
	"gd_wei" text NOT NULL,
	"status" text NOT NULL,
	"tx_hash" text,
	"refund_hash" text,
	"note" text,
	"expires_at" timestamp with time zone NOT NULL,
	"paid_at" timestamp with time zone,
	"next_check_at" timestamp with time zone NOT NULL,
	"alerted_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "airtime_orders" ADD CONSTRAINT "airtime_orders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "airtime_orders_ref" ON "airtime_orders" USING btree ("order_ref");--> statement-breakpoint
CREATE INDEX "airtime_orders_wallet" ON "airtime_orders" USING btree ("wallet","created_at");--> statement-breakpoint
CREATE INDEX "airtime_orders_open" ON "airtime_orders" USING btree ("next_check_at") WHERE "airtime_orders"."closed_at" is null;