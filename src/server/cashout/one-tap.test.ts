// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { parseUnits } from "viem";

vi.mock("server-only", () => ({}));

import { balanceNeededNaira, cashableNaira } from "@/lib/cashout/amounts";
import { nairaPerUsdc, quoteCashOut, stepFor, verifyAccount, type ChainReader } from "./one-tap";
import { CashOutError } from "./paycrest";

const ok = (data: unknown) => (async () => new Response(JSON.stringify({ status: "success", data }), { status: 200 })) as unknown as typeof fetch;

const reader: ChainReader = {
  usdmForUsdc: async (usdc) => usdc * BigInt(1_000_100_000_000),
  gdForUsdm: async (usdm) => usdm * BigInt(8_800),
  gdBalance: async () => parseUnits("100000", 18),
  allowance: async () => BigInt(0),
  nonce: async () => BigInt(0),
};

describe("one-tap cash out (D201)", () => {
  it("rounds what one tap sends down to ₦100, under the balance's value", () => {
    expect(cashableNaira(7_980)).toBe(7_100);
    expect(cashableNaira(1_050)).toBe(900);
    expect(cashableNaira(0)).toBe(0);
    // The least balance that can cash out the minimum, and one naira less that can't.
    for (const min of [780, 1_000]) {
      expect(cashableNaira(balanceNeededNaira(min))).toBeGreaterThanOrEqual(min);
      expect(cashableNaira(balanceNeededNaira(min) - 1)).toBeLessThan(min);
    }
    expect(balanceNeededNaira(780)).toBe(889);
  });

  it("shows three plain steps from Paycrest's statuses", () => {
    expect(stepFor("initiated", false)).toBe("sending");
    expect(stepFor("initiated", true)).toBe("converting");
    expect(stepFor("deposited", true)).toBe("converting");
    expect(stepFor("settled", true)).toBe("paid");
    expect(stepFor("validated", true)).toBe("paid");
    expect(stepFor("refunded", true)).toBe("refunded");
    expect(stepFor("expired", false)).toBe("failed");
    expect(stepFor("expired", true)).toBe("refunded");
  });

  it("reads Paycrest's naira rate and refuses a nonsense one", async () => {
    expect(await nairaPerUsdc(5, { fetch: ok("1436.49") })).toBe(1436.49);
    await expect(nairaPerUsdc(5, { fetch: ok("0.3") })).rejects.toBeInstanceOf(CashOutError);
  });

  it("returns the account holder's name, or says plainly it couldn't find the account", async () => {
    expect(await verifyAccount("GTBINGLA", "0123456789", { fetch: ok("ADA OBI") })).toBe("ADA OBI");
    expect(await verifyAccount("GTBINGLA", "0123456789", { fetch: ok({ accountName: "ADA OBI" }) })).toBe("ADA OBI");
    const notFound = (async () => new Response(JSON.stringify({ status: "error", message: "Account could not be verified" }), { status: 400 })) as unknown as typeof fetch;
    await expect(verifyAccount("GTBINGLA", "0123456789", { fetch: notFound })).rejects.toThrow(/couldn't find that account/);
    await expect(verifyAccount("GTBINGLA", "123", { fetch: notFound })).rejects.toThrow(/10 digits/);
  });

  it("prices ₦X in G$ through both hops, with the buffers", async () => {
    const q = await quoteCashOut(5_000, { fetch: ok("1436.49"), reader, env: {} });
    // ₦5,000 / 1436.49 = 3.4807 USDC -> 3.4810 USDm, +0.5% buffer, x 8,800 G$, +2% buffer
    expect(q.gdEstimate).toBeGreaterThan(31_000);
    expect(q.gdEstimate).toBeLessThan(32_000);
  });

  it("refuses less than the minimum before touching Paycrest", async () => {
    await expect(quoteCashOut(500, { fetch: ok("1436.49"), reader, env: {} })).rejects.toThrow(/starts at/);
  });

  it("says the exchange is busy, in plain words, when a hop can't quote", async () => {
    const busy: ChainReader = { ...reader, usdmForUsdc: async () => Promise.reject(new Error("STF")) };
    await expect(quoteCashOut(5_000, { fetch: ok("1436.49"), reader: busy, env: {} })).rejects.toThrow(/busy/);
  });
});
