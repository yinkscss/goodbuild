// @vitest-environment node
// D212: the one-off repair for 28-day projects that started without their ABI modules.
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { getAddress, type Hex } from "viem";

vi.mock("server-only", () => ({}));

import { loadFiles, saveFiles } from "@/server/agent/store";
import { signInUser } from "@/server/auth/service";
import { createTestDb, type Db } from "@/server/db/client";
import { publications } from "@/server/db/publish-schema";
import { projects, users, versions } from "@/server/db/schema";
import { prepareDeploy } from "@/server/deploy/service";
import { setMainnetMode } from "@/server/settings/mainnet-access";

import type { Completion } from "./contract";
import { repairDailyContractModules } from "./repair";
import { completeDay, prepareDay, startDay } from "./service";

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

async function person(n: number) {
  const wallet = `0x7a30${n.toString(16).padStart(32, "0")}e41c`;
  const u = await signInUser(db, { wallet, walletKind: "external", attestation: { ageOk: true, notUsPerson: true } });
  await db.update(users).set({ displayName: "Tobi" }).where(eq(users.id, u.id));
  const root = getAddress(`0x${randomUUID().replaceAll("-", "").padEnd(40, "1").slice(0, 40)}`);
  const identity = async () => ({ root, expiresAt: null });
  const user = { id: u.id, wallet };
  const started = await startDay(db, user, { day: 1, changes: {} }, { readIdentity: identity, env: ENV, now: NOW, model: null, check: async () => ({ ran: false, issues: [] }) });
  const prepare = () => prepareDay(db, user, started.projectId, { prepareDeploy: (projectId, w) => prepareDeploy(db, { projectId, chainId: 42220, wallet: w }), env: ENV });
  const count = (deployed: string | null) =>
    completeDay(db, user, { projectId: started.projectId, txHash: hash() }, { readIdentity: identity, prepare, readCompletion: async (): Promise<Completion> => ({ account: getAddress(wallet), day: 1, deployed: deployed as never, blockNumber: BigInt(10), at: NOW, pending: false }), env: ENV, now: NOW });
  return { user, started, prepare, count, identity };
}

/** What production has today for a product with a contract: the starter's empty index and no module. */
async function strip(projectId: string, contractName: string) {
  const files = await loadFiles(db, projectId);
  const legacy: Record<string, string> = { ...files, "src/contracts/index.ts": "// Platform-owned.\nexport {};\n" };
  delete legacy[`src/contracts/${contractName}.ts`];
  await saveFiles(db, projectId, legacy);
  await db.update(versions).set({ files: legacy }).where(and(eq(versions.projectId, projectId), eq(versions.number, 1)));
  return { good: files, legacy };
}

describe("repairDailyContractModules", () => {
  it("restores the modules of a project started before the fix without changing the address of a day signed but not counted yet, and republishes only a live app, once", async () => {
    const p = await person(1);
    const { good, legacy } = await strip(p.started.projectId, p.started.contractName!);
    const [before] = await db.select({ v: projects.currentVersion }).from(projects).where(eq(projects.id, p.started.projectId));
    // The person has already signed for this address.
    const signed = await p.prepare();
    await db.insert(publications).values({ projectId: p.started.projectId, slug: "legacy-jar", versionNumber: 1 });

    const republish = vi.fn(async () => undefined);
    const dry = await repairDailyContractModules(db, { dryRun: true, republish });
    expect(dry.filter((r) => r.projectId === p.started.projectId).map((r) => r.action)).toEqual(["modules+republish"]);
    expect(await loadFiles(db, p.started.projectId)).toEqual(legacy);
    expect(republish).not.toHaveBeenCalled();

    const done = await repairDailyContractModules(db, { dryRun: false, republish });
    expect(done.filter((r) => r.projectId === p.started.projectId).map((r) => r.action)).toEqual(["modules+republish"]);
    expect(republish).toHaveBeenCalledTimes(1);
    expect(republish).toHaveBeenCalledWith(db, expect.objectContaining({ id: p.started.projectId }), "legacy-jar");
    expect(Object.keys(await loadFiles(db, p.started.projectId)).sort()).toEqual(Object.keys(good).sort());
    expect(await loadFiles(db, p.started.projectId)).toEqual(good);
    // No new version, so the address the person signed for is still the address the server expects.
    const [after] = await db.select({ v: projects.currentVersion }).from(projects).where(eq(projects.id, p.started.projectId));
    expect(after.v).toBe(before.v);
    expect((await p.prepare()).predicted).toBe(signed.predicted);
    const counted = await p.count(signed.predicted);
    expect(counted.completion.day).toBe(1);
    expect((await loadFiles(db, p.started.projectId))[`src/contracts/${p.started.contractName}.ts`]).toContain(signed.predicted!.toLowerCase());

    // Idempotent: nothing left to do, nothing published again.
    expect((await repairDailyContractModules(db, { dryRun: false, republish })).filter((r) => r.projectId === p.started.projectId)).toEqual([]);
    expect(republish).toHaveBeenCalledTimes(1);
  }, 180_000);

  it("--publish-unpublished publishes a counted day that has no address even though its modules are already there, and says so when the publish fails", async () => {
    const p = await person(2);
    const tx = await p.prepare();
    await p.count(tx.predicted);
    const only = (rows: Awaited<ReturnType<typeof repairDailyContractModules>>) => rows.filter((r) => r.projectId === p.started.projectId);
    const firstPublish = vi.fn(async (): Promise<{ url: string } | null> => null);
    // Not asked for: nothing happens.
    expect(only(await repairDailyContractModules(db, { dryRun: false, firstPublish }))).toEqual([]);
    expect(firstPublish).not.toHaveBeenCalled();
    expect(only(await repairDailyContractModules(db, { dryRun: true, publishUnpublished: true, firstPublish })).map((r) => r.action)).toEqual(["publish"]);
    expect(firstPublish).not.toHaveBeenCalled();
    const failed = only(await repairDailyContractModules(db, { dryRun: false, publishUnpublished: true, firstPublish }));
    expect(failed.map((r) => r.action)).toEqual(["failed"]);
    expect(failed[0].note).toContain("publish build failed");
    firstPublish.mockResolvedValueOnce({ url: "https://x.example" });
    expect(only(await repairDailyContractModules(db, { dryRun: false, publishUnpublished: true, firstPublish })).map((r) => r.action)).toEqual(["publish"]);
  }, 180_000);

  it("a project picked up again within a day gets its modules, with no new version", async () => {
    const p = await person(3);
    const { good } = await strip(p.started.projectId, p.started.contractName!);
    const [before] = await db.select({ v: projects.currentVersion }).from(projects).where(eq(projects.id, p.started.projectId));
    const again = await startDay(db, p.user, { day: 1, changes: {} }, { readIdentity: p.identity, env: ENV, now: NOW, model: null, check: async () => ({ ran: false, issues: [] }) });
    expect(again).toMatchObject({ projectId: p.started.projectId, resumed: true });
    expect(await loadFiles(db, p.started.projectId)).toEqual(good);
    const [after] = await db.select({ v: projects.currentVersion }).from(projects).where(eq(projects.id, p.started.projectId));
    expect(after.v).toBe(before.v);
  }, 120_000);
});
