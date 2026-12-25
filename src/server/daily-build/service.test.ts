// @vitest-environment node
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getAddress, keccak256, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

import { MIGRATIONS, testBackends, type TestDatabase } from "@/server/credits/test-backends";
import type { Db } from "@/server/db/client";
import { dailyCompletions, dailyRewards, dailySources } from "@/server/db/daily-build-schema";
import { appSettings } from "@/server/db/settings-schema";
import { projects, users, versions } from "@/server/db/schema";

vi.mock("server-only", () => ({}));

import type { Completion } from "./contract";
import { DAILY_BUILDS } from "@/server/agent/daily-builds";

import { personalise } from "./rename";
import { dailyCatalogFor } from "./catalog";
import { dailyModuleFiles } from "./contract-modules";
import { assembleProduct, completeDay, dailyStatus, payDay, prepareDay, productForDay, repayAllHeld, repayCapSkipped, startDay, type DailyTx } from "./service";
import type { RewardChain } from "./payout";
import { addDays, chainDay, dailySettings, inRewardWindow } from "./rules";

const DAILY = getAddress("0x00000000000000000000000000000000000da11e");
const ENV = { DAILY_BUILD: "on", DAILY_CONTRACT_42220: DAILY, DAILY_REWARD_WINDOW: "off" };
const hash = () => `0x${randomUUID().replaceAll("-", "")}${randomUUID().replaceAll("-", "")}` as Hex;
const day = (n: number) => new Date(Date.UTC(2026, 11, 7 + n, 13, 0, 0)); // after GoodDollar's day starts at noon UTC

/** The name startDay chose, as the rename sees it. */
const chooseExpected = (r: { name: string; slug: string; contractName: string | null }) => ({ name: r.name, contractName: r.contractName! });

describe.each(testBackends())("daily build on $name", (backend) => {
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
  const identity = (root: Address | null) => async () => ({ root, expiresAt: null });
  const gameTx = (projectDay: number): DailyTx => ({ to: DAILY, day: projectDay, creationCode: "0x", salt: keccak256("0x01"), predicted: null, contractName: null, plan: null });
  const completion = (wallet: string, d: number, at: Date, more: Partial<Completion> = {}) => async (): Promise<Completion> => ({ account: getAddress(wallet), day: chainDay(d), deployed: null, blockNumber: BigInt(10), at, pending: false, ...more });

  /** Start day N for a user and complete it on Celo with a game-style (no contract) transaction. */
  async function finishDay(u: Awaited<ReturnType<typeof newUser>>, n: number, now: Date) {
    const { projectId } = await startDay(db, u, { day: n, changes: {} }, { readIdentity: identity(u.root), env: ENV, now });
    const tx = hash();
    const r = await completeDay(db, u, { projectId, txHash: tx }, { readIdentity: identity(u.root), readCompletion: completion(u.wallet, n, now), prepare: async () => gameTx(n), env: ENV, now });
    return { projectId, tx, ...r };
  }

  it("won't start a day until the person has a name (D204)", async () => {
    const u = await newUser();
    await db.update(users).set({ displayName: null }).where(eq(users.id, u.id));
    await expect(startDay(db, u, { day: 1, changes: {} }, { readIdentity: identity(u.root), env: ENV, now: day(0) })).rejects.toMatchObject({ code: "name_required" });
    await db.update(users).set({ displayName: "Ada" }).where(eq(users.id, u.id));
    await expect(startDay(db, u, { day: 1, changes: {} }, { readIdentity: identity(u.root), env: ENV, now: day(0) })).resolves.toMatchObject({ projectId: expect.any(String) });
  });

  it("is off until DAILY_BUILD=on", async () => {
    const u = await newUser();
    await expect(startDay(db, u, { day: 3, changes: {} }, { readIdentity: identity(u.root), env: {}, now: day(0) })).rejects.toMatchObject({ code: "off" });
    expect((await dailyStatus(db, u.id, day(0), {})).enabled).toBe(false);
  });

  it("is only for GoodDollar-verified people", async () => {
    const u = await newUser();
    await expect(startDay(db, u, { day: 1, changes: {} }, { readIdentity: identity(null), env: ENV, now: day(0) })).rejects.toMatchObject({ code: "not_verified" });
  });

  it("starts the next product as a mainnet project holding the finished product, no AI call when nothing changed", async () => {
    const build = productForDay(3)!;
    const u = await newUser();
    // Skip ahead: pretend days 1 and 2 are done so day 3 is next.
    await db.update(users).set({ goodidRoot: u.root.toLowerCase() }).where(eq(users.id, u.id));
    for (const [d, n] of [[1, -2], [2, -1]] as const) await db.insert(dailyCompletions).values({ userId: u.id, root: u.root.toLowerCase(), gdDay: day(n).toISOString().slice(0, 10), day: d, wallet: u.wallet, txHash: hash(), streak: d });
    const model = { stream: vi.fn() };
    const r = await startDay(db, u, { day: 3, changes: {} }, { readIdentity: identity(u.root), env: ENV, now: day(0), model });
    expect(model.stream).not.toHaveBeenCalled();
    const [p] = await db.select().from(projects).where(eq(projects.id, r.projectId));
    expect(p).toMatchObject({ chainId: 42220, templateId: `daily:${build.id}`, currentVersion: 1 });
    expect(p.name).not.toBe(build.name);
    expect(p.name).toBe(r.name);
    const [v] = await db.select().from(versions).where(eq(versions.projectId, r.projectId));
    const expected = personalise(build, assembleProduct(build), chooseExpected(r));
    // The product as designed under their name, plus the ABI modules the builder would have written (D212).
    expect(v.files).toEqual({ ...expected.files, ...(await dailyModuleFiles(build, assembleProduct(build), expected.contract)) });
    await expect(startDay(db, u, { day: 5, changes: {} }, { readIdentity: identity(u.root), env: ENV, now: day(0) })).rejects.toMatchObject({ code: "wrong_day" });
  });

  it("gives each person their own name, contract, slug and project name for the same product (D202)", async () => {
    const build = productForDay(3)!;
    const [a, b] = [await newUser(), await newUser()];
    for (const u of [a, b]) {
      await db.update(users).set({ goodidRoot: u.root.toLowerCase() }).where(eq(users.id, u.id));
      for (const [d, k] of [[1, -3], [2, -2]] as const) await db.insert(dailyCompletions).values({ userId: u.id, root: u.root.toLowerCase(), gdDay: day(k).toISOString().slice(0, 10), day: d, wallet: u.wallet, txHash: hash(), streak: d });
    }
    const [ca, cb] = [await dailyCatalogFor(db, a.id), await dailyCatalogFor(db, b.id)];
    const shown = (cards: typeof ca) => cards.find((c) => c.id === build.id)!.slots.find((s) => s.key === "name")!.default;
    expect(shown(ca)).not.toBe(build.name);
    expect(shown(ca)).not.toBe(shown(cb));
    expect(shown(await dailyCatalogFor(db, a.id))).toBe(shown(ca));

    // Not edited: the name they were shown.
    const ra = await startDay(db, a, { day: 3, changes: { name: shown(ca) } }, { readIdentity: identity(a.root), env: ENV, now: day(0) });
    expect(ra.name).toBe(shown(ca));
    // Their own project now holds that name, and a reload still shows it (it only skips other people's names).
    expect(shown(await dailyCatalogFor(db, a.id))).toBe(ra.name);
    expect(ra.contractName).toMatch(/^[A-Z][A-Za-z]+[0-9a-f]{4}$/);
    expect(ra.contractName).not.toBe("ClassPoll");
    const [pa] = await db.select().from(projects).where(eq(projects.id, ra.projectId));
    expect(pa.name).toBe(ra.name);
    const [va] = await db.select().from(versions).where(eq(versions.projectId, ra.projectId));
    const files = va.files as Record<string, string>;
    expect(JSON.parse(files["contracts/deploy.json"]).contracts[0].name).toBe(ra.contractName);
    expect(files[`contracts/${ra.contractName}.sol`]).toContain(`contract ${ra.contractName} {`);
    expect(files["src/poll/copy.ts"]).toContain(JSON.stringify(ra.name));
    expect(Object.keys(files)).not.toContain("contracts/ClassPoll.sol");

    // Edited: their words, with their own suffix on the contract.
    const rb = await startDay(db, b, { day: 3, changes: { name: "Saturday Group Read" } }, { readIdentity: identity(b.root), env: ENV, now: day(0) });
    expect(rb.name).toBe("Saturday Group Read");
    expect(rb.contractName).toMatch(/^SaturdayGroupRead[0-9a-f]{4}$/);
    expect(rb.slug).toMatch(/^saturday-group-read-[0-9a-f]{4}$/);
    expect(rb.contractName?.slice(-4)).not.toBe(ra.contractName?.slice(-4));
  });

  it("counts a day only from the person's own completion on Celo, once a day, and builds a streak", async () => {
    const u = await newUser();
    await db.update(users).set({ goodidRoot: u.root.toLowerCase() }).where(eq(users.id, u.id));
    // Day 1 is not in the registry until the apps land: use what exists by faking the next day.
    const n = productForDay(1) ? 1 : 3;
    if (n === 3) for (const [d, k] of [[1, -3], [2, -2]] as const) await db.insert(dailyCompletions).values({ userId: u.id, root: u.root.toLowerCase(), gdDay: day(k).toISOString().slice(0, 10), day: d, wallet: u.wallet, txHash: hash(), streak: 1 });
    const { projectId } = await startDay(db, u, { day: n, changes: {} }, { readIdentity: identity(u.root), env: ENV, now: day(0) });
    const base = { readIdentity: identity(u.root), prepare: async () => gameTx(n), env: ENV, now: day(0) };
    await expect(completeDay(db, u, { projectId, txHash: hash() }, { ...base, readCompletion: async () => "pending" })).rejects.toMatchObject({ code: "pending" });
    await expect(completeDay(db, u, { projectId, txHash: hash() }, { ...base, readCompletion: completion("0x000000000000000000000000000000000000beef", n, day(0)) })).rejects.toMatchObject({ code: "no_completion" });
    await expect(completeDay(db, u, { projectId, txHash: hash() }, { ...base, readCompletion: completion(u.wallet, n, day(-1)) })).rejects.toMatchObject({ code: "wrong_day" });
    const tx = hash();
    const r = await completeDay(db, u, { projectId, txHash: tx }, { ...base, readCompletion: completion(u.wallet, n, day(0)) });
    expect(r.naira).toBe(250);
    await expect(completeDay(db, u, { projectId, txHash: tx }, { ...base, readCompletion: completion(u.wallet, n, day(0)) })).rejects.toMatchObject({ code: "tx_used" });
    const s = await dailyStatus(db, u.id, day(0), ENV);
    expect(s).toMatchObject({ doneToday: true, streak: 1, verified: true });
  });

  it("keeps going after 28 days in a row, and a miss after that goes back to day 28's level, not to day 1's (D267)", async () => {
    const u = await newUser();
    const root = u.root.toLowerCase();
    await db.update(users).set({ goodidRoot: root }).where(eq(users.id, u.id));
    const key = (n: number) => day(n).toISOString().slice(0, 10);
    // Products 51 to 77, so what is left to draw still has the simple ones.
    for (let i = 1; i <= 27; i++) await db.insert(dailyCompletions).values({ userId: u.id, root, gdDay: key(i - 28), day: 50 + i, wallet: u.wallet, txHash: hash(), streak: i, createdAt: day(i - 28) });
    const next = async (n: number) => (await dailyStatus(db, u.id, day(n), ENV)).nextDay!;
    const rowOn = async (n: number) => (await db.select().from(dailyCompletions).where(and(eq(dailyCompletions.root, root), eq(dailyCompletions.gdDay, key(n)))))[0];
    await finishDay(u, await next(0), day(0));
    expect(await dailyStatus(db, u.id, day(0), ENV)).toMatchObject({ streak: 28, position: 29, reached28Today: true });
    const s = await dailyStatus(db, u.id, day(1), ENV);
    expect(s).toMatchObject({ streak: 28, position: 29, doneToday: false, reached28Today: false });
    await finishDay(u, s.nextDay!, day(1));
    expect(await rowOn(1)).toMatchObject({ streak: 29, levelDays: 29 });
    // Two days missed: the streak starts again, the level at day 28.
    await finishDay(u, await next(4), day(4));
    expect(await rowOn(4)).toMatchObject({ streak: 1, levelDays: 28 });
    expect((await dailyStatus(db, u.id, day(4), ENV)).reached28Today).toBe(false);
  }, 60_000);

  it("refuses a completion that deployed something other than this product's compiled contract", async () => {
    const u = await newUser();
    await db.update(users).set({ goodidRoot: u.root.toLowerCase() }).where(eq(users.id, u.id));
    for (const [d, k] of [[1, -3], [2, -2]] as const) await db.insert(dailyCompletions).values({ userId: u.id, root: u.root.toLowerCase(), gdDay: day(k).toISOString().slice(0, 10), day: d, wallet: u.wallet, txHash: hash(), streak: 1 });
    const { projectId } = await startDay(db, u, { day: 3, changes: {} }, { readIdentity: identity(u.root), env: ENV, now: day(0) });
    const expected = getAddress("0x00000000000000000000000000000000000c0de1");
    const prepare = async (): Promise<DailyTx> => ({ ...gameTx(3), predicted: expected });
    await expect(completeDay(db, u, { projectId, txHash: hash() }, { readIdentity: identity(u.root), prepare, readCompletion: completion(u.wallet, 3, day(0), { deployed: getAddress("0x00000000000000000000000000000000000bad01") }), env: ENV, now: day(0) })).rejects.toMatchObject({ code: "mismatch" });
  });

  it("prepares a no-contract product as a plain completion, and refuses before the contract is set", async () => {
    const u = await newUser();
    const [p] = await db.insert(projects).values({ ownerId: u.id, name: "x", templateId: "daily:brick-breaker", chainId: 42220 }).returning();
    const build = productForDay(4);
    if (build?.contract === undefined && build) {
      const tx = await prepareDay(db, u, p.id, { prepareDeploy: async () => { throw new Error("not called"); }, env: ENV });
      expect(tx).toMatchObject({ to: DAILY, day: 4, creationCode: "0x", predicted: null });
    }
    await expect(prepareDay(db, u, p.id, { prepareDeploy: async () => { throw new Error("x"); }, env: { DAILY_BUILD: "on" } })).rejects.toMatchObject({ code: "no_contract" });
  });

  describe("payouts", () => {
    const signer = privateKeyToAccount(generatePrivateKey());
    const chain = (): RewardChain & { sent: Hex[] } => {
      const sent: Hex[] = [];
      return {
        sent,
        pendingNonce: async () => 7,
        fees: async () => ({ maxFeePerGas: BigInt(25e9), maxPriorityFeePerGas: BigInt(1e9) }),
        broadcast: async (raw) => {
          sent.push(raw);
          return keccak256(raw);
        },
        status: async () => "success",
      };
    };
    const rewardSigner = { address: signer.address, signTransaction: (tx: Parameters<typeof signer.signTransaction>[0]) => signer.signTransaction(tx) };

    async function counted() {
      const u = await newUser();
      await db.update(users).set({ goodidRoot: u.root.toLowerCase() }).where(eq(users.id, u.id));
      for (const [d, k] of [[1, -3], [2, -2]] as const) await db.insert(dailyCompletions).values({ userId: u.id, root: u.root.toLowerCase(), gdDay: day(k).toISOString().slice(0, 10), day: d, wallet: u.wallet, txHash: hash(), streak: 1 });
      return (await finishDay(u, 3, day(0))).completion;
    }

    it("pays nothing while the daily_rewards switch is off, and records why", async () => {
      const c = await counted();
      const r = await payDay(db, c.id, { signer: rewardSigner, chain: chain(), price: async () => 0.153, env: ENV });
      expect(r).toMatchObject({ status: "skipped", reason: "rewards_off" });
    });

    it("pays the day's naira in G$ less the UBI, once, from the rewards wallet", async () => {
      await db.insert(appSettings).values({ key: "daily_rewards", value: "on" }).onConflictDoUpdate({ target: appSettings.key, set: { value: "on" } });
      const c = await counted();
      const ch = chain();
      const r = await payDay(db, c.id, { signer: rewardSigner, chain: ch, price: async () => 0.153, env: ENV });
      expect(r).toMatchObject({ status: "confirmed", amountGd: 1508 });
      // A retry is the same row and the same transaction, never a second payment.
      const again = await payDay(db, c.id, { signer: rewardSigner, chain: ch, price: async () => 0.153, env: ENV });
      expect(again.status).toBe("confirmed");
      expect(ch.sent).toHaveLength(1);
      const rows = await db.select().from(dailyRewards).where(eq(dailyRewards.completionId, c.id));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ naira: 250, nonce: 7, status: "confirmed" });
    });

    it("skips with no price or no key, and has no day limit over everyone (D220)", async () => {
      expect((await payDay(db, (await counted()).id, { signer: rewardSigner, chain: chain(), price: async () => null, env: ENV })).reason).toBe("no_price");
      expect((await payDay(db, (await counted()).id, { signer: null, chain: chain(), price: async () => 0.153, env: ENV })).reason).toBe("no_rewards_key");
      // The old setting is ignored now.
      expect((await payDay(db, (await counted()).id, { signer: rewardSigner, chain: chain(), price: async () => 0.153, env: { ...ENV, DAILY_DAY_CAP_GD: "10" } })).status).toBe("confirmed");
    });

    it("waits instead of sending when the rewards wallet can't cover it, then pays once topped up", async () => {
      const c = await counted();
      const empty = { ...chain(), balances: async () => ({ celoWei: BigInt(5e18), gdWei: BigInt(0) }) };
      const alert = vi.fn(async () => true);
      const r = await payDay(db, c.id, { signer: rewardSigner, chain: empty, price: async () => 0.153, env: ENV, alert });
      expect(r).toMatchObject({ status: "skipped", reason: "wallet_low" });
      expect(empty.sent).toHaveLength(0);
      expect(alert).toHaveBeenCalled();
      const full = { ...chain(), balances: async () => ({ celoWei: BigInt(5e18), gdWei: BigInt(10) ** BigInt(24) }) };
      const [paid] = await repayCapSkipped(db, c.userId, { signer: rewardSigner, chain: full, price: async () => 0.153, env: ENV, alert });
      expect(paid.status).toBe("confirmed");
    });

    it("waits when the rewards wallet has the G$ but not the CELO for the network fee (D225)", async () => {
      // 8 Dec 2026: 0.137 CELO against a payout signed with gas 500,000 at up to 291 gwei (0.1455 CELO).
      const c = await counted();
      const fees = async () => ({ maxFeePerGas: BigInt(242.5e9), maxPriorityFeePerGas: BigInt(2.5e9) });
      const short = { ...chain(), fees, balances: async () => ({ celoWei: BigInt(137e15), gdWei: BigInt(10) ** BigInt(24) }) };
      const r = await payDay(db, c.id, { signer: rewardSigner, chain: short, price: async () => 0.153, env: ENV });
      expect(r).toMatchObject({ status: "skipped", reason: "wallet_low" });
      expect(short.sent).toHaveLength(0);
      const topped = { ...chain(), fees, balances: async () => ({ celoWei: BigInt(15e18), gdWei: BigInt(10) ** BigInt(24) }) };
      const [paid] = await repayCapSkipped(db, c.userId, { signer: rewardSigner, chain: topped, price: async () => 0.153, env: ENV });
      expect(paid.status).toBe("confirmed");
    });

    it("keeps CELO and G$ for payouts signed but not yet mined (D241)", async () => {
      // 15 Dec 2026: payout 867 was signed against CELO the payout before it then spent on its fee.
      const fees = async () => ({ maxFeePerGas: BigInt(242.5e9), maxPriorityFeePerGas: BigInt(2.5e9) });
      const fee = BigInt(500_000) * ((BigInt(242.5e9) * BigInt(12)) / BigInt(10));
      const before = await counted();
      const [{ n }] = await db.select({ n: sql<number>`coalesce(max(${dailyRewards.nonce}), 0)` }).from(dailyRewards);
      const pendingNonce = n + 1;
      await db.insert(dailyRewards).values({ idempotencyKey: `test:${hash()}`, completionId: before.id, userId: before.userId, root: before.root, gdDay: before.gdDay, wallet: before.wallet, naira: 250, amountWei: (BigInt(3000) * BigInt(10) ** BigInt(18)).toString(), ngnPerGd: "0.153", status: "signed", nonce: pendingNonce, rawTx: "0x02aa", txHash: hash() });
      const c = await counted();
      const wallet = (celoWei: bigint, gdWei: bigint, mined: number) => ({ ...chain(), fees, pendingNonce: async () => pendingNonce + 1, minedNonce: async () => mined, balances: async () => ({ celoWei, gdWei }) });
      const plenty = BigInt(10) ** BigInt(24);
      // One fee's CELO isn't enough while another payout is still waiting to be mined.
      const oneFee = wallet(fee + BigInt(1), plenty, pendingNonce);
      expect(await payDay(db, c.id, { signer: rewardSigner, chain: oneFee, price: async () => 0.153, env: ENV })).toMatchObject({ status: "skipped", reason: "wallet_low" });
      expect(oneFee.sent).toHaveLength(0);
      // Nor is G$ that only covers this payout and not the one ahead of it.
      expect((await repayCapSkipped(db, c.userId, { signer: rewardSigner, chain: wallet(fee * BigInt(3), BigInt(3000) * BigInt(10) ** BigInt(18), pendingNonce), price: async () => 0.153, env: ENV }))[0].reason).toBe("wallet_low");
      // Once the chain has mined it, it no longer counts.
      const [paid] = await repayCapSkipped(db, c.userId, { signer: rewardSigner, chain: wallet(fee + BigInt(1), plenty, pendingNonce + 1), price: async () => 0.153, env: ENV });
      expect(paid.status).toBe("confirmed");
      await db.update(dailyRewards).set({ status: "confirmed" }).where(eq(dailyRewards.nonce, pendingNonce));
    });

    it("holds a payout when the wallet's balance can't be read (D241)", async () => {
      const c = await counted();
      const unreadable = { ...chain(), balances: async (): Promise<{ celoWei: bigint; gdWei: bigint }> => { throw new Error("rate limited"); } };
      expect(await payDay(db, c.id, { signer: rewardSigner, chain: unreadable, price: async () => 0.153, env: ENV })).toMatchObject({ status: "skipped", reason: "wallet_low" });
      expect(unreadable.sent).toHaveLength(0);
      const [paid] = await repayCapSkipped(db, c.userId, { signer: rewardSigner, chain: chain(), price: async () => 0.153, env: ENV });
      expect(paid.status).toBe("confirmed");
    });

    it("pays everyone's held days after a top-up, without them coming back, and stops while the wallet is short (D232)", async () => {
      const a = await counted();
      const b = await counted();
      const short = { ...chain(), balances: async () => ({ celoWei: BigInt(5e18), gdWei: BigInt(0) }) };
      for (const c of [a, b]) expect((await payDay(db, c.id, { signer: rewardSigner, chain: short, price: async () => 0.153, env: ENV })).reason).toBe("wallet_low");
      const stillShort = await repayAllHeld(db, { signer: rewardSigner, chain: short, price: async () => 0.153, env: ENV });
      expect(stillShort).toMatchObject({ paid: 0, stopped: "wallet_low" });
      expect(short.sent).toHaveLength(0);
      const topped = { ...chain(), balances: async () => ({ celoWei: BigInt(5e18), gdWei: BigInt(10) ** BigInt(24) }) };
      const r = await repayAllHeld(db, { signer: rewardSigner, chain: topped, price: async () => 0.153, env: ENV });
      expect(r.stopped).toBeNull();
      expect(r.paid).toBeGreaterThanOrEqual(2);
      const rows = await db.select().from(dailyRewards).where(inArray(dailyRewards.completionId, [a.id, b.id]));
      expect(rows.map((x) => x.status)).toEqual(["confirmed", "confirmed"]);
      expect((await repayAllHeld(db, { signer: rewardSigner, chain: topped, price: async () => 0.153, env: ENV })).paid).toBe(0);
    });

    it("pays a day the old day limit skipped, once", async () => {
      const c = await counted();
      const key = `daily-reward:${c.root}:${c.gdDay}`;
      await db.insert(dailyRewards).values({ idempotencyKey: key, completionId: c.id, userId: c.userId, root: c.root, gdDay: c.gdDay, wallet: c.wallet, naira: 250, amountWei: "0", ngnPerGd: "0.153", status: "skipped", error: "day_cap" });
      // No price yet: the row stays as it was, to be tried again.
      expect((await repayCapSkipped(db, c.userId, { signer: rewardSigner, chain: chain(), price: async () => null, env: ENV }))[0].reason).toBe("day_cap");
      const d = { signer: rewardSigner, chain: chain(), price: async () => 0.153, env: ENV };
      const [paid] = await repayCapSkipped(db, c.userId, d);
      expect(paid.status).toBe("confirmed");
      expect(await repayCapSkipped(db, c.userId, d)).toEqual([]);
      const rows = await db.select().from(dailyRewards).where(eq(dailyRewards.completionId, c.id));
      expect(rows).toHaveLength(1);
      expect(rows[0].status).toBe("confirmed");
    });

    describe("the reward window (D258)", () => {
      const WENV = { ...ENV, DAILY_REWARD_WINDOW: "on", DAILY_REWARD_WINDOW_FROM: "2026-01-01" };
      const topped = () => ({ ...chain(), balances: async () => ({ celoWei: BigInt(5e18), gdWei: BigInt(10) ** BigInt(24) }) });
      const on = () => db.insert(appSettings).values({ key: "daily_rewards", value: "on" }).onConflictDoUpdate({ target: appSettings.key, set: { value: "on" } });
      const at = (gdDay: string, utc: string) => new Date(`${gdDay}T${utc}Z`);
      /** Another day for the same person, built at `finishedAt`. */
      async function laterDay(c: { userId: string; root: string; wallet: string }, gdDay: string, finishedAt: Date) {
        const [row] = await db.insert(dailyCompletions).values({ userId: c.userId, root: c.root, gdDay, day: 9, wallet: c.wallet, txHash: hash(), streak: 1, finishedAt }).returning();
        return row;
      }

      it("judges by when the build landed: 1:00 to 2:30 p.m. Lagos is full, later is owed ₦100 and never swept", async () => {
        await on();
        const c = await counted();
        await db.update(dailyCompletions).set({ finishedAt: at(c.gdDay, "15:00:00") }).where(eq(dailyCompletions.id, c.id));
        expect(await payDay(db, c.id, { signer: rewardSigner, chain: topped(), price: async () => 0.153, env: WENV })).toMatchObject({ status: "skipped", reason: "outside_window" });
        const [row] = await db.select().from(dailyRewards).where(eq(dailyRewards.completionId, c.id));
        expect(row).toMatchObject({ status: "skipped", error: "outside_window", naira: 100 });
        // The streak still counts.
        expect((await dailyStatus(db, c.userId, at(c.gdDay, "16:00:00"), WENV))).toMatchObject({ doneToday: true, owedNaira: 100, heldBefore: 0 });
        // A top-up never pays it in full.
        const ch = topped();
        await repayAllHeld(db, { signer: rewardSigner, chain: ch, price: async () => 0.153, env: WENV });
        expect((await db.select().from(dailyRewards).where(eq(dailyRewards.completionId, c.id)))[0].status).toBe("skipped");
        // Built at 1:40 p.m. Lagos the next day: the full day plus the ₦100, with no UBI taken off the ₦100.
        const next = await laterDay(c, addDays(c.gdDay, 1), at(addDays(c.gdDay, 1), "12:40:00"));
        const r = await payDay(db, next.id, { signer: rewardSigner, chain: topped(), price: async () => 0.153, env: WENV });
        expect(r).toMatchObject({ status: "confirmed", amountGd: 1508 + 654 });
        expect((await db.select().from(dailyRewards).where(eq(dailyRewards.completionId, c.id)))[0].error).toBe("stipend_paid");
        expect((await db.select().from(dailyRewards).where(eq(dailyRewards.completionId, next.id)))[0].naira).toBe(350);
      });

      it("ends at 2:30 p.m. Lagos exactly, and is off before its first day", async () => {
        const s = dailySettings(WENV);
        expect(inRewardWindow("2026-12-22", at("2026-12-22", "12:00:00"), s)).toBe(true);
        expect(inRewardWindow("2026-12-22", at("2026-12-22", "13:29:59"), s)).toBe(true);
        expect(inRewardWindow("2026-12-22", at("2026-12-22", "13:30:00"), s)).toBe(false);
        expect(inRewardWindow("2026-12-22", at("2026-12-23", "11:00:00"), s)).toBe(false);
        expect(inRewardWindow("2026-12-20", at("2026-12-20", "20:00:00"), dailySettings({}))).toBe(true);
        expect(inRewardWindow("2026-12-22", at("2026-12-22", "20:00:00"), dailySettings({ DAILY_REWARD_WINDOW: "off" }))).toBe(true);
      });

      it("adds ₦100 for each reward held before the window, and a held in-window day keeps them until it is paid", async () => {
        await on();
        const c = await counted();
        for (const k of [1, 2]) await db.insert(dailyRewards).values({ idempotencyKey: `test:${hash()}`, userId: c.userId, root: c.root, gdDay: addDays(c.gdDay, -k), wallet: c.wallet, naira: 100, amountWei: "0", ngnPerGd: "0", status: "skipped", error: "held_stipend" });
        // The sweep never pays them.
        await repayAllHeld(db, { signer: rewardSigner, chain: topped(), price: async () => 0.153, env: WENV });
        expect((await dailyStatus(db, c.userId, at(c.gdDay, "12:10:00"), WENV))).toMatchObject({ owedNaira: 200, heldBefore: 2 });
        // In the window but the wallet is short: held in full, and the ₦200 isn't used up.
        const short = { ...chain(), balances: async () => ({ celoWei: BigInt(5e18), gdWei: BigInt(0) }) };
        expect(await payDay(db, c.id, { signer: rewardSigner, chain: short, price: async () => 0.153, env: WENV })).toMatchObject({ reason: "wallet_low" });
        expect((await dailyStatus(db, c.userId, at(c.gdDay, "12:10:00"), WENV)).owedNaira).toBe(200);
        // Paid after a top-up, hours later: still the full day (it was built in the window) plus the ₦200, once.
        const [paid] = await repayCapSkipped(db, c.userId, { signer: rewardSigner, chain: topped(), price: async () => 0.153, env: WENV });
        expect(paid).toMatchObject({ status: "confirmed", amountGd: 1508 + 1307 });
        expect((await dailyStatus(db, c.userId, at(c.gdDay, "12:10:00"), WENV)).owedNaira).toBe(0);
      });

      it("carries at most the payout's owed limit, and the rest waits for the next in-window day", async () => {
        await on();
        const c = await counted();
        for (const k of [1, 2, 3]) await db.insert(dailyRewards).values({ idempotencyKey: `test:${hash()}`, userId: c.userId, root: c.root, gdDay: addDays(c.gdDay, -k), wallet: c.wallet, naira: 100, amountWei: "0", ngnPerGd: "0", status: "skipped", error: "outside_window" });
        const r = await payDay(db, c.id, { signer: rewardSigner, chain: topped(), price: async () => 0.153, env: { ...WENV, DAILY_STIPEND_MAX_NAIRA: "200" } });
        expect(r).toMatchObject({ status: "confirmed", amountGd: 1508 + 1307 });
        expect((await dailyStatus(db, c.userId, at(c.gdDay, "12:10:00"), WENV)).owedNaira).toBe(100);
      });
    });
  });

  describe("the quest draw (D253)", () => {
    const QENV = { ...ENV, DAILY_QUESTS: "on" };
    const verified = async () => {
      const u = await newUser();
      await db.update(users).set({ goodidRoot: u.root.toLowerCase() }).where(eq(users.id, u.id));
      return u;
    };
    const finishDrawn = async (u: Awaited<ReturnType<typeof newUser>>, now: Date) => {
      const st = await dailyStatus(db, u.id, now, QENV);
      const n = st.nextDay!;
      const { projectId } = await startDay(db, u, { day: n, changes: {} }, { readIdentity: identity(u.root), env: QENV, now });
      await completeDay(db, u, { projectId, txHash: hash() }, { readIdentity: identity(u.root), readCompletion: completion(u.wallet, n, now), prepare: async () => gameTx(n), env: QENV, now });
      return { st, n };
    };

    it("draws once per person per day: a refresh shows the same quest", async () => {
      const u = await verified();
      const a = await dailyStatus(db, u.id, day(0), QENV);
      const b = await dailyStatus(db, u.id, day(0), QENV);
      expect(a.position).toBe(1);
      expect(a.quest?.type).toBe("ship");
      expect(productForDay(a.nextDay!)?.kind).toBe("app");
      expect(b.nextDay).toBe(a.nextDay);
    });

    it("keeps the streak and pay, moves the day number on, and never repeats a product", async () => {
      const u = await verified();
      const seen = new Set<number>();
      for (let i = 0; i < 4; i++) {
        const { st, n } = await finishDrawn(u, day(i));
        expect(st.position).toBe(i + 1);
        expect(seen.has(n)).toBe(false);
        seen.add(n);
      }
      const after = await dailyStatus(db, u.id, day(4), QENV);
      expect(after.streak).toBe(4);
      expect(after.position).toBe(5);
      expect(after.quest?.type).toBe("connect");
      expect(after.quest?.line).toBe(DAILY_BUILDS.find((b) => b.day === after.nextDay)!.mission);
      expect(after.quest?.target).toBeNull();
      expect(after.todayNaira).toBe(450);
      expect(seen.has(after.nextDay!)).toBe(false);
    });

    it("someone who built days 1 to 3 in the old order goes on to day 4, with a product they haven't built", async () => {
      const u = await verified();
      for (let n = 1; n <= 3; n++) await finishDay(u, n, day(n - 1));
      const st = await dailyStatus(db, u.id, day(3), QENV);
      expect(st.position).toBe(4);
      expect(st.streak).toBe(3);
      expect([1, 2, 3]).not.toContain(st.nextDay);
    });

    it("a day started before the draw keeps its product", async () => {
      const u = await verified();
      // DAILY_QUESTS=off (the test default) starts day 1 the old way, as someone did before the switch.
      const { projectId } = await startDay(db, u, { day: 1, changes: {} }, { readIdentity: identity(u.root), env: ENV, now: day(0) });
      expect(projectId).toBeTruthy();
      await db.update(dailySources).set({ createdAt: day(0) }).where(eq(dailySources.projectId, projectId));
      const st = await dailyStatus(db, u.id, day(0), QENV);
      expect(st.nextDay).toBe(1);
    });

    it("with the draw off, the day number is how many were built, not the product's number", async () => {
      const u = await verified();
      await db.insert(dailyCompletions).values({ userId: u.id, root: u.root.toLowerCase(), gdDay: "2020-01-01", day: 43, wallet: u.wallet, txHash: hash(), streak: 1 });
      expect(await dailyStatus(db, u.id, day(0), { ...ENV, DAILY_QUESTS: "off" })).toMatchObject({ position: 2, daysDone: 1 });
    });

    it("leaves the quest apps out when the settings it was given say so", async () => {
      for (let i = 0; i < 12; i++) {
        const u = await verified();
        const st = await dailyStatus(db, u.id, day(0), { ...QENV, DAILY_QUEST_APPS: "off" });
        expect(st.nextDay!).toBeLessThanOrEqual(28);
      }
    });

    it("says done today with no product drawn for tomorrow yet", async () => {
      const u = await verified();
      await finishDrawn(u, day(0));
      const st = await dailyStatus(db, u.id, day(0), QENV);
      expect(st.doneToday).toBe(true);
      expect(st.nextDay).toBe(0);
      expect(st.position).toBe(2);
    });
  });
});
