import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const wallet = "0x00000000000000000000000000000000000000aa";
const mocks = vi.hoisted(() => ({ checkIn: vi.fn(), checked: vi.fn(), report: vi.fn(), path: "/home", auth: {} as Record<string, unknown> }));
vi.mock("next/navigation", () => ({ usePathname: () => mocks.path }));
vi.mock("@/lib/auth/context", () => ({ useAuth: () => mocks.auth }));
vi.mock("./use-claim-checkin", () => ({ useClaimCheckIn: () => mocks.checkIn, hasCheckedIn: (w: string) => mocks.checked(w), reportCheckIn: mocks.report }));
import { CheckInCard } from "./check-in-card";
import { NOTICE_MS, QuietCheckIn } from "./quiet-check-in";

const signedIn = (user: Record<string, unknown> = {}, w: Record<string, unknown> | null = {}) => {
  mocks.auth = { user: { wallet, walletKind: "embedded", verified: true, ...user }, wallet: w && { address: wallet, kind: "embedded", ...w } };
};
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  window.localStorage.clear();
  mocks.path = "/home";
  mocks.checked.mockReturnValue(false);
  mocks.checkIn.mockResolvedValue(true);
  signedIn();
});
afterEach(() => vi.useRealTimers());

it("says what will happen first, then checks in with no tap", async () => {
  render(<QuietCheckIn />);
  await pass(NOTICE_MS - 100);
  expect(screen.getByRole("status")).toHaveTextContent("Your wallet is adding you to the GoodDollar Builders board on Celo. The fee is under ₦1, and we pay it if you're short.");
  expect(mocks.checkIn).not.toHaveBeenCalled();
  await pass(200);
  expect(mocks.checkIn).toHaveBeenCalledExactlyOnceWith("hello");
  expect(screen.getByRole("status")).toHaveTextContent("Done.");
  await pass(5_000);
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
});

it("Not now sends nothing, and it doesn't ask again on the next visit", async () => {
  const { unmount } = render(<QuietCheckIn />);
  await pass(100);
  fireEvent.click(screen.getByRole("button", { name: "Not now" }));
  await pass(NOTICE_MS * 2);
  unmount();
  render(<QuietCheckIn />);
  await pass(NOTICE_MS * 2);
  expect(mocks.checkIn).not.toHaveBeenCalled();
});

it.each([
  ["someone not verified", () => signedIn({ verified: false })],
  ["a wallet that asks every time", () => signedIn({ walletKind: "external" }, { kind: "external" })],
  ["a wallet that isn't back yet", () => signedIn({}, null)],
  ["a different wallet", () => signedIn({}, { address: "0x00000000000000000000000000000000000000bb" })],
  ["someone already counted", () => mocks.checked.mockReturnValue(true)],
  ["someone building a day", () => (mocks.path = "/home/daily")],
  ["someone in a project", () => (mocks.path = "/p/abc")],
])("leaves %s alone", async (_, set) => {
  set();
  render(<QuietCheckIn />);
  await pass(NOTICE_MS * 2);
  expect(mocks.checkIn).not.toHaveBeenCalled();
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
});

it("leaving for a project before it sends stops it", async () => {
  const { rerender } = render(<QuietCheckIn />);
  await pass(1_000);
  mocks.path = "/p/abc";
  rerender(<QuietCheckIn />);
  await pass(NOTICE_MS * 2);
  expect(mocks.checkIn).not.toHaveBeenCalled();
});

it("tries once, and only then does the card ask", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ verified: true, welcomeDone: true })));
  mocks.checkIn.mockResolvedValue(false);
  const card = render(<CheckInCard />);
  await pass(100);
  expect(screen.queryByRole("button", { name: "Count me in" })).toBeNull();
  card.unmount();
  const first = render(<QuietCheckIn />);
  await pass(NOTICE_MS + 100);
  first.unmount();
  render(<QuietCheckIn />);
  await pass(NOTICE_MS * 2);
  expect(mocks.checkIn).toHaveBeenCalledTimes(1);
  render(<CheckInCard />);
  await pass(100);
  expect(screen.getByRole("button", { name: "Count me in" })).toBeInTheDocument();
  vi.unstubAllGlobals();
});
