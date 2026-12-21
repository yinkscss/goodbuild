import { describe, expect, it } from "vitest";
import { rewardNote } from "./reward-note";

describe("rewardNote (D224)", () => {
  it("says a signed payout is on its way, not paused", () => {
    expect(rewardNote({ status: "signed" })).toMatch(/on its way/);
  });
  it("says held payouts will still be sent", () => {
    expect(rewardNote({ status: "skipped", reason: "wallet_low" })).toMatch(/saved and will be sent/);
    expect(rewardNote({ status: "skipped", reason: "day_cap" })).toMatch(/saved and will be sent/);
  });
  it("explains a day covered by the daily claim", () => {
    expect(rewardNote({ status: "skipped", reason: "covered_by_ubi" })).toMatch(/daily GoodDollar claim/);
  });
  it("says paused only when rewards really are off", () => {
    for (const reason of ["rewards_off", "no_rewards_key", "no_price", undefined]) {
      expect(rewardNote({ status: "skipped", reason })).toBe("G$ rewards are paused right now.");
    }
  });
  it("says a Grow day counts and its G$ waits for verified friends (D259)", () => {
    expect(rewardNote({ status: "skipped", reason: "waiting_friends" })).toMatch(/^Today counts\..*verified friends/);
  });
  it("says a payout under review will be sent after the check", () => {
    expect(rewardNote({ status: "needs_review" })).toMatch(/checked/);
  });
});
