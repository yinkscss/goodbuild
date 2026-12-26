import { describe, expect, it } from "vitest";

import { endedText, feeLabel, minimumGFor, openAtNaira, plainCashOutError, stepForGoodCash } from "./streak-goodcash";

describe("streak cash out helpers (D210)", () => {
  it("shows three steps and the ends", () => {
    expect(["awaiting_signature", "sent", "processing", "paid", "refunded", "failed", "expired"].map(stepForGoodCash)).toEqual(["sending", "converting", "converting", "paid", "refunded", "failed", "expired"]);
  });

  it("names each fee in our words, keeps the percent, and never says the provider", () => {
    expect(feeLabel({ type: "gooddollar_contribution", label: "x", percent: 10 })).toBe("GoodDollar exit contribution (10%)");
    expect(feeLabel({ type: "goodcash_fee", label: "GoodCash fee", percent: 1 })).toBe("Service fee (1%)");
    expect(feeLabel({ type: "payout_fee", label: "x" })).toBe("Bank transfer fee");
    expect(feeLabel({ type: "something_new", label: "GoodCash extra", percent: 0.5 })).toBe("Service extra (0.5%)");
  });

  it("the minimum is the higher of GoodCash's and the streak's naira floor at today's price", () => {
    // 26 Dec 2026's live numbers (D268): GoodCash's own minimum decides, not our floor.
    expect(minimumGFor(5_190, 780, 0.154381)).toBe(5_190);
    expect(minimumGFor(5_050, 1_000, 0.15)).toBe(6_667);
    expect(minimumGFor(5_050, 1_000, 0.5)).toBe(5_050);
    expect(minimumGFor(5_050, 1_000, null)).toBe(5_050);
    expect(openAtNaira(5_050, 0.15)).toBe(758);
    expect(openAtNaira(5_050, null)).toBeNull();
  });

  it("has plain words for every code and never names a provider", () => {
    for (const code of ["not_verified", "verification_unavailable", "amount_too_small", "amount_too_large", "insufficient_balance", "fee_mismatch", "price_unavailable", "cashout_paused", "bank_account_not_found", "needs_network_fee", "rate_limited", "idempotency_in_progress", "idempotency_conflict", "transaction_mismatch", undefined]) {
      expect(plainCashOutError(code)).not.toMatch(/goodcash|paycrest|jara/i);
    }
    for (const step of ["refunded", "expired", "failed"] as const) expect(JSON.stringify(endedText(step))).not.toMatch(/goodcash|paycrest/i);
  });
});
