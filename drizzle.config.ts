import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: ["./src/server/db/schema.ts", "./src/server/db/deploy-schema.ts", "./src/server/db/publish-schema.ts", "./src/server/db/app-data-schema.ts", "./src/server/db/settings-schema.ts", "./src/server/db/onchain-credits-schema.ts", "./src/server/db/credit-quotes-schema.ts", "./src/server/db/github-schema.ts", "./src/server/db/x-posts-schema.ts", "./src/server/db/hackathon-schema.ts", "./src/server/db/gas-grant-schema.ts", "./src/server/db/referral-schema.ts", "./src/server/db/registry-schema.ts", "./src/server/db/ambassador-schema.ts", "./src/server/db/provider-schema.ts", "./src/server/db/daily-build-schema.ts"],
  out: "./drizzle",
  dbCredentials: { url: process.env.DATABASE_URL ?? "postgres://localhost:5432/goodbuild" },
});
