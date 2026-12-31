// @vitest-environment node
import { randomUUID } from "node:crypto";

import { beforeEach, expect, it, vi } from "vitest";
import { parseEther } from "viem";

import { createTestDb, type Db } from "@/server/db/client";
import { gasGrants } from "@/server/db/gas-grant-schema";
import { users } from "@/server/db/schema";

import { checkGasTopUp, gasAdvice, gasForecast } from "./gas-topup";
import { checkGasWallet } from "./wallet-low";

const ADDR = "0x26b0000000000000000000000000000000cb24cb" as const;
const MORNING = new Date("2027-01-10T08:01:00Z"); // 9:01 a.m. Lagos, Sun 10 Jan
const FREE = BigInt(0);
let db: Db;
let userId: string;
const send = vi.fn(async (_t: string) => true);
beforeEach(async () => {
  db = await createTestDb();
  send.mockClear();
  [{ id: userId }] = await db.insert(users).values({ wallet: "0x00000000000000000000000000000000000000aa" }).returning({ id: users.id });
});

const sent = (when: string, celo: string, more: Partial<typeof gasGrants.$inferInsert> = {}) =>
  db.insert(gasGrants).values({ goodidRoot: `0x${randomUUID()}`, userId, wallet: "0xaa", reason: "deploy", planKey: randomUUID(), status: "confirmed", amountWei: parseEther(celo).toString(), createdAt: new Date(when), ...more });
const check = (balance: string, now = MORNING) => checkGasTopUp(db, { address: ADDR, balance: async () => parseEther(balance), maxFeePerGas: async () => FREE, send }, now, {});

it("targets the busiest noon-to-noon day of the last week, counting only CELO that was really sent", async () => {
  await sent("2027-01-07T12:05:00Z", "20");
  await sent("2027-01-08T11:55:00Z", "11.02"); // the same day as the line above
  await sent("2027-01-08T12:05:00Z", "25");
  await sent("2026-12-20T12:05:00Z", "90"); // too long ago
  await sent("2027-01-08T12:06:00Z", "500", { reason: "fee_coin" }); // USDm
  await sent("2027-01-08T12:07:00Z", "500", { status: "needs_review" }); // never landed
  expect(await gasForecast(db, MORNING, FREE)).toEqual({ targetCelo: 31.1, day: new Date("2027-01-07T12:00:00Z"), fees: 2 });
  // Its own transfer fees count too: 2 x 21,000 gas at 400 gwei.
  expect((await gasForecast(db, MORNING, BigInt(4e11)))!.targetCelo).toBe(31.1);
  // Usage changes, the target follows.
  await sent("2027-01-09T12:30:00Z", "60");
  expect((await gasForecast(db, MORNING, FREE))!.targetCelo).toBe(60);
});

it("uses successful receipts for signed grants and charges CELO gas but not USDm principal", async () => {
  const hash = (digit: string) => `0x${digit.repeat(64)}` as const;
  const mined = hash("1"), pending = hash("2"), reverted = hash("3");
  await sent("2027-01-08T12:05:00Z", "500", { status: "signed", txHash: pending });
  await sent("2027-01-08T12:06:00Z", "900", { status: "signed", txHash: reverted });
  const receipt = vi.fn(async (h: `0x${string}`) => h === mined ? "success" as const : h === reverted ? "reverted" as const : null);
  const fee = BigInt(4e11);
  expect(await gasForecast(db, MORNING, fee, receipt)).toBeNull();
  await sent("2027-01-08T12:07:00Z", "500", { reason: "fee_coin" });
  // 120,000 gas * 400 gwei = 0.048 CELO, rounded up. USDm principal never enters the forecast.
  expect(await gasForecast(db, MORNING, fee, receipt)).toMatchObject({ targetCelo: 0.1, fees: 1 });
  await sent("2027-01-08T12:08:00Z", "10", { status: "signed", txHash: mined });
  expect(await gasForecast(db, MORNING, fee, receipt)).toMatchObject({ targetCelo: 10.1, fees: 2 });
  expect(receipt).toHaveBeenCalledWith(mined);
});

it("tells the owner the balance, target, estimated top-up, address, time and deadline, once a morning", async () => {
  await sent("2027-01-07T12:05:00Z", "40");
  expect(await check("10")).toBe(true);
  expect(send.mock.calls[0][0]).toBe(
    [
      "GoodBuild: top up the gas wallet before 1:00 p.m. today (Sun 10 Jan, Nigeria time).",
      `Add about 30 CELO (estimate)\nto ${ADDR}`,
      "This wallet pays people's network fees when they build. At 9:01 a.m. it had 10.00 CELO.",
      "Target: 40 CELO, what the busiest day of the last week used (1 fee, from 1:00 p.m. on Thu 7 Jan). If the wallet ran out that day, people needed more than this.",
    ].join("\n\n"),
  );
  expect(await check("9", new Date("2027-01-10T11:59:00Z"))).toBe(false);
  // It then runs low in the rush: that alert is not silenced by the morning one.
  expect(await checkGasWallet(db, ADDR, parseEther("1"), send, {}, new Date("2027-01-10T12:20:00Z"))).toBe(true);
});

it("a part top-up is asked for the rest, and a wallet already low shares the low alert's 6 hours", async () => {
  await sent("2027-01-07T12:05:00Z", "40");
  expect(await checkGasWallet(db, ADDR, parseEther("0"), send, {}, new Date("2027-01-10T07:30:00Z"))).toBe(true);
  // It already said everything the morning message would.
  expect(await check("0")).toBe(false);
  expect(await check("15.5", new Date("2027-01-10T09:00:00Z"))).toBe(true);
  expect(send.mock.lastCall![0]).toContain("Add about 24.5 CELO (estimate)");
});

it("stays quiet when there is enough, outside 9 a.m. to 1 p.m., and with nothing to estimate from", async () => {
  expect(await check("0")).toBe(false);
  await sent("2027-01-07T12:05:00Z", "40");
  expect(await check("40")).toBe(false);
  expect(await check("38")).toBe(false); // topped up, and a few people have built since
  expect(await check("0", new Date("2027-01-10T07:59:00Z"))).toBe(false);
  expect(await check("0", new Date("2027-01-10T12:00:00Z"))).toBe(false);
  expect(send).not.toHaveBeenCalled();
  // 37.9 of 40 would run out on a busy day.
  expect(await check("37.9")).toBe(true);
});

it("a balance that can't be read is not an empty wallet", async () => {
  await sent("2027-01-07T12:05:00Z", "40");
  await expect(checkGasTopUp(db, { address: ADDR, balance: async () => Promise.reject(new Error("rpc down")), maxFeePerGas: async () => FREE, send }, MORNING, {})).rejects.toThrow("rpc down");
  expect(send).not.toHaveBeenCalled();
});

it("the low alert says how much to add, or that there is no estimate, and still goes out if the estimate fails", async () => {
  const low = (d: Db, advice: () => Promise<string>, hour: number) => checkGasWallet(d, ADDR, parseEther("1"), send, {}, new Date(Date.UTC(2027, 0, 10, hour)), advice);
  await low(db, () => gasAdvice(db, parseEther("1"), FREE, MORNING), 0);
  expect(send.mock.lastCall![0]).toContain("no estimate of how much to add");
  await sent("2027-01-07T12:05:00Z", "40");
  await low(db, () => gasAdvice(db, parseEther("1"), FREE, MORNING), 6);
  expect(send.mock.lastCall![0]).toBe(`GoodBuild: gas wallet low — 1 CELO left. Top up ${ADDR}. Add about 39 CELO now, and before 1:00 p.m. on Sun 10 Jan at the latest. Target: 40 CELO (estimate, from the busiest day of the last week). Checked at 9:01 a.m. on Sun 10 Jan, Nigeria time.`);
  await low(db, () => gasAdvice({} as Db, parseEther("1"), FREE, MORNING), 12);
  expect(send.mock.lastCall![0]).toBe(`GoodBuild: gas wallet low — 1 CELO left. Top up ${ADDR}.`);
});
