import "server-only";

import { eq, sql } from "drizzle-orm";

import { loadFiles } from "@/server/agent/store";
import { PLATFORM_DIR } from "@/server/agent/template";
import type { Db } from "@/server/db/client";
import { dailyCompletions } from "@/server/db/daily-build-schema";
import { publications } from "@/server/db/publish-schema";
import { projects } from "@/server/db/schema";
import { loadDeployedAddresses } from "@/server/deploy/addresses";
import { publishApp } from "@/server/publish/service";

import { compileModuleContracts, lacksModules, moduleFiles, writeModuleFiles } from "./contract-modules";
import { publishDailyProduct } from "./publish";
import { DAILY_TEMPLATE_PREFIX, productForProject } from "./service";

/**
 * One-off repair for 28-day projects started before D212, which have contracts but no `src/contracts/<Name>.ts` modules
 * (the front end imports them, so the preview crashed and the publish build failed). Idempotent: a project that already
 * has its modules is left alone, and running it twice changes nothing the second time.
 *
 * For each such project it writes the modules the builder would have written (compiled from the project's own contracts,
 * with the address of any contract recorded in `deployments` whose ABI still matches) into the saved files, and
 * publishes again if the app is live. It makes NO new version: a version number is in the salt of the day's CREATE2
 * address (`prepareDay`), so a new version would change the address of a day that is signed or sent but not counted yet.
 *
 * Separately (`publishUnpublished`), a counted day that has no public address gets published, whether or not this run
 * wrote its modules (the builder's automatic fix may have written them after the publish failed). `dryRun` writes nothing.
 */

export interface RepairRow {
  projectId: string;
  name: string;
  product: string;
  contracts: string[];
  /** What was (or would be) done. */
  action: "modules" | "modules+republish" | "modules+publish" | "publish" | "ok" | "failed";
  /** Contract addresses written into the modules. */
  addresses: Record<string, Record<number, string>>;
  note?: string;
}

export interface RepairOptions {
  dryRun: boolean;
  /** Also publish counted days that never got a public address. */
  publishUnpublished?: boolean;
  /** Tests: stand in for the publish of a live app. */
  republish?: (db: Db, project: typeof projects.$inferSelect, slug: string) => Promise<unknown>;
  /** Tests: stand in for a first publish (returns null when it fails, as `publishDailyProduct` does). */
  firstPublish?: (db: Db, owner: { id: string }, projectId: string) => Promise<{ url: string } | null>;
  compile?: typeof compileModuleContracts;
  log?: (line: string) => void;
}

export async function repairDailyContractModules(db: Db, options: RepairOptions): Promise<RepairRow[]> {
  const log = options.log ?? (() => undefined);
  const compile = options.compile ?? compileModuleContracts;
  const republish = options.republish ?? ((d, p, slug) => publishApp(d, p, slug));
  const firstPublish = options.firstPublish ?? ((d, owner, id) => publishDailyProduct(d, owner, id));
  const rows = await db.select().from(projects).where(sql`${projects.templateId} like ${`${DAILY_TEMPLATE_PREFIX}%`}`);
  const out: RepairRow[] = [];
  for (const project of rows) {
    const build = productForProject(project.templateId);
    if (!build) continue;
    const row: RepairRow = { projectId: project.id, name: project.name, product: build.id, contracts: [], action: "ok", addresses: {} };
    try {
      const files = await loadFiles(db, project.id);
      const hasContracts = Object.keys(files).some((p) => p.startsWith("contracts/") && p.endsWith(".sol"));
      let wrote = false;
      if (hasContracts && !(files[`${PLATFORM_DIR}index.ts`] ?? "").includes("export *")) {
        // Cheap test first: only a project whose index exports nothing is compiled.
        const contracts = await compile(files);
        row.contracts = contracts.map((c) => c.name);
        if (lacksModules(files, contracts)) {
          row.addresses = await loadDeployedAddresses(db, project.id, Object.fromEntries(contracts.map((c) => [c.name, c.abi])));
          row.action = "modules";
          wrote = true;
          if (!options.dryRun) await writeModuleFiles(db, project.id, moduleFiles(contracts, row.addresses));
        }
      }
      const [publication] = await db.select().from(publications).where(eq(publications.projectId, project.id)).limit(1);
      const live = Boolean(publication && !publication.unpublishedAt && !publication.disabledAt);
      if (wrote && live) {
        // A live app is rebuilt from the repaired files, but only when this run changed them.
        row.action = "modules+republish";
        if (!options.dryRun) {
          if (project.turnStartedAt) throw new Error("modules written; a build is running, so the app was not published again: publish it from the builder");
          try {
            await republish(db, project, publication!.slug);
          } catch (error) {
            throw new Error(`modules written, but publishing again failed (${(error as Error).message}). A rerun will not retry it: publish the app from the builder`);
          }
        }
      } else if (options.publishUnpublished && !publication) {
        const [counted] = await db.select({ id: dailyCompletions.id }).from(dailyCompletions).where(eq(dailyCompletions.projectId, project.id)).limit(1);
        if (counted) {
          row.action = wrote ? "modules+publish" : "publish";
          if (!options.dryRun && !(await firstPublish(db, { id: project.ownerId }, project.id))) throw new Error(`${wrote ? "modules written, but " : ""}the publish build failed (see the server log)`);
        }
      }
    } catch (error) {
      row.note = (error as Error).message.slice(0, 300);
      row.action = "failed";
    }
    if (row.action !== "ok") {
      out.push(row);
      log(`${options.dryRun ? "[dry run] would: " : ""}${row.action}  ${row.projectId}  ${row.product}  ${row.name}  ${row.contracts.join(",")}${row.note ? `  (${row.note})` : ""}`);
    }
  }
  return out;
}
