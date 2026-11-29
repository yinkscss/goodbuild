import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { WorkspaceState } from "@/server/workspace-state";
import { useWorkspace } from "./use-workspace";

/**
 * A build can run as two jobs in a row: when the free allowance runs out partway, the server queues a
 * credit-funded continuation before the first job's stream ends. The open page must follow it, or it
 * sits on "Step 1" while the build keeps running and charging.
 */
const job = (id: string) => ({ id, mode: "build", userMessageId: `m-${id}` });
const base = {
  project: { id: "project", name: "Game", status: "draft", chainId: 11142220, currentVersion: 0, building: true, upgradeable: false },
  files: {}, messages: [], versions: [], estimate: { buildMicro: 10000, planMicro: 1000 }, assets: [], outdatedContracts: [], upgradableContracts: [], offerVerification: false, freePolicy: "verified", availableMicro: 0,
};
const initial = { ...base, jobs: [job("aaaaaaaa-0000-0000-0000-000000000000")] } as unknown as WorkspaceState;
const next = { ...base, jobs: [job("bbbbbbbb-0000-0000-0000-000000000000")] };

afterEach(() => vi.unstubAllGlobals());

it("attaches to the continuation job that replaces the one it was watching", async () => {
  const sse = (body: string) => new Response(body, { headers: { "Content-Type": "text/event-stream" } });
  const fetcher = vi.fn(async (url: string) => {
    if (url.includes("/aaaaaaaa-0000-0000-0000-000000000000/events")) return sse("id: 1\nevent: end\ndata: {}\n\n");
    if (url.includes("/bbbbbbbb-0000-0000-0000-000000000000/events")) return sse("id: 1\nevent: end\ndata: {}\n\n");
    return Response.json(next);
  });
  vi.stubGlobal("fetch", fetcher);
  renderHook(() => useWorkspace(initial));
  await waitFor(() => expect(fetcher.mock.calls.some(([u]) => String(u).includes("/bbbbbbbb-0000-0000-0000-000000000000/events"))).toBe(true));
});
