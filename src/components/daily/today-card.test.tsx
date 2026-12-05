import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { TodayBuildCard } from "./today-card";
import type { DailyJson } from "./use-daily";

const verify = vi.hoisted(() => vi.fn());
vi.mock("@/components/auth/use-goodid-verify", () => ({
  useGoodIdVerify: () => ({ verify, busy: false, note: null, showLinkGuide: false }),
}));

const make = (verified: boolean): DailyJson => ({
  status: { enabled: true, verified, rewardsOn: true, streak: 0, nextDay: 1, doneToday: false, todayNaira: 350, earnedGd: 0, cashOutMinNaira: 1000, completed: [] },
  products: [{ id: "p1", day: 1, kind: "app", name: "Tip jar", tagline: "Get tipped", slots: [], sentence: "", image: null }],
});

describe("TodayBuildCard", () => {
  it("when unverified, the main action is Verify with GoodDollar", async () => {
    render(<TodayBuildCard initial={make(false)} />);
    expect(screen.queryByRole("link", { name: /Start day/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Verify with GoodDollar" }));
    expect(verify).toHaveBeenCalled();
  });

  it("when verified, links to Start day", () => {
    render(<TodayBuildCard initial={make(true)} />);
    expect(screen.getByRole("link", { name: /Start day 1/ })).toHaveAttribute("href", "/home/daily");
    expect(screen.queryByRole("button", { name: "Verify with GoodDollar" })).toBeNull();
  });
});
