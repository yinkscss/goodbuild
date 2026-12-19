import { describe, expect, it } from "vitest";

import { dailySettings, graceDays, liveStreak, nairaFor, nextProductDay, nextStreak, streakSavedByGrace, topUpGd } from "./rules";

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

  it("a grace day (D245, the empty gas fund on 18 Dec) doesn't break a streak", () => {
    const grace = graceDays({});
    const missed = { gdDay: "2026-12-17", streak: 10 };
    const builtAnyway = { gdDay: "2026-12-18", streak: 11 };
    // Missed 18 Dec: still alive on 19 Dec, and building then makes it 11.
    expect(liveStreak(missed, "2026-12-19", grace)).toBe(10);
    expect(nextStreak(missed, "2026-12-19", grace)).toBe(11);
    expect(streakSavedByGrace(missed, "2026-12-19", grace)).toBe(true);
    // Built on 18 Dec anyway: carries on as normal, and no apology.
    expect(nextStreak(builtAnyway, "2026-12-19", grace)).toBe(12);
    expect(streakSavedByGrace(builtAnyway, "2026-12-19", grace)).toBe(false);
    // Building on the grace day itself continues as normal.
    expect(nextStreak(missed, "2026-12-18", grace)).toBe(11);
    // Only that one day is forgiven: missing 19 Dec too breaks it.
    expect(liveStreak(missed, "2026-12-20", grace)).toBe(0);
    expect(nextStreak(missed, "2026-12-20", grace)).toBe(1);
    expect(streakSavedByGrace(missed, "2026-12-20", grace)).toBe(false);
    // A streak already broken before the outage stays broken.
    expect(nextStreak({ gdDay: "2026-12-16", streak: 5 }, "2026-12-19", grace)).toBe(1);
    // Without the list, the old rule.
    expect(nextStreak(missed, "2026-12-19")).toBe(1);
  });

  it("reads grace days from DAILY_GRACE_DAYS, empty turns them off", () => {
    expect([...graceDays({})]).toEqual(["2026-12-18"]);
    expect([...graceDays({ DAILY_GRACE_DAYS: "2026-12-18, 2026-12-19,junk" })]).toEqual(["2026-12-18", "2026-12-19"]);
    expect(graceDays({ DAILY_GRACE_DAYS: "" }).size).toBe(0);
  });

  it("walks the 28 products in order and ends after day 28", () => {
    expect(nextProductDay(null)).toBe(1);
    expect(nextProductDay(3)).toBe(4);
    expect(nextProductDay(28)).toBeNull();
  });
});
