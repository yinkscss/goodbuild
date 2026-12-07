// @vitest-environment node
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { signInUser } from "@/server/auth/service";
import { createTestDb, type Db } from "@/server/db/client";
import { deployments } from "@/server/db/deploy-schema";
import { createProjectFromPrompt } from "@/server/projects";
import { MAX_VERIFY_ATTEMPTS, nextRetryAt, sweepUnverified } from "./verify-sweep";

let db: Db;
let userId: string;
let projectId: string;
const NOW = new Date("2026-12-07T12:00:00Z");
const hex = (n: number, len: number) => `0x${n.toString(16).padStart(len, "0")}`;

beforeEach(async () => {
  vi.stubEnv("ETHERSCAN_API_KEY", "");
  db = await createTestDb();
  const u = await signInUser(db, { wallet: "0xaaaa", walletKind: "external", attestation: { ageOk: true, notUsPerson: true } }, NOW);
  userId = u.id;
  projectId = (await createProjectFromPrompt(db, userId, { prompt: "Tip jar", network: "celo" })).id;
});

async function deploy(n: number, extra: Partial<typeof deployments.$inferInsert> = {}) {
  await db.insert(deployments).values({
    projectId,
    userId,
    version: 1,
    runId: `run-${n}`,
    chainId: 42220,
    contractName: "TipJar",
    address: hex(n, 40),
    deployer: "0xaaaa",
    txHash: hex(n, 64),
    blockNumber: n,
    compilerVersion: "0.8.28",
    evmVersion: "cancun",
    sourceHash: "0x00",
    abi: [],
    stdJsonInput: { sources: { "contracts/TipJar.sol": { content: "" } } },
    createdAt: new Date(NOW.getTime() - 86_400_000),
    ...extra,
  });
}

const row = async (n: number) => (await db.select().from(deployments).where(eq(deployments.address, hex(n, 40))))[0];
// Sourcify answers 409 for a contract it already has: the sweep records it as verified.
const sourcifyHasIt = vi.fn(async () => new Response("{}", { status: 409 }));

describe("verification retry sweep", () => {
  it("retries pending and failed mainnet contracts, and records each attempt", async () => {
    await deploy(1, { verifyStatus: "pending" });
    await deploy(2, { verifyStatus: "failed" });
    await deploy(3, { verifyStatus: "verified" });
    await deploy(4, { verifyStatus: "pending", chainId: 11142220 });

    const out = await sweepUnverified(db, { fetch: sourcifyHasIt as unknown as typeof fetch, now: NOW });
    expect(out).toEqual({ retried: 2, verified: 2 });
    expect((await row(1)).verifyStatus).toBe("verified");
    expect((await row(2)).verifyAttempts).toBe(1);
    expect((await row(3)).verifyAttempts).toBe(0);
    expect((await row(4)).verifyStatus).toBe("pending");
  });

  it("waits longer after each try and stops after the last", async () => {
    await deploy(5, { verifyStatus: "failed", verifyAttempts: 2, verifyCheckedAt: new Date(NOW.getTime() - 3_600_000) });
    await deploy(6, { verifyStatus: "failed", verifyAttempts: MAX_VERIFY_ATTEMPTS, verifyCheckedAt: new Date(0) });
    await deploy(7, { verifyStatus: "pending", createdAt: new Date(NOW.getTime() - 60_000) });

    const out = await sweepUnverified(db, { fetch: sourcifyHasIt as unknown as typeof fetch, now: NOW });
    expect(out.retried).toBe(0);
    expect(nextRetryAt(await row(5)).toISOString()).toBe(new Date(NOW.getTime() + 3_600_000).toISOString());
  });
});
