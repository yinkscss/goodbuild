import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { StreakView } from "./streak-view";

const verifyHook = vi.hoisted(() => ({ verify: vi.fn(), busy: false, note: null as string | null, showLinkGuide: false, onVerified: null as null | (() => unknown) }));
vi.mock("@/components/auth/use-goodid-verify", () => ({
  useGoodIdVerify: (onVerified: () => unknown) => {
    verifyHook.onVerified = onVerified;
    return { verify: verifyHook.verify, busy: verifyHook.busy, note: verifyHook.note, showLinkGuide: verifyHook.showLinkGuide };
  },
}));
vi.mock("@/components/credits/use-claim-checkin", () => ({ useClaimTap: () => vi.fn() }));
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
  it("shows the streak, the earnings and one big Start day N for today's drawn quest, with completed days as links (D253)", async () => {
    const onOpenDay = vi.fn();
    const quest = { type: "play", label: "Play", line: "Ship a game people play with G$.", target: null, productId: "p17", level: 2 as const };
    render(<StreakView data={make({ nextDay: 17, position: 3, quest }, { builtToday: 14 })} onOpenDay={onOpenDay} onCashOut={vi.fn()} />);
    expect(screen.getByText("3,142 G$")).toBeInTheDocument();
    expect(screen.getByText("about ₦1,480")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Product 17" })).toBeInTheDocument();
    expect(screen.getByText("Day 3 of 28")).toBeInTheDocument();
    expect(screen.getByText("Play challenge")).toBeInTheDocument();
    expect(screen.getByText("Medium")).toBeInTheDocument();
    expect(screen.getByText("Ship a game people play with G$.")).toBeInTheDocument();
    expect(screen.getByText("14 people have built today")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Start day 3/ }));
    expect(onOpenDay).toHaveBeenCalledWith(17);
    expect(screen.getByRole("link", { name: "Day 1, open your app" })).toHaveAttribute("href", "/p/proj-1");
    // The days ahead are drawn on the day, so none are listed.
    expect(screen.getByRole("img", { name: "Day 3, Play, today" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Day 28, Launch" })).toBeInTheDocument();
    expect(screen.queryByText("Product 20")).toBeNull();
  });

  it("shows what is in the wallet next to what was earned, so earned isn't read as a balance", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ balanceGd: 110 }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      render(<StreakView data={make({ earnedGd: 3142 })} onOpenDay={vi.fn()} onCashOut={vi.fn()} />);
      expect(screen.getByText("3,142 G$")).toBeInTheDocument();
      expect(await screen.findByText("110 G$")).toBeInTheDocument();
      expect(screen.getByText(/In your wallet now/)).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledWith("/api/cashout/summary", expect.anything());
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("offers Cash out always, not only once something is earned (the sheet handles the minimum and sells airtime below it)", async () => {
    const onCashOut = vi.fn();
    const { rerender } = render(<StreakView data={make({ earnedGd: 0 }, { earnedNaira: 0 })} onOpenDay={vi.fn()} onCashOut={onCashOut} />);
    // Always there: the wallet can hold G$ the streak never paid (UBI), and the sheet says what is possible.
    expect(screen.getByRole("button", { name: "Cash out" })).toBeInTheDocument();
    expect(screen.getByText("Earned so far")).toBeInTheDocument();
    rerender(<StreakView data={make({ earnedGd: 100 }, { earnedNaira: 40 })} onOpenDay={vi.fn()} onCashOut={onCashOut} />);
    await userEvent.click(screen.getByRole("button", { name: "Cash out" }));
    expect(onCashOut).toHaveBeenCalled();
  });

  it("when today is built, says so and says when the next day opens", () => {
    render(<StreakView data={make({ streak: 3, nextDay: 0, position: 4, doneToday: true, completed: completed(3) })} onOpenDay={vi.fn()} onCashOut={vi.fn()} />);
    expect(screen.getByRole("heading", { name: /Day 3 done/ })).toBeInTheDocument();
    expect(screen.getByText(/Day 4 opens at .*Your next challenge is picked then/)).toBeInTheDocument();
    expect(screen.getByText("Next reward ₦350")).toBeInTheDocument();
    expect(screen.queryByText(/^Next: /)).toBeNull();
    expect(screen.queryByRole("button", { name: /Start day/ })).toBeNull();
  });

  it("counts down to the next challenge and counts only people who really built today (D265)", () => {
    const soon = () => new Date(Date.now() + 4 * 3600_000 + 12 * 60_000 + 5_000).toISOString();
    const { rerender } = render(<StreakView data={make({}, { nextOpensAt: soon(), builtToday: 0 })} onOpenDay={vi.fn()} onCashOut={vi.fn()} />);
    expect(screen.getByText("4h 12m left today")).toBeInTheDocument();
    expect(screen.getByText("Nobody has built today yet. Be the first")).toBeInTheDocument();
    rerender(<StreakView data={make({ doneToday: true, nextDay: 0, position: 3 }, { nextOpensAt: soon(), builtToday: 2 })} onOpenDay={vi.fn()} onCashOut={vi.fn()} />);
    expect(screen.getByText("Next challenge in 4h 12m")).toBeInTheDocument();
    expect(screen.getByText("You and 1 other built today")).toBeInTheDocument();
    // An older server sends no count, so none is made up.
    rerender(<StreakView data={make({})} onOpenDay={vi.fn()} onCashOut={vi.fn()} />);
    expect(screen.queryByText(/built today/)).toBeNull();
    rerender(<StreakView data={make({}, { nextOpensAt: new Date(Date.now() - 60_000).toISOString() })} onOpenDay={vi.fn()} onCashOut={vi.fn()} />);
    expect(screen.getByText(/A new day has started/)).toBeInTheDocument();
  });

  it("turns the card over once a day, not on every visit", () => {
    window.localStorage.clear();
    const once = render(<StreakView data={make({})} onOpenDay={vi.fn()} onCashOut={vi.fn()} />);
    expect(once.container.querySelector(".gb-cover")).not.toBeNull();
    once.unmount();
    const again = render(<StreakView data={make({})} onOpenDay={vi.fn()} onCashOut={vi.fn()} />);
    expect(again.container.querySelector(".gb-cover")).toBeNull();
    // Left open until the next day's challenge arrives: that card turns over too.
    again.rerender(<StreakView data={make({}, { nextOpensAt: "2026-12-06T12:00:00.000Z" })} onOpenDay={vi.fn()} onCashOut={vi.fn()} />);
    expect(again.container.querySelector(".gb-cover")).not.toBeNull();
  });

  it("when unverified, shows an inline Verify step above a disabled Start, and verifying reloads the status", async () => {
    const onVerified = vi.fn();
    verifyHook.busy = false;
    render(<StreakView data={make({ verified: false, streak: 0, nextDay: 1, completed: [], earnedGd: 0 }, { earnedNaira: 0 })} onOpenDay={vi.fn()} onCashOut={vi.fn()} onVerified={onVerified} />);
    expect(screen.getByText("Verify you're a real person")).toBeInTheDocument();
    expect(screen.getByText("A quick GoodDollar face check. You only do it once.")).toBeInTheDocument();
    expect(screen.queryByText(/come back/)).toBeNull();
    expect(screen.getByRole("button", { name: /Start day 1/ })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Verify with GoodDollar" }));
    expect(verifyHook.verify).toHaveBeenCalled();
    // The hook's onVerified is the page's reload, so Start enables without a page reload.
    verifyHook.onVerified?.();
    expect(onVerified).toHaveBeenCalled();
  });

  it("shows Checking… while busy, and the hook's note", () => {
    verifyHook.busy = true;
    verifyHook.note = "GoodDollar couldn't verify you.";
    verifyHook.showLinkGuide = true;
    render(<StreakView data={make({ verified: false, nextDay: 1, completed: [] })} onOpenDay={vi.fn()} onCashOut={vi.fn()} onVerified={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Checking…" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("GoodDollar couldn't verify you.");
    expect(screen.getByRole("link", { name: "link this one to it" })).toBeInTheDocument();
    verifyHook.busy = false;
    verifyHook.note = null;
    verifyHook.showLinkGuide = false;
  });

  it("when verified, shows no Verify step and Start is enabled; handles all 28 done", () => {
    const { rerender } = render(<StreakView data={make({})} onOpenDay={vi.fn()} onCashOut={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Verify with GoodDollar" })).toBeNull();
    expect(screen.getByRole("button", { name: /Start day 3/ })).toBeEnabled();
    rerender(<StreakView data={make({ streak: 28, nextDay: null, doneToday: true, completed: completed(28) })} onOpenDay={vi.fn()} onCashOut={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "You built every app" })).toBeInTheDocument();
  });

  it("goes on to the next 28 days, and marks the day the first 28 are done (D267)", () => {
    const { rerender } = render(<StreakView data={make({ streak: 28, nextDay: 0, position: 29, doneToday: true, reached28Today: true, completed: completed(28) })} onOpenDay={vi.fn()} onCashOut={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "You finished 28 days" })).toBeInTheDocument();
    expect(screen.queryByText(/Days 29 to/)).toBeNull();
    const more = make({ streak: 28, nextDay: 29, position: 29, doneToday: false, completed: completed(28) });
    const products = Array.from({ length: 78 }, (_, i) => ({ ...more.products[0], id: `p${i + 1}`, day: i + 1, name: `Product ${i + 1}` }));
    rerender(<StreakView data={{ ...more, products }} onOpenDay={vi.fn()} onCashOut={vi.fn()} />);
    expect(screen.getByText("Days 29 to 56")).toBeInTheDocument();
    expect(screen.getByText("Day 29 of 56")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Start day 29/ })).toBeEnabled();
    expect(screen.queryByRole("heading", { name: "You finished 28 days" })).toBeNull();
  });

  it("opens the sheet with the days built so far and today's from See your days", async () => {
    render(<StreakView data={make({ nextDay: 17, position: 3 })} onOpenDay={vi.fn()} onCashOut={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "See your days" }));
    expect(screen.getByText("Product 1")).toBeInTheDocument();
    expect(screen.getByText("Product 2")).toBeInTheDocument();
    expect(screen.getAllByText("Product 17").length).toBeGreaterThan(0);
    expect(screen.queryByText("Product 28")).toBeNull();
  });
});
