import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ checkIn: vi.fn(), checked: vi.fn() }));
const wallet = "0x00000000000000000000000000000000000000aa";
vi.mock("next/navigation", () => ({ usePathname: () => "/home" }));
vi.mock("@/lib/auth/context", () => ({ useAuth: () => ({ user: { wallet } }) }));
vi.mock("./use-claim-checkin", () => ({ useClaimCheckIn: () => mocks.checkIn, hasCheckedIn: (w: string) => mocks.checked(w), reportCheckIn: vi.fn() }));
import { CheckInCard } from "./check-in-card";

const status = (s: Record<string, unknown>) => vi.stubGlobal("fetch", vi.fn(async () => Response.json({ verified: true, welcomeDone: true, welcomeNeedsVote: true, ...s })));

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  mocks.checked.mockReturnValue(false);
  mocks.checkIn.mockResolvedValue(true);
});
afterEach(() => vi.unstubAllGlobals());

it("asks a verified person who hasn't checked in, and checks in on one tap", async () => {
  status({});
  render(<CheckInCard />);
  const button = await screen.findByRole("button", { name: "Count me in" });
  await act(async () => fireEvent.click(button));
  expect(mocks.checkIn).toHaveBeenCalledWith("hello");
  expect(await screen.findByRole("status")).toHaveTextContent("You're on the board");
});

it("stays hidden for someone not verified, someone whose vote is still to come, or someone already checked in", async () => {
  status({ verified: false });
  const { unmount } = render(<CheckInCard />);
  await act(async () => {});
  expect(screen.queryByRole("button")).toBeNull();
  unmount();

  status({ welcomeDone: false });
  const second = render(<CheckInCard />);
  await act(async () => {});
  expect(screen.queryByRole("button")).toBeNull();
  second.unmount();

  mocks.checked.mockReturnValue(true);
  status({});
  render(<CheckInCard />);
  await act(async () => {});
  expect(screen.queryByRole("button")).toBeNull();
});

it("says so plainly when the wallet doesn't confirm, and Not now hides it for a week", async () => {
  status({});
  mocks.checkIn.mockResolvedValue(false);
  const { unmount } = render(<CheckInCard />);
  const button = await screen.findByRole("button", { name: "Count me in" });
  await act(async () => fireEvent.click(button));
  expect(await screen.findByRole("alert")).toHaveTextContent("didn't confirm");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Not now" })));
  expect(screen.queryByRole("button")).toBeNull();
  unmount();
  render(<CheckInCard />);
  await act(async () => {});
  expect(screen.queryByRole("button")).toBeNull();
});
