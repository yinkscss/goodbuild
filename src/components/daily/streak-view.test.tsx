import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { StreakView } from "./streak-view";
import type { DailyJson } from "./use-daily";

const products = Array.from({ length: 28 }, (_, i) => ({
  id: `p${i + 1}`,
  day: i + 1,
  kind: (i % 2 ? "game" : "app") as "game" | "app",
  name: `Product ${i + 1}`,
  tagline: `Tagline ${i + 1}`,
  slots: [],
  sentence: "",
  image: null,
}));
const completed = (n: number) => Array.from({ length: n }, (_, i) => ({ day: i + 1, projectId: `proj-${i + 1}`, gdDay: "2026-12-03", deployed: null }));
const make = (status: Partial<DailyJson["status"]>, extra: Partial<DailyJson> = {}): DailyJson => ({
  status: { enabled: true, verified: true, rewardsOn: true, streak: 2, nextDay: 3, doneToday: false, todayNaira: 350, earnedGd: 3142, cashOutMinNaira: 1000, completed: completed(2), ...status },
  products,
  earnedNaira: 1480,
  nextOpensAt: "2026-12-05T12:00:00.000Z",
  ...extra,
});

describe("StreakView", () => {
  it("shows the streak, the earnings and one big Start day N, with completed days as links and the next three locked", async () => {
    const onOpenDay = vi.fn();
    render(<StreakView data={make({})} onOpenDay={onOpenDay} onCashOut={vi.fn()} />);
    expect(screen.getByText("3,142 G$")).toBeInTheDocument();
    expect(screen.getByText("about ₦1,480")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Product 3" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Start day 3/ }));
    expect(onOpenDay).toHaveBeenCalledWith(3);
    expect(screen.getByRole("link", { name: "Day 1, open your app" })).toHaveAttribute("href", "/p/proj-1");
    expect(screen.getByText("Day 4 · Product 4")).toBeInTheDocument();
    expect(screen.getByText("Day 6 · Product 6")).toBeInTheDocument();
    expect(screen.queryByText("Day 7 · Product 7")).toBeNull();
    // No 28-card list on the page: only the sheet lists them, and it is closed.
    expect(screen.queryByText("Product 20")).toBeNull();
  });

  it("offers Cash out once anything is earned (the sheet handles the minimum and sells airtime below it)", async () => {
    const onCashOut = vi.fn();
    const { rerender } = render(<StreakView data={make({ earnedGd: 0 }, { earnedNaira: 0 })} onOpenDay={vi.fn()} onCashOut={onCashOut} />);
    expect(screen.queryByRole("button", { name: "Cash out" })).toBeNull();
    rerender(<StreakView data={make({ earnedGd: 100 }, { earnedNaira: 40 })} onOpenDay={vi.fn()} onCashOut={onCashOut} />);
    await userEvent.click(screen.getByRole("button", { name: "Cash out" }));
    expect(onCashOut).toHaveBeenCalled();
  });

  it("when today is built, says so, says when the next day opens and teases it", () => {
    render(<StreakView data={make({ streak: 3, nextDay: 4, doneToday: true, completed: completed(3) })} onOpenDay={vi.fn()} onCashOut={vi.fn()} />);
    expect(screen.getByRole("heading", { name: /Day 3 done/ })).toBeInTheDocument();
    expect(screen.getByText(/Day 4 opens at/)).toBeInTheDocument();
    expect(screen.getByText("Next: Product 4")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Start day/ })).toBeNull();
  });

  it("holds the Start button back until the person is verified, and handles all 28 done", () => {
    const { rerender } = render(<StreakView data={make({ verified: false, streak: 0, nextDay: 1, completed: [], earnedGd: 0 }, { earnedNaira: 0 })} onOpenDay={vi.fn()} onCashOut={vi.fn()} />);
    expect(screen.getByRole("button", { name: /Start day 1/ })).toBeDisabled();
    rerender(<StreakView data={make({ streak: 28, nextDay: null, doneToday: true, completed: completed(28) })} onOpenDay={vi.fn()} onCashOut={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "You built all 28" })).toBeInTheDocument();
  });

  it("opens the sheet with all 28 days from See all 28", async () => {
    render(<StreakView data={make({})} onOpenDay={vi.fn()} onCashOut={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "See all 28" }));
    expect(screen.getByText("Product 28")).toBeInTheDocument();
  });
});
