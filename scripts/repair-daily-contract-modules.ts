/**
 * One-off repair for 28-day projects started before D212 (docs/DECISIONS.md): they have contracts but no
 * `src/contracts/<Name>.ts` ABI modules, so their preview crashed and their publish build failed. Writes the modules the
 * builder would have written into the saved files (NO new version: a version number is in the salt of a day's CREATE2
 * address, so a new version would break a day that is signed or sent but not counted), with the live address of any
 * deployed contract, and publishes again the apps that are live. Idempotent: a project that already has its modules is
 * not touched. With --publish-unpublished, a counted day with no public address is published too, whether or not this
 * run wrote its modules. A row marked "failed" says what was and was not done.
 *
 *   pnpm repair:daily-modules -- --dry-run                       # print what would change, change nothing
 *   pnpm repair:daily-modules                                    # write the modules, publish live apps again
 *   pnpm repair:daily-modules -- --publish-unpublished           # also publish counted days that never got an address
 *
 * Run against production with its DATABASE_URL (and the same environment the app runs with, for the publish build).
 */
import { getDb } from "../src/server/db/client";
import { repairDailyContractModules } from "../src/server/daily-build/repair";

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const rows = await repairDailyContractModules(await getDb(), { dryRun, publishUnpublished: args.includes("--publish-unpublished"), log: (l) => console.log(l) });
  const count = (a: string) => rows.filter((r) => r.action === a).length;
  console.log(`${dryRun ? "Dry run: " : ""}${rows.length} project(s): ${count("modules")} modules only, ${count("modules+republish")} modules and republish, ${count("modules+publish")} modules and first publish, ${count("publish")} first publish only, ${count("failed")} failed.`);
  process.exit(rows.some((r) => r.action === "failed") ? 2 : 0);
}

main().catch((e) => {
  console.error(`repair failed: ${(e as Error).message}`);
  process.exit(1);
});
