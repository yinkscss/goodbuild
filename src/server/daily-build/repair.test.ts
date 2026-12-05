// @vitest-environment node
// D212: the one-off repair for 28-day projects that started without their ABI modules.
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getAddress, type Hex } from "viem";

vi.mock("server-only", () => ({}));

import { checkpoint, loadFiles } from "@/server/agent/store";
import { signInUser } from "@/server/auth/service";
import { createTestDb, type Db } from "@/server/db/client";
import { publications } from "@/server/db/publish-schema";
import { projects, users } from "@/server/db/schema";
import { prepareDeploy } from "@/server/deploy/service";
import { setMainnetMode } from "@/server/settings/mainnet-access";

import type { Completion } from "./contract";
import { repairDailyContractModules } from "./repair";
import { completeDay, prepareDay, startDay } from "./service";

const DAILY = getAddress("0x00000000000000000000000000000000000da11e");
const ENV = { DAILY_BUILD: "on", DAILY_CONTRACT_42220: DAILY };
const NOW = new Date(Date.UTC(2026, 11, 8, 13, 0, 0));
const WALLET = "0x7a3000000000000000000000000000000000e41c";
const hash = () => `0x${randomUUID().replaceAll("-", "")}${randomUUID().replaceAll("-", "")}` as Hex;

let db: Db;
let user: { id: string; wallet: string };

beforeAll(async () => {
  vi.stubEnv("MAINNET_DEFAULT_MODE", "everyone");
  db = await createTestDb();
  const u = await signInUser(db, { wallet: WALLET, walletKind: "external", attestation: { ageOk: true, notUsPerson: true } });
  user = { id: u.id, wallet: WALLET };
  await db.update(users).set({ displayName: "Tobi" }).where(eq(users.id, u.id));
  await setMainnetMode(db, "everyone", null);
}, 120_000);

describe("repairDailyContractModules", () => {
  it("restores the modules (with the live address) of a project started before the fix, and republishes only a live app, once", async () => {
    const root = getAddress(`0x${randomUUID().replaceAll("-", "").padEnd(40, "1").slice(0, 40)}`);
    const identity = async () => ({ root, expiresAt: null });
    const started = await startDay(db, user, { day: 1, changes: {} }, { readIdentity: identity, env: ENV, now: NOW, model: null, check: async () => ({ ran: false, issues: [] }) });
    const tx = await prepareDay(db, user, started.projectId, { prepareDeploy: (projectId, wallet) => prepareDeploy(db, { projectId, chainId: 42220, wallet }), env: ENV });
    await completeDay(db, user, { projectId: started.projectId, txHash: hash() }, { readIdentity: identity, prepare: async () => tx, readCompletion: async (): Promise<Completion> => ({ account: getAddress(user.wallet), day: 1, deployed: tx.predicted, blockNumber: BigInt(10), at: NOW, pending: false }), env: ENV, now: NOW });

    const good = await loadFiles(db, started.projectId);
    const moduleFile = `src/contracts/${started.contractName}.ts`;
    expect(good[moduleFile]).toContain(tx.predicted!.toLowerCase());

    // What production has today: the starter's empty index and no module.
    const legacy: Record<string, string> = { ...good, "src/contracts/index.ts": "// Platform-owned.\nexport {};\n" };
    delete legacy[moduleFile];
    await checkpoint(db, { projectId: started.projectId, files: legacy, summary: "legacy" });
    await db.insert(publications).values({ projectId: started.projectId, slug: "legacy-jar", versionNumber: 2 });

    const publish = vi.fn(async () => undefined);
    const dry = await repairDailyContractModules(db, { dryRun: true, publish });
    expect(dry.map((r) => [r.projectId, r.action])).toEqual([[started.projectId, "modules+republish"]]);
    expect(await loadFiles(db, started.projectId)).toEqual(legacy);
    expect(publish).not.toHaveBeenCalled();

    const done = await repairDailyContractModules(db, { dryRun: false, publish });
    expect(done.map((r) => r.action)).toEqual(["modules+republish"]);
    expect(publish).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledWith(db, expect.objectContaining({ id: started.projectId }), "legacy-jar");
    expect(await loadFiles(db, started.projectId)).toEqual(good);
    const [after] = await db.select({ v: projects.currentVersion }).from(projects).where(eq(projects.id, started.projectId));
    expect(after.v).toBeGreaterThan(2);

    // Idempotent: nothing left to do, nothing published again.
    expect(await repairDailyContractModules(db, { dryRun: false, publish })).toEqual([]);
    expect(publish).toHaveBeenCalledTimes(1);
  }, 120_000);
});
