import { describe, expect, it } from "vitest";

import { bankWords, type BankJson } from "./reward-bank";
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
});
