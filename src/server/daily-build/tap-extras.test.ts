// @vitest-environment node
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { getAddress, keccak256, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

import { MIGRATIONS, testBackends, type TestDatabase } from "@/server/credits/test-backends";
import type { Db } from "@/server/db/client";
import { dailyVotes } from "@/server/db/daily-build-schema";
import { publications } from "@/server/db/publish-schema";
import { projects, users } from "@/server/db/schema";

vi.mock("server-only", () => ({}));

import type { Completion } from "./contract";
import { publishDailyProduct } from "./publish";
import { completeDay, startDay, type DailyTx } from "./service";
import { runTapExtras } from "./tap-extras";
import { prepareDailyVote, recordDailyVote, type VoteDeps } from "./vote";

const DAILY = getAddress("0x00000000000000000000000000000000000da11e");
const ENV = { DAILY_BUILD: "on", DAILY_CONTRACT_42220: DAILY };
const hash = () => `0x${randomUUID().replaceAll("-", "")}${randomUUID().replaceAll("-", "")}` as Hex;
const NOW = new Date(Date.UTC(2026, 11, 7, 13, 0, 0));

describe.each(testBackends())("daily build tap extras on $name", (backend) => {
  let database: TestDatabase;
  let db: Db;
  beforeAll(async () => {
    database = await backend.open();
    db = database.db;
    await database.migrate(MIGRATIONS);
  }, 120_000);
  afterAll(async () => {
    await database?.close();
  });

  async function newUser() {
    const wallet = privateKeyToAccount(generatePrivateKey()).address.toLowerCase();
    const [u] = await db.insert(users).values({ wallet, displayName: "Tobi" }).returning({ id: users.id, wallet: users.wallet });
    return { ...u, root: getAddress(`0x${randomUUID().replaceAll("-", "").padEnd(40, "1").slice(0, 40)}`) };
  }
  const identity = (root: Address) => async () => ({ root, expiresAt: null });

  async function finishDay(u: Awaited<ReturnType<typeof newUser>>) {
    const { projectId } = await startDay(db, u, { day: 1, changes: {} }, { readIdentity: identity(u.root), env: ENV, now: NOW });
    const tx: DailyTx = { to: DAILY, day: 1, creationCode: "0x", salt: keccak256("0x01"), predicted: null, contractName: null, plan: null };
    const done = await completeDay(
      db,
      u,
      { projectId, txHash: hash() },
      { readIdentity: identity(u.root), readCompletion: async (): Promise<Completion> => ({ account: getAddress(u.wallet), day: 1, deployed: null, blockNumber: BigInt(10), at: NOW, pending: false }), prepare: async () => tx, env: ENV, now: NOW },
    );
    return { projectId, done };
  }

  const stubBuild = vi.fn(async () => [{ path: "index.html", mime: "text/html", bytes: new Uint8Array([1, 2, 3]) }]);
  const publishDeps = { build: { build: stubBuild as never, client: { readContract: vi.fn(async () => "0x") } as never } };

  it("publishes the product as a normal published app, once, and a second call changes nothing", async () => {
    const u = await newUser();
    const { projectId } = await finishDay(u);
    const first = await publishDailyProduct(db, u, projectId, publishDeps);
    expect(first?.url).toMatch(/^https?:\/\//);
    const second = await publishDailyProduct(db, u, projectId, publishDeps);
    expect(second).toEqual(first);
    const rows = await db.select().from(publications).where(eq(publications.projectId, projectId));
    expect(rows).toHaveLength(1);
    expect(rows[0].slug).toBe(first!.slug);
    expect(rows[0].unpublishedAt).toBeNull();
    expect(stubBuild).toHaveBeenCalledTimes(1);
  });

  it("returns null instead of throwing when publishing fails", async () => {
    const u = await newUser();
    const { projectId } = await finishDay(u);
    const failing = { build: { build: (async () => { throw new Error("bundler down"); }) as never, client: { readContract: vi.fn(async () => "0x") } as never } };
    expect(await publishDailyProduct(db, u, projectId, failing)).toBeNull();
    expect(await db.select().from(publications).where(eq(publications.projectId, projectId))).toHaveLength(0);
  });

  it("a failing vote step leaves the counted day, its reward path and the publish intact", async () => {
    const u = await newUser();
    const { projectId, done } = await finishDay(u);
    const out = await runTapExtras(db, u, done, {
      publish: (d, user, id) => publishDailyProduct(d, user, id, publishDeps),
      vote: async () => {
        throw new Error("rpc exploded");
      },
    });
    expect(out.vote).toBeNull();
    expect(out.url).toMatch(/^https?:\/\//);
    const [project] = await db.select().from(projects).where(eq(projects.id, projectId));
    expect(project.status).toBe("deployed");
  });

  it("a vote that never answers is dropped after the timeout", async () => {
    const u = await newUser();
    const { done } = await finishDay(u);
    const out = await runTapExtras(db, u, done, { publish: async () => null, vote: () => new Promise(() => undefined), voteTimeoutMs: 20 });
    expect(out).toEqual({ url: null, vote: null });
  });

  const fakeClient = {} as VoteDeps["client"];
  const ready = (gas = BigInt(100_000)) => async () => ({
    status: "ready" as const,
    power: BigInt(10),
    before: [{ recipient: "0x2222222222222222222222222222222222222222" as Address, amount: BigInt(6) }],
    goodcash: null,
    target: [{ recipient: "0xf0449277e30cc9063147bfb9ecdf036bf9d41531" as Address, amount: BigInt(10) }],
    votes: [{ recipient: "0x2222222222222222222222222222222222222222" as Address, amount: BigInt(0) }, { recipient: "0xf0449277e30cc9063147bfb9ecdf036bf9d41531" as Address, amount: BigInt(10) }],
    gas,
  });

  it("records the plan for audit, hands the browser one transaction, and confirms only the exact planned vote", async () => {
    const u = await newUser();
    const { done } = await finishDay(u);
    const client = {
      getBalance: vi.fn(async () => BigInt(10) ** BigInt(18)),
      getBlock: vi.fn(async () => ({ baseFeePerGas: BigInt(1_000_000_000) })),
      estimateMaxPriorityFeePerGas: vi.fn(async () => BigInt(1_000_000)),
    } as unknown as VoteDeps["client"];
    const planned = await prepareDailyVote(db, u, done.completion, { client, plan: ready() });
    expect(planned).toMatchObject({ chainId: 42220, to: "0x889e0aadaa3f8b28a794ef70da147827c620a590" });
    const [row] = await db.select().from(dailyVotes).where(eq(dailyVotes.completionId, done.completion.id));
    expect(row).toMatchObject({ status: "planned", power: "10" });
    expect(row.planned).toEqual([
      { recipient: "0x2222222222222222222222222222222222222222", amount: "0" },
      { recipient: "0xf0449277e30cc9063147bfb9ecdf036bf9d41531", amount: "10" },
    ]);
    // Once per completion: a second plan for the same day does nothing.
    expect(await prepareDailyVote(db, u, done.completion, { client, plan: ready() })).toBeNull();

    const other = hash();
    const wrongSender = { getTransaction: async () => ({ from: "0x0000000000000000000000000000000000000001", to: planned!.to, value: BigInt(0), input: planned!.data }), getTransactionReceipt: async () => ({ status: "success" }) } as never;
    expect(await recordDailyVote(db, u, { id: planned!.id, txHash: other }, wrongSender)).toEqual({ status: "failed" });
    const [failed] = await db.select().from(dailyVotes).where(and(eq(dailyVotes.id, planned!.id)));
    expect(failed.reason).toBe("wrong_sender");
  });

  it("confirms a matching transaction", async () => {
    const u = await newUser();
    const { done } = await finishDay(u);
    const client = {
      getBalance: async () => BigInt(10) ** BigInt(18),
      getBlock: async () => ({ baseFeePerGas: BigInt(1_000_000_000) }),
      estimateMaxPriorityFeePerGas: async () => BigInt(1_000_000),
    } as unknown as VoteDeps["client"];
    const planned = await prepareDailyVote(db, u, done.completion, { client, plan: ready() });
    const ok = { getTransaction: async () => ({ from: u.wallet, to: planned!.to, value: BigInt(0), input: planned!.data }), getTransactionReceipt: async () => ({ status: "success" }) } as never;
    const txHash = hash();
    const got = await recordDailyVote(db, u, { id: planned!.id, txHash }, ok);
    if (got.status !== "confirmed") console.log((await db.select().from(dailyVotes).where(eq(dailyVotes.id, planned!.id)))[0].reason);
    expect(got).toEqual({ status: "confirmed" });
    const [row] = await db.select().from(dailyVotes).where(eq(dailyVotes.id, planned!.id));
    expect(row).toMatchObject({ status: "confirmed", txHash: txHash.toLowerCase() });
  });

  it("a planner that throws becomes an audit row, never an error", async () => {
    const u = await newUser();
    const { done } = await finishDay(u);
    const out = await prepareDailyVote(db, u, done.completion, { client: fakeClient, plan: async () => { throw new Error("celo unreachable"); } });
    expect(out).toBeNull();
    const [row] = await db.select().from(dailyVotes).where(eq(dailyVotes.completionId, done.completion.id));
    expect(row).toMatchObject({ status: "failed", reason: "celo unreachable" });
  });

  it("sends nothing to sign when the gas wallet can't cover the fee", async () => {
    const u = await newUser();
    const { done } = await finishDay(u);
    const client = {
      getBalance: async () => BigInt(0),
      getBlock: async () => ({ baseFeePerGas: BigInt(1_000_000_000) }),
      estimateMaxPriorityFeePerGas: async () => BigInt(1_000_000),
    } as unknown as VoteDeps["client"];
    const out = await prepareDailyVote(db, u, done.completion, { client, plan: ready(), ensureGas: async () => { throw new Error("grants off"); } });
    expect(out).toBeNull();
    const [row] = await db.select().from(dailyVotes).where(eq(dailyVotes.completionId, done.completion.id));
    expect(row.status).toBe("skipped");
    expect(row.reason).toContain("no_gas");
  });

  it("MiniPay: covers the vote's fee in USDm, never checks CELO, and tells the browser which coin pays (D214)", async () => {
    const u = await newUser();
    const { done } = await finishDay(u);
    const usdm = "0x765DE816845861e75A25fCA122bb6898B8B1282a" as Address;
    const ensure = vi.fn(async () => {});
    const getBalance = vi.fn(async () => BigInt(0));
    const client = { getBalance } as unknown as VoteDeps["client"];
    const planned = await prepareDailyVote(db, u, done.completion, { client, plan: ready(BigInt(90_000)), feeCoin: { feeCurrency: usdm, ensure } });
    expect(ensure).toHaveBeenCalledWith(BigInt(90_000));
    expect(getBalance).not.toHaveBeenCalled();
    expect(planned).toMatchObject({ feeCurrency: usdm });
  });

  it("MiniPay: a vote whose USDm fee can't be covered is skipped, with nothing to sign", async () => {
    const u = await newUser();
    const { done } = await finishDay(u);
    const out = await prepareDailyVote(db, u, done.completion, { client: fakeClient, plan: ready(), feeCoin: { feeCurrency: "0x765DE816845861e75A25fCA122bb6898B8B1282a", ensure: async () => { throw new Error("fund empty"); } } });
    expect(out).toBeNull();
    const [row] = await db.select().from(dailyVotes).where(eq(dailyVotes.completionId, done.completion.id));
    expect(row.status).toBe("skipped");
    expect(row.reason).toContain("fund empty");
  });
});
