// @vitest-environment node
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getAddress, keccak256, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

import { MIGRATIONS, testBackends, type TestDatabase } from "@/server/credits/test-backends";
import type { Db } from "@/server/db/client";
import { dailyCompletions, dailyDraws, dailyRewards } from "@/server/db/daily-build-schema";
import { appSettings } from "@/server/db/settings-schema";
import { users } from "@/server/db/schema";

vi.mock("server-only", () => ({}));

import { friendCount, growGate, growSettings, growStatus, recordFriend, WAITING_FRIENDS } from "./grow";
import type { RewardChain } from "./payout";
import { payDay, releaseGrowDays, repayAllHeld } from "./service";

// D259: Grow days' G$ waits for verified friends; friends count once per builder, never for yourself, for at most 3 builders.
const DAILY = getAddress("0x00000000000000000000000000000000000da11e");
const GD_DAY = "2026-12-27";
const ENV = { DAILY_BUILD: "on", DAILY_CONTRACT_42220: DAILY, DAILY_GROW_FROM: "2026-12-27" };
const hash = () => `0x${randomUUID().replaceAll("-", "")}${randomUUID().replaceAll("-", "")}` as Hex;
const rootOf = () => `0x${randomUUID().replaceAll("-", "").padEnd(40, "2").slice(0, 40)}`;

describe("settings", () => {
  it("is off until a valid start day is set, and caps a friend at 3 builders by default", () => {
    expect(growSettings({}).from).toBeNull();
    expect(growSettings({ DAILY_GROW_FROM: "soon" }).from).toBeNull();
    expect(growSettings({ DAILY_GROW_FROM: " 2026-12-27 " })).toEqual({ from: "2026-12-27", maxBuildersPerFriend: 3 });
    expect(growSettings({ GROW_MAX_BUILDERS_PER_FRIEND: "5" }).maxBuildersPerFriend).toBe(5);
  });
});

describe.each(testBackends())("grow quest on $name", (backend) => {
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

  async function person() {
    const wallet = privateKeyToAccount(generatePrivateKey()).address.toLowerCase();
    const root = rootOf();
    const [u] = await db.insert(users).values({ wallet, goodidRoot: root, displayName: "Ada" }).returning({ id: users.id, wallet: users.wallet });
    return { ...u, root };
  }
  const befriend = (builder: { id: string; root: string }, friend: { id: string; root: string }) =>
    recordFriend(db, { builderUserId: builder.id, builderRoot: builder.root, projectId: null, friendUserId: friend.id, friendRoot: friend.root, txHash: hash() });

  it("counts a friend once per builder, never yourself, and for at most 3 builders", async () => {
    const [a, b, c, d, f] = [await person(), await person(), await person(), await person(), await person()];
    expect(await befriend(a, f)).toEqual({ counted: true, already: false, friends: 1 });
    expect(await befriend(a, f)).toEqual({ counted: false, already: true, friends: 1 });
    await expect(befriend(a, a)).rejects.toMatchObject({ code: "self" });
    // Another account of the same person (same GoodDollar identity) is still yourself.
    await expect(befriend(a, { id: f.id, root: a.root })).rejects.toMatchObject({ code: "self" });
    await befriend(b, f);
    await befriend(c, f);
    await expect(befriend(d, f)).rejects.toMatchObject({ code: "too_many_builders" });
    expect(await friendCount(db, d.id)).toBe(0);
    // A builder without a GoodDollar identity could be anyone's second account: nobody counts for them.
    await expect(recordFriend(db, { builderUserId: d.id, builderRoot: null, projectId: null, friendUserId: (await person()).id, friendRoot: rootOf(), txHash: hash() })).rejects.toMatchObject({ code: "builder_unverified" });
    // One wallet tap backs one friend only.
    const tx = hash();
    const g = await person();
    await recordFriend(db, { builderUserId: d.id, builderRoot: d.root, projectId: null, friendUserId: g.id, friendRoot: g.root, txHash: tx });
    const h = await person();
    await expect(recordFriend(db, { builderUserId: d.id, builderRoot: d.root, projectId: null, friendUserId: h.id, friendRoot: h.root, txHash: tx })).rejects.toMatchObject({ code: "tap_used" });
  });

  describe("pay", () => {
    const signer = privateKeyToAccount(generatePrivateKey());
    const rewardSigner = { address: signer.address, signTransaction: (tx: Parameters<typeof signer.signTransaction>[0]) => signer.signTransaction(tx) };
    const chain = (): RewardChain => ({
      pendingNonce: async () => 7,
      fees: async () => ({ maxFeePerGas: BigInt(25e9), maxPriorityFeePerGas: BigInt(1e9) }),
      broadcast: async (raw) => keccak256(raw),
      status: async () => "success",
    });
    beforeAll(async () => {
      await db.insert(appSettings).values({ key: "daily_rewards", value: "on" }).onConflictDoUpdate({ target: appSettings.key, set: { value: "on" } });
    });
    const deps = (env: Record<string, string> = ENV) => ({ signer: rewardSigner, chain: chain(), price: async () => 0.153, env });

    /** A finished day, built inside the reward window (D258: 12:00–13:30 UTC) unless `at` says otherwise. */
    async function growDay(builder: { id: string; wallet: string; root: string }, gdDay = GD_DAY, position = 6, questType = "grow", at = `${gdDay}T12:30:00Z`) {
      await db.insert(dailyDraws).values({ root: builder.root, gdDay, position, questType, questId: "fallback:x", productId: "x" });
      const [c] = await db.insert(dailyCompletions).values({ userId: builder.id, root: builder.root, gdDay, day: 6, wallet: builder.wallet, txHash: hash(), streak: 6, finishedAt: new Date(at) }).returning();
      return c;
    }

    it("holds a Grow day until 3 verified friends join, keeps it out of the low-wallet sweep, then pays it", async () => {
      const builder = await person();
      const c = await growDay(builder);
      expect(await growGate(db, c, ENV)).toEqual({ waits: true, target: 3, friends: 0 });
      expect(await payDay(db, c.id, deps())).toMatchObject({ status: "skipped", reason: WAITING_FRIENDS });
      // The low-wallet sweep never pays it.
      await repayAllHeld(db, deps());
      expect((await db.select().from(dailyRewards).where(eq(dailyRewards.completionId, c.id)))[0]).toMatchObject({ status: "skipped", error: WAITING_FRIENDS });
      expect(await growStatus(db, builder.id, ENV)).toMatchObject({ on: true, friends: 0, nextTarget: 3, waitingDays: 1, waitingNaira: 500 });

      for (let i = 0; i < 2; i++) await befriend(builder, await person());
      expect((await releaseGrowDays(db, builder.id, deps()))[0]).toMatchObject({ status: "skipped", reason: WAITING_FRIENDS });
      await befriend(builder, await person());
      expect((await releaseGrowDays(db, builder.id, deps()))[0]).toMatchObject({ status: "confirmed" });
      expect(await releaseGrowDays(db, builder.id, deps())).toEqual([]);
    });

    it("tries a released Grow day again when its payment failed, and leaves it waiting for friends", async () => {
      const builder = await person();
      const c = await growDay(builder, "2026-12-28");
      for (let i = 0; i < 3; i++) await befriend(builder, await person());
      // Friends are in before the day is paid, but the price can't be read: the row still waits and is tried again.
      await db.insert(dailyRewards).values({ idempotencyKey: `daily-reward:${builder.root}:2026-12-28`, completionId: c.id, userId: builder.id, root: builder.root, gdDay: "2026-12-28", wallet: builder.wallet, naira: 500, amountWei: "0", ngnPerGd: "0", status: "skipped", error: WAITING_FRIENDS });
      expect((await releaseGrowDays(db, builder.id, { ...deps(), price: async () => null }))[0]).toMatchObject({ status: "skipped" });
      expect((await db.select().from(dailyRewards).where(eq(dailyRewards.completionId, c.id)))[0].error).toBe(WAITING_FRIENDS);
      expect((await releaseGrowDays(db, builder.id, deps()))[0]).toMatchObject({ status: "confirmed" });
    });

    it("once friends are in, a Grow day built outside the reward window is owed the small amount (D258)", async () => {
      const builder = await person();
      const c = await growDay(builder, "2026-12-29", 6, "grow", "2026-12-29T18:00:00Z");
      expect(await payDay(db, c.id, deps())).toMatchObject({ status: "skipped", reason: WAITING_FRIENDS });
      for (let i = 0; i < 3; i++) await befriend(builder, await person());
      expect((await releaseGrowDays(db, builder.id, deps()))[0]).toMatchObject({ status: "skipped", reason: "outside_window" });
      expect((await db.select().from(dailyRewards).where(eq(dailyRewards.completionId, c.id)))[0]).toMatchObject({ error: "outside_window", naira: 100 });
    });

    it("pays Grow days before the start day, other quest types, and everything while Grow is off", async () => {
      const early = await person();
      expect((await payDay(db, (await growDay(early, "2026-12-20")).id, deps())).status).toBe("confirmed");
      const ship = await person();
      expect((await payDay(db, (await growDay(ship, GD_DAY, 8, "ship")).id, deps())).status).toBe("confirmed");
      const off = await person();
      expect((await payDay(db, (await growDay(off)).id, deps({ DAILY_BUILD: "on", DAILY_CONTRACT_42220: DAILY }))).status).toBe("confirmed");
    });
  });
});
