import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { WorkspaceState } from "@/server/workspace-state";
import { CreditsHeldCard } from "./credits-held";
import { HELD_CHECK_MS, useWorkspace } from "./use-workspace";

/** D269: credit set aside for builds in another app isn't "Out of credits", and nobody is asked to buy more. */
const initial = {
  project: { id: "project", name: "Swap", status: "draft", chainId: 42220, currentVersion: 11, building: false, upgradeable: false },
  files: {}, messages: [], versions: [], estimate: { buildMicro: 60_000, planMicro: 1000 }, assets: [], outdatedContracts: [], upgradableContracts: [], offerVerification: false, freePolicy: "verified", availableMicro: 1_116_608, jobs: [],
} satisfies WorkspaceState;
const held = { projects: ["TideGuard"], paused: true };
const posts = (f: ReturnType<typeof vi.fn>) => f.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "POST");

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("credits set aside for other builds (D269)", () => {
  it("a refused message waits without the top-up card, and sends once when the credit is free", async () => {
    let free = false;
    const fetcher = vi.fn(async (url: string) => {
      if (url.endsWith("/turns")) return free ? Response.json({ jobId: "j" }, { status: 202 }) : Response.json({ error: "credit_held", message: "Set aside" }, { status: 402 });
      return Response.json({ ...initial, creditsHeld: free ? null : held });
    });
    vi.stubGlobal("fetch", fetcher);
    const { result } = renderHook(() => useWorkspace(initial));
    act(() => result.current.send("Make it real", "build"));
    await waitFor(() => expect(result.current.creditsHeld).toBe(true));
    expect(result.current.needsCredits).toBe(false);
    expect(result.current.error).toBeNull();
    expect(result.current.heldPrompt).toBe("Make it real");

    await act(() => vi.advanceTimersByTimeAsync(HELD_CHECK_MS + 100));
    expect(posts(fetcher)).toHaveLength(1);
    free = true;
    await act(() => vi.advanceTimersByTimeAsync(HELD_CHECK_MS + 100));
    await waitFor(() => expect(result.current.creditsHeld).toBe(false));
    await act(() => vi.advanceTimersByTimeAsync(HELD_CHECK_MS * 3));
    expect(posts(fetcher)).toHaveLength(2);
    expect(JSON.parse(String((posts(fetcher)[1][1] as RequestInit).body)).prompt).toBe("Make it real");
  });

  it("a refused retry says so too, and never asks for more credits", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.endsWith("/retry") ? Response.json({ error: "credit_held" }, { status: 402 }) : Response.json({ ...initial, creditsHeld: held }))));
    const { result } = renderHook(() => useWorkspace(initial));
    act(() => result.current.retry("job", true));
    await waitFor(() => expect(result.current.creditsHeld).toBe(true));
    expect(result.current.needsCredits).toBe(false);
    expect(result.current.heldPrompt).toBeNull();
  });

  it("really being out of credits still shows the top-up card", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.endsWith("/turns") ? Response.json({ error: "out_of_credits" }, { status: 402 }) : Response.json(initial))));
    const { result } = renderHook(() => useWorkspace(initial));
    act(() => result.current.send("Hi", "build"));
    await waitFor(() => expect(result.current.needsCredits).toBe(true));
    expect(result.current.creditsHeld).toBe(false);
  });

  it("the card names the app, says the pause is ours, and has no button", () => {
    render(<CreditsHeldCard held={held} prompt="Make it real" />);
    expect(screen.getByRole("status")).toHaveTextContent("Building is paused on our side for now. Your credits are saved for TideGuard");
    expect(screen.getByRole("status")).toHaveTextContent("No need to add more");
    expect(screen.queryByRole("button")).toBeNull();
  });
});
