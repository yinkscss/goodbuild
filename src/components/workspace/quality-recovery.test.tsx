import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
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
  let failFast = true;
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/turns")) {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      posts.push(body);
      if (body.modelMode === "fast" && failFast) { failFast = false; throw Error("Synthetic lost connection"); }
      return body.modelMode === "advanced" ? Response.json({ error: "model_mode_unavailable", message:"Unavailable" }, { status: 409 }) : Response.json({ jobId:"queued" }, { status: 202 });
    }
    if (url === "/api/projects/project") return Response.json({ ...initial, advancedAvailable: false });
    return new Response(null,{status:404});
  });
  vi.stubGlobal("fetch", fetcher);
  function Workspace() {
    const ws = useWorkspace(initial);
    return <><button onClick={() => ws.send("Make the wallet flow work", "build", { modelMode: "advanced" })}>Send fixture</button><button onClick={() => ws.send("Another request","build")}>Send separate</button><ChatPanel ws={ws} /></>;
  }
  render(<Workspace />);
  fireEvent.click(screen.getByText("Send fixture"));
  expect(await screen.findByRole("alert", {name:"Advanced request not queued"})).toHaveTextContent("Make the wallet flow work");
  expect(screen.getByText("1 attached file will go with this request.")).toBeInTheDocument();
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({prompt:"Make the wallet flow work",modelMode:"advanced",assetIds:["asset-one"]});
  fireEvent.click(screen.getByRole("button",{name:"Send separate"}));
  await waitFor(() => expect(posts).toHaveLength(2));
  expect(posts[1]).toMatchObject({prompt:"Another request",assetIds:[]});
  fireEvent.click(screen.getByRole("button",{name:"Send with Fast"}));
  await waitFor(() => expect(posts).toHaveLength(3));
  expect(posts[2]).toMatchObject({prompt:posts[0].prompt,modelMode:"fast",assetIds:["asset-one"]});
  await waitFor(() => expect(screen.getByRole("button",{name:"Send with Fast"})).not.toBeDisabled());
  expect(screen.getByRole("alert",{name:"Advanced request not queued"})).toHaveTextContent("Make the wallet flow work");
  fireEvent.click(screen.getByRole("button",{name:"Send with Fast"}));
  await waitFor(() => expect(posts).toHaveLength(4));
  expect(posts[3]).toMatchObject({prompt:posts[0].prompt,modelMode:"fast",assetIds:["asset-one"],admissionKey:posts[2].admissionKey});
  expect(posts[2].admissionKey).toMatch(/^[0-9a-f-]{36}$/i);
  await waitFor(() => expect(screen.queryByRole("alert",{name:"Advanced request not queued"})).toBeNull());
});


it("moves a recovery request into the existing credit-pending flow only after explicit resend returns 402", async () => {
  const initial = {
    project: { id:"project-two", name:"App", status:"draft", chainId:42220, currentVersion:1, building:false, upgradeable:false },
    files:{},messages:[],versions:[],estimate:{buildMicro:60000,planMicro:0},assets:[],outdatedContracts:[],upgradableContracts:[],
    offerVerification:false,freePolicy:"verified",availableMicro:500000,jobs:[],
  } satisfies WorkspaceState;
  const posts: Record<string,unknown>[] = [];
  let creditAttempt = 0;
  vi.stubGlobal("fetch",vi.fn(async (url:string, init?:RequestInit) => {
    if(url.endsWith("/turns")){
      const body=JSON.parse(String(init?.body)) as Record<string,unknown>;
      posts.push(body);
      if(body.modelMode==="advanced") return Response.json({error:"model_mode_unavailable"},{status:409});
      if(++creditAttempt===1) return Response.json({error:"out_of_credits"},{status:402});
      if(creditAttempt===2) throw Error("Lost reply after topup");
      return Response.json({jobId:"same-admission"},{status:202});
    }
    return Response.json(initial);
  }));
  const { result }=renderHook(()=>useWorkspace(initial));
  act(()=>result.current.send("Build it","build",{modelMode:"advanced"}));
  await waitFor(()=>expect(result.current.qualityRecovery).toHaveLength(1));
  expect(posts).toHaveLength(1);
  act(()=>result.current.resendQuality?.(result.current.qualityRecovery![0].id,"auto"));
  await waitFor(()=>expect(result.current.pendingSend).toBe(true));
  await waitFor(()=>expect(result.current.qualityRecovery).toHaveLength(0));
  expect(posts).toHaveLength(2);
  expect(posts[1]).toMatchObject({prompt:"Build it",modelMode:"auto"});
  act(()=>result.current.sendPending());
  await waitFor(()=>expect(result.current.qualityRecovery).toHaveLength(1));
  expect(posts[2]).toMatchObject({prompt:"Build it",admissionKey:posts[1].admissionKey});
  act(()=>result.current.resendQuality?.(result.current.qualityRecovery![0].id,"fast"));
  await waitFor(()=>expect(posts).toHaveLength(4));
  expect(posts[3]).toMatchObject({prompt:"Build it",modelMode:"fast",admissionKey:posts[1].admissionKey});
  await waitFor(()=>expect(result.current.qualityRecovery).toHaveLength(0));
});


it("does not discard or overwrite an unrelated request waiting for credits", async () => {
  const initial={
    project:{id:"project-three",name:"App",status:"draft",chainId:42220,currentVersion:1,building:false,upgradeable:false},
    files:{},messages:[],versions:[],estimate:{buildMicro:60000,planMicro:0},assets:[],outdatedContracts:[],upgradableContracts:[],
    offerVerification:false,freePolicy:"verified",availableMicro:500000,jobs:[],
  } satisfies WorkspaceState;
  const posts: Record<string,unknown>[] = [];
  let toppedUp=false;
  vi.stubGlobal("fetch",vi.fn(async (url:string, init?:RequestInit) => {
    if(url.endsWith("/turns")){
      const body=JSON.parse(String(init?.body)) as Record<string,unknown>;
      posts.push(body);
      if(body.prompt==="Earlier message" && !toppedUp) return Response.json({error:"out_of_credits"},{status:402});
      if(body.modelMode==="advanced") return Response.json({error:"model_mode_unavailable"},{status:409});
      return Response.json({jobId:"accepted"},{status:202});
    }
    return Response.json(initial);
  }));
  const {result}=renderHook(()=>useWorkspace(initial));
  act(()=>result.current.send("Earlier message","build"));
  await waitFor(()=>expect(result.current.pendingSend).toBe(true));
  act(()=>result.current.send("Advanced request","build",{modelMode:"advanced"}));
  await waitFor(()=>expect(result.current.qualityRecovery).toHaveLength(1));
  expect(result.current.pendingSend).toBe(true);
  expect(result.current.needsCredits).toBe(true);
  act(()=>result.current.resendQuality?.(result.current.qualityRecovery![0].id,"fast"));
  expect(posts).toHaveLength(2);
  expect(result.current.qualityRecovery).toHaveLength(1);
  toppedUp=true;
  act(()=>result.current.sendPending());
  await waitFor(()=>expect(posts).toHaveLength(3));
  expect(posts[2]).toMatchObject({prompt:"Earlier message"});
  await waitFor(()=>expect(result.current.pendingSend).toBe(false));
  act(()=>result.current.resendQuality?.(result.current.qualityRecovery![0].id,"fast"));
  await waitFor(()=>expect(posts).toHaveLength(4));
  expect(posts[3]).toMatchObject({prompt:"Advanced request",modelMode:"fast"});
  await waitFor(()=>expect(result.current.qualityRecovery).toHaveLength(0));
});
