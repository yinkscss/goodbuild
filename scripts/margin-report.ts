/**
 * Read-only weekly AI margin (D185): credit charged for paid AI use against what the AI cost, by who paid. Totals only,
 * in a READ ONLY transaction. Run against production with its DATABASE_URL:
 *
 *   pnpm margin                 # the last 8 weeks
 *   pnpm margin -- --weeks 12   # more weeks
 *   pnpm margin -- --json       # machine-readable
 */
import { getDb } from "../src/server/db/client";
import { formatMargin, marginReport } from "../src/server/reports/margin";

async function main() {
  const args = process.argv.slice(2);
  const at = args.indexOf("--weeks");
  const weeks = at >= 0 ? Number(args[at + 1]) : 8;
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 104) throw new Error("--weeks takes a whole number from 1 to 104");
  const report = await marginReport(await getDb(), { weeks });
  console.log(args.includes("--json") ? JSON.stringify(report, null, 2) : formatMargin(report));
  process.exit(0);
}

main().catch((e) => {
  console.error(`margin report failed: ${(e as Error).message}`);
  process.exit(1);
});
