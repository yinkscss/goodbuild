import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { AlreadySentError } from "@/lib/auth/already-sent";

const wallet = "0x00000000000000000000000000000000000000aa";
const mocks = vi.hoisted(() => ({ send: vi.fn(), auth: {} as Record<string, unknown> }));
vi.mock("@/lib/auth/context", () => ({ useAuth: () => mocks.auth }));
vi.mock("@/components/credits/use-claim-ubi", () => ({ useClaimUbi: () => async () => undefined }));
vi.mock("@/lib/auth/wallet-transactions", async (original) => ({ ...(await original<typeof import("@/lib/auth/wallet-transactions")>()), sendWalletTransaction: mocks.send }));
import { useDailyRun } from "./use-daily-run";

const calls: string[] = [];
let recovers: unknown[] = [];
beforeEach(() => {
  calls.length = 0;
  mocks.send.mockReset();
  localStorage.clear();
  const connected = { address: wallet, chainId: 42220, kind: "embedded" };
  mocks.auth = { user: { wallet }, wallet: connected, ensureWallet: async () => connected, getWalletClient: async () => ({}), switchChain: async () => undefined };
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    calls.push(url);
    if (url === "/api/daily/start") return Response.json({ projectId: "p1", jobId: null, note: null, slug: "app", name: "App" });
    if (url === "/api/daily/prepare") return Response.json({ to: wallet, data: "0xd0c93376", chainId: 42220 });
    if (url === "/api/daily/recover") return Response.json(recovers.shift() ?? { counted: false, pending: false });
    return Response.json({});
  }));
});
const run = async () => {
  const { result } = renderHook(() => useDailyRun());
  await act(async () => { await result.current.run({ day: 1, name: "App", changes: {} }); });
  return result.current;
};

it("counts the day when the wallet had already sent the build (D272)", async () => {
  mocks.send.mockRejectedValue(new AlreadySentError(new Error("already known")));
  recovers = [{ counted: false, pending: false }, { counted: true, projectId: "p1", streak: 4, naira: 0, url: "https://app.example", reward: { status: "confirmed", amountGd: 100 } }];
  const state = await run();
  expect(state.error).toBeNull();
  expect(state.result).toMatchObject({ projectId: "p1", streak: 4 });
  expect(mocks.send).toHaveBeenCalledTimes(1);
  expect(calls).not.toContain("/api/daily/complete");
});

it("never shows a wallet's raw error, which holds the whole transaction", async () => {
  recovers = [];
  mocks.send.mockRejectedValue(Object.assign(new Error("Nonce provided for the transaction is lower. Request Arguments: data: 0xd0c93376"), { shortMessage: "Nonce provided for the transaction is lower." }));
  const state = await run();
  expect(state.error).toMatch(/Tap Try again/);
  expect(state.error).not.toMatch(/0x|nonce/i);
  expect(state.steps.find((s) => s.key === "live")?.state).toBe("failed");
});
