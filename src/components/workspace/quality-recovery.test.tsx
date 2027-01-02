import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { WorkspaceState } from "@/server/workspace-state";
import { ChatPanel } from "./chat-panel";
import { useWorkspace } from "./use-workspace";

afterEach(() => vi.unstubAllGlobals());

it("preserves the rejected prompt and attachments until the user explicitly sends with another quality", async () => {
  Element.prototype.scrollIntoView = vi.fn();
  const initial = {
    project: { id: "project", name: "Swap", status: "draft", chainId: 42220, currentVersion: 1, building: false, upgradeable: false },
    files: {}, messages: [], versions: [], estimate: { buildMicro: 60_000, planMicro: 1000 },
    assets: [{ id: "asset-one", name:"reference.png", kind:"reference", mime:"image/png", size: 300, width:10, height:10, palette:[], description:"Reference", pending:true }],
    outdatedContracts: [], upgradableContracts: [], offerVerification: false, freePolicy: "legacy", availableMicro: 1_116_608, advancedAvailable: true, jobs: [],
  } satisfies WorkspaceState;
  const posts: Record<string, unknown>[] = [];
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/turns")) {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      posts.push(body);
      return body.modelMode === "advanced" ? Response.json({ error: "model_mode_unavailable", message:"Unavailable" }, { status: 409 }) : Response.json({ jobId:"queued" }, { status: 202 });
    }
    if (url === "/api/projects/project") return Response.json({ ...initial, advancedAvailable: false });
    return new Response(null,{status:404});
  });
  vi.stubGlobal("fetch", fetcher);
  function Workspace() {
    const ws = useWorkspace(initial);
    return <><button onClick={() => ws.send("Make the wallet flow work", "build", { modelMode: "advanced" })}>Send fixture</button><ChatPanel ws={ws} /></>;
  }
  render(<Workspace />);
  fireEvent.click(screen.getByText("Send fixture"));
  expect(await screen.findByRole("alert", {name:"Advanced request not queued"})).toHaveTextContent("Make the wallet flow work");
  expect(screen.getByText("1 attached file will go with this request.")).toBeInTheDocument();
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({prompt:"Make the wallet flow work",modelMode:"advanced",assetIds:["asset-one"]});
  fireEvent.click(screen.getByRole("button",{name:"Send with Fast"}));
  await waitFor(() => expect(posts).toHaveLength(2));
  expect(posts[1]).toMatchObject({prompt:posts[0].prompt,modelMode:"fast",assetIds:["asset-one"]});
  expect(screen.queryByRole("alert",{name:"Advanced request not queued"})).toBeNull();
});
