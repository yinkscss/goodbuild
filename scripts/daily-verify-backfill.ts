/**
 * One-off backfill for 28-day product contracts counted before D221 (docs/DECISIONS.md): their `deployments` rows have
 * no standard JSON, so the app showed them as "Not verified yet" and the hourly sweep skipped them. For each row this
 * compiles the deployed version, checks it hashes to the recorded source, saves the standard JSON and the constructor
 * arguments (read back from the person's `complete` transaction), and submits it to Sourcify. Idempotent: a row with
 * its sources saved is skipped. Sourcify answers "already verified" for the contracts matched by hand on 7 Dec 2026,
 * which counts as verified; a row with the person's renamed source can upgrade to an exact match.
 *
 * The contract each product creates in its constructor (a pot, a ballot) is submitted too.
 *
 * With --republish, every live 28-day app whose contracts are still GoodBuild's own is published again, so its page
 * drops the "Unaudited contract" notice (D221). Run that only after the release with D221 is live.
 *
 *   pnpm verify:daily-backfill -- --dry-run              # list the rows and the apps, change nothing
 *   pnpm verify:daily-backfill                           # save sources and verify
 *   pnpm verify:daily-backfill -- --republish            # also publish the live 28-day apps again
 *
 * Run against production with its DATABASE_URL.
 */
import { and, eq, isNull, like } from "drizzle-orm";
import { createPublicClient, http, type Address, type Hex } from "viem";
import { celo } from "viem/chains";

import { loadFiles } from "../src/server/agent/store";
import { getDb, type Db } from "../src/server/db/client";
import { publications } from "../src/server/db/publish-schema";
import { projects } from "../src/server/db/schema";
import { DAILY_TEMPLATE_PREFIX } from "../src/server/daily-build/service";
import { matchesShippedSource } from "../src/server/daily-build/shipped";
import { saveDailySources, unverifiedDailyDeployments, verifyChildContracts } from "../src/server/daily-build/verify";
import { verifyDeployment } from "../src/server/deploy/verify";
import { publishApp } from "../src/server/publish/service";

/** Publish again every live 28-day app whose contracts are unchanged, so its page is built with D221's notice. */
async function republishLive(db: Db, dryRun: boolean) {
  const live = await db
    .select({ project: projects, slug: publications.slug })
    .from(publications)
    .innerJoin(projects, eq(projects.id, publications.projectId))
    .where(and(like(projects.templateId, `${DAILY_TEMPLATE_PREFIX}%`), isNull(publications.unpublishedAt), isNull(publications.disabledAt)));
  let done = 0;
  for (const { project, slug } of live) {
    if (!(await matchesShippedSource(db, project.id, await loadFiles(db, project.id)))) continue;
    if (project.turnStartedAt) {
      console.log(`${slug}: skipped, a build is running`);
      continue;
    }
    if (dryRun) {
      console.log(`${slug}: would publish again`);
      continue;
    }
    try {
      await publishApp(db, project, slug);
      done++;
      console.log(`${slug}: published again`);
    } catch (error) {
      console.log(`${slug}: failed (${(error as Error).message})`);
    }
  }
  console.log(`${live.length} live 28-day app(s); ${dryRun ? "dry run" : `${done} published again`}.`);
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const db = await getDb();
  const client = createPublicClient({ chain: celo, transport: http(process.env.CELO_RPC_URL || "https://forno.celo.org") });
  const txInput = async (hash: Hex) => (await client.getTransaction({ hash })).input;
  const getCode = (address: Address) => client.getCode({ address });
  const rows = await unverifiedDailyDeployments(db);
  console.log(`${rows.length} daily product contract(s) without saved sources.`);
  const tally: Record<string, number> = {};
  for (const d of rows) {
    if (dryRun) {
      console.log(`${d.address} ${d.contractName} v${d.version} ${d.verifyStatus}`);
      continue;
    }
    const { outcome, row } = await saveDailySources(db, d, { txInput });
    let status = outcome;
    if (outcome === "saved") {
      status = (await verifyDeployment(db, row, fetch, { bytecodeRetries: 1, retryMs: 5000 })).verifyStatus as typeof status;
      for (const c of await verifyChildContracts(row, { getCode }).catch(() => [])) console.log(`  ${c.address} ${c.name}: ${c.status}`);
    }
    tally[status] = (tally[status] ?? 0) + 1;
    console.log(`${d.address} ${d.contractName}: ${status}`);
  }
  if (!dryRun) console.log(Object.entries(tally).map(([k, v]) => `${v} ${k}`).join(", ") || "Nothing to do.");
  if (process.argv.includes("--republish") || dryRun) await republishLive(db, dryRun);
  process.exit(0);
}

main().catch((e) => {
  console.error(`backfill failed: ${(e as Error).message}`);
  process.exit(1);
});
