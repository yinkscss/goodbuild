import { describe, expect, it } from "vitest";

import { bankWords, levelWords, newLevel, type BankJson } from "./reward-bank";
import { rewardLine } from "./reward-window";

const opensAt = "2027-01-10T12:00:00.000Z";
const closesAt = "2027-01-10T13:30:00.000Z";
const NOW = Date.parse("2027-01-10T12:48:00Z");
const bank = (over: Partial<BankJson>): BankJson => ({ gdDay: "2027-01-10", phase: "open", opensAt, closesAt, amountGd: 100_000, builders: 106, shareGd: 943, shareNaira: 147, lastShareNaira: null, mine: "none", ...over });
const all = (b: BankJson, now = NOW) => Object.values(bankWords(b, now)).join(" ");

describe("the reward bank's words (D261)", () => {
  it("never says a bank is open on a day without one", () => {
    const none = bank({ phase: "none", amountGd: 0, builders: 0, shareGd: 0, shareNaira: 0 });
    expect(bankWords(none, NOW).title).toBe("No reward bank today");
    const line = rewardLine({ window: { opensAt, closesAt }, owedNaira: 0, stipendNaira: 100, todayNaira: 350, doneToday: false, bankToday: true, bank: none }, NOW);
    expect(line).toBe("Builds your streak. No reward bank today");
  });

  it("calls a share final only once it is", () => {
    expect(all(bank({ mine: "in" }))).toContain("About \u20a6147");
    expect(all(bank({ mine: "in" }))).toContain("Your final share is set at 2:30 p.m.");
    expect(bankWords(bank({ phase: "shared", mine: "paid" }), NOW)).toMatchObject({ title: "Your share is in", big: "\u20a6147" });
    expect(bankWords(bank({ phase: "shared", mine: "sending" }), NOW).title).toBe("Your share is on its way");
  });

  it("stops inviting people in once the time is up, even on a page left open", () => {
    const after = Date.parse(closesAt) + 1_000;
    expect(all(bank({}), after)).not.toMatch(/Open now|if you join/);
    expect(all(bank({}), after)).toContain("between 1:00 and 2:30 p.m.");
  });

  it("shows the level, the days left and never a day that isn't built yet (D264)", () => {
    const at = (streak: number, level: number, daysToNext: number | null, mine: BankJson["mine"] = "in") => levelWords(bank({ level: { level, streak, daysToNext }, mine }))!;
    expect(at(5, 1, 2)).toMatchObject({ title: "Level 1, day 5 of your streak", filled: 5 });
    expect(at(5, 1, 2).note).toBe("2 more days in a row to Level 2, which gets one and a half times a Level 1 share.");
    expect(at(5, 1, 2, "none").note).toBe("After that build, 2 more days in a row to Level 2, which gets one and a half times a Level 1 share.");
    expect(at(17, 3, 4, "outside").note).not.toContain("You get");
    expect(at(5, 1, 2, "none")).toMatchObject({ title: "Level 1, day 5 of your streak with your next build", filled: 4 });
    expect(at(7, 2, 7)).toMatchObject({ title: "You reached Level 2", filled: 7 });
    expect(at(7, 2, 7, "none")).toMatchObject({ title: "Your next build takes you to Level 2", filled: 6 });
    expect(at(8, 2, 6)).toMatchObject({ filled: 1 });
    expect(at(28, 4, null)).toMatchObject({ title: "Level 4, day 28 of your streak", filled: 7 });
    expect(at(28, 4, null).note).toContain("That's the top level.");
    expect(levelWords(bank({ level: null }))).toBeNull();
  });

  it("never lets someone wait for 1:00 p.m. and lose their streak (D264)", () => {
    const w = levelWords(bank({ phase: "before", mine: "none", level: { level: 2, streak: 7, daysToNext: 7, keep: 5 } }))!;
    expect(w.title).toBe("Build before 1:00 p.m. today to keep your 5-day streak");
    expect(w.filled).toBe(5);
    expect(w.note).toBe("If you miss it, you start again at Level 1. Then build again between 1:00 and 2:30 p.m. for your share.");
  });

  it("says up to, never a promise, from Level 5 (D267)", () => {
    const level = { level: 5, streak: 28, daysToNext: 7, days: 28, back: 5, aimNaira: 500 };
    expect(bankWords(bank({ phase: "before", level }), NOW).big).toBe("Up to \u20a6500");
    expect(bankWords(bank({ phase: "before", level, amountGd: 0 }), NOW).big).toBe("Filling up");
    expect(bankWords(bank({ level, mine: "in", shareNaira: 420 }), NOW).big).toBe("About \u20a6420");
    expect(bankWords(bank({ phase: "none", level, amountGd: 0 }), NOW).title).toBe("No reward bank today");
    const up = levelWords(bank({ level, mine: "in" }))!;
    expect(up.title).toBe("You reached Level 5");
    expect(up.note).toBe("You get up to \u20a6500 a day. 7 more days in a row to Level 6, which gets up to \u20a6600 a day. Miss a day and you start again at Level 5.");
    const back = levelWords(bank({ level: { ...level, streak: 1 }, mine: "none" }))!;
    expect(back.title).toBe("Level 5, day 1 of your streak with your next build");
    expect(back.filled).toBe(0);
  });

  it("marks a new level every 7 days in a row, once built (D267)", () => {
    const st = (streak: number, level: number, doneToday = true, days = streak) => ({ doneToday, bank: bank({ mine: doneToday ? "in" : "none", level: { level, streak, daysToNext: 7, days, back: 1 } }) });
    expect([newLevel(st(7, 2)), newLevel(st(14, 3)), newLevel(st(28, 5)), newLevel(st(49, 8))]).toEqual([2, 3, 5, 8]);
    expect([newLevel(st(8, 2)), newLevel(st(7, 2, false)), newLevel(st(28, 4)), newLevel(st(1, 5, true, 28))]).toEqual([null, null, null, null]);
  });

  it("only says 'at your level' about a bank that was shared by level (D264)", () => {
    const level = { level: 3, streak: 17, daysToNext: 4 };
    expect(all(bank({ phase: "before", lastShareNaira: 141, level, lastByLevel: false }))).toContain("Last time each person got \u20a6141.");
    expect(all(bank({ phase: "before", lastShareNaira: 199, level, lastByLevel: true }))).toContain("At your level, the last share was \u20a6199.");
  });
});
