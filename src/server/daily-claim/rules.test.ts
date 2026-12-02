import { describe, expect, it } from "vitest";

import { addDays, levelFor, liveStreak, progressFor } from "./rules";

const prev = (gdDay: string, streak: number, lifetimeDays = streak, freezes = 0) => ({ gdDay, streak, lifetimeDays, freezes });

describe("progressFor", () => {
  it("starts a first claim at day 1 with the daily credits", () => {
    const p = progressFor(null, "2026-12-02");
    expect(p).toMatchObject({ streak: 1, lifetimeDays: 1, freezes: 0, credits: 2, chestCredits: 0 });
    expect(p.level.name).toBe("Spark");
  });
  it("adds a day when yesterday was claimed, and opens the day 3 chest", () => {
    const p = progressFor(prev("2026-12-02", 2), "2026-12-03");
    expect(p).toMatchObject({ streak: 3, credits: 2 + 3, chestCredits: 3 });
  });
  it("earns a freeze on day 7 and caps them at two", () => {
    expect(progressFor(prev("2026-12-06", 6), "2026-12-07")).toMatchObject({ streak: 7, freezes: 1, earnedFreeze: true, chestCredits: 15 });
    expect(progressFor(prev("2026-12-06", 6, 6, 2), "2026-12-07")).toMatchObject({ freezes: 2, earnedFreeze: false });
  });
  it("covers exactly one missed day with a freeze", () => {
    const p = progressFor(prev("2026-12-02", 5, 5, 1), "2026-12-04");
    expect(p).toMatchObject({ streak: 6, freezes: 0, usedFreeze: true });
  });
  it("resets the streak after a miss without a freeze, and after two missed days even with one", () => {
    expect(progressFor(prev("2026-12-02", 5), "2026-12-04")).toMatchObject({ streak: 1, usedFreeze: false });
    expect(progressFor(prev("2026-12-02", 5, 5, 2), "2026-12-05")).toMatchObject({ streak: 1, freezes: 2, usedFreeze: false });
  });
  it("keeps the level through a broken streak", () => {
    const p = progressFor(prev("2026-11-01", 25, 25), "2026-12-04");
    expect(p).toMatchObject({ streak: 1, lifetimeDays: 26 });
    expect(p.level.name).toBe("Builder");
    expect(p.credits).toBe(3);
  });
});

describe("levels and live streak", () => {
  it("maps lifetime days to levels", () => {
    expect([1, 7, 21, 50, 100].map((d) => levelFor(d).name)).toEqual(["Spark", "Maker", "Builder", "Shipper", "Legend"]);
  });
  it("adds days across month ends", () => {
    expect(addDays("2026-12-01", -1)).toBe("2026-11-30");
  });
  it("shows a live streak only while it can still be kept", () => {
    expect(liveStreak(null, "2026-12-05")).toBe(0);
    expect(liveStreak(prev("2026-12-04", 4), "2026-12-05")).toBe(4);
    expect(liveStreak(prev("2026-12-03", 4), "2026-12-05")).toBe(0);
    expect(liveStreak(prev("2026-12-03", 4, 4, 1), "2026-12-05")).toBe(4);
  });
});
