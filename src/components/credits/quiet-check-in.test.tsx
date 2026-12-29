import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const wallet = "0x00000000000000000000000000000000000000aa";
const mocks = vi.hoisted(() => ({ checkIn: vi.fn(), checked: vi.fn(), report: vi.fn(), running: vi.fn(), used: vi.fn(), path: "/home", auth: {} as Record<string, unknown> }));
vi.mock("next/navigation", () => ({ usePathname: () => mocks.path }));
vi.mock("@/lib/auth/context", () => ({ useAuth: () => mocks.auth }));
vi.mock("@/lib/auth/wallet-transactions", () => ({ walletUsedRecently: () => mocks.used() }));
vi.mock("./use-claim-checkin", () => ({ useClaimCheckIn: () => mocks.checkIn, hasCheckedIn: (w: string) => mocks.checked(w), reportCheckIn: mocks.report, checkInRunning: () => mocks.running() }));
import { CheckInCard } from "./check-in-card";
import { NOTICE_SECONDS, QuietCheckIn } from "./quiet-check-in";

const signedIn = (user: Record<string, unknown> = {}, w: Record<string, unknown> | null = {}) => {
  mocks.auth = { user: { wallet, walletKind: "embedded", verified: true, ...user }, wallet: w && { address: wallet, kind: "embedded", ...w } };
};
const status = (s: Record<string, unknown> = {}) => vi.stubGlobal("fetch", vi.fn(async () => Response.json({ verified: true, welcomeDone: true, checkedIn: false, ...s })));
const pass = (seconds: number) => act(async () => void (await vi.advanceTimersByTimeAsync(seconds * 1_000)));
const LONG = NOTICE_SECONDS * 3;
const card = () => screen.queryByRole("button", { name: "Count me in" });
let hidden = false;

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  window.localStorage.clear();
  mocks.path = "/home";
  mocks.checked.mockReturnValue(false);
  mocks.running.mockReturnValue(false);
  mocks.used.mockReturnValue(false);
  mocks.checkIn.mockResolvedValue(true);
  hidden = false;
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => (hidden ? "hidden" : "visible"));
  signedIn();
  status();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("says what will happen first, then checks in with no tap", async () => {
  render(<QuietCheckIn />);
  await pass(NOTICE_SECONDS);
  expect(screen.getByRole("status")).toHaveTextContent("Your wallet is adding you to the GoodDollar Builders board on Celo. The fee is usually under ₦1, and we pay it if you're short.");
  expect(mocks.checkIn).not.toHaveBeenCalled();
  await pass(1.5);
  expect(mocks.checkIn).toHaveBeenCalledExactlyOnceWith("hello");
  expect(screen.getByRole("status")).toHaveTextContent("Done.");
  await pass(5);
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
});

it("Not now sends nothing, and it doesn't ask again on the next visit", async () => {
  const { unmount } = render(<QuietCheckIn />);
  await pass(2);
  fireEvent.click(screen.getByRole("button", { name: "Not now" }));
  await pass(LONG);
  unmount();
  render(<QuietCheckIn />);
  await pass(LONG);
  expect(mocks.checkIn).not.toHaveBeenCalled();
});

it("a device that can't remember never sends, with or without Not now", async () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  const { unmount } = render(<QuietCheckIn />);
  await pass(2);
  fireEvent.click(screen.getByRole("button", { name: "Not now" }));
  await pass(LONG);
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
  unmount();
  render(<QuietCheckIn />);
  await pass(LONG);
  expect(mocks.checkIn).not.toHaveBeenCalled();
});

it.each<[string, () => unknown]>([
  ["someone not verified", () => signedIn({ verified: false })],
  ["a wallet that asks every time", () => signedIn({ walletKind: "external" }, { kind: "external" })],
  ["a wallet that isn't back yet", () => signedIn({}, null)],
  ["a different wallet", () => signedIn({}, { address: "0x00000000000000000000000000000000000000bb" })],
  ["someone checked in on this device", () => mocks.checked.mockReturnValue(true)],
  ["someone checked in on another device", () => status({ checkedIn: true })],
  ...["/home/daily", "/home/hackathon", "/home/referrals", "/credits", "/hackathon", "/p/abc", "/settings", "/deployments"].map((p): [string, () => unknown] => [`someone on ${p}`, () => (mocks.path = p)]),
])("leaves %s alone", async (_, set) => {
  set();
  render(<QuietCheckIn />);
  await pass(LONG);
  expect(mocks.checkIn).not.toHaveBeenCalled();
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
});

it.each([
  ["another check-in finished meanwhile", () => mocks.checked.mockReturnValue(true)],
  ["another check-in is running", () => mocks.running.mockReturnValue(true)],
  ["the wallet was just used", () => mocks.used.mockReturnValue(true)],
])("doesn't send when %s", async (_, change) => {
  render(<QuietCheckIn />);
  await pass(3);
  change();
  await pass(LONG);
  expect(mocks.checkIn).not.toHaveBeenCalled();
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
});

it("leaving for a project before it sends stops it", async () => {
  const { rerender } = render(<QuietCheckIn />);
  await pass(2);
  mocks.path = "/p/abc";
  rerender(<QuietCheckIn />);
  await pass(LONG);
  expect(mocks.checkIn).not.toHaveBeenCalled();
});

it("counts only time the notice can be seen: not a hidden tab, not under an open window", async () => {
  render(<QuietCheckIn />);
  await pass(4);
  hidden = true;
  await pass(LONG);
  hidden = false;
  const dialog = document.body.appendChild(document.createElement("div"));
  dialog.setAttribute("role", "dialog");
  await pass(LONG);
  expect(mocks.checkIn).not.toHaveBeenCalled();
  dialog.remove();
  await pass(NOTICE_SECONDS);
  expect(mocks.checkIn).not.toHaveBeenCalled(); // a full countdown again
  await pass(2);
  expect(mocks.checkIn).toHaveBeenCalledTimes(1);
});

it("tries once, and only then does the card ask", async () => {
  mocks.checkIn.mockResolvedValue(false);
  const before = render(<CheckInCard />);
  await pass(10);
  expect(card()).toBeNull();
  before.unmount();
  const first = render(<QuietCheckIn />);
  await pass(LONG);
  first.unmount();
  render(<QuietCheckIn />);
  await pass(LONG);
  expect(mocks.checkIn).toHaveBeenCalledTimes(1);
  render(<CheckInCard />);
  await pass(1);
  expect(card()).toBeInTheDocument();
});

it("the card still asks an email wallet that didn't come back, and on pages where the quiet one doesn't run", async () => {
  signedIn({}, null);
  const { unmount } = render(<CheckInCard />);
  await pass(4);
  expect(card()).toBeNull(); // the wallet may still be coming back
  await pass(5);
  expect(card()).toBeInTheDocument();
  unmount();
  signedIn();
  mocks.path = "/home/hackathon";
  render(<CheckInCard />);
  await pass(1);
  expect(card()).toBeInTheDocument();
});
