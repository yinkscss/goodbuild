// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { buyerWallet, creditsStatus, gatewayState, recordTopUp } from "./topup";

const BUYER = "0x1111111111111111111111111111111111111111" as const;
const PAYER = "0x2222222222222222222222222222222222222222" as const;
const E18 = BigInt(10) ** BigInt(18);

/** $0.0001 a G$: 100,000 G$ is $10. */
function chain(o: { available?: number; reserved?: number; limit?: number; paid?: number } = {}) {
  const values: Record<string, unknown> = {
    getBuyerBalance: [BigInt((o.available ?? 0) * 1e6), BigInt((o.reserved ?? 0) * 1e6), BigInt(0)],
    getBuyerCreditLimit: BigInt((o.limit ?? 10) * 1e6),
    gdUsdPerToken: BigInt(10) * E18,
    minFirstDepositUsd: E18,
    totalDepositedGd: BigInt(o.paid ?? 0),
  };
  const reader = { readContract: async (a: never) => values[(a as { functionName: string }).functionName] };
  return { base: reader, celo: reader };
}

describe("what a top-up may be (D281)", () => {
  it("starts at a dollar for a first payment, and stays inside AntSeed's limit", async () => {
    expect(await creditsStatus(BUYER, PAYER, {}, chain())).toMatchObject({ availableUsd: 0, usdPerGd: 0.0001, minGd: 10_500, maxGd: 90_000 });
  });
  it("takes smaller payments later, and only what still fits, counting what sellers hold", async () => {
    expect(await creditsStatus(BUYER, PAYER, {}, chain({ available: 5, reserved: 1, paid: 1 }))).toMatchObject({ reservedUsd: 1, minGd: 1_050, maxGd: 36_000 });
  });
  it("offers nothing when the wallet is full: that G$ would be spent and no credits arrive", async () => {
    expect((await creditsStatus(BUYER, PAYER, {}, chain({ available: 10, paid: 1 }))).maxGd).toBe(0);
  });
  it("needs a real address for the buyer wallet", () => {
    expect(buyerWallet({})).toBeNull();
    expect(buyerWallet({ AI_CREDITS_BUYER_ADDRESS: "0x12" })).toBeNull();
    expect(buyerWallet({ AI_CREDITS_BUYER_ADDRESS: ` ${BUYER} ` })).toBe(BUYER);
  });
});

describe("telling GoodDollar about a payment (D281)", () => {
  const answer = (body: unknown, status = 200) => (async () => Response.json(body, { status })) as unknown as typeof fetch;
  it("is added only once every part of it is funded", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await recordTopUp("0x1", answer({ events: [{ fundingStatus: "funded" }] }))).toBe("added");
    expect(await recordTopUp("0x1", answer({ events: [{ fundingStatus: "funded" }, { fundingStatus: "failed" }] }))).toBe("failed");
    expect(await recordTopUp("0x1", answer({ events: [{ fundingStatus: "pending" }] }))).toBe("waiting");
    expect(await recordTopUp("0x1", answer({ events: [] }))).toBe("waiting");
    expect(await recordTopUp("0x1", answer({}, 500))).toBe("waiting");
    expect(await recordTopUp("0x1", (async () => { throw new Error("down"); }) as unknown as typeof fetch)).toBe("waiting");
  });
  it("says whether builds can use the credits", async () => {
    const env = { AI_CREDITS_BASE_URL: "http://g/v1", AI_CREDITS_API_KEY: "k" };
    expect(await gatewayState({}, answer({}))).toBe("off");
    expect(await gatewayState(env, answer({}))).toBe("ready");
    expect(await gatewayState(env, answer({}, 404))).toBe("down");
  });
});
