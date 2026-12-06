ALTER TABLE "gas_grants" DROP CONSTRAINT "gas_grants_reason_known";--> statement-breakpoint
ALTER TABLE "gas_grants" ADD CONSTRAINT "gas_grants_reason_known" CHECK ("gas_grants"."reason" in ('hackathon_vote', 'deploy', 'payment'));--> statement-breakpoint
ALTER TABLE "gas_grants" DROP CONSTRAINT "gas_grants_plan_key_check";--> statement-breakpoint
ALTER TABLE "gas_grants" ADD CONSTRAINT "gas_grants_plan_key_check" CHECK (("gas_grants"."reason" in ('deploy', 'payment')) = ("gas_grants"."plan_key" is not null));--> statement-breakpoint
ALTER TABLE "cash_outs" ADD COLUMN "wallet" text;
