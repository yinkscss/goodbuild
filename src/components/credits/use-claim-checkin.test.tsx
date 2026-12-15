import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ write: vi.fn(), balance: vi.fn(), switchChain: vi.fn() }));
vi.mock("viem", async (orig) => ({ ...(await orig<typeof import("viem")>()), createPublicClient: () => ({ getBalance: async () => mocks.balance(), getBlock: async () => ({ baseFeePerGas: BigInt(200e9) }), estimateMaxPriorityFeePerGas: async () => BigInt(1e9), waitForTransactionReceipt: async () => ({}) }), custom: vi.fn() }));
const wallet = "0x0000000000000000000000000000000000000001";
const claims = "0x0000000000000000000000000000000000000002";
const auth = { user: { wallet }, wallet: { address: wallet, chainId: 42220 }, switchChain: mocks.switchChain, getWalletClient: async () => ({ transport: {}, writeContract: mocks.write }) };
vi.mock("@/lib/auth/context", () => ({ useAuth: () => auth }));
import { useClaimCheckIn } from "./use-claim-checkin";

const cover = vi.fn(async () => ({ result: "granted" }));
const serve = (claimsAddress: string | null) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => (url === "/api/credits/checkin-gas" ? Response.json(await cover()) : Response.json({ chains: [{ chainId: 42220, live: true, claims: claimsAddress }] }))),
  );
/** 65,000 gas at a 401 gwei fee cap: what one check-in needs in the wallet. */
const NEED = BigInt(65_000) * BigInt(401e9);
beforeEach(() => {
  vi.clearAllMocks();
  mocks.write.mockResolvedValue("0xhash");
  mocks.balance.mockReturnValue(BigInt(10) ** BigInt(17));
});
afterEach(() => vi.unstubAllGlobals());

it("sends claim(kind) to the claims contract from the person's wallet", async () => {
  serve(claims);
  const { result } = renderHook(() => useClaimCheckIn());
  expect(await result.current("refill")).toBe(true);
  expect(mocks.write.mock.calls[0][0]).toMatchObject({ functionName: "claim", address: claims, account: wallet });
});
it("does nothing when no claims contract is set", async () => {
  serve(null);
  const { result } = renderHook(() => useClaimCheckIn());
  expect(await result.current("refill")).toBe(false);
  expect(mocks.write).not.toHaveBeenCalled();
});
it("asks GoodBuild to cover the fee when the wallet is short, then checks in (D240)", async () => {
  serve(claims);
  mocks.balance.mockReturnValueOnce(NEED - BigInt(1));
  const { result } = renderHook(() => useClaimCheckIn());
  expect(await result.current("deploy")).toBe(true);
  expect(cover).toHaveBeenCalledTimes(1);
  expect(mocks.write).toHaveBeenCalledTimes(1);
});
it("doesn't ask for cover when the wallet already has enough", async () => {
  serve(claims);
  mocks.balance.mockReturnValue(NEED);
  const { result } = renderHook(() => useClaimCheckIn());
  expect(await result.current("verified")).toBe(true);
  expect(cover).not.toHaveBeenCalled();
});
it("skips the check-in when the fee can't be covered", async () => {
  serve(claims);
  mocks.balance.mockReturnValue(BigInt(0));
  cover.mockResolvedValueOnce({ result: "skipped" });
  const { result } = renderHook(() => useClaimCheckIn());
  expect(await result.current("refill")).toBe(false);
  expect(mocks.write).not.toHaveBeenCalled();
});
it("never throws when the person refuses", async () => {
  serve(claims);
  mocks.write.mockRejectedValue(new Error("User rejected the request"));
  const { result } = renderHook(() => useClaimCheckIn());
  expect(await result.current("refill")).toBe(false);
});
