import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ ubi: vi.fn(), send: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("./use-claim-ubi", () => ({ useClaimUbi: () => mocks.ubi, UbiClaimError: class extends Error {} }));
vi.mock("./use-claim-checkin", () => ({ useSendCheckIn: () => mocks.send }));
import { ClaimTodayCard } from "./claim-today-card";

const status = { enabled: true, verified: true, claimedToday: false, streak: 2, freezes: 1, lifetimeDays: 2, level: "Spark", nextLevel: { name: "Maker", daysLeft: 5 }, todayCredits: 5 };
const serve = (s: object, post?: () => Response) =>
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => (init?.method === "POST" && post ? post() : Response.json(s))));
beforeEach(() => {
  vi.clearAllMocks();
  mocks.ubi.mockResolvedValue(undefined);
  mocks.send.mockResolvedValue({ hash: "0xabc" });
  sessionStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

it("shows nothing when Claim today is off", async () => {
  serve({ ...status, enabled: false });
  const { container } = render(<ClaimTodayCard />);
  await waitFor(() => expect(fetch).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
});

it("claims in order: G$, wallet check-in, then the server", async () => {
  serve(status, () => Response.json({ creditsMicro: 50_000, streak: 3, level: "Spark", chestCredits: 3, usedFreeze: false, earnedFreeze: false, poolEmpty: false }));
  render(<ClaimTodayCard />);
  await userEvent.click(await screen.findByRole("button", { name: /Claim today · \+5 credits/ }));
  expect(await screen.findByText(/Day 3\. \+5 credits\. Chest: 3 credits\./)).toBeInTheDocument();
  expect(mocks.ubi).toHaveBeenCalled();
  expect(mocks.send).toHaveBeenCalledWith("daily");
});

it("does not ask the server when the check-in did not go out", async () => {
  mocks.send.mockResolvedValue({ hash: null, reason: "error" });
  serve(status);
  render(<ClaimTodayCard />);
  await userEvent.click(await screen.findByRole("button", { name: /Claim today/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn't send your check-in");
  expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.filter((c) => c[1]?.method === "POST")).toHaveLength(0);
});

it("shows a claimed day as done", async () => {
  serve({ ...status, claimedToday: true });
  render(<ClaimTodayCard />);
  expect(await screen.findByRole("button", { name: "Claimed today" })).toBeDisabled();
});

it("says it plainly when the wallet has too little CELO", async () => {
  mocks.send.mockResolvedValue({ hash: null, reason: "low_celo" });
  serve(status);
  render(<ClaimTodayCard />);
  await userEvent.click(await screen.findByRole("button", { name: /Claim today/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("needs a little CELO");
});

it("retries the same check-in when the server was still confirming, never a second one", async () => {
  let calls = 0;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method !== "POST") return Response.json(status);
    calls += 1;
    return calls === 1 ? Response.json({ error: "chain_unavailable", message: "later" }, { status: 503 }) : Response.json({ creditsMicro: 20_000, streak: 1, level: "Spark", chestCredits: 0, usedFreeze: false, earnedFreeze: false, poolEmpty: false });
  }));
  render(<ClaimTodayCard />);
  await userEvent.click(await screen.findByRole("button", { name: /Claim today/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("later");
  await userEvent.click(screen.getByRole("button", { name: /Claim today/ }));
  expect(await screen.findByText(/Day 1\./)).toBeInTheDocument();
  expect(mocks.send).toHaveBeenCalledTimes(1);
  expect(mocks.ubi).toHaveBeenCalledTimes(1);
});
