// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import { parseUnits } from "viem";

vi.mock("server-only", () => ({}));
import { GoodCashError } from "@/server/goodcash/client";
import { canCashOut, nudge, resetNudgeCache, type NudgeDeps } from "./nudge";

const DURING = Date.parse("2026-12-12T10:00:00Z");
const AFTER = Date.parse("2026-12-15T23:00:00Z");

function deps(balanceG: number, over: Partial<NudgeDeps> = {}) {
  const api = {
    limits: vi.fn(async () => ({ minimumG: 5_000, maximumG: 200_000 })),
    quote: vi.fn(async () => ({ enough: true }) as never),
  };
  const reader = { gdBalance: vi.fn(async () => parseUnits(String(balanceG), 18)) };
  return { api, reader, d: { api, reader, env: { CASHOUT_PROVIDER: "goodcash" }, now: () => DURING, price: async () => 0.15, mode: () => "live" as const, ...over } as NudgeDeps };
}

beforeEach(() => resetNudgeCache());

it("says yes when GoodCash quotes the wallet's balance (D227)", async () => {
  const { api, d } = deps(52_000);
  expect(await canCashOut({ wallet: "0x1" }, d)).toBe(true);
  expect(api.quote).toHaveBeenCalledWith("52000");
});

it("quotes at most GoodCash's maximum, not a balance above it", async () => {
  const { api, d } = deps(900_000);
  expect(await canCashOut({ wallet: "0x1" }, d)).toBe(true);
  expect(api.quote).toHaveBeenCalledWith("200000");
});

it("says no when GoodCash answers amount_too_small", async () => {
  const { api, d } = deps(52_000);
  api.quote.mockRejectedValueOnce(new GoodCashError("bad_request", "too small", 400, "amount_too_small"));
  expect(await canCashOut({ wallet: "0x1" }, d)).toBe(false);
});

it("says no on any other doubt: GoodCash busy, or the balance can't be read", async () => {
  const busy = deps(52_000);
  busy.api.quote.mockRejectedValueOnce(new GoodCashError("unavailable", "busy", 503));
  expect(await canCashOut({ wallet: "0x1" }, busy.d)).toBe(false);
  const unread = deps(52_000);
  unread.reader.gdBalance.mockRejectedValueOnce(new Error("rpc down"));
  expect(await canCashOut({ wallet: "0x1" }, unread.d)).toBe(false);
});

it("doesn't call GoodCash for an empty wallet, below the minimum, after the week, or when cash out is off", async () => {
  for (const [balance, over] of [
    [0, {}],
    [100, {}],
    [52_000, { now: () => AFTER }],
    [52_000, { mode: () => null }],
    [52_000, { env: { CASHOUT_PROVIDER: "paycrest" } }],
  ] as const) {
    resetNudgeCache();
    const { api, d } = deps(balance, over as Partial<NudgeDeps>);
    expect(await canCashOut({ wallet: "0x1" }, d)).toBe(false);
    expect(api.quote).not.toHaveBeenCalled();
  }
});

it("reads GoodCash's limits once for many people, but every balance fresh", async () => {
  const { api, reader, d } = deps(52_000);
  await canCashOut({ wallet: "0x1" }, d);
  await canCashOut({ wallet: "0x2" }, d);
  expect(api.limits).toHaveBeenCalledTimes(1);
  expect(reader.gdBalance).toHaveBeenCalledTimes(2);
});

it("says no when GoodCash quotes but the amount isn't enough after fees", async () => {
  const { api, d } = deps(52_000);
  api.quote.mockResolvedValueOnce({ enough: false } as never);
  expect(await canCashOut({ wallet: "0x1" }, d)).toBe(false);
});

it("offers the ₦300 only to a live GoodDollar verification, never to an expired one", async () => {
  const live = deps(52_000, { readIdentity: async () => ({ root: "0xroot", expiresAt: new Date(DURING + 86_400_000) }) });
  expect(await nudge({ wallet: "0x1" }, live.d)).toEqual({ canCashOut: true, bonus: true });
  resetNudgeCache();
  const lapsed = deps(52_000, { readIdentity: async () => ({ root: "0xroot", expiresAt: new Date(DURING - 1000) }) });
  expect(await nudge({ wallet: "0x1" }, lapsed.d)).toEqual({ canCashOut: true, bonus: false });
  resetNudgeCache();
  const none = deps(52_000, { readIdentity: async () => ({ root: null, expiresAt: null }) });
  expect(await nudge({ wallet: "0x1" }, none.d)).toEqual({ canCashOut: true, bonus: false });
  resetNudgeCache();
  const readIdentity = vi.fn();
  const empty = deps(0, { readIdentity });
  expect(await nudge({ wallet: "0x1" }, empty.d)).toEqual({ canCashOut: false, bonus: false });
  expect(readIdentity).not.toHaveBeenCalled();
});
