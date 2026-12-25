import { describe, expect, it } from "vitest";

import { chainDay, dailySettings, graceDays, liveStreak, nairaFor, nextLevelDays, nextProductDay, nextStreak, streakSavedByGrace, topUpGd } from "./rules";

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
    const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
    expect(nextProductDay([])).toBe(1);
    expect(nextProductDay(upTo(3))).toBe(4);
    expect(nextProductDay(upTo(28))).toBeNull();
    // Past day 28 the quest apps follow (D267).
    expect(nextProductDay(upTo(28), 78)).toBe(29);
    expect(nextProductDay(upTo(78), 78)).toBeNull();
    // Someone who built quest apps (29 on) isn't told they have finished.
    expect(nextProductDay([1, 57])).toBe(2);
  });
});

describe("the number a product's transaction carries (D265)", () => {
  it("keeps the first 28 as they are and always fits what the contract takes", () => {
    for (let day = 1; day <= 28; day++) expect(chainDay(day)).toBe(day);
    expect([29, 56, 57, 78].map(chainDay)).toEqual([1, 28, 1, 22]);
    for (let day = 1; day <= 400; day++) expect(chainDay(day) >= 1 && chainDay(day) <= 28).toBe(true);
  });
});

describe("the days that set the level (D267)", () => {
  const last = (gdDay: string, streak: number, levelDays: number | null = null) => ({ gdDay, streak, levelDays });
  it("follow the streak, and after a miss start at 1, or at 28 for someone who got there once", () => {
    expect(nextLevelDays(null, false, "2027-01-10")).toBe(1);
    expect(nextLevelDays(last("2027-01-09", 6), false, "2027-01-10")).toBe(7);
    expect(nextLevelDays(last("2027-01-05", 20), false, "2027-01-10")).toBe(1);
    expect(nextLevelDays(last("2027-01-05", 40, 40), true, "2027-01-10")).toBe(28);
    // Back for three days in a row: the level goes on from 28, not from the streak.
    expect(nextLevelDays(last("2027-01-09", 3, 30), true, "2027-01-10")).toBe(31);
  });
});
