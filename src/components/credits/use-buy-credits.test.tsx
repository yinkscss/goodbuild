import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ refresh: vi.fn(), redeem: vi.fn(), save: vi.fn(), forget: vi.fn(), write: vi.fn(), allowance: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const router = { refresh: mocks.refresh };
vi.mock("viem", () => ({ createPublicClient: () => ({ readContract: async (a: { functionName: string }) => (a.functionName === "allowance" ? mocks.allowance() : BigInt(1000)), waitForTransactionReceipt: async () => ({}) }), custom: vi.fn(), encodeAbiParameters: () => "0xdata" }));
vi.mock("./pending-payments", () => ({ redeemTx: mocks.redeem, savePending: mocks.save, forgetPending: mocks.forget, retryPending: async () => 0 }));
const wallet = "0x0000000000000000000000000000000000000001";
const auth = { user: { wallet }, wallet: { address: wallet, chainId: 42220 }, getWalletClient: async () => ({ transport: {}, writeContract: mocks.write }) };
vi.mock("@/lib/auth/context", () => ({ useAuth: () => auth }));
import { AlreadySentError } from "@/lib/auth/already-sent";
import { useBuyCredits } from "./use-buy-credits";
const info = { chainId: 42220, live: true, contract: wallet as `0x${string}`, goodDollar: wallet as `0x${string}` };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.write.mockResolvedValue("0xhash");
  mocks.allowance.mockReturnValue(BigInt(1000));
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ quote: { buyer: wallet, gdAmount: "100", credits: "1000000", bonus: "100000", ref: "0xref", deadline: "123" }, signature: "0xsig" })));
});
afterEach(() => vi.unstubAllGlobals());
it("shows the settled bonus-inclusive payment and refreshes even if another reader credited first", async () => {
  mocks.redeem.mockResolvedValue({ kind: "credited", addedMicro: 1_100_000, balanceMicro: 1_750_000 });
  const { result } = renderHook(() => useBuyCredits(info));
  let ok: unknown;
  await act(async () => { ok = await result.current.buy(1_000_000); });
  expect(ok).toBe(true);
  expect(result.current.phase).toEqual({ name: "done", addedMicro: 1_100_000, balanceMicro: 1_750_000 });
  expect(mocks.save).toHaveBeenCalledWith(42220, "0xhash");
  expect(mocks.forget).toHaveBeenCalledWith("0xhash");
  expect(mocks.refresh).toHaveBeenCalledOnce();
});
it("keeps a sent payment recoverable when checking fails", async () => {
  mocks.redeem.mockResolvedValue({ kind: "failed" });
  const { result } = renderHook(() => useBuyCredits(info));
  await act(async () => { await result.current.buy(1_000_000); });
  expect(result.current.phase).toEqual({ name: "paid", hash: "0xhash" });
  expect(mocks.forget).not.toHaveBeenCalled();
});
it("does not claim nothing was charged if an unexpected error follows submission", async () => {
  mocks.redeem.mockRejectedValue(new Error("unexpected"));
  const { result } = renderHook(() => useBuyCredits(info));
  await act(async () => { await result.current.buy(1_000_000); });
  expect(result.current.phase).toEqual({ name: "paid", hash: "0xhash" });
});
it("pays with a direct buy call on the contract when G$ is already allowed", async () => {
  mocks.redeem.mockResolvedValue({ kind: "credited", addedMicro: 1, balanceMicro: 1 });
  const { result } = renderHook(() => useBuyCredits(info));
  await act(async () => { await result.current.buy(1_000_000); });
  expect(mocks.write).toHaveBeenCalledTimes(1);
  expect(mocks.write.mock.calls[0][0]).toMatchObject({ functionName: "buy", address: info.contract });
});
it("allows G$ once, then buys, when the allowance is short", async () => {
  mocks.allowance.mockReturnValue(BigInt(0));
  mocks.redeem.mockResolvedValue({ kind: "credited", addedMicro: 1, balanceMicro: 1 });
  const { result } = renderHook(() => useBuyCredits(info));
  await act(async () => { await result.current.buy(1_000_000); });
  expect(mocks.write.mock.calls.map((c) => c[0].functionName)).toEqual(["approve", "buy"]);
});
it("stops with nothing charged when the allowance is refused", async () => {
  mocks.allowance.mockReturnValue(BigInt(0));
  mocks.write.mockRejectedValueOnce(new Error("User rejected the request"));
  const { result } = renderHook(() => useBuyCredits(info));
  await act(async () => { await result.current.buy(1_000_000); });
  expect(mocks.write).toHaveBeenCalledTimes(1);
  expect(result.current.phase).toMatchObject({ name: "error", message: expect.stringContaining("Nothing was charged") });
});
it("falls back to transferAndCall when the allowance step fails for another reason", async () => {
  mocks.allowance.mockReturnValue(BigInt(0));
  mocks.write.mockRejectedValueOnce(new Error("method not supported"));
  mocks.redeem.mockResolvedValue({ kind: "credited", addedMicro: 1, balanceMicro: 1 });
  const { result } = renderHook(() => useBuyCredits(info));
  await act(async () => { await result.current.buy(1_000_000); });
  expect(mocks.write.mock.calls.map((c) => c[0].functionName)).toEqual(["approve", "transferAndCall"]);
});
it("falls back to transferAndCall when buy fails for a reason other than a refusal", async () => {
  mocks.write.mockRejectedValueOnce(new Error("execution reverted"));
  mocks.redeem.mockResolvedValue({ kind: "credited", addedMicro: 1, balanceMicro: 1 });
  const { result } = renderHook(() => useBuyCredits(info));
  await act(async () => { await result.current.buy(1_000_000); });
  expect(mocks.write.mock.calls.map((c) => c[0].functionName)).toEqual(["buy", "transferAndCall"]);
});
it("never pays a second way when the first payment may already be on its way (D272)", async () => {
  mocks.write.mockRejectedValueOnce(new AlreadySentError(new Error("already known")));
  const { result } = renderHook(() => useBuyCredits(info));
  await act(async () => { await result.current.buy(1_000_000); });
  expect(mocks.write).toHaveBeenCalledTimes(1);
  expect(result.current.phase).toMatchObject({ name: "error", message: expect.stringContaining("already sent this") });
});
it("never shows a wallet's raw error", async () => {
  mocks.write.mockRejectedValue(Object.assign(new Error("Boom. Request Arguments: data: 0xd0c93376"), { shortMessage: "Boom." }));
  const { result } = renderHook(() => useBuyCredits(info));
  await act(async () => { await result.current.buy(1_000_000); });
  expect(JSON.stringify(result.current.phase)).not.toContain("0xd0c93376");
});
