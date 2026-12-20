import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ write: vi.fn(), balance: vi.fn(), switchChain: vi.fn() }));
vi.mock("viem", async (orig) => ({ ...(await orig<typeof import("viem")>()), createPublicClient: () => ({ getBalance: async () => mocks.balance(), getBlock: async () => ({ baseFeePerGas: BigInt(200e9) }), estimateMaxPriorityFeePerGas: async () => BigInt(1e9), waitForTransactionReceipt: async () => ({}) }), custom: vi.fn() }));
const wallet = "0x0000000000000000000000000000000000000001";
const claims = "0x0000000000000000000000000000000000000002";
const auth = { user: { wallet }, wallet: { address: wallet, chainId: 42220 }, switchChain: mocks.switchChain, getWalletClient: async () => ({ transport: {}, writeContract: mocks.write }) };
const current = { auth: auth as typeof auth };
vi.mock("@/lib/auth/context", () => ({ useAuth: () => current.auth }));
import { useClaimCheckIn } from "./use-claim-checkin";

const cover = vi.fn(async () => ({ result: "granted" }));
const serve = (claimsAddress: string | null) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => (url === "/api/credits/checkin-gas" ? Response.json(await cover()) : Response.json({ chains: [{ chainId: 42220, live: true, claims: claimsAddress }] }))),
  );
/** 65,000 gas at a 251 gwei fee cap (200 x 5/4 + 1 tip, D251): what one check-in needs in the wallet. */
const NEED = BigInt(65_000) * BigInt(251e9);
beforeEach(() => {
  vi.clearAllMocks();
  current.auth = auth;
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

// D244: every attempt says how it ended, so silent skips show up in the weekly report.
function reports() {
  const f = fetch as unknown as ReturnType<typeof vi.fn>;
  return f.mock.calls.filter(([url]) => url === "/api/credits/checkin-event").map(([, init]) => JSON.parse((init as RequestInit).body as string));
}
it("reports a confirmed check-in", async () => {
  serve(claims);
  const { result } = renderHook(() => useClaimCheckIn());
  expect(await result.current("approve")).toBe(true);
  expect(reports()).toEqual([expect.objectContaining({ kind: "approve", outcome: "confirmed", step: null })]);
});
it("reports where a check-in stopped when the fee can't be covered", async () => {
  serve(claims);
  mocks.balance.mockReturnValue(BigInt(0));
  cover.mockResolvedValueOnce({ result: "skipped" });
  const { result } = renderHook(() => useClaimCheckIn());
  await result.current("hello");
  expect(reports()).toEqual([expect.objectContaining({ kind: "hello", outcome: "skipped", step: "fee_cover" })]);
});
it("reports a refusal apart from an error", async () => {
  serve(claims);
  mocks.write.mockRejectedValueOnce(Object.assign(new Error("wrapped"), { cause: { code: 4001 } }));
  const { result } = renderHook(() => useClaimCheckIn());
  await result.current("hello");
  mocks.write.mockRejectedValueOnce(new Error("rpc down"));
  await result.current("hello");
  expect(reports()).toEqual([expect.objectContaining({ outcome: "refused", step: "send" }), expect.objectContaining({ outcome: "failed", step: "send" })]);
});

// D246: a check-in that starts says so, and one that hangs ends as "failed" at the step where it hung.
it("reports the start of a check-in that has no card of its own", async () => {
  serve(claims);
  const { result } = renderHook(() => useClaimCheckIn());
  await result.current("deploy");
  expect(reports()).toEqual([expect.objectContaining({ kind: "deploy", outcome: "shown" }), expect.objectContaining({ kind: "deploy", outcome: "confirmed" })]);
});
it("ends a hanging step as failed at that step", async () => {
  vi.useFakeTimers();
  try {
    serve(claims);
    mocks.switchChain.mockReturnValueOnce(new Promise(() => {}));
    current.auth = { ...auth, wallet: { address: wallet, chainId: 1 } };
    const { result } = renderHook(() => useClaimCheckIn());
    const done = result.current("deploy");
    await vi.advanceTimersByTimeAsync(61_000);
    expect(await done).toBe(false);
    expect(reports().at(-1)).toMatchObject({ kind: "deploy", outcome: "failed", step: "chain" });
  } finally {
    vi.useRealTimers();
  }
});
it("uses the wallet as it is when the check-in starts, not when the hook was made", async () => {
  serve(claims);
  current.auth = { ...auth, user: { wallet: "0x0000000000000000000000000000000000000009" }, wallet: null as unknown as typeof auth.wallet, ensureWallet: async () => ({ address: wallet, chainId: 42220 }) } as typeof auth;
  const { result, rerender } = renderHook(() => useClaimCheckIn());
  const check = result.current;
  current.auth = auth;
  rerender();
  expect(await check("deploy")).toBe(true);
  expect(mocks.write.mock.calls[0][0]).toMatchObject({ account: wallet });
});
