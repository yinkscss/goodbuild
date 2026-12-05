import "server-only";

import { sql } from "drizzle-orm";

import { deployableContracts, runSolc } from "@/server/agent/checks";
import type { DailyBuild } from "@/server/agent/daily-builds/types";
import { PLATFORM_DIR, contractModule, contractsIndex } from "@/server/agent/template";
import type { Db } from "@/server/db/client";
import { projectFiles } from "@/server/db/schema";

import snapshot from "./contract-abis.json";
import { renameIdentifiers } from "./rename";
import { contractHash } from "./source";

/**
 * The ABI modules a daily project's front end imports (D212). The builder writes `src/contracts/<Name>.ts` and the
 * index after it compiles; the daily fast path (D206) never compiles, so its projects started with `export {}` and
 * `import { <Name>Abi } from "../contracts"` crashed the preview. These are the same files, from the same function
 * (`contractModule`, `contractsIndex`) over the same compile output, so a later builder turn writes identical text.
 *
 * Speed: a product's ABI does not depend on what its root contract is called (only a struct or contract type's
 * `internalType` mentions the name), so each product's contracts are compiled once, ahead of time, into
 * `contract-abis.json` keyed by the hash of its pristine `contracts/` files, and a person's version is that ABI with the
 * name replaced. If the snapshot is missing or stale (a contract changed and nobody regenerated it) the product is
 * compiled once per process instead; `contract-modules.test.ts` fails when the snapshot is stale, and checks the renamed
 * ABI against a real compile of the renamed contract.
 */

export interface ModuleContract {
  name: string;
  abi: unknown[];
}

interface SnapshotEntry {
  hash: string;
  contracts: ModuleContract[];
}

const SNAPSHOT = snapshot as unknown as Record<string, SnapshotEntry>;
const compiled = new Map<string, Promise<ModuleContract[]>>();

/** What the platform's compile finds in these files: every contract that can be deployed, with its ABI. */
export async function compileModuleContracts(files: Record<string, string>): Promise<ModuleContract[]> {
  const sources = Object.fromEntries(Object.entries(files).filter(([p]) => p.startsWith("contracts/") && p.endsWith(".sol")));
  if (!Object.keys(sources).length) return [];
  const { output } = await runSolc(sources);
  if ((output.errors ?? []).some((e) => e.severity === "error")) throw new Error("The product's contracts did not compile.");
  return deployableContracts(output).map(({ name, abi }) => ({ name, abi }));
}

/** A product's contracts and ABIs as written, before any person's rename. From the snapshot when it is current. */
export async function pristineModuleContracts(build: Pick<DailyBuild, "id">, pristine: Record<string, string>): Promise<ModuleContract[]> {
  const hash = contractHash(pristine);
  const known = SNAPSHOT[build.id];
  if (known?.hash === hash) return known.contracts;
  const key = `${build.id}:${hash}`;
  let pending = compiled.get(key);
  if (!pending) {
    pending = compileModuleContracts(pristine);
    compiled.set(key, pending);
    pending.catch(() => compiled.delete(key));
  }
  return pending;
}

/** The same contracts under the person's names (the one deployed contract renamed, wherever its name is in an ABI). */
export function renameModuleContracts(contracts: ModuleContract[], rename: { from: string; to: string } | null): ModuleContract[] {
  if (!rename || rename.from === rename.to) return contracts;
  return contracts.map((c) => ({ name: c.name === rename.from ? rename.to : c.name, abi: JSON.parse(renameIdentifiers(JSON.stringify(c.abi), rename.from, rename.to)) as unknown[] }));
}

/** The files the builder would write for these contracts: one ABI module each, and the index. Addresses come from deployments. */
export function moduleFiles(contracts: ModuleContract[], addresses: Record<string, Record<number, string>> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of contracts) out[`${PLATFORM_DIR}${c.name}.ts`] = contractModule(c.name, c.abi, addresses[c.name] ?? {});
  if (contracts.length) out[`${PLATFORM_DIR}index.ts`] = contractsIndex(contracts.map((c) => c.name));
  return out;
}

/** The modules for a person's daily product at the start of their day: ABIs only, since nothing is deployed yet. */
export async function dailyModuleFiles(build: Pick<DailyBuild, "id">, pristine: Record<string, string>, rename: { from: string; to: string } | null): Promise<Record<string, string>> {
  return moduleFiles(renameModuleContracts(await pristineModuleContracts(build, pristine), rename));
}

/** The contracts of a project's files that have no module yet, or whose module has no ABI. */
export function lacksModules(files: Record<string, string>, contracts: ModuleContract[]): boolean {
  if (!contracts.length) return false;
  return contracts.some((c) => !files[`${PLATFORM_DIR}${c.name}.ts`]?.includes(`export const ${c.name}Abi =`)) || !files[`${PLATFORM_DIR}index.ts`]?.includes("export *");
}

/**
 * Put module files into a project's saved files WITHOUT making a version. A new version would change the salt of the
 * day's CREATE2 deploy (`prepareDay` hashes the project id and current version), and so the address a person has
 * already signed for. This is what `syncContractModules` does for addresses; `dropOutOfScopeEdits` keeps these paths.
 */
export async function writeModuleFiles(db: Db, projectId: string, modules: Record<string, string>): Promise<void> {
  for (const [path, content] of Object.entries(modules)) {
    await db
      .insert(projectFiles)
      .values({ projectId, path, content })
      .onConflictDoUpdate({ target: [projectFiles.projectId, projectFiles.path], set: { content, updatedAt: sql`now()` } });
  }
}

export { SNAPSHOT as dailyAbiSnapshot };
