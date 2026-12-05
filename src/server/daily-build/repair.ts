import "server-only";

import { and, eq, sql } from "drizzle-orm";

import { checkpoint, loadFiles } from "@/server/agent/store";
import { PLATFORM_DIR } from "@/server/agent/template";
import type { Db } from "@/server/db/client";
import { dailyCompletions } from "@/server/db/daily-build-schema";
import { publications } from "@/server/db/publish-schema";
import { projects } from "@/server/db/schema";
import { loadDeployedAddresses } from "@/server/deploy/addresses";
import { publishApp } from "@/server/publish/service";

import { compileModuleContracts, lacksModules, moduleFiles } from "./contract-modules";
import { DAILY_TEMPLATE_PREFIX, productForProject } from "./service";

/**
 * One-off repair for 28-day projects started before D212, which have contracts but no `src/contracts/<Name>.ts` modules
 * (the front end imports them, so the preview crashed and the publish build failed). Idempotent: a project that already
 * has its modules is left alone, and running it twice changes nothing the second time.
 *
 * For each such project it writes the modules the builder would have written (compiled from the project's own contracts,
 * with the address of any contract recorded in `deployments` whose ABI still matches), saves them as a new version, and
 * publishes again if the app is live. `dryRun` reports and writes nothing.
 */

export interface RepairRow {
  projectId: string;
  name: string;
  product: string;
  contracts: string[];
  /** What was (or would be) done. */
  action: "modules" | "modules+republish" | "modules+publish" | "ok" | "skipped";
  /** Contract addresses written into the modules. */
  addresses: Record<string, Record<number, string>>;
  note?: string;
}

export interface RepairOptions {
  dryRun: boolean;
  /** Also publish counted days that never got a public address (their publish build failed on the missing modules). */
  publishUnpublished?: boolean;
  /** Tests: stand in for the publish. */
  publish?: (db: Db, project: typeof projects.$inferSelect, slug: string) => Promise<unknown>;
  compile?: typeof compileModuleContracts;
  log?: (line: string) => void;
}

export async function repairDailyContractModules(db: Db, options: RepairOptions): Promise<RepairRow[]> {
  const log = options.log ?? (() => undefined);
  const compile = options.compile ?? compileModuleContracts;
  const publish = options.publish ?? ((d, p, slug) => publishApp(d, p, slug));
  const rows = await db.select().from(projects).where(sql`${projects.templateId} like ${`${DAILY_TEMPLATE_PREFIX}%`}`);
  const out: RepairRow[] = [];
  for (const project of rows) {
    const build = productForProject(project.templateId);
    const row: RepairRow = { projectId: project.id, name: project.name, product: build?.id ?? String(project.templateId), contracts: [], action: "ok", addresses: {} };
    try {
      const files = await loadFiles(db, project.id);
      const hasContracts = Object.keys(files).some((p) => p.startsWith("contracts/") && p.endsWith(".sol"));
      if (!build || !hasContracts) continue;
      const index = files[`${PLATFORM_DIR}index.ts`] ?? "";
      let next = files;
      if (!index.includes("export *")) {
        // Cheap test first: only a project whose index exports nothing is compiled.
        const contracts = await compile(files);
        row.contracts = contracts.map((c) => c.name);
        if (lacksModules(files, contracts)) {
          row.addresses = await loadDeployedAddresses(db, project.id, Object.fromEntries(contracts.map((c) => [c.name, c.abi])));
          next = { ...files, ...moduleFiles(contracts, row.addresses) };
          row.action = "modules";
          if (!options.dryRun) await checkpoint(db, { projectId: project.id, files: next, summary: "Added the contract modules the app imports" });
        }
      }
      const [publication] = await db.select().from(publications).where(eq(publications.projectId, project.id)).limit(1);
      const live = publication && !publication.unpublishedAt && !publication.disabledAt;
      const counted = options.publishUnpublished && !publication && (await db.select({ id: dailyCompletions.id }).from(dailyCompletions).where(and(eq(dailyCompletions.projectId, project.id))).limit(1)).length > 0;
      // A live app is rebuilt from the repaired files, but only when this run changed them: a project that was fine isn't touched.
      if (live && row.action === "modules") {
        row.action = "modules+republish";
        if (!options.dryRun) {
          if (project.turnStartedAt) throw new Error("a build is running; run again when it finishes");
          await publish(db, { ...project, currentVersion: (await currentVersion(db, project.id)) ?? project.currentVersion }, publication.slug);
        }
      } else if (counted && row.action === "modules") {
        row.action = "modules+publish";
        if (!options.dryRun) {
          const { publishDailyProduct } = await import("./publish");
          const [owner] = await db.select({ ownerId: projects.ownerId }).from(projects).where(eq(projects.id, project.id));
          await publishDailyProduct(db, { id: owner.ownerId }, project.id);
        }
      }
    } catch (error) {
      row.action = "skipped";
      row.note = (error as Error).message.slice(0, 200);
    }
    if (row.action !== "ok" || row.note) {
      out.push(row);
      log(`${options.dryRun ? "[dry run] would: " : ""}${row.action}  ${row.projectId}  ${row.product}  ${row.name}  ${row.contracts.join(",")}${row.note ? `  (${row.note})` : ""}`);
    }
  }
  return out;
}

async function currentVersion(db: Db, projectId: string): Promise<number | null> {
  const [row] = await db.select({ v: projects.currentVersion }).from(projects).where(eq(projects.id, projectId)).limit(1);
  return row?.v ?? null;
}
