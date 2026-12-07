// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import { parseEther } from "viem";

import { createTestDb, type Db } from "@/server/db/client";

import { ALERT_EVERY_MS, checkGasWallet, checkRewardsWallet } from "./wallet-low";

const ADDR = "0x26b0000000000000000000000000000000cb24cb" as const;
let db: Db;
beforeEach(async () => {
  db = await createTestDb();
});

it("says what is left and the full address, once per 6 hours", async () => {
  const send = vi.fn(async (_t: string) => true);
  const t0 = new Date("2026-12-05T10:00:00Z");
  expect(await checkGasWallet(db, ADDR, parseEther("1.4"), send, {}, t0)).toBe(true);
  expect(send).toHaveBeenCalledWith(`GoodBuild: gas wallet low — 1.4 CELO left. Top up ${ADDR}.`);
  // Still low an hour later, and just under 6 hours later: quiet. At 6 hours: one more.
  expect(await checkGasWallet(db, ADDR, parseEther("1.3"), send, {}, new Date(t0.getTime() + 3_600_000))).toBe(false);
  expect(await checkGasWallet(db, ADDR, parseEther("1.3"), send, {}, new Date(t0.getTime() + ALERT_EVERY_MS - 1))).toBe(false);
  expect(await checkGasWallet(db, ADDR, parseEther("1.2"), send, {}, new Date(t0.getTime() + ALERT_EVERY_MS))).toBe(true);
  expect(send).toHaveBeenCalledTimes(2);
});

it("stays quiet above the line, and the line is GAS_WALLET_LOW_CELO", async () => {
  const send = vi.fn(async (_t: string) => true);
  expect(await checkGasWallet(db, ADDR, parseEther("2.5"), send)).toBe(false);
  expect(await checkGasWallet(db, ADDR, parseEther("2.5"), send, { GAS_WALLET_LOW_CELO: "3" })).toBe(true);
});

it("the two wallets throttle separately, and a message that wasn't delivered doesn't use up the 6 hours", async () => {
  const send = vi.fn(async (_t: string) => true);
  await checkGasWallet(db, ADDR, parseEther("1"), send);
  expect(await checkRewardsWallet(db, ADDR, { gdWei: parseEther("19999"), celoWei: parseEther("5") }, send)).toBe(true);
  expect(send).toHaveBeenLastCalledWith(`GoodBuild: rewards wallet low — 19,999 G$ left. Top up ${ADDR}.`);
  const failing = vi.fn(async (_t: string) => false);
  const other = await createTestDb();
  expect(await checkGasWallet(other, ADDR, parseEther("1"), failing)).toBe(false);
  expect(await checkGasWallet(other, ADDR, parseEther("1"), send)).toBe(true);
});

it("rewards wallet: low CELO alone alerts, and enough of both does not", async () => {
  const send = vi.fn(async (_t: string) => true);
  expect(await checkRewardsWallet(db, ADDR, { gdWei: parseEther("150000"), celoWei: parseEther("5") }, send)).toBe(false);
  expect(await checkRewardsWallet(db, ADDR, { gdWei: parseEther("150000"), celoWei: parseEther("0.5") }, send)).toBe(true);
  expect(send).toHaveBeenCalledWith(`GoodBuild: rewards wallet low — 0.5 CELO left. Top up ${ADDR}.`);
});
