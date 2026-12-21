import "server-only";

import { and, eq, isNull, like } from "drizzle-orm";
import { decodeFunctionData, getAddress, getContractAddress, type Address, type Hex } from "viem";

import { loadFiles } from "@/server/agent/store";
import type { Db } from "@/server/db/client";
import { deployments, type Deployment } from "@/server/db/deploy-schema";
import { projects, versions } from "@/server/db/schema";
import { compileForDeploy } from "@/server/deploy/compile";
import { publicClientFor } from "@/server/deploy/service";
import { AFTER_DEPLOY, verifyDeployment, verifyOnSourcify, type CodeReader, type VerifyOptions } from "@/server/deploy/verify";

import { DAILY_ABI } from "./contract";
import { DAILY_TEMPLATE_PREFIX } from "./service";

/**
 * Source verification for a 28-day product contract. The person's `GoodBuildDaily.complete` transaction deploys it
 * with CREATE2, so the deploy service's own record path (which saves the standard JSON and submits to Sourcify) never
 * runs for it. This compiles the exact version that was deployed, saves its standard JSON and constructor arguments on
 * the `deployments` row, and submits it to Sourcify. Sourcify matches a contract made by a factory call (checked live on
 * Celo, 7 Dec 2026). Once the standard JSON is saved, the hourly sweep (D213) retries a pending or failed row on its own.
 */

export interface DailyVerifyDeps {
  compile?: typeof compileForDeploy;
  /** The `complete` transaction's input, to read the creation code back (only when the row has no constructor arguments). */
  txInput?: (txHash: Hex) => Promise<Hex | null>;
  fetch?: typeof fetch;
  verify?: Omit<VerifyOptions, "identifier">;
  /** Reads a child contract's code (verifyChildContracts). */
  getCode?: (address: Address) => Promise<Hex | undefined>;
  /** Reads a pointer app's code (D252). */
  pointerCode?: CodeReader;
}

export type SourcesOutcome = "saved" | "already" | "no_version" | "compile_failed" | "source_changed" | "no_contract" | "bytecode_mismatch";

/** Save the standard JSON (and constructor arguments) for a daily product's deployment row. Never changes a row whose source doesn't match. */
export async function saveDailySources(db: Db, d: Deployment, deps: DailyVerifyDeps = {}): Promise<{ outcome: SourcesOutcome; row: Deployment }> {
  if (d.stdJsonInput) return { outcome: "already", row: d };
  // The version that was deployed, then the saved files (the hash covers only the contracts and the deploy manifest,
  // and a daily project's contracts don't change after the day's transaction). The hash must match either way.
  const [version] = await db.select({ files: versions.files }).from(versions).where(and(eq(versions.projectId, d.projectId), eq(versions.number, d.version))).limit(1);
  const candidates = [version?.files as Record<string, string> | undefined, await loadFiles(db, d.projectId)].filter((f): f is Record<string, string> => Boolean(f && Object.keys(f).length));
  if (!candidates.length) return { outcome: "no_version", row: d };
  let compiled: Awaited<ReturnType<typeof compileForDeploy>> | null = null;
  for (const files of candidates) {
    compiled = await (deps.compile ?? compileForDeploy)(files, d.evmVersion as Parameters<typeof compileForDeploy>[1]);
    if (compiled.ok && compiled.sourceHash === d.sourceHash) break;
  }
  if (!compiled?.ok) return { outcome: "compile_failed", row: d };
  if (compiled.sourceHash !== d.sourceHash) return { outcome: "source_changed", row: d };
  const artifact = compiled.artifacts.find((a) => a.name === d.contractName);
  if (!artifact) return { outcome: "no_contract", row: d };

  let constructorArgs = d.constructorArgs;
  if ((!constructorArgs || constructorArgs === "0x") && deps.txInput) {
    const input = await deps.txInput(d.txHash as Hex).catch(() => null);
    if (input) {
      const { args } = decodeFunctionData({ abi: DAILY_ABI, data: input });
      const creationCode = String(args[1]).toLowerCase();
      if (!creationCode.startsWith(artifact.bytecode.toLowerCase())) return { outcome: "bytecode_mismatch", row: d };
      constructorArgs = `0x${creationCode.slice(artifact.bytecode.length)}`;
    }
  }
  const [row] = await db.update(deployments).set({ stdJsonInput: compiled.stdJsonInput, constructorArgs }).where(eq(deployments.id, d.id)).returning();
  return { outcome: "saved", row };
}

/** Save the sources, then submit to Sourcify. Runs after the day's reply, so it never holds up the count or the reward. Never throws. */
export async function verifyDailyDeployment(db: Db, deploymentId: string, deps: DailyVerifyDeps = {}): Promise<Deployment | null> {
  try {
    const [d] = await db.select().from(deployments).where(eq(deployments.id, deploymentId)).limit(1);
    if (!d) return null;
    // A pointer to GoodBuild's shared master (D252): checked against the master, nothing of its own to submit.
    if (d.master) return d.verifyStatus === "verified" ? d : await verifyDeployment(db, d, deps.fetch ?? fetch, { ...(deps.verify ?? AFTER_DEPLOY), ...(deps.pointerCode ? { code: deps.pointerCode } : {}) });
    const { outcome, row } = await saveDailySources(db, d, deps);
    if (outcome !== "saved" && outcome !== "already") {
      console.warn("[daily-build] can't verify the product contract:", deploymentId, outcome);
      return row;
    }
    const out = row.verifyStatus === "verified" ? row : await verifyDeployment(db, row, deps.fetch ?? fetch, deps.verify ?? AFTER_DEPLOY);
    await verifyChildContracts(out, deps).catch((error: unknown) => console.warn("[daily-build] child contract verification failed:", deploymentId, (error as Error).message));
    return out;
  } catch (error) {
    console.warn("[daily-build] product verification failed:", deploymentId, (error as Error).message);
    return null;
  }
}

/** How many contracts a product's constructor may create. Today's products create one (a pot, a ballot). */
const MAX_CHILDREN = 4;

/**
 * The contracts a product creates in its constructor (`new CampusPot(...)`, `new CampusBallot(...)`) hold the funds and
 * the votes, and they aren't in `deployments`, so they are submitted here too, best effort: no status is stored for
 * them. A contract's own nonce starts at 1, so its children are at nonce 1, 2, … in order; the first address without
 * code ends the search. Each child is matched to a compiled contract by code length (immutables don't change it), then
 * Sourcify checks it properly.
 */
export async function verifyChildContracts(d: Deployment, deps: DailyVerifyDeps = {}): Promise<Array<{ address: Address; name: string; status: string }>> {
  if (!d.stdJsonInput) return [];
  const getCode = deps.getCode ?? ((address: Address) => publicClientFor(d.chainId).getCode({ address }));
  const compiled = await (deps.compile ?? compileForDeploy)(sourcesOf(d), d.evmVersion as Parameters<typeof compileForDeploy>[1]);
  if (!compiled.ok) return [];
  const results: Array<{ address: Address; name: string; status: string }> = [];
  for (let nonce = 1; nonce <= MAX_CHILDREN; nonce++) {
    const address = getContractAddress({ from: getAddress(d.address), nonce: BigInt(nonce) });
    const code = (await getCode(address).catch(() => undefined)) ?? "0x";
    if (code === "0x") break;
    const artifact = compiled.artifacts.find((a) => a.name !== d.contractName && a.deployedBytecode.length === code.length);
    if (!artifact) continue;
    const out = await verifyOnSourcify({ ...d, address, contractName: artifact.name }, deps.fetch ?? fetch, deps.verify ?? AFTER_DEPLOY);
    results.push({ address, name: artifact.name, status: out.status });
  }
  return results;
}

/** The project files a saved standard JSON was compiled from (its sources and the deploy manifest are all the hash covers). */
function sourcesOf(d: Deployment): Record<string, string> {
  const sources = (d.stdJsonInput as { sources?: Record<string, { content: string }> }).sources ?? {};
  return Object.fromEntries(Object.entries(sources).map(([p, v]) => [p, v.content]));
}

/** Daily product contracts recorded before their sources were saved (before 7 Dec 2026), oldest first. */
export async function unverifiedDailyDeployments(db: Db): Promise<Deployment[]> {
  const rows = await db
    .select({ d: deployments })
    .from(deployments)
    .innerJoin(projects, eq(projects.id, deployments.projectId))
    .where(and(like(projects.templateId, `${DAILY_TEMPLATE_PREFIX}%`), isNull(deployments.stdJsonInput), isNull(deployments.master)))
    .orderBy(deployments.createdAt);
  return rows.map((r) => r.d);
}
