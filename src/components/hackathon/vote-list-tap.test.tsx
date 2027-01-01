import * as React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AuthContextProvider, unconfiguredAuth } from "@/lib/auth/context";
import { VoteList } from "./vote-list";

// D250: approving is the on-chain tap. A "no" in the wallet saves nothing; a tap that stops on our side still saves the
// approval, without a hash; a confirmed tap is saved with its hash.
const tap = vi.hoisted(() => vi.fn());
vi.mock("@/components/credits/use-claim-checkin", async (original) => ({
  ...(await original<typeof import("@/components/credits/use-claim-checkin")>()),
  useClaimTap: () => tap,
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/hackathon/projects" }));
vi.mock("@/components/auth/send-gate", () => ({ useSendGate: () => ({ openConnect: vi.fn() }) }));
vi.mock("@/components/auth/use-goodid-verify", () => ({ useGoodIdVerify: () => ({ verify: vi.fn(), busy: false, note: null, showLinkGuide: false }) }));
vi.mock("./flowstate-vote", () => ({ FlowstateVote: () => <button>Support</button> }));

const id = "11111111-1111-4111-8111-111111111111";
const own = "22222222-2222-4222-8222-222222222222";
const entries = [
  { id, alias: "Ada", title: "Pay Pals", pitch: "Split bills.", liveUrl: "https://pay.example", sourceUrl: "", approvals: 2 },
  { id: own, alias: "Me", title: "My App", pitch: "Mine.", liveUrl: "https://me.example", sourceUrl: "", approvals: 0 },
];
const status = { max: 3, used: 0, entryIds: [], signedIn: true, verified: true, voted: true, ownEntryId: own };
const HASH = `0x${"ab".repeat(32)}`;
let request: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-20T12:00:00Z"));
  tap.mockReset();
  request = vi.fn(async (url: string, options?: RequestInit) => {
    const result = options?.method === "POST" ? { used: 1, max: 3, entryApprovals: 1 } : url.includes("votes") ? status : entries;
    return new Response(JSON.stringify(result));
  });
  vi.stubGlobal("fetch", request);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const posts = () => request.mock.calls.filter(([, o]) => (o as RequestInit | undefined)?.method === "POST").map(([, o]) => JSON.parse(String((o as RequestInit).body)));

async function approvePayPals() {
  render(
    <AuthContextProvider value={{ ...unconfiguredAuth, ready: true, user: null }}>
      <VoteList />
    </AuthContextProvider>,
  );
  await screen.findByText("Pay Pals");
  fireEvent.click(screen.getAllByRole("button", { name: /Add 1 approval/ })[0]);
}

it("saves nothing when the wallet says no", async () => {
  tap.mockResolvedValue({ ok: false, refused: true, step: "send" });
  await approvePayPals();
  expect(await screen.findByText(/Approving needs one tap in your wallet/)).toBeInTheDocument();
  expect(posts()).toHaveLength(0);
});

it("saves the approval without a hash when the tap stops on our side", async () => {
  tap.mockResolvedValue({ ok: false, refused: false, step: "fee_cover" });
  await approvePayPals();
  expect(await screen.findByText(/Approval added\./)).toBeInTheDocument();
  expect(posts()).toEqual([{ entryId: id }]);
});

it("saves the approval with its hash when the tap is confirmed", async () => {
  tap.mockResolvedValue({ ok: true, hash: HASH });
  await approvePayPals();
  expect(await screen.findByText(/Approval added and recorded on Celo/)).toBeInTheDocument();
  expect(tap).toHaveBeenCalledWith("approve");
  expect(posts()).toEqual([{ entryId: id, txHash: HASH }]);
});

it("never opens the wallet for the person's own project", async () => {
  render(
    <AuthContextProvider value={{ ...unconfiguredAuth, ready: true, user: null }}>
      <VoteList />
    </AuthContextProvider>,
  );
  await screen.findByText("My App");
  fireEvent.click(screen.getAllByRole("button", { name: /Add 1 approval/ })[1]);
  expect(await screen.findByText(/cannot approve your own project/)).toBeInTheDocument();
  expect(tap).not.toHaveBeenCalled();
  expect(posts()).toHaveLength(0);
});
