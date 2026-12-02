// @vitest-environment node
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { Address, Hex } from "viem";

import { MICRO_PER_CREDIT } from "@/lib/credits-math";
import { getBalanceMicro } from "@/server/credits/ledger";
import { MIGRATIONS, testBackends, type TestDatabase } from "@/server/credits/test-backends";
import type { Db } from "@/server/db/client";
import { users } from "@/server/db/schema";
import { DAILY_KIND, DailyClaimError, claimToday, dailyStatus, readCheckInFrom, type CheckIn } from "./service";

const ENV = { FREE_POLICY: "verified", DAILY_CLAIM: "on", FREE_BUDGET_CREDITS_PER_MONTH: "100000", FREE_BUDGET_CREDITS_PER_WEEK: "100000" } as unknown as NodeJS.ProcessEnv;
const env = (o: Record<string, string>) => o as unknown as NodeJS.ProcessEnv;
const hash = () => `0x${randomUUID().replaceAll("-", "")}${randomUUID().replaceAll("-", "")}` as Hex;
const address = () => `0x${randomUUID().replaceAll("-", "").padEnd(40, "0").slice(0, 40)}` as Address;
const credits = (micro: number) => micro / MICRO_PER_CREDIT;
const day = (n: number) => new Date(Date.UTC(2026, 11, 7 + n, 13, 0, 0)); // after GoodDollar's day starts at noon UTC

describe.each(testBackends())("claim today on $name", (backend) => {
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
    const [u] = await db.insert(users).values({ wallet: address().toLowerCase() }).returning({ id: users.id, wallet: users.wallet });
    return u;
  }
  /** A chain that says `wallet` sent a daily check-in at `at`, and that this root is verified. */
  const deps = (root: Address | null, wallet: string, now: Date, checkIn: Partial<CheckIn> | null = {}, extraEnv: NodeJS.ProcessEnv = ENV) => ({
    readIdentity: async () => ({ root, expiresAt: null }),
    readCheckIn: async () => (checkIn === null ? null : { account: wallet, at: now, ...checkIn }),
    env: extraEnv,
    now,
  });

  it("is off until DAILY_CLAIM=on", async () => {
    const u = await newUser();
    await expect(claimToday(db, u, hash(), deps(address(), u.wallet, day(0), {}, env({ FREE_POLICY: "verified" })))).rejects.toMatchObject({ code: "off" });
    expect((await dailyStatus(db, u.id, day(0), env({ FREE_POLICY: "verified" }))).enabled).toBe(false);
  });

  it("refuses an unverified wallet and posts nothing", async () => {
    const u = await newUser();
    await expect(claimToday(db, u, hash(), deps(null, u.wallet, day(0)))).rejects.toMatchObject({ code: "not_verified" });
    expect(await getBalanceMicro(db, u.id)).toBe(0);
  });

  it("pays the daily credits once, then builds a streak across days", async () => {
    const r = address();
    const u = await newUser();
    const first = await claimToday(db, u, hash(), deps(r, u.wallet, day(0)));
    expect(first).toMatchObject({ streak: 1, level: "Spark" });
    expect(credits(first.creditsMicro)).toBe(2);
    await expect(claimToday(db, u, hash(), deps(r, u.wallet, day(0)))).rejects.toMatchObject({ code: "already_claimed" });
    await claimToday(db, u, hash(), deps(r, u.wallet, day(1)));
    const third = await claimToday(db, u, hash(), deps(r, u.wallet, day(2)));
    expect(third).toMatchObject({ streak: 3, chestCredits: 3 });
    expect(credits(third.creditsMicro)).toBe(5);
    expect(credits(await getBalanceMicro(db, u.id))).toBe(2 + 2 + 5);
    await users_setRoot(u.id, r);
    expect(await dailyStatus(db, u.id, day(2), ENV)).toMatchObject({ claimedToday: true, streak: 3, lifetimeDays: 3, todayCredits: 0 });
    expect(await dailyStatus(db, u.id, day(3), ENV)).toMatchObject({ claimedToday: false, streak: 3 });
  });

  async function users_setRoot(id: string, root: string) {
    await db.update(users).set({ goodidRoot: root.toLowerCase() }).where(eq(users.id, id));
  }

  it("gives one claim a day per identity, even from linked accounts", async () => {
    const r = address();
    const a = await newUser();
    const b = await newUser();
    await claimToday(db, a, hash(), deps(r, a.wallet, day(10)));
    await expect(claimToday(db, b, hash(), deps(r, b.wallet, day(10)))).rejects.toMatchObject({ code: "already_claimed" });
    expect(await getBalanceMicro(db, b.id)).toBe(0);
  });

  it("refuses a check-in that is missing, from another wallet, still confirming, from another day, or reused", async () => {
    const r = address();
    const u = await newUser();
    await expect(claimToday(db, u, hash(), deps(r, u.wallet, day(20), null))).rejects.toMatchObject({ code: "no_checkin" });
    await expect(claimToday(db, u, hash(), deps(r, u.wallet, day(20), { account: address() }))).rejects.toMatchObject({ code: "no_checkin" });
    await expect(claimToday(db, u, hash(), deps(r, u.wallet, day(20), { pending: true }))).rejects.toMatchObject({ code: "pending" });
    await expect(claimToday(db, u, hash(), deps(r, u.wallet, day(20), { at: day(19) }))).rejects.toMatchObject({ code: "wrong_day" });
    const tx = hash();
    await claimToday(db, u, tx, deps(r, u.wallet, day(20)));
    const other = await newUser();
    await expect(claimToday(db, other, tx, deps(address(), other.wallet, day(21)))).rejects.toMatchObject({ code: "tx_used" });
    expect(await getBalanceMicro(db, u.id)).toBe(2 * MICRO_PER_CREDIT);
  });

  it("keeps the check-in and streak but drops no credits when the monthly pool is empty", async () => {
    const r = address();
    const u = await newUser();
    const empty = env({ FREE_POLICY: "verified", DAILY_CLAIM: "on", FREE_BUDGET_CREDITS_PER_MONTH: "0", FREE_BUDGET_CREDITS_PER_WEEK: "0" });
    const out = await claimToday(db, u, hash(), deps(r, u.wallet, day(30), {}, empty));
    expect(out).toMatchObject({ creditsMicro: 0, poolEmpty: true, streak: 1 });
    expect(await getBalanceMicro(db, u.id)).toBe(0);
  });

  it("is a DailyClaimError the route can map", () => {
    expect(new DailyClaimError("off", "x").code).toBe("off");
  });
});

describe("readCheckInFrom", () => {
  const claims = "0x00000000000000000000000000000000000000c1" as Address;
  const account = "0x00000000000000000000000000000000000000a1";
  const pad = (a: string) => `0x${a.slice(2).padStart(64, "0")}` as Hex;
  const claimedTopic = "0x" + "".padEnd(64, "0");
  void claimedTopic;
  it("returns null for a failed transaction", async () => {
    const client = { getTransactionReceipt: async () => ({ status: "reverted", blockNumber: BigInt(1), logs: [] }), getBlockNumber: async () => BigInt(10), getBlock: async () => ({ timestamp: BigInt(1) }) };
    expect(await readCheckInFrom(client, claims, hash())).toBeNull();
  });
  it("returns null when no Claimed log for the daily kind came from our contract", async () => {
    const client = { getTransactionReceipt: async () => ({ status: "success", blockNumber: BigInt(1), logs: [{ address: account, topics: [pad(account)] as readonly Hex[], data: "0x" as Hex, blockNumber: BigInt(1), logIndex: 0 }] }), getBlockNumber: async () => BigInt(10), getBlock: async () => ({ timestamp: BigInt(1) }) };
    expect(await readCheckInFrom(client, claims, hash())).toBeNull();
    expect(DAILY_KIND).toMatch(/^0x[0-9a-f]{64}$/);
  });
});
