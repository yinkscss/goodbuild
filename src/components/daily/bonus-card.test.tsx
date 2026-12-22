import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { BonusCards } from "./bonus-card";
import type { DailyStatusJson } from "./use-daily";

const status = (more: Partial<DailyStatusJson> = {}): DailyStatusJson => ({ enabled: true, verified: true, rewardsOn: true, streak: 1, nextDay: 2, doneToday: false, todayNaira: 250, earnedGd: 0, cashOutMinNaira: 1000, completed: [], ...more });

afterEach(() => vi.unstubAllGlobals());

describe("BonusCards", () => {
  it("offers the X follow, then a screenshot upload, and shows Paid", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ status: "confirmed", amountGd: 1307 }), { status: 200 }));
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

  it("says so when the screenshot isn't confirmed, and when it waits for the owner", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ status: "rejected" }), { status: 200 })));
    const { unmount } = render(<BonusCards status={status()} />);
    const link = screen.getByRole("link", { name: "Follow" });
    link.addEventListener("click", (e) => e.preventDefault());
    await userEvent.click(link);
    await userEvent.upload(screen.getByLabelText("Screenshot of your follow"), new File([new Uint8Array([1])], "me.png", { type: "image/png" }));
    expect(await screen.findByText("We couldn't confirm the follow. Try a clearer screenshot.")).toBeInTheDocument();
    unmount();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ status: "pending" }), { status: 200 })));
    render(<BonusCards status={status()} />);
    const again = screen.getByRole("link", { name: "Follow" });
    again.addEventListener("click", (e) => e.preventDefault());
    await userEvent.click(again);
    await userEvent.upload(screen.getByLabelText("Screenshot of your follow"), new File([new Uint8Array([1])], "me.png", { type: "image/png" }));
    expect(await screen.findByText(/We'll look at your screenshot/)).toBeInTheDocument();
  });

  it("adds today's build to the hackathon in place with one tap, and shows when it's paid", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ id: "entry-1" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const onClaimed = vi.fn();
    const { rerender } = render(<BonusCards status={status({ bonusesClaimed: ["follow_x"] })} />);
    expect(screen.queryByRole("region", { name: "Bonuses" })).toBeNull();
    rerender(<BonusCards status={status({ bonusesClaimed: ["follow_x"], doneToday: true, completed: [{ day: 1, projectId: "project-1", gdDay: "2026-12-07", deployed: null }] })} onClaimed={onClaimed} />);
    expect(screen.getByText(/Add today's build to the hackathon/)).toBeInTheDocument();
    expect(screen.getByText(/\+₦15/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/hackathon/projects/from-build", expect.objectContaining({ method: "POST", body: JSON.stringify({ projectId: "project-1" }) }));
    expect(await screen.findByText("Added")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Add" })).toBeNull();
    expect(onClaimed).toHaveBeenCalled();
    rerender(<BonusCards status={status({ bonusesClaimed: ["follow_x"], doneToday: true, hackathonPaidToday: true })} />);
    expect(screen.getByText("Paid")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add" })).toBeNull();
  });

  it("while the bonuses are paused (D260), hides the X post and keeps the hackathon row without an amount", () => {
    render(<BonusCards status={status({ bonusesClaimed: ["follow_x"], doneToday: true, shareApp: { name: "A", url: "https://a.goodbuildit.xyz" }, shareBonusOn: false, hackathonBonusOn: false })} />);
    expect(screen.getByText(/Add today's build to the hackathon/)).toBeInTheDocument();
    expect(screen.queryByText(/₦/)).toBeNull();
    expect(screen.queryByText(/Post about your build on X/)).toBeNull();
  });

  it("shows nothing when not verified", () => {
    render(<BonusCards status={status({ verified: false, doneToday: true })} />);
    expect(screen.queryByRole("region", { name: "Bonuses" })).toBeNull();
  });

  describe("post about your build on X (D216)", () => {
    const app = { name: "Brick Blitz", url: "https://brick-blitz.goodbuildit.xyz" };
    const done = { bonusesClaimed: ["follow_x"] };

    it("isn't shown without a live 28-day app", () => {
      render(<BonusCards status={status(done)} />);
      expect(screen.queryByText(/Post about your build on X/)).toBeNull();
    });

    it("offers ready-made posts that open X filled in, then takes a screenshot of the post and pays", async () => {
      const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ status: "confirmed", amountGd: 490 }), { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);
      const onClaimed = vi.fn();
      render(<BonusCards status={status({ ...done, shareApp: app, completed: [{ day: 3, projectId: "p", gdDay: "2026-12-07", deployed: null }] })} onClaimed={onClaimed} />);
      expect(screen.getByText(/\+₦75 a day/)).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Post" }));
      const posts = screen.getAllByRole("link");
      expect(posts).toHaveLength(3);
      for (const post of posts) {
        const href = post.getAttribute("href")!;
        expect(href.startsWith("https://x.com/intent/post?text=")).toBe(true);
        const text = decodeURIComponent(href.slice("https://x.com/intent/post?text=".length));
        expect(text).toContain("@goodbuildit");
        expect(text).toContain(app.url);
        expect(text).toContain(app.name);
        expect(post).toHaveAttribute("target", "_blank");
      }
      posts[0].addEventListener("click", (e) => e.preventDefault());
      await userEvent.click(posts[0]);
      await userEvent.upload(screen.getByLabelText("Screenshot of your post"), new File([new Uint8Array([1])], "post.png", { type: "image/png" }));
      expect(fetchMock).toHaveBeenCalledWith("/api/daily/bonus/share", expect.objectContaining({ method: "POST" }));
      expect(await screen.findByText("Paid today")).toBeInTheDocument();
      expect(onClaimed).toHaveBeenCalled();
    });

    it("lets someone who already posted go straight to the upload", async () => {
      render(<BonusCards status={status({ ...done, shareApp: app })} />);
      await userEvent.click(screen.getByRole("button", { name: "Already posted today? Upload a screenshot" }));
      expect(screen.getByRole("button", { name: "Upload screenshot" })).toBeInTheDocument();
    });

    it("shows Paid today, or that today's screenshot is being looked at", () => {
      const { unmount } = render(<BonusCards status={status({ ...done, shareApp: app, sharePaidToday: true })} />);
      expect(screen.getByText("Paid today")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Post" })).toBeNull();
      unmount();
      render(<BonusCards status={status({ ...done, shareApp: app, sharePending: true })} />);
      expect(screen.getByText(/looking at today's screenshot/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Post" })).toBeNull();
    });
  });
});
