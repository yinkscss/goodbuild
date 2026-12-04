import { describe, expect, it } from "vitest";

import { dailySettings, liveStreak, nairaFor, nextProductDay, nextStreak, topUpGd } from "./rules";

const s = dailySettings({});

describe("daily build rules", () => {
  it("starts at ₦250, adds ₦50 a day and stops at ₦500", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 28].map((d) => nairaFor(d, s))).toEqual([250, 300, 350, 400, 450, 500, 500, 500]);
  });

  it("reads every number from settings", () => {
    const t = dailySettings({ DAILY_START_NAIRA: "100", DAILY_STEP_NAIRA: "25", DAILY_CAP_NAIRA: "200", DAILY_UBI_GD: "0" });
    expect([1, 2, 5, 9].map((d) => nairaFor(d, t))).toEqual([100, 125, 200, 200]);
    expect(dailySettings({ DAILY_START_NAIRA: "nonsense" }).startNaira).toBe(250);
  });

  it("pays the day's naira in G$ less the UBI claim, within the payout max, and nothing without a price", () => {
    // ₦250 at ₦0.153 per G$ is about 1,634 G$; the UBI's 126 G$ is already in the wallet.
    expect(topUpGd(250, 0.153, s)).toBe(1508);
    expect(topUpGd(500, 0.01, s)).toBe(s.payoutMaxGd);
    expect(topUpGd(250, 0, s)).toBe(0);
    expect(topUpGd(10, 0.153, s)).toBe(0);
  });

  it("continues a streak from yesterday and restarts after a gap", () => {
    expect(nextStreak(null, "2026-12-04")).toBe(1);
    expect(nextStreak({ gdDay: "2026-12-03", streak: 4 }, "2026-12-04")).toBe(5);
    expect(nextStreak({ gdDay: "2026-12-01", streak: 4 }, "2026-12-04")).toBe(1);
    expect(liveStreak({ gdDay: "2026-12-03", streak: 4 }, "2026-12-04")).toBe(4);
    expect(liveStreak({ gdDay: "2026-12-01", streak: 4 }, "2026-12-04")).toBe(0);
  });

  it("walks the 28 products in order and ends after day 28", () => {
    expect(nextProductDay(null)).toBe(1);
    expect(nextProductDay(3)).toBe(4);
    expect(nextProductDay(28)).toBeNull();
  });
});
