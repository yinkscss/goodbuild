import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const wallet = "0x00000000000000000000000000000000000000aa";
const mocks = vi.hoisted(() => ({ sends: [] as (() => void)[], chains: [] as number[] }));
vi.mock("@/lib/auth/context", () => ({ useAuth: () => ({ user: { wallet }, wallet: { address: wallet, chainId: 11142220 }, switchChain: async (id: number) => void mocks.chains.push(id), getWalletClient: async () => ({}) }) }));
vi.mock("@/lib/auth/wallet-transactions", () => ({ writeWalletContract: () => new Promise((r) => mocks.sends.push(() => r("0x1"))) }));
vi.mock("viem", async (original) => ({
  ...(await original<typeof import("viem")>()),
  createPublicClient: () => ({ getBlock: async () => ({ baseFeePerGas: BigInt(1) }), estimateMaxPriorityFeePerGas: async () => BigInt(1), getBalance: async () => BigInt(10) ** BigInt(20), waitForTransactionReceipt: async () => ({}) }),
}));
import { checkInRunning, useClaimCheckIn } from "./use-claim-checkin";

afterEach(() => vi.unstubAllGlobals());

it("three check-ins at once are sent one after another, and hello goes to mainnet even from the test network", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ chains: [{ chainId: 42220, claims: "0x01" }, { chainId: 11142220, claims: "0x02" }] })));
  const { result } = renderHook(() => useClaimCheckIn());
  const all = Promise.all([result.current("hello"), result.current("hello"), result.current("hello")]);
  for (let n = 1; n <= 3; n++) {
    await act(async () => void (await vi.waitFor(() => expect(mocks.sends).toHaveLength(n))));
    await act(async () => void (await new Promise((r) => setTimeout(r, 30))));
    expect(mocks.sends).toHaveLength(n);
    expect(checkInRunning()).toBe(true);
    mocks.sends[n - 1]();
  }
  expect(await all).toEqual([true, true, true]);
  expect(checkInRunning()).toBe(false);
  expect(new Set(mocks.chains)).toEqual(new Set([42220]));
});
