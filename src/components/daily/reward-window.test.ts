import { describe, expect, it } from "vitest";

import { rewardLine } from "./reward-window";

const base = { window: null, stipendNaira: 100, owedNaira: 0, todayNaira: 500, doneToday: false };
const quest = (type: string, target: number | null) => ({ type, label: type, line: "", target, productId: "x" });

describe("rewardLine on a Grow day (D259)", () => {
  it("says the reward waits for friends only once Grow is on (the quest has a target)", () => {
    expect(rewardLine({ ...base, quest: quest("grow", 3) }, Date.now())).toBe("Worth about ₦500 in G$, paid once your friends join");
    expect(rewardLine({ ...base, quest: quest("grow", null) }, Date.now())).toBe("Worth about ₦500 in G$");
    expect(rewardLine({ ...base, quest: quest("ship", 1) }, Date.now())).toBe("Worth about ₦500 in G$");
  });
});
