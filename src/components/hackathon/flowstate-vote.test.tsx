import * as React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AuthContextProvider, unconfiguredAuth } from "@/lib/auth/context";
import { FlowstateVote } from "./flowstate-vote";
import {
  FLOWSTATE_COUNCIL,
  GOODBUILDIT_RECIPIENT,
} from "@/lib/flowstate/config";
const wallet = "0x1111111111111111111111111111111111111111";
const hash = "0x" + "a".repeat(64);
const status = {
  verified: true,
  registered: true,
  votingPower: "10",
  allocated: "0",
  available: "10",
  support: "0",
  partnerSupport: "0",
  partnerActive: true,
  spreadLeft: null,
  spreadFull: false,
};
const review = {
  ...status,
  votes: [{ recipient: GOODBUILDIT_RECIPIENT as string, amount: "10" }],
  gas: "100000",
  maxFeePerGas: "2000000000",
  maxPriorityFeePerGas: "1000000000",
  feeCapWei: "200000000000000",
};
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});
function setup() {
  const client = {
    getAddresses: vi.fn(async () => [wallet]),
    signMessage: vi.fn(),
    writeContract: vi.fn(async () => hash),
  };
  const onConfirmed = vi.fn();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      let data = status;
      if (body?.action === "move_all") data = review;
      if (body?.action === "confirm") data = { ...status, available: "0", support: "10" };
      return new Response(JSON.stringify(data));
    }),
  );
  render(
    <AuthContextProvider
      value={{
        ...unconfiguredAuth,
        user: { id: "u", wallet, walletKind: "embedded", verified: true },
        wallet: { address: wallet as `0x${string}`, chainId: 42220, kind: "embedded", label: "Email wallet" },
        switchChain: vi.fn(),
        getWalletClient: vi.fn(async () => client as never),
      }}
    >
      <FlowstateVote onConfirmed={onConfirmed} />
    </AuthContextProvider>,
  );
  return { client, onConfirmed };
}
it("votes with one tap: Celo first, then every point to GoodBuildIt, then confirms", async () => {
  const { client, onConfirmed } = setup();
  await userEvent.click(screen.getByRole("button", { name: "Vote here with your wallet" }));
  await screen.findByText("✓ Thank you for voting!");
  // No slider, no amounts to choose.
  expect(screen.queryByRole("slider")).not.toBeInTheDocument();
  const prepares = vi.mocked(fetch).mock.calls
    .map(([, init]) => (init?.body ? JSON.parse(String(init.body)) : null))
    .filter((b) => b?.action === "move_all");
  expect(prepares).toEqual([{ action: "move_all" }]);
  expect(client.writeContract).toHaveBeenCalledWith(
    expect.objectContaining({
      address: FLOWSTATE_COUNCIL,
      functionName: "vote",
      args: [
        [
          { recipient: GOODBUILDIT_RECIPIENT, amount: BigInt(10) },
        ],
      ],
      gas: BigInt(100000),
    }),
  );
  expect(client.signMessage).not.toHaveBeenCalled();
  expect(onConfirmed).toHaveBeenCalledOnce();
});
it("recovers from a persisted reverted transaction without marking a vote confirmed", async () => {
  localStorage.setItem(`gb:flowstate:pending:${wallet}`, hash);
  const { client, onConfirmed } = setup();
  const fetcher = vi.fn(async (_url, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    return body?.action === "confirm"
      ? new Response(
          JSON.stringify({
            message: "The vote reverted. Refresh and try again.",
          }),
          { status: 410 },
        )
      : new Response(JSON.stringify(status));
  });
  vi.stubGlobal("fetch", fetcher);
  await userEvent.click(
    screen.getByRole("button", { name: "Vote here with your wallet" }),
  );
  await screen.findByText(/The vote reverted/);
  expect(localStorage.getItem(`gb:flowstate:pending:${wallet}`)).toBeNull();
  expect(
    screen.queryByRole("button", { name: "Check confirmation" }),
  ).not.toBeInTheDocument();
  expect(client.writeContract).not.toHaveBeenCalled();
  expect(onConfirmed).not.toHaveBeenCalled();
});
it("turns voting on and then votes, all from one tap", async () => {
  const client = {
    getAddresses: vi.fn(async () => [wallet]),
    signMessage: vi.fn(async () => "0x" + "a".repeat(130)),
    writeContract: vi.fn(async () => hash),
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      if (body?.action === "eligibility") return new Response(JSON.stringify(status));
      if (body?.action === "move_all") return new Response(JSON.stringify(review));
      if (body?.action === "confirm") return new Response(JSON.stringify({ ...status, support: "10" }));
      return new Response(JSON.stringify({ ...status, registered: false, votingPower: "0", available: "0" }));
    }),
  );
  render(
    <AuthContextProvider
      value={{
        ...unconfiguredAuth,
        user: { id: "u", wallet, walletKind: "embedded", verified: true },
        wallet: { address: wallet as `0x${string}`, chainId: 42220, kind: "embedded", label: "Email wallet" },
        switchChain: vi.fn(),
        getWalletClient: vi.fn(async () => client as never),
      }}
    >
      <FlowstateVote />
    </AuthContextProvider>,
  );
  await userEvent.click(screen.getByRole("button", { name: "Vote here with your wallet" }));
  await screen.findByText("✓ Thank you for voting!");
  expect(client.signMessage).toHaveBeenCalledOnce();
  expect(client.writeContract).toHaveBeenCalledOnce();
});
it("sends someone who isn't verified to the verify step, without touching the wallet", async () => {
  const client = { getAddresses: vi.fn(async () => [wallet]), signMessage: vi.fn(), writeContract: vi.fn() };
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ...status, verified: false, registered: false, available: "0" }))));
  render(
    <AuthContextProvider
      value={{ ...unconfiguredAuth, user: { id: "u", wallet, walletKind: "embedded", verified: false }, switchChain: vi.fn(), getWalletClient: vi.fn(async () => client as never) }}
    >
      <FlowstateVote verifyHref="/r/ABCD2345" />
    </AuthContextProvider>,
  );
  await userEvent.click(screen.getByRole("button", { name: "Vote here with your wallet" }));
  const link = await screen.findByRole("link", { name: "Verify with GoodDollar first" });
  expect(link).toHaveAttribute("href", "/r/ABCD2345");
  expect(client.signMessage).not.toHaveBeenCalled();
  expect(client.writeContract).not.toHaveBeenCalled();
});
it("never asks someone who already used every vote to vote again: it confirms the vote on opening", async () => {
  const client = { getAddresses: vi.fn(async () => [wallet]), signMessage: vi.fn(), writeContract: vi.fn() };
  const fetcher = vi.fn(async (_url, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    const spent = { ...status, allocated: "10", available: "0", support: "10" };
    return new Response(JSON.stringify(body?.action === "existing" ? { ...spent, hash: null } : spent));
  });
  vi.stubGlobal("fetch", fetcher);
  const onConfirmed = vi.fn();
  render(
    <AuthContextProvider
      value={{
        ...unconfiguredAuth,
        user: { id: "u", wallet, walletKind: "embedded", verified: true },
        wallet: { address: wallet as `0x${string}`, chainId: 42220, kind: "embedded", label: "Email wallet" },
        switchChain: vi.fn(),
        getWalletClient: vi.fn(async () => client as never),
      }}
    >
      <FlowstateVote onConfirmed={onConfirmed} />
    </AuthContextProvider>,
  );
  await userEvent.click(screen.getByRole("button", { name: "Vote here with your wallet" }));
  await screen.findByText("✓ Thank you for voting!");
  expect(client.writeContract).not.toHaveBeenCalled();
  expect(onConfirmed).toHaveBeenCalledOnce();
});

it("an earlier partial vote doesn't stop the tap: every point is cast", async () => {
  const { client } = setup();
  const remaining = { ...status, allocated: "1", available: "9", support: "1" };
  const fetcher = vi.fn(async (_url, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (body?.action === "move_all") return new Response(JSON.stringify({ ...review, ...remaining }));
    if (body?.action === "confirm") return new Response(JSON.stringify({ ...remaining, available: "0", support: "10" }));
    return new Response(JSON.stringify(remaining));
  });
  vi.stubGlobal("fetch", fetcher);
  await userEvent.click(screen.getByRole("button", { name: "Vote here with your wallet" }));
  await screen.findByText("You have no votes left right now.");
  expect(fetcher.mock.calls.map(([, init]) => (init?.body ? JSON.parse(String(init.body)).action : "status"))).not.toContain("existing");
  expect(client.writeContract).toHaveBeenCalledTimes(1);
  expect(client.writeContract).toHaveBeenLastCalledWith(expect.objectContaining({
    args: [[
      { recipient: GOODBUILDIT_RECIPIENT, amount: BigInt(10) },
    ]],
  }));
});

it("lets a voter give points that appear later with one more tap", async () => {
  const { client } = setup();
  const spent = { ...status, allocated: "10", available: "0", support: "10" };
  let current: typeof status = spent;
  vi.stubGlobal("fetch", vi.fn(async (_url, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (body?.action === "existing") return new Response(JSON.stringify({ ...spent, hash: null }));
    if (body?.action === "move_all") return new Response(JSON.stringify({ ...review, ...current, votes: [{ recipient: GOODBUILDIT_RECIPIENT, amount: "12" }] }));
    if (body?.action === "confirm") return new Response(JSON.stringify({ ...current, available: "0", support: "12" }));
    return new Response(JSON.stringify(current));
  }));
  await userEvent.click(screen.getByRole("button", { name: "Vote here with your wallet" }));
  await screen.findByText("You have no votes left right now.");
  expect(client.writeContract).not.toHaveBeenCalled();
  // More voting power arrives (FlowState can raise it); the dialog offers the rest on reopen.
  current = { ...spent, votingPower: "12", available: "2" };
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  await userEvent.click(screen.getByRole("button", { name: "✓ Vote confirmed" }));
  await waitFor(() => expect(client.writeContract).toHaveBeenCalledTimes(1));
  expect(client.writeContract).toHaveBeenLastCalledWith(expect.objectContaining({
    args: [[
      { recipient: GOODBUILDIT_RECIPIENT, amount: BigInt(12) },
    ]],
  }));
});

it("hides the result until existing support has finished checking", async () => {
  setup();
  let resolveExisting!: (value: Response) => void;
  const existing = new Promise<Response>((resolve) => { resolveExisting = resolve; });
  const spent = { ...status, allocated: "10", available: "0", support: "10" };
  const fetcher = vi.fn(async (_url, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (body?.action === "existing") return existing;
    return new Response(JSON.stringify(spent));
  });
  vi.stubGlobal("fetch", fetcher);
  await userEvent.click(screen.getByRole("button", { name: "Vote here with your wallet" }));
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  expect(screen.queryByText("✓ Thank you for voting!")).not.toBeInTheDocument();
  resolveExisting(new Response(JSON.stringify({ ...spent, hash: null })));
  await screen.findByText("✓ Thank you for voting!");
});

const vote = () => userEvent.click(screen.getByRole("button", { name: "Vote here with your wallet" }));

const OTHER = "0x2222222222222222222222222222222222222222";
/** A ballot whose 10 points all sit on another project (D262), with the server's plan for it. */
function votedElsewhere(votes: { recipient: string; amount: string }[], over: Partial<typeof status> = {}) {
  const elsewhere = { ...status, allocated: "10", available: "0", ...over };
  vi.stubGlobal("fetch", vi.fn(async (_url, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (body?.action === "move_all") return new Response(JSON.stringify({ ...review, ...elsewhere, votes }));
    if (body?.action === "confirm") return new Response(JSON.stringify({ ...elsewhere, support: "10" }));
    return new Response(JSON.stringify(elsewhere));
  }));
}

it.each([["no points left", {}], ["a full ballot", { spreadLeft: 0, spreadFull: true }]])("moves votes given to other projects in one tap: %s (D262)", async (_name, over) => {
  const { client, onConfirmed } = setup();
  votedElsewhere([{ recipient: OTHER, amount: "0" }, { recipient: GOODBUILDIT_RECIPIENT, amount: "10" }], over as never);
  // Said before the tap, because an email wallet may sign without asking.
  expect(screen.getByText(/including any you gave to other projects/)).toBeVisible();
  await vote();
  await screen.findByText("✓ Thank you for voting!");
  expect(client.writeContract).toHaveBeenCalledWith(expect.objectContaining({
    args: [[{ recipient: OTHER, amount: BigInt(0) }, { recipient: GOODBUILDIT_RECIPIENT, amount: BigInt(10) }]],
  }));
  expect(onConfirmed).toHaveBeenCalledOnce();
});

it("never asks the wallet to sign a vote that gives another project points (D262)", async () => {
  const { client } = setup();
  votedElsewhere([{ recipient: OTHER, amount: "1" }, { recipient: GOODBUILDIT_RECIPIENT, amount: "9" }]);
  await vote();
  await screen.findByText(/couldn’t prepare your vote/);
  expect(client.writeContract).not.toHaveBeenCalled();
});
