import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { decodeAbiParameters, parseEther } from "viem";

const HASH = `0x${"ab".repeat(32)}`;
const m = vi.hoisted(() => ({ write: vi.fn(), balance: vi.fn(), simulate: vi.fn(), receipt: vi.fn() }));
vi.mock("@/lib/auth/context", () => ({ useAuth: () => ({ ensureWallet: async () => ({ address: "0x2222222222222222222222222222222222222222", chainId: 42220 }), switchChain: vi.fn(), getWalletClient: async () => ({}) }) }));
vi.mock("@/lib/auth/wallet-transactions", () => ({ writeWalletContract: m.write }));
vi.mock("viem", async (original) => ({ ...(await original<typeof import("viem")>()), createPublicClient: () => ({ readContract: m.balance, simulateContract: m.simulate, waitForTransactionReceipt: m.receipt }) }));

import { TopUpForm, type TopUpStatus } from "./top-up-form";

const status: TopUpStatus = { buyer: "0x1111111111111111111111111111111111111111", availableUsd: 1.5, reservedUsd: 0, usdPerGd: 0.0001, minGd: 10_500, maxGd: 90_000 };
let recorded: string[];
let answers: string[];

beforeEach(() => {
  window.localStorage.clear();
  recorded = [];
  answers = ["waiting", "added"];
  m.balance.mockResolvedValue(parseEther("500000"));
  m.simulate.mockResolvedValue({});
  m.receipt.mockResolvedValue({ status: "success" });
  m.write.mockReset().mockResolvedValue(HASH);
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    if (init?.method !== "POST") return Response.json({ ...status, availableUsd: 6.5 });
    recorded.push(JSON.parse(String(init.body)).txHash);
    return Response.json({ status: answers.shift() ?? "waiting" });
  });
});
afterEach(() => vi.unstubAllGlobals());

const show = (over: Partial<React.ComponentProps<typeof TopUpForm>> = {}) => render(<TopUpForm setUp status={status} gateway="ready" pollMs={1} {...over} />);
async function buy(gd: string) {
  await userEvent.type(screen.getByLabelText(/G\$ to spend/), gd);
  await userEvent.click(screen.getByRole("button", { name: "Buy AI credits" }));
}

it("shows what the G$ buys, asks first, pays the vault for GoodBuild's wallet, and waits for the credits", async () => {
  show();
  await buy("50000");
  expect(screen.getByText(/You are about to pay/)).toHaveTextContent("50,000 G$ for about $5.00");
  expect(m.write).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Pay with G$" }));
  expect(await screen.findByText("Your AI credits were added.")).toBeInTheDocument();
  const { functionName, args } = m.write.mock.calls[0][2];
  expect(functionName).toBe("transferAndCall");
  expect(args.slice(0, 2)).toEqual(["0x4Dd0136b9aabD5823cf0F65d89e8fB882C660885", parseEther("50000")]);
  expect(decodeAbiParameters([{ type: "address" }], args[2])).toEqual([status.buyer]);
  expect(recorded).toEqual([HASH, HASH]);
  expect(window.localStorage.length).toBe(0);
  expect(screen.getByText("$6.50")).toBeInTheDocument();
});

it("refuses an amount the credits can't take, before the wallet opens", async () => {
  show();
  await buy("200000");
  expect(screen.getByRole("alert")).toHaveTextContent("The most the credits can take right now is 90,000 G$.");
  expect(screen.queryByRole("button", { name: "Pay with G$" })).toBeNull();
});

it("sends nothing when the wallet is short or GoodDollar would refuse", async () => {
  m.simulate.mockRejectedValue(new Error("revert"));
  show();
  await buy("50000");
  await userEvent.click(screen.getByRole("button", { name: "Pay with G$" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Nothing was sent");
  expect(m.write).not.toHaveBeenCalled();
});

it("finishes a payment whose page was closed, without paying again", async () => {
  window.localStorage.setItem("gb:ai-credits:pending", HASH);
  show();
  expect(await screen.findByText("Your AI credits were added.")).toBeInTheDocument();
  expect(m.write).not.toHaveBeenCalled();
});

it("says not to pay again when the credits take long", async () => {
  answers = [];
  window.localStorage.setItem("gb:ai-credits:pending", HASH);
  show();
  await waitFor(() => expect(screen.getByText(/Don't pay again/)).toBeInTheDocument());
  expect(screen.queryByRole("button", { name: "Buy AI credits" })).toBeNull();
  expect(window.localStorage.getItem("gb:ai-credits:pending")).toBe(HASH);
});

it("forgets a payment Celo refused, so the page isn't stuck on it", async () => {
  m.receipt.mockResolvedValue({ status: "reverted" });
  show();
  await buy("50000");
  await userEvent.click(screen.getByRole("button", { name: "Pay with G$" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("still in your wallet");
  expect(recorded).toEqual([]);
  expect(window.localStorage.length).toBe(0);
  expect(screen.getByRole("button", { name: "Buy AI credits" })).toBeInTheDocument();
});

it("says when GoodDollar has the G$ but couldn't add the credits, and keeps the payment", async () => {
  answers = ["failed"];
  window.localStorage.setItem("gb:ai-credits:pending", HASH);
  show();
  expect(await screen.findByText(/couldn't add the credits/)).toBeInTheDocument();
  expect(window.localStorage.getItem("gb:ai-credits:pending")).toBe(HASH);
});

it("says so when it isn't set up, is full, or can't be read", () => {
  const a = show({ setUp: false });
  expect(screen.getByText(/aren't set up/)).toBeInTheDocument();
  a.unmount();
  const b = show({ status: { ...status, maxGd: 0 } });
  expect(screen.getByText(/The credits are full/)).toBeInTheDocument();
  b.unmount();
  show({ status: null, gateway: "down" });
  expect(screen.getByText(/couldn't read the credits/)).toBeInTheDocument();
});

it("says to type an amount instead of a greyed-out button when the box is empty", async () => {
  show();
  expect(screen.getByPlaceholderText("Type an amount")).toHaveValue("");
  await userEvent.click(screen.getByRole("button", { name: "Buy AI credits" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Type how much G$ to spend first.");
  expect(m.write).not.toHaveBeenCalled();
});
