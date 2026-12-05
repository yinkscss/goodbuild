import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { BonusCards } from "./bonus-card";
import type { DailyStatusJson } from "./use-daily";

const status = (more: Partial<DailyStatusJson> = {}): DailyStatusJson => ({ enabled: true, verified: true, rewardsOn: true, streak: 1, nextDay: 2, doneToday: false, todayNaira: 250, earnedGd: 0, cashOutMinNaira: 1000, completed: [], ...more });

afterEach(() => vi.unstubAllGlobals());

describe("BonusCards", () => {
  it("offers the X follow, then a screenshot upload, and hides once paid", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ status: "confirmed", amountGd: 1307 }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const onClaimed = vi.fn();
    render(<BonusCards status={status()} onClaimed={onClaimed} />);
    expect(screen.getByText(/Follow us on X/)).toBeInTheDocument();
    expect(screen.getByText(/\+₦200/)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Follow" });
    expect(link).toHaveAttribute("href", "https://x.com/goodbuildit");
    expect(link).toHaveAttribute("target", "_blank");
    expect(screen.queryByRole("button", { name: "Upload screenshot" })).toBeNull();
    link.addEventListener("click", (e) => e.preventDefault());
    await userEvent.click(link);
    expect(screen.getByRole("button", { name: "Upload screenshot" })).toBeInTheDocument();
    await userEvent.upload(screen.getByLabelText("Screenshot of your follow"), new File([new Uint8Array([1])], "me.png", { type: "image/png" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/daily/bonus/follow", expect.objectContaining({ method: "POST" }));
    expect(await screen.findByText("Paid")).toBeInTheDocument();
    expect(onClaimed).toHaveBeenCalled();
  });

  it("says so when the screenshot isn't confirmed", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ status: "rejected" }), { status: 200 })));
    render(<BonusCards status={status()} />);
    const link = screen.getByRole("link", { name: "Follow" });
    link.addEventListener("click", (e) => e.preventDefault());
    await userEvent.click(link);
    await userEvent.upload(screen.getByLabelText("Screenshot of your follow"), new File([new Uint8Array([1])], "me.png", { type: "image/png" }));
    expect(await screen.findByText("We couldn't confirm the follow. Try a clearer screenshot.")).toBeInTheDocument();
  });

  it("shows the vote bonus only after a vote, and nothing once both are claimed or when not verified", () => {
    const { rerender } = render(<BonusCards status={status({ bonusesClaimed: ["follow_x"] })} />);
    expect(screen.queryByRole("region", { name: "Bonuses" })).toBeNull();
    rerender(<BonusCards status={status({ bonusesClaimed: ["follow_x"], hasVoted: true })} />);
    expect(screen.getByText(/You voted/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Claim" })).toBeInTheDocument();
    rerender(<BonusCards status={status({ verified: false })} />);
    expect(screen.queryByRole("region", { name: "Bonuses" })).toBeNull();
    rerender(<BonusCards status={status({ bonusesClaimed: ["follow_x", "vote"], hasVoted: true })} />);
    expect(screen.queryByRole("region", { name: "Bonuses" })).toBeNull();
  });
});
