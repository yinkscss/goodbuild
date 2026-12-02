import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ write: vi.fn(), balance: vi.fn(), switchChain: vi.fn() }));
vi.mock("viem", async (orig) => ({ ...(await orig<typeof import("viem")>()), createPublicClient: () => ({ getBalance: async () => mocks.balance(), waitForTransactionReceipt: async () => ({}) }), custom: vi.fn() }));
const wallet = "0x0000000000000000000000000000000000000001";
const claims = "0x0000000000000000000000000000000000000002";
const auth = { user: { wallet }, wallet: { address: wallet, chainId: 42220 }, switchChain: mocks.switchChain, getWalletClient: async () => ({ transport: {}, writeContract: mocks.write }) };
vi.mock("@/lib/auth/context", () => ({ useAuth: () => auth }));
import { useClaimCheckIn, useSendCheckIn } from "./use-claim-checkin";

const serve = (claimsAddress: string | null) => vi.stubGlobal("fetch", vi.fn(async () => Response.json({ chains: [{ chainId: 42220, live: true, claims: claimsAddress }] })));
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
it("skips the check-in when the wallet has too little CELO", async () => {
  serve(claims);
  mocks.balance.mockReturnValue(BigInt(0));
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
it("returns the confirmed transaction hash for Claim today", async () => {
  serve(claims);
  const { result } = renderHook(() => useSendCheckIn());
  expect(await result.current("daily")).toEqual({ hash: "0xhash" });
});
it("says why when the wallet has too little CELO or the person refuses", async () => {
  serve(claims);
  mocks.balance.mockReturnValue(BigInt(0));
  const low = renderHook(() => useSendCheckIn());
  expect(await low.result.current("daily")).toEqual({ hash: null, reason: "low_celo" });
  mocks.balance.mockReturnValue(BigInt(10) ** BigInt(17));
  mocks.write.mockRejectedValue(new Error("User rejected the request"));
  expect(await low.result.current("daily")).toEqual({ hash: null, reason: "refused" });
});
