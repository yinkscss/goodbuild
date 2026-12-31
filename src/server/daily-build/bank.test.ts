// @vitest-environment node
import { randomUUID } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { decodeFunctionData, getAddress, keccak256, parseAbi, parseTransaction, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

import { MIGRATIONS, testBackends, type TestDatabase } from "@/server/credits/test-backends";
import { ambassadorEarnings } from "@/server/db/ambassador-schema";
import type { Db } from "@/server/db/client";
import { appFriends, dailyBanks, dailyBankSettings, dailyCompletions, dailyDraws, dailyRewards } from "@/server/db/daily-build-schema";
import { referrals } from "@/server/db/referral-schema";
import { appSettings } from "@/server/db/settings-schema";
import { users } from "@/server/db/schema";
import { sweepReferralPay } from "@/server/ambassador/pay";

vi.mock("server-only", () => ({}));

import { bankFunding, bankTick, fundingMessage, payBack, payShares, setBank } from "./bank";
import { bankFor, bankView, bankSettings, lastLevelCounts, setAside } from "./bank-store";
import { payBonus } from "./bonus";
import { dailySettings } from "./rules";
import { dailyStatus, payDay, releaseGrowDays, repayAllHeld } from "./service";

// D261: one bank a day, shared equally by everyone who built 1:00 to 2:30 p.m. Lagos (12:00 to 13:30 UTC).
const DAY = "2027-01-10";
const NEXT = "2027-01-11";
const PRICE = 0.15581;
const ENV = { DAILY_BUILD: "on", DAILY_GROW_FROM: "2026-12-27", REFERRAL_PAY_DAY_FRIENDS: "0" };
const at = (day: string, utc: string) => new Date(`${day}T${utc}Z`);
const hash = () => `0x${randomUUID().replaceAll("-", "")}${randomUUID().replaceAll("-", "")}` as Hex;
const E18 = BigInt(10) ** BigInt(18);
const TRANSFER = parseAbi(["function transfer(address to, uint256 amount) returns (bool)"]);

describe.each(testBackends())("the daily reward bank on $name", (backend) => {
  let database: TestDatabase;
  let db: Db;
  /** A wallet that really goes down as payouts land, and refuses what it can't cover, like Celo. */
  let gd = BigInt(0);
  let celo = BigInt(0);
  let sent: Array<{ to: string; gd: number }> = [];
  const signer = privateKeyToAccount(generatePrivateKey());
  const rewardSigner = { address: signer.address, signTransaction: (tx: Parameters<typeof signer.signTransaction>[0]) => signer.signTransaction(tx) };
  const seen = new Set<string>();
  const chain = {
    pendingNonce: async () => 0,
    fees: async () => ({ maxFeePerGas: BigInt(200e9), maxPriorityFeePerGas: BigInt(1e9) }),
    balances: async () => ({ celoWei: celo, gdWei: gd }),
    broadcast: async (raw: Hex) => {
      const h = keccak256(raw);
      if (seen.has(h)) return h;
      const tx = parseTransaction(raw);
      const [to, amount] = decodeFunctionData({ abi: TRANSFER, data: tx.data! }).args;
      if (amount > gd) throw new Error("the wallet was overspent");
      seen.add(h);
      gd -= amount;
      celo -= BigInt(44e15);
      sent.push({ to: to.toLowerCase(), gd: Number(amount / E18) });
      return h;
    },
    status: async () => "success" as const,
  };
  const alert = vi.fn(async () => true);
  const deps = (now: Date, more: object = {}) => ({ signer: rewardSigner, chain, price: async () => PRICE as number | null, env: ENV as Record<string, string>, alert, now, ...more });
  const tick = (now: Date, more: object = {}) => {
    const d = deps(now, more);
    return bankTick(db, d, () => repayAllHeld(db, d, { limit: 10 }));
  };

  beforeEach(async () => {
    database = await backend.open();
    db = database.db;
    await database.migrate(MIGRATIONS);
    await db.insert(appSettings).values({ key: "daily_rewards", value: "on" }).onConflictDoUpdate({ target: appSettings.key, set: { value: "on" } });
    gd = BigInt(100_000) * E18;
    celo = BigInt(50) * E18;
    sent = [];
    alert.mockClear();
  }, 120_000);
  afterEach(async () => database?.close());

  async function person() {
    const wallet = privateKeyToAccount(generatePrivateKey()).address.toLowerCase();
    const root = `0x${randomUUID().replaceAll("-", "").padEnd(40, "3").slice(0, 40)}`;
    const [u] = await db.insert(users).values({ wallet, goodidRoot: root, displayName: "Ada" }).returning({ id: users.id, wallet: users.wallet });
    return { ...u, root };
  }
  type P = Awaited<ReturnType<typeof person>>;
  async function build(p: P, finishedAt = at(DAY, "12:30:00"), gdDay = DAY, streak = 5) {
    const [c] = await db.insert(dailyCompletions).values({ userId: p.id, root: p.root, gdDay, day: 3, wallet: p.wallet, txHash: hash(), streak, finishedAt }).returning();
    return c;
  }
  const row = async (completionId: string) => (await db.select().from(dailyRewards).where(eq(dailyRewards.completionId, completionId)))[0];
  const owe = (p: P, naira: number, error: string, gdDay: string) => db.insert(dailyRewards).values({ idempotencyKey: `t:${hash()}`, userId: p.id, root: p.root, gdDay, wallet: p.wallet, naira, amountWei: "0", ngnPerGd: "0", status: "skipped", error });
  /** The owner's button, pressed the day before DAY. */
  const start = (bankGd = 100_000) => setBank(db, bankGd, "0xOwner", at("2027-01-09", "15:00:00"));

  it("changes nothing until the owner starts it, then starts at the next 1:00 p.m. and never earlier", async () => {
    const p = await person();
    const c = await build(p);
    expect(await dailyStatus(db, p.id, at(DAY, "12:40:00"), ENV)).toMatchObject({ bank: null, bankToday: false });
    expect(await setAside(db, "other", at(DAY, "12:40:00"))).toEqual({ gdWei: BigInt(0), payouts: 0 });
    // Pressed inside a window: today keeps the older rule, tomorrow is the first bank.
    expect((await setBank(db, 100_000, "0xOwner", at(DAY, "12:45:00"))).startDay).toBe(NEXT);
    expect(await payDay(db, c.id, deps(at(DAY, "12:45:00")))).toMatchObject({ status: "confirmed", amountGd: 2762 });
    // Pressing it again changes the amount, not the start.
    expect(await setBank(db, 50_000, "0xOwner", at("2027-01-15", "12:45:00"))).toMatchObject({ startDay: NEXT, bankGd: 50_000 });
    await expect(setBank(db, -1, "0xOwner")).rejects.toThrow();
  });

  it("shares the bank equally, once, with everyone who built in time and nobody else", async () => {
    await start();
    await tick(at(DAY, "12:00:30"));
    expect(await bankFor(db, DAY)).toMatchObject({ state: "open", fundedGd: 100_000 });
    const people = await Promise.all(Array.from({ length: 40 }, person));
    const cs = [];
    for (const p of people) cs.push(await build(p));
    const late = await build(await person(), at(DAY, "13:30:00"));
    expect(await payDay(db, cs[0].id, deps(at(DAY, "12:31:00")))).toMatchObject({ status: "skipped", reason: "bank_pending" });
    expect(await payDay(db, late.id, deps(at(DAY, "13:31:00")))).toMatchObject({ status: "skipped", reason: "bank_closed" });
    expect((await row(late.id)).naira).toBe(0);
    // Not before the few minutes' wait is over.
    await tick(at(DAY, "13:35:00"));
    expect((await bankFor(db, DAY))!.state).toBe("open");
    for (let i = 0; i < 4; i++) await tick(at(DAY, `13:${37 + i}:00`));
    // 100,000 / 40, a new builder and a day-20 builder alike, with no UBI taken off.
    expect(await bankFor(db, DAY)).toMatchObject({ state: "split", builders: 40, shareGd: 2500, shareNaira: 390, rolloverGd: 0 });
    expect(sent).toHaveLength(40);
    expect(new Set(sent.map((s) => s.gd))).toEqual(new Set([2500]));
    expect(gd).toBe(BigInt(0));
    expect(await row(cs[7].id)).toMatchObject({ status: "confirmed", naira: 390 });
    await tick(at(DAY, "14:30:00"));
    expect(sent).toHaveLength(40);
  });

  it("opens with only what the wallet holds, grows with a top-up, never shrinks, and stops at the owner's amount", async () => {
    await start();
    gd = BigInt(30_000) * E18;
    await tick(at(DAY, "12:00:30"));
    expect((await bankFor(db, DAY))!.fundedGd).toBe(30_000);
    gd = BigInt(70_000) * E18;
    await tick(at(DAY, "12:20:00"));
    expect((await bankFor(db, DAY))!.fundedGd).toBe(70_000);
    await setBank(db, 10_000, "0xOwner", at(DAY, "12:25:00"));
    await tick(at(DAY, "12:26:00"));
    expect((await bankFor(db, DAY))!.fundedGd).toBe(70_000);
    gd = BigInt(500_000) * E18;
    await tick(at(DAY, "12:40:00"));
    expect((await bankFor(db, DAY))!.fundedGd).toBe(100_000);
  });

  it("limits a share to ₦500 and rolls the rest into the next bank, as a day with no builders does", async () => {
    await start();
    await tick(at(DAY, "12:00:30"));
    await build(await person());
    await tick(at(DAY, "13:40:00"));
    expect(sent).toEqual([expect.objectContaining({ gd: 3209 })]);
    expect((await bankFor(db, DAY))!.rolloverGd).toBe(100_000 - 3209);
    gd = BigInt(400_000) * E18;
    await tick(at(NEXT, "12:00:30"));
    expect((await bankFor(db, NEXT))!.fundedGd).toBe(200_000 - 3209);
    await tick(at(NEXT, "13:40:00"));
    expect(await bankFor(db, NEXT)).toMatchObject({ builders: 0, rolloverGd: 200_000 - 3209 });
  });

  it("says there is no bank when the wallet is empty, and owes nobody for that day", async () => {
    await start();
    gd = BigInt(0);
    const p = await person();
    await tick(at(DAY, "12:00:30"));
    const c = await build(p);
    await payDay(db, c.id, deps(at(DAY, "12:31:00")));
    expect((await dailyStatus(db, p.id, at(DAY, "12:31:00"), ENV)).bank).toMatchObject({ phase: "none", amountGd: 0 });
    await tick(at(DAY, "13:40:00"));
    expect(await row(c.id)).toMatchObject({ error: "bank_empty", naira: 0, amountWei: "0" });
    gd = BigInt(500_000) * E18;
    await tick(at(DAY, "15:00:00"));
    expect(sent).toHaveLength(0);
  });

  it("never lets bonuses, friends or old ₦100s spend the next bank, an open bank or an unsent share", async () => {
    await start();
    const p = await person();
    const bonus = (now: Date) => payBonus(db, p, p.root, "share_x", { ...deps(now), readIdentity: async () => ({ root: getAddress(p.root), expiresAt: null }) });
    // The evening before: the top-up for tomorrow is in the wallet, and stays there.
    expect(await bonus(at("2027-01-09", "20:00:00"))).toMatchObject({ status: "skipped", reason: "wallet_low" });
    await owe(p, 100, "outside_window", "2027-01-05");
    await tick(at(DAY, "12:00:30"));
    expect(await bonus(at(DAY, "12:10:00"))).toMatchObject({ reason: "wallet_low" });
    const cs = [];
    for (let i = 0; i < 40; i++) cs.push(await build(await person()));
    // Split, but the transfers can't go out: the shares stay set aside.
    celo = BigInt(0);
    await tick(at(DAY, "13:40:00"));
    celo = BigInt(50) * E18;
    expect(sent).toHaveLength(0);
    expect(await bonus(at(DAY, "13:41:00"))).toMatchObject({ reason: "wallet_low" });
    for (let i = 0; i < 4; i++) await tick(at(DAY, `13:${45 + i}:00`));
    expect(sent.map((s) => s.gd)).toEqual(Array(40).fill(2500));
    // Money beyond what is set aside can be spent.
    gd = BigInt(101_000) * E18;
    expect(await bonus(at(DAY, "14:00:00"))).toMatchObject({ status: "confirmed" });
    expect(gd).toBeGreaterThanOrEqual(BigInt(100_000) * E18);
  });

  it("pays people held from before the bank first, but never out of a bank that has opened", async () => {
    await start();
    const held = await person();
    const c = await build(held, at("2027-01-08", "12:30:00"), "2027-01-08");
    await db.insert(dailyRewards).values({ idempotencyKey: `daily-reward:${held.root}:2027-01-08`, completionId: c.id, userId: held.id, root: held.root, gdDay: "2027-01-08", wallet: held.wallet, naira: 450, amountWei: "0", ngnPerGd: "0", status: "skipped", error: "wallet_low" });
    const f = await bankFunding(db, deps(at(DAY, "08:30:00")), at(DAY, "08:30:00"));
    expect(f).toMatchObject({ bankDay: DAY, heldPeople: 1, heldGd: 2889, readyGd: 97_111, addGd: 2889 });
    // Opened before the held day could be sent: it now waits for new money.
    celo = BigInt(0);
    await tick(at(DAY, "12:00:30"));
    celo = BigInt(50) * E18;
    expect((await bankFor(db, DAY))!.fundedGd).toBe(97_111);
    gd = BigInt(97_111) * E18;
    await tick(at(DAY, "12:05:00"));
    expect(sent).toHaveLength(0);
    gd = BigInt(102_889) * E18;
    await tick(at(DAY, "12:10:00"));
    // The older rules still set its amount (₦450 less the UBI part).
    expect(sent).toEqual([{ to: held.wallet, gd: 2762 }]);
    expect((await bankFor(db, DAY))!.fundedGd).toBe(100_000);
  });

  it("gives a build counted after the split the same share, from outside the bank", async () => {
    await start();
    await tick(at(DAY, "12:00:30"));
    for (let i = 0; i < 40; i++) await build(await person());
    for (let i = 0; i < 3; i++) await tick(at(DAY, `13:${40 + i}:00`));
    expect(sent).toHaveLength(40);
    const c = await build(await person(), at(DAY, "13:29:50"));
    expect(await payDay(db, c.id, deps(at(DAY, "13:50:00")))).toMatchObject({ status: "skipped", reason: "bank_late" });
    expect(await row(c.id)).toMatchObject({ naira: 390, amountWei: (BigInt(2500) * E18).toString() });
    gd = BigInt(2500) * E18;
    await tick(at(DAY, "13:55:00"));
    expect(await row(c.id)).toMatchObject({ status: "confirmed" });
    expect((await bankFor(db, DAY))!.shareGd).toBe(2500);
  });

  it("splits after a restart, a day late, from the builds themselves, and never works a share out twice", async () => {
    await start();
    await tick(at(DAY, "12:00:30"));
    const cs = [];
    for (let i = 0; i < 40; i++) cs.push(await build(await person()));
    // No reward rows were ever written and the server was down until the next morning, with no live price either.
    await tick(at(NEXT, "08:00:00"), { price: async () => null });
    expect(await bankFor(db, DAY)).toMatchObject({ state: "split", builders: 40, shareGd: 2500 });
    // Sending was cut off part way: the next run finishes it with the same amounts.
    const before = sent.length;
    expect(before).toBe(20);
    await build(await person(), at(DAY, "13:00:00"));
    await payShares(db, deps(at(NEXT, "08:01:00")));
    expect(sent.map((s) => s.gd)).toEqual(Array(40).fill(2500));
    expect((await bankFor(db, DAY))!.builders).toBe(40);
  });

  it("keeps a Grow day's share aside until the friends join, then sends exactly that share (D259)", async () => {
    await start();
    await tick(at(DAY, "12:00:30"));
    const g = await person();
    const c = await build(g);
    await db.insert(dailyDraws).values({ root: g.root, gdDay: DAY, position: 6, questType: "grow", questId: "x", productId: "x" });
    for (let i = 0; i < 39; i++) await build(await person());
    expect(await payDay(db, c.id, deps(at(DAY, "12:40:00")))).toMatchObject({ reason: "waiting_friends" });
    for (let i = 0; i < 3; i++) await tick(at(DAY, `13:${40 + i}:00`));
    expect(sent).toHaveLength(39);
    expect(await row(c.id)).toMatchObject({ error: "waiting_friends", naira: 390 });
    expect((await setAside(db, "held", at(DAY, "14:00:00"))).gdWei).toBe(BigInt(2500) * E18);
    for (let i = 0; i < 3; i++) {
      const f = await person();
      await db.insert(appFriends).values({ builderUserId: g.id, friendUserId: f.id, friendRoot: f.root, txHash: hash() });
    }
    expect((await releaseGrowDays(db, g.id, deps(at("2027-01-14", "09:00:00"))))[0]).toMatchObject({ status: "confirmed", amountGd: 2500 });
  });

  it("pays old ₦100s in one payment each, then old friend rewards, up to the day's limit and never from the bank", async () => {
    await start();
    const [a, b] = [await person(), await person()];
    for (const d of ["2027-01-02", "2027-01-03", "2027-01-04"]) await owe(a, 100, "outside_window", d);
    await owe(b, 100, "held_stipend", "2027-01-03");
    const invite = async (amountG?: number) => {
      const friend = await person();
      const [r] = await db.insert(referrals).values({ referrerUserId: a.id, refereeUserId: friend.id } as typeof referrals.$inferInsert).returning();
      await db.insert(ambassadorEarnings).values({ referralId: r.id, userId: a.id, root: friend.root, ...(amountG === undefined ? {} : { amountG }) });
    };
    for (let i = 0; i < 3; i++) await invite();
    // A friend who joined after friend pay stopped: recorded, never owed.
    await invite(0);
    const settings = (await bankSettings(db))!;
    const now = at(DAY, "15:00:00");
    // Exactly the next bank in the wallet: nothing moves.
    expect(await payBack(db, settings, deps(now), now)).toMatchObject({ paid: 0, stopped: "wallet_low" });
    gd = BigInt(150_000) * E18;
    expect(await payBack(db, { ...settings, paybackGd: 5_000 }, deps(now), now)).toMatchObject({ paid: 3, stopped: "payback_day_limit" });
    expect(sent).toEqual([{ to: a.wallet, gd: 1925 }, { to: b.wallet, gd: 642 }, { to: a.wallet, gd: 1925 }]);
    await payBack(db, settings, deps(now), now);
    expect(sent).toHaveLength(5);
    expect(await payBack(db, settings, deps(now), now)).toEqual({ paid: 0, stopped: null });
    expect(gd).toBeGreaterThan(BigInt(100_000) * E18);
  });

  it("the owner's button pays referrals before the next bank, with 23 Dec 2026's wallet, but never out of an open one (D263)", async () => {
    await start();
    await db.insert(dailyBanks).values({ gdDay: DAY, targetGd: 100_000, fundedGd: 100_000, state: "split", builders: 107, shareGd: 934, shareNaira: 141 });
    const a = await person();
    for (let i = 0; i < 3; i++) {
      const friend = await person();
      const [r] = await db.insert(referrals).values({ referrerUserId: a.id, refereeUserId: friend.id } as typeof referrals.$inferInsert).returning();
      await db.insert(ambassadorEarnings).values({ referralId: r.id, userId: a.id, root: friend.root });
    }
    gd = BigInt(285_691) * E18;
    celo = BigInt(3_396) * BigInt(10) ** BigInt(15);
    const real = { chain: { ...chain, fees: async () => ({ maxFeePerGas: BigInt(2425e8), maxPriorityFeePerGas: BigInt(25e8) }) } };
    const now = at(DAY, "21:00:00");
    // By itself the wallet keeps the next bank's fees, so the automatic pay-back waits.
    expect(await payBack(db, (await bankSettings(db))!, deps(now, real), now)).toMatchObject({ paid: 0, stopped: "wallet_low" });
    // While a bank is open its money is not for referrals.
    await db.update(dailyBanks).set({ state: "open", fundedGd: 285_000 });
    expect(await sweepReferralPay(db, deps(now, real), { limit: 200, alreadyOwed: true })).toMatchObject({ paid: 0, reason: "wallet_low" });
    await db.update(dailyBanks).set({ state: "split" });
    expect(await sweepReferralPay(db, deps(now, real), { limit: 200, alreadyOwed: true })).toMatchObject({ paid: 3, waiting: 0 });
    expect(sent.every((s) => s.to === a.wallet && s.gd === 1925)).toBe(true);
    expect(await sweepReferralPay(db, deps(now, real), { limit: 200, alreadyOwed: true })).toMatchObject({ paid: 0 });
    expect(sent).toHaveLength(3);
  });

  it("tells the owner what to add from 9 a.m., at most every 2 hours, and not when it is covered", async () => {
    await start();
    gd = BigInt(40_000) * E18;
    celo = BigInt(1) * E18;
    await tick(at("2027-01-09", "20:00:00"));
    await tick(at(DAY, "07:30:00"));
    expect(alert).not.toHaveBeenCalled();
    await tick(at(DAY, "08:01:00"));
    await tick(at(DAY, "09:00:00"));
    expect(alert).toHaveBeenCalledTimes(1);
    expect((alert.mock.calls as unknown as string[][])[0][0]).toMatch(/Add 60,000 G\$\nAdd \d+(\.\d)? CELO for payout fees\nto 0x[0-9a-fA-F]{40}\n/);
    await tick(at(DAY, "10:02:00"));
    expect(alert).toHaveBeenCalledTimes(2);
    gd = BigInt(200_000) * E18;
    celo = BigInt(50) * E18;
    await tick(at(DAY, "11:59:00"));
    expect(alert).toHaveBeenCalledTimes(2);
    const f = (await bankFunding(db, deps(at(DAY, "11:59:00")), at(DAY, "11:59:00")))!;
    expect(f).toMatchObject({ addGd: 0, addCelo: 0 });
    expect(fundingMessage({ ...f, addGd: 5 }, { address: "0xabc", opensAt: at(DAY, "12:00:00"), now: at(DAY, "11:59:00") })).toContain("100,000 G$ for today's bank");
  });

  it("asks for one exact G$ amount: set aside, bank, friend rewards still owed, less what the wallet holds (D285)", async () => {
    await start();
    const waiting = await person();
    const c = await build(waiting, at("2027-01-09", "12:30:00"), "2027-01-09");
    await db.insert(dailyRewards).values({ idempotencyKey: `daily-reward:${waiting.root}:2027-01-09`, completionId: c.id, userId: waiting.id, root: waiting.root, gdDay: "2027-01-09", wallet: waiting.wallet, naira: 156, amountWei: (BigInt(1_000) * E18).toString(), ngnPerGd: String(PRICE), status: "skipped", error: "waiting_friends" });
    const [inviter, friend] = [await person(), await person()];
    const [r] = await db.insert(referrals).values({ referrerUserId: inviter.id, refereeUserId: friend.id, refereeRoot: friend.root }).returning();
    await db.insert(ambassadorEarnings).values({ referralId: r.id, userId: inviter.id, root: friend.root });
    gd = BigInt(40_000) * E18;
    const now = at(DAY, "08:01:00");
    const f = (await bankFunding(db, deps(now), now))!;
    expect(f.sharesGd).toBe(1_000);
    expect(f.paybackGd).toBeGreaterThan(0);
    expect(f.addGd).toBe(1_000 + 100_000 + f.paybackGd - 40_000);
    await tick(now);
    const text = (alert.mock.calls as unknown as string[][])[0][0];
    expect(text).toContain(`Add ${f.addGd.toLocaleString("en-US")} G$`);
    expect(text).toContain("before 1:00 p.m. today (Sun 10 Jan, Nigeria time)");
    expect(text).toContain("At 9:01 a.m. it had 40,000 G$");
    expect(text).toContain("1,000 G$ set aside for 1 reward earned but not sent yet");
    expect(text).toContain(`${f.paybackGd.toLocaleString("en-US")} G$ for older rewards still owed`);
    expect(text).toContain(signer.address);
    expect(text).not.toContain("Level 5");
    // Half of it arrives: two hours later, only the rest is asked for.
    gd += BigInt(30_000) * E18;
    await tick(at(DAY, "10:02:00"));
    expect((alert.mock.calls as unknown as string[][])[1][0]).toContain(`Add ${(f.addGd - 30_000).toLocaleString("en-US")} G$`);
  });

  it("tries again the next minute when Telegram didn't take the message", async () => {
    await start();
    gd = BigInt(0);
    alert.mockResolvedValueOnce(false);
    await tick(at(DAY, "08:01:00"));
    await tick(at(DAY, "08:02:00"));
    await tick(at(DAY, "08:03:00"));
    expect(alert).toHaveBeenCalledTimes(2);
  });

  it("doesn't ask again for old rewards already sent today", async () => {
    await start();
    for (let i = 0; i < 6; i++) await owe(await person(), 100, "outside_window", `2027-01-0${i + 1}`);
    await db.update(dailyBankSettings).set({ paybackGd: 1_300 });
    const now = at(DAY, "15:00:00");
    gd = BigInt(101_300) * E18;
    expect(await bankFunding(db, deps(now), now)).toMatchObject({ paybackGd: 1_300, addGd: 0 });
    expect((await payBack(db, (await bankSettings(db))!, deps(now), now)).paid).toBe(2);
    // 1,284 of the 1,300 went out and people are still owed: only the 16 left of today's amount counts.
    gd = BigInt(100_016) * E18;
    expect(await bankFunding(db, deps(now), now)).toMatchObject({ paybackGd: 16, addGd: 0, debtNaira: 400 });
  });

  it("shows the bank before it opens, live, and after it is shared, and only money that is really there", async () => {
    await start();
    const p = await person();
    const view = (now: Date) => bankView(db, p.root, dailySettings(ENV), now);
    gd = BigInt(60_000) * E18;
    await tick(at("2027-01-09", "15:00:00"));
    // Yesterday was the older way, so the next bank shows at once.
    expect(await view(at("2027-01-09", "15:01:00"))).toMatchObject({ gdDay: DAY, phase: "before", amountGd: 60_000 });
    gd = BigInt(100_000) * E18;
    await tick(at(DAY, "12:00:30"));
    for (let i = 0; i < 39; i++) await build(await person());
    // "Each right now" counts the person looking, so joining never makes it lower than shown.
    expect(await view(at(DAY, "12:35:00"))).toMatchObject({ phase: "open", builders: 39, shareGd: 2500, shareNaira: 390, mine: "none" });
    await build(p);
    expect(await view(at(DAY, "12:36:00"))).toMatchObject({ builders: 40, shareGd: 2500, mine: "in" });
    expect(await view(at(DAY, "13:32:00"))).toMatchObject({ phase: "sharing", mine: "in" });
    for (let i = 0; i < 3; i++) await tick(at(DAY, `13:${40 + i}:00`));
    expect(await view(at(DAY, "14:00:00"))).toMatchObject({ phase: "shared", shareNaira: 390, mine: "paid" });
    // After midnight in Lagos: tomorrow's.
    expect(await view(at(DAY, "23:01:00"))).toMatchObject({ gdDay: NEXT, phase: "before", lastShareNaira: 390, mine: "none" });
  });

  it("holds the bank whole when every kind of payout runs at once", async () => {
    await start();
    gd = BigInt(104_000) * E18;
    const others = await Promise.all(Array.from({ length: 6 }, person));
    for (const o of others) await owe(o, 100, "outside_window", "2027-01-05");
    await tick(at(DAY, "12:00:30"));
    const cs = [];
    for (let i = 0; i < 30; i++) cs.push(await build(await person()));
    await db.update(dailyBanks).set({ fundedGd: 90_000 }).where(eq(dailyBanks.gdDay, DAY));
    const now = at(DAY, "13:40:00");
    const id = async (p: P) => ({ root: getAddress(p.root), expiresAt: null });
    await Promise.all([
      tick(now),
      tick(now),
      ...others.map((o) => payBonus(db, o, o.root, "share_x", { ...deps(now), readIdentity: () => id(o) })),
      ...cs.slice(0, 10).map((c) => payDay(db, c.id, deps(now))),
    ]);
    for (let i = 0; i < 3; i++) await tick(at(DAY, `13:${42 + i}:00`));
    const shares = await db.select().from(dailyRewards).where(and(eq(dailyRewards.kind, "day"), eq(dailyRewards.gdDay, DAY), eq(dailyRewards.status, "confirmed")));
    expect(shares).toHaveLength(30);
    expect(shares.reduce((sum, r) => sum + Number(BigInt(r.amountWei) / E18), 0)).toBeLessThanOrEqual(90_000);
    // Nobody was paid twice.
    expect(new Set(sent.filter((x) => x.gd === 3000).map((x) => x.to)).size).toBe(30);
  }, 60_000);

  it("shares by streak level, with 23 Dec 2026's real builders (D264)", async () => {
    await start(150_000);
    gd = BigInt(150_000) * E18;
    await tick(at(DAY, "12:00:30"));
    // Streak: how many built on time that day with it.
    const real: Record<number, number> = { 1: 8, 2: 4, 3: 8, 4: 14, 5: 5, 6: 4, 7: 9, 8: 10, 9: 4, 10: 2, 11: 2, 13: 3, 14: 1, 15: 2, 16: 1, 17: 20, 18: 9, 19: 1 };
    const by = new Map<string, number>();
    for (const [streak, count] of Object.entries(real)) for (let i = 0; i < count; i++) by.set((await build(await person(), at(DAY, "12:30:00"), DAY, Number(streak))).id, Number(streak));
    for (let i = 0; i < 7; i++) await tick(at(DAY, `13:${40 + i}:00`));
    // 43 x 2 + 30 x 3 + 34 x 4 half parts.
    expect(await bankFor(db, DAY)).toMatchObject({ state: "split", levels: true, builders: 107, halfParts: 312, shareGd: 961, rolloverGd: 0 });
    const rows = await db.select().from(dailyRewards).where(eq(dailyRewards.gdDay, DAY));
    expect(rows).toHaveLength(107);
    for (const r of rows) {
      const streak = by.get(r.completionId!)!;
      expect(r.status).toBe("confirmed");
      expect(Number(BigInt(r.amountWei) / E18)).toBe(streak < 7 ? 961 : streak < 14 ? 1442 : 1923);
    }
    const total = sent.reduce((sum, x) => sum + x.gd, 0);
    expect(total).toBeLessThanOrEqual(150_000);
    expect(total).toBeGreaterThan(149_800);
    expect(await lastLevelCounts(db, dailySettings(ENV))).toEqual([43, 30, 34, 0, 0, 0, 0, 0]);
  }, 60_000);

  it("never changes the rules of a bank that was already open, and gives a late build its own level's share (D264)", async () => {
    await start();
    await tick(at(DAY, "12:00:30"));
    await db.update(dailyBanks).set({ levels: false });
    const [a, b] = [await build(await person()), await build(await person(), at(DAY, "12:30:00"), DAY, 21)];
    for (let i = 0; i < 38; i++) await build(await person(), at(DAY, "12:30:00"), DAY, 14);
    for (let i = 0; i < 3; i++) await tick(at(DAY, `13:${40 + i}:00`));
    expect([(await row(a.id)).amountWei, (await row(b.id)).amountWei]).toEqual([(BigInt(2500) * E18).toString(), (BigInt(2500) * E18).toString()]);
    gd = BigInt(100_000) * E18;
    await tick(at(NEXT, "12:00:30"));
    for (let i = 0; i < 50; i++) await build(await person(), at(NEXT, "12:30:00"), NEXT, i < 25 ? 1 : 21);
    for (let i = 0; i < 4; i++) await tick(at(NEXT, `13:${40 + i}:00`));
    // 25 x 2 + 25 x 5 half parts = 175.
    expect(await bankFor(db, NEXT)).toMatchObject({ halfParts: 175, shareGd: 1142 });
    const late = await build(await person(), at(NEXT, "13:29:50"), NEXT, 21);
    await payDay(db, late.id, deps(at(NEXT, "13:50:00")));
    expect(await row(late.id)).toMatchObject({ error: "bank_late", amountWei: (BigInt(2857) * E18).toString() });
  }, 60_000);

  it("limits every level to \u20a6500 and rolls the rest over (D264)", async () => {
    await start();
    await tick(at(DAY, "12:00:30"));
    for (let i = 0; i < 10; i++) await build(await person(), at(DAY, "12:30:00"), DAY, 21);
    await tick(at(DAY, "13:40:00"));
    expect(new Set(sent.map((x) => x.gd))).toEqual(new Set([3209]));
    expect((await bankFor(db, DAY))!.rolloverGd).toBe(100_000 - 32_090);
  });

  it("shows a person their own level and share, before and after their build (D264)", async () => {
    await start();
    const p = await person();
    await build(p, at("2027-01-08", "12:30:00"), "2027-01-08", 5);
    // After midnight with that day's build still to do: they are told to keep the streak first.
    expect((await dailyStatus(db, p.id, at("2027-01-09", "23:30:00"), ENV)).bank).toMatchObject({ phase: "before", gdDay: DAY, level: { level: 2, streak: 7, keep: 5 } });
    // Someone whose streak already ended would start again at day 1.
    const gone = await person();
    await build(gone, at("2027-01-05", "12:30:00"), "2027-01-05", 20);
    expect((await dailyStatus(db, gone.id, at("2027-01-09", "23:30:00"), ENV)).bank).toMatchObject({ level: { level: 1, streak: 1, keep: null } });
    await build(p, at("2027-01-09", "12:30:00"), "2027-01-09", 6);
    expect((await dailyStatus(db, p.id, at("2027-01-09", "23:40:00"), ENV)).bank).toMatchObject({ phase: "before", level: { level: 2, streak: 7, daysToNext: 7, keep: null } });
    await tick(at(DAY, "12:00:30"));
    for (let i = 0; i < 41; i++) await build(await person(), at(DAY, "12:10:00"));
    // 41 x 2 half parts and this person's 3.
    const open = (await dailyStatus(db, p.id, at(DAY, "12:35:00"), ENV)).bank!;
    expect(open).toMatchObject({ mine: "none", shareGd: 3209, level: { level: 2, streak: 7 } });
    await build(p, at(DAY, "12:36:00"), DAY, 7);
    expect((await dailyStatus(db, p.id, at(DAY, "12:37:00"), ENV)).bank).toMatchObject({ mine: "in", shareGd: open.shareGd, level: { level: 2, streak: 7 } });
    for (let i = 0; i < 4; i++) await tick(at(DAY, `13:${40 + i}:00`));
    expect((await dailyStatus(db, p.id, at(DAY, "14:00:00"), ENV)).bank).toMatchObject({ mine: "paid", shareGd: open.shareGd });
  });

  describe("the pot for Level 5 and up (D267)", () => {
    const startPot = (bankGd: number, potGd: number) => setBank(db, bankGd, "0xOwner", at("2027-01-09", "15:00:00"), potGd);
    const got = async (id: string) => Number(BigInt((await row(id)).amountWei) / E18);
    /** Four people who built yesterday and would be at days 28, 35, 42 and 49 today. */
    async function veterans() {
      const all = [];
      for (const days of [28, 35, 42, 49]) {
        const p = await person();
        await build(p, at("2027-01-09", "12:30:00"), "2027-01-09", days - 1);
        all.push({ p, days });
      }
      return all;
    }
    const FULL = [3209, 3850, 4492, 5134];
    const NEED = FULL.reduce((a, b) => a + b, 0);

    it("pays \u20a6500, 600, 700 and 800 from the pot, and leaves the bank to everyone else", async () => {
      const vets = await veterans();
      await startPot(100_000, 50_000);
      gd = BigInt(150_000) * E18;
      await tick(at(DAY, "12:00:30"));
      // Only what these four need is taken, not the owner's whole pot.
      expect(await bankFor(db, DAY)).toMatchObject({ potOn: true, potTargetGd: NEED, potFundedGd: NEED, fundedGd: 100_000 });
      const cs = [];
      for (const v of vets) cs.push(await build(v.p, at(DAY, "12:30:00"), DAY, v.days));
      const others = [];
      for (let i = 0; i < 40; i++) others.push(await build(await person()));
      expect((await dailyStatus(db, vets[1].p.id, at(DAY, "12:40:00"), ENV)).bank).toMatchObject({ mine: "in", builders: 4, shareGd: 3850, shareNaira: 600, level: { level: 6, aimNaira: 600, back: 5 }, pot: { amountGd: NEED } });
      for (let i = 0; i < 5; i++) await tick(at(DAY, `13:${40 + i}:00`));
      expect(await Promise.all(cs.map((c) => got(c.id)))).toEqual(FULL);
      expect(await got(others[0].id)).toBe(2500);
      expect(await bankFor(db, DAY)).toMatchObject({ state: "split", builders: 40, potBuilders: 4, potNeedGd: NEED, shareGd: 2500 });
      expect((await row(cs[3].id)).status).toBe("confirmed");
      expect(await lastLevelCounts(db, dailySettings(ENV))).toEqual([40, 0, 0, 0, 1, 1, 1, 1]);
    }, 60_000);

    it("cuts the bank and the pot by the same part when the wallet is short, and never pays more than it holds", async () => {
      const vets = await veterans();
      await startPot(NEED, 50_000);
      gd = BigInt(NEED) * E18;
      await tick(at(DAY, "12:00:30"));
      const bank = (await bankFor(db, DAY))!;
      expect(Math.abs(bank.fundedGd - bank.potFundedGd)).toBeLessThanOrEqual(1);
      expect(bank.fundedGd + bank.potFundedGd).toBeLessThanOrEqual(NEED);
      const cs = [];
      for (const v of vets) cs.push(await build(v.p, at(DAY, "12:30:00"), DAY, v.days));
      for (let i = 0; i < 20; i++) await build(await person());
      for (let i = 0; i < 4; i++) await tick(at(DAY, `13:${40 + i}:00`));
      const paid = await Promise.all(cs.map((c) => got(c.id)));
      paid.forEach((g, i) => expect(Math.abs(g - FULL[i] / 2)).toBeLessThanOrEqual(1));
      expect(sent.reduce((sum, x) => sum + x.gd, 0)).toBeLessThanOrEqual(NEED);
    }, 60_000);

    it("never gives a higher level less than a lower one, however short the pot is", async () => {
      const vets = await veterans();
      // The pot is 1,000 G$ for people who need more than 16,000; the bank would give Level 4 far more than Level 5.
      await startPot(30_000, 1_000);
      gd = BigInt(31_000) * E18;
      await tick(at(DAY, "12:00:30"));
      const cs = [];
      for (const days of [1, 7, 14, 21]) cs.push(await build(await person(), at(DAY, "12:30:00"), DAY, days));
      for (let i = 0; i < 20; i++) await build(await person());
      for (const v of vets) cs.push(await build(v.p, at(DAY, "12:30:00"), DAY, v.days));
      const live = (await dailyStatus(db, vets[0].p.id, at(DAY, "12:40:00"), ENV)).bank!;
      for (let i = 0; i < 5; i++) await tick(at(DAY, `13:${40 + i}:00`));
      const [l1, l2, l3, l4, l5, l6, l7, l8] = await Promise.all(cs.map((c) => got(c.id)));
      expect(l1 < l2 && l2 < l3 && l3 < l4 && l4 <= l5 && l5 < l6 && l6 < l7 && l7 < l8).toBe(true);
      expect(live.shareGd).toBe(l5);
      expect(sent).toHaveLength(28);
      const total = sent.reduce((sum, x) => sum + x.gd, 0);
      expect(total).toBeLessThanOrEqual(31_000);
      expect(total).toBeGreaterThan(30_900);
    }, 60_000);

    it("says a miss goes back to Level 1 until the 28th day is built, and to Level 5 from then on", async () => {
      const p = await person();
      await build(p, at("2027-01-09", "12:30:00"), "2027-01-09", 27);
      await startPot(100_000, 50_000);
      await tick(at(DAY, "12:00:30"));
      expect((await dailyStatus(db, p.id, at(DAY, "12:20:00"), ENV)).bank).toMatchObject({ level: { level: 5, back: 1 } });
      await build(p, at(DAY, "12:30:00"), DAY, 28);
      expect(await dailyStatus(db, p.id, at(DAY, "12:40:00"), ENV)).toMatchObject({ newLevel: 5, reached28Today: true, bank: { level: { level: 5, back: 5 } } });
      // Still marked after midnight, when the card already shows the next bank.
      expect(await dailyStatus(db, p.id, at(DAY, "23:30:00"), ENV)).toMatchObject({ newLevel: 5 });
    });

    it("grows both with a top-up and never shrinks either", async () => {
      await veterans();
      await startPot(NEED, 50_000);
      gd = BigInt(NEED) * E18;
      await tick(at(DAY, "12:00:30"));
      const first = (await bankFor(db, DAY))!;
      gd = BigInt(NEED * 2) * E18;
      await tick(at(DAY, "12:10:00"));
      expect(await bankFor(db, DAY)).toMatchObject({ fundedGd: NEED, potFundedGd: NEED });
      expect(first.fundedGd).toBeLessThan(NEED);
      // Nothing else may spend today's bank and pot, nor tomorrow's.
      expect(await setAside(db, "other", at(DAY, "12:11:00"))).toMatchObject({ gdWei: BigInt(NEED * 4) * E18 });
    });

    describe("telling the owner about Level 5 and up (D285)", () => {
      const texts = () => (alert.mock.calls as unknown as string[][]).map((c) => c[0]);
      const AIM = Math.floor(500 / PRICE);
      const covered = () => void (gd = BigInt(500_000) * E18);

      it("not set, wallet full, first builder reaches day 28 tomorrow: one message a morning, and no amount to add", async () => {
        await start();
        covered();
        // Day 26 on 9 Jan is day 27 on 10 Jan and day 28 on 11 Jan.
        await build(await person(), at("2027-01-09", "12:30:00"), "2027-01-09", 26);
        await tick(at(DAY, "08:01:00"));
        await tick(at(DAY, "10:02:00"));
        await tick(at(DAY, "11:59:00"));
        expect(texts()).toHaveLength(1);
        expect(texts()[0]).toContain(`GoodBuild: Level 5 and up is not set. 1 builder could be at Level 5 or higher on Mon 11 Jan and would need up to ${AIM.toLocaleString("en-US")} G$.`);
        expect(texts()[0]).toContain("Set it before 1:00 p.m. on Mon 11 Jan.");
        expect(texts()[0]).toContain("/hackathon/admin/reward-bank");
        expect(texts()[0]).not.toMatch(/Add |top up/);
      });

      it("warns about day 25 reaching Level 5 tomorrow before yesterday's build day closes", async () => {
        await start();
        covered();
        await build(await person(), at("2027-01-08", "12:30:00"), "2027-01-08", 25);
        await tick(at(DAY, "08:01:00"));
        expect(texts()).toHaveLength(1);
        expect(texts()[0]).toContain(`1 builder could be at Level 5 or higher on Mon 11 Jan and would need up to ${AIM.toLocaleString("en-US")} G$`);
        // The advance warning must not inflate actual bank funding today.
        expect((await bankFunding(db, deps(at(DAY, "08:01:00")), at(DAY, "08:01:00")))!.potGd).toBe(0);
      });

      it("includes a grace-protected streak in the warning without charging for a skipped day", async () => {
        await start();
        covered();
        await build(await person(), at("2027-01-07", "12:30:00"), "2027-01-07", 27);
        const now = at(DAY, "08:01:00");
        await tick(now, { env: { ...ENV, DAILY_GRACE_DAYS: "2027-01-08" } });
        expect(texts()).toHaveLength(1);
        expect(texts()[0]).toContain(`1 builder could be at Level 5 or higher today (Sun 10 Jan) and would need up to ${AIM.toLocaleString("en-US")} G$`);
        expect((await bankFunding(db, deps(now), now))!.potGd).toBe(0);
      });

      it("does not count a skipped grace day toward the next reward tier", async () => {
        await start();
        covered();
        await build(await person(), at("2027-01-07", "12:30:00"), "2027-01-07", 32);
        await tick(at(DAY, "08:01:00"), { env: { ...ENV, DAILY_GRACE_DAYS: "2027-01-08" } });
        expect(texts()[0]).toContain(`would need up to ${AIM.toLocaleString("en-US")} G$`);
        expect(texts()[0]).not.toContain(Math.floor(600 / PRICE).toLocaleString("en-US") + " G$");
      });

      it("does not predict a streak across a missed unprotected day", async () => {
        await start();
        covered();
        await build(await person(), at("2027-01-07", "12:30:00"), "2027-01-07", 27);
        await tick(at(DAY, "08:01:00"), { env: { ...ENV, DAILY_GRACE_DAYS: "" } });
        expect(texts()).toHaveLength(0);
      });

      it("a late settings-only notice cannot silence a real shortfall before the bank opens", async () => {
        await start();
        covered();
        await build(await person(), at("2027-01-09", "12:30:00"), "2027-01-09", 27);
        await tick(at(DAY, "10:30:00"));
        expect(texts()).toHaveLength(1);
        expect(texts()[0]).not.toContain("Add ");
        gd = BigInt(40_000) * E18;
        await tick(at(DAY, "10:35:00"));
        expect(texts()).toHaveLength(2);
        expect(texts()[1]).toContain("Add 60,000 G$");
        await tick(at(DAY, "11:59:00"));
        expect(texts()).toHaveLength(2);
      });

      it("not set and G$ missing: one message, and the amount to add leaves Level 5 out", async () => {
        await start();
        gd = BigInt(40_000) * E18;
        await build(await person(), at("2027-01-09", "12:30:00"), "2027-01-09", 27);
        await tick(at(DAY, "08:01:00"));
        expect(texts()).toHaveLength(1);
        expect(texts()[0]).toContain("Add 60,000 G$\n");
        expect(texts()[0]).toContain("Level 5 and up is not set. 1 builder could be at Level 5 or higher today (Sun 10 Jan)");
        expect(texts()[0]).toContain("not in the amount above");
      });

      it("set too low: says so, and only the amount that is set is in the total", async () => {
        await startPot(100_000, 1_000);
        gd = BigInt(40_000) * E18;
        await build(await person(), at("2027-01-09", "12:30:00"), "2027-01-09", 27);
        await tick(at(DAY, "08:01:00"));
        expect(texts()[0]).toContain("Add 61,000 G$\n");
        expect(texts()[0]).toContain("- 1,000 G$ for Level 5 and up");
        expect(texts()[0]).toContain("it is set to 1,000 G$, so each would get less");
        expect(texts()[0]).toContain(`needs up to ${(AIM - 1_000).toLocaleString("en-US")} G$ more`);
      });

      it("set high enough: asks only for what the one builder needs, never the whole setting", async () => {
        await startPot(100_000, 150_000);
        gd = BigInt(40_000) * E18;
        await build(await person(), at("2027-01-09", "12:30:00"), "2027-01-09", 27);
        await tick(at(DAY, "08:01:00"));
        expect(texts()[0]).toContain(`Add ${(60_000 + AIM).toLocaleString("en-US")} G$\n`);
        expect(texts()[0]).toContain(`- ${AIM.toLocaleString("en-US")} G$ for Level 5 and up`);
        expect(texts()[0]).not.toContain("150,000");
        expect(texts()[0]).not.toContain("not set");
      });

      it("wallet full and nobody near day 28: nothing is sent", async () => {
        await start();
        covered();
        await build(await person(), at("2027-01-09", "12:30:00"), "2027-01-09", 25);
        for (const t of ["08:01:00", "10:02:00", "11:59:00"]) await tick(at(DAY, t));
        expect(alert).not.toHaveBeenCalled();
      });
    });

    it("without a pot, day 28 and up stays Level 4 and shares the bank", async () => {
      const [v] = await veterans();
      await start();
      await tick(at(DAY, "12:00:30"));
      const c = await build(v.p, at(DAY, "12:30:00"), DAY, 28);
      for (let i = 0; i < 40; i++) await build(await person());
      expect((await dailyStatus(db, v.p.id, at(DAY, "12:40:00"), ENV)).bank).toMatchObject({ level: { level: 4, aimNaira: null }, pot: null });
      for (let i = 0; i < 4; i++) await tick(at(DAY, `13:${40 + i}:00`));
      // 40 x 2 + 5 half parts: 100,000 x 5 / 85, held to \u20a6500.
      expect(await got(c.id)).toBe(3209);
    }, 60_000);

    it("changing the pot never changes a bank that is open", async () => {
      await veterans();
      await start();
      await tick(at(DAY, "12:00:30"));
      await setBank(db, 100_000, "0xOwner", at(DAY, "12:20:00"), 50_000);
      await tick(at(DAY, "12:21:00"));
      expect(await bankFor(db, DAY)).toMatchObject({ potOn: false, potFundedGd: 0 });
    });
  });

  it("keeps the settings to one row", async () => {
    await start();
    await start(70_000);
    expect(await db.select().from(dailyBankSettings)).toHaveLength(1);
  });
});
