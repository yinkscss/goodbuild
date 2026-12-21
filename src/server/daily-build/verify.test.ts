// @vitest-environment node
// D221: a 28-day product contract, deployed by the person's own GoodBuildDaily.complete call, gets its sources saved
// and goes to Sourcify, like a contract from the deploy modal. And its published page doesn't call it unaudited.
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getAddress, type Hex } from "viem";

vi.mock("server-only", () => ({}));

import { loadFiles, saveFiles } from "@/server/agent/store";
import { signInUser } from "@/server/auth/service";
import { createTestDb, type Db } from "@/server/db/client";
import { deployments } from "@/server/db/deploy-schema";
import { users } from "@/server/db/schema";
import { prepareDeploy } from "@/server/deploy/service";
import { setMainnetMode } from "@/server/settings/mainnet-access";

import type { Completion } from "./contract";
import { completeDay, prepareDay, startDay } from "./service";
import { matchesShippedSource } from "./shipped";
import { saveDailySources, unverifiedDailyDeployments, verifyDailyDeployment } from "./verify";

const DAILY = getAddress("0x00000000000000000000000000000000000da11e");
const ENV = { DAILY_BUILD: "on", DAILY_CONTRACT_42220: DAILY };
const NOW = new Date(Date.UTC(2026, 11, 8, 13, 0, 0));
const hash = () => `0x${randomUUID().replaceAll("-", "")}${randomUUID().replaceAll("-", "")}` as Hex;

let db: Db;

beforeAll(async () => {
  vi.stubEnv("MAINNET_DEFAULT_MODE", "everyone");
  db = await createTestDb();
  await setMainnetMode(db, "everyone", null);
}, 120_000);

async function countedDay() {
  const wallet = `0x7c${(randomUUID() + randomUUID()).replaceAll("-", "").slice(0, 38)}`;
  const u = await signInUser(db, { wallet, walletKind: "external", attestation: { ageOk: true, notUsPerson: true } });
  const root = getAddress(`0x${randomUUID().replaceAll("-", "").padEnd(40, "1").slice(0, 40)}`);
  await db.update(users).set({ goodidRoot: root.toLowerCase(), displayName: "Tobi" }).where(eq(users.id, u.id));
  const identity = async () => ({ root, expiresAt: null });
  const started = await startDay(db, u, { day: 1, changes: {} }, { readIdentity: identity, env: ENV, now: NOW, model: null, check: async () => ({ ran: false, issues: [] }) });
  const tx = await prepareDay(db, u, started.projectId, { prepareDeploy: (projectId, w) => prepareDeploy(db, { projectId, chainId: 42220, wallet: w }), env: ENV, masters: {} }); // the whole-contract path; pointer days have their own tests
  const txHash = hash();
  const done = await completeDay(db, u, { projectId: started.projectId, txHash }, { readIdentity: identity, prepare: async () => tx, readCompletion: async (): Promise<Completion> => ({ account: getAddress(u.wallet), day: 1, deployed: tx.predicted, blockNumber: BigInt(10), at: NOW, pending: false }), env: ENV, now: NOW });
  return { u, started, tx, txHash, done };
}

/** Sourcify's v2 API: accepts the job, then reports a match. Records what was sent. */
function sourcify() {
  const sent: Array<Record<string, unknown>> = [];
  const f = (async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      sent.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ verificationId: "job-1" }), { status: 202 });
    }
    if (String(url).includes("/v2/verify/job-1")) return new Response(JSON.stringify({ isJobCompleted: true, contract: { match: "exact_match" } }), { status: 200 });
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
  return { f, sent };
}

describe("28-day product contracts are source verified (D221)", () => {
  it("records the constructor arguments, saves the sources and submits the deployed contract to Sourcify", async () => {
    const { u, started, tx, txHash, done } = await countedDay();
    expect(done.deploymentId).toBeTruthy();
    const [before] = await db.select().from(deployments).where(eq(deployments.id, done.deploymentId!));
    const step = tx.plan!.steps.find((s) => s.name === tx.contractName)!;
    expect(before.constructorArgs).toBe(`0x${tx.creationCode.slice(step.bytecode.length)}`);
    expect(before.constructorArgs.toLowerCase()).toContain(u.wallet.slice(2).toLowerCase());
    expect(before.stdJsonInput).toBeNull();

    const { f, sent } = sourcify();
    const row = await verifyDailyDeployment(db, done.deploymentId!, { fetch: f, verify: { pollMs: 0, sleep: async () => {} }, getCode: async () => "0x" });
    expect(row?.verifyStatus).toBe("verified");
    expect(row?.stdJsonInput).toBeTruthy();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ contractIdentifier: `contracts/${started.contractName}.sol:${started.contractName}`, creationTransactionHash: txHash.toLowerCase() });
  }, 180_000);

  it("also submits the contract the product creates in its constructor (its pot), found at the product's nonce 1", async () => {
    const { done } = await countedDay();
    const [d] = await db.select().from(deployments).where(eq(deployments.id, done.deploymentId!));
    const { row } = await saveDailySources(db, d);
    const { compileForDeploy } = await import("@/server/deploy/compile");
    const { getContractAddress } = await import("viem");
    const files = Object.fromEntries(Object.entries((row.stdJsonInput as { sources: Record<string, { content: string }> }).sources).map(([p, v]) => [p, v.content]));
    const compiled = await compileForDeploy(files, row.evmVersion as "cancun");
    if (!compiled.ok) throw new Error("compile");
    const child = compiled.artifacts.find((a) => a.name !== row.contractName && /Pot$/.test(a.name))!;
    const first = getContractAddress({ from: getAddress(row.address), nonce: BigInt(1) });
    const { f, sent } = sourcify();
    const { verifyChildContracts } = await import("./verify");
    const out = await verifyChildContracts(row, { fetch: f, verify: { pollMs: 0, sleep: async () => {} }, getCode: async (a) => (a === first ? child.deployedBytecode : "0x") });
    expect(out).toEqual([{ address: first, name: child.name, status: "verified" }]);
    expect(sent[0]).toMatchObject({ contractIdentifier: expect.stringMatching(new RegExp(`:${child.name}$`)) });
  }, 180_000);

  it("finds rows recorded without sources, and reads the constructor arguments back from the transaction", async () => {
    const { tx, done } = await countedDay();
    await db.update(deployments).set({ constructorArgs: "0x" }).where(eq(deployments.id, done.deploymentId!));
    const waiting = await unverifiedDailyDeployments(db);
    const d = waiting.find((r) => r.id === done.deploymentId)!;
    expect(d).toBeTruthy();
    const { encodeFunctionData } = await import("viem");
    const { DAILY_ABI } = await import("./contract");
    const input = encodeFunctionData({ abi: DAILY_ABI, functionName: "complete", args: [1, tx.creationCode, tx.salt] });
    const { outcome, row } = await saveDailySources(db, d, { txInput: async () => input });
    expect(outcome).toBe("saved");
    expect(row.constructorArgs).not.toBe("0x");
    expect((await unverifiedDailyDeployments(db)).some((r) => r.id === d.id)).toBe(false);
  }, 180_000);

  it("never saves sources that don't hash to what was deployed", async () => {
    const { started, done } = await countedDay();
    const [d] = await db.select().from(deployments).where(eq(deployments.id, done.deploymentId!));
    const files = await loadFiles(db, started.projectId);
    const sol = Object.keys(files).find((p) => p === `contracts/${started.contractName}.sol`)!;
    await saveFiles(db, started.projectId, { ...files, [sol]: `${files[sol]}\n// changed` });
    await db.delete((await import("@/server/db/schema")).versions).where(eq((await import("@/server/db/schema")).versions.projectId, started.projectId));
    const { outcome } = await saveDailySources(db, d);
    expect(outcome).toBe("source_changed");
  }, 180_000);

  it("counts the contracts as GoodBuild's own only while they are unchanged", async () => {
    const { started } = await countedDay();
    const files = await loadFiles(db, started.projectId);
    expect(await matchesShippedSource(db, started.projectId, files)).toBe(true);
    const sol = `contracts/${started.contractName}.sol`;
    expect(await matchesShippedSource(db, started.projectId, { ...files, [sol]: `${files[sol]}\n// edited in the builder` })).toBe(false);
  }, 180_000);
});
