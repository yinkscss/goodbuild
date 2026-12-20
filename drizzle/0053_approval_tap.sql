ALTER TABLE "hackathon_approvals" ADD COLUMN "tx_hash" text;--> statement-breakpoint
CREATE UNIQUE INDEX "hackathon_approvals_tx_unique" ON "hackathon_approvals" USING btree ("tx_hash");