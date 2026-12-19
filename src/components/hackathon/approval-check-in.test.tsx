import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ checkIn: vi.fn(), report: vi.fn(), checked: vi.fn() }));
vi.mock("@/lib/auth/context", () => ({ useAuth: () => ({ user: { wallet: "0xABC" } }) }));
vi.mock("@/components/credits/use-claim-checkin", () => ({
  useClaimCheckIn: () => mocks.checkIn,
  reportCheckIn: mocks.report,
  hasCheckedIn: mocks.checked,
}));
import { ApprovalCheckIn } from "./approval-check-in";

// D244: approvers came, approved, and left without ever touching Celo, so the S5 dashboard couldn't count them.
beforeEach(() => {
  vi.clearAllMocks();
  mocks.checked.mockReturnValue(false);
  mocks.checkIn.mockResolvedValue(true);
});

it("stays hidden until an approval is saved", () => {
  render(<ApprovalCheckIn approved={false} />);
  expect(screen.queryByText("Record it")).toBeNull();
  expect(mocks.report).not.toHaveBeenCalled();
});

it("asks once after an approval and records it from the person's wallet", async () => {
  render(<ApprovalCheckIn approved />);
  expect(mocks.report).toHaveBeenCalledWith("approve", "shown");
  fireEvent.click(screen.getByText("Record it"));
  expect(await screen.findByText(/counted as a GoodBuild user/)).toBeTruthy();
  expect(mocks.checkIn).toHaveBeenCalledWith("approve");
});

it("isn't shown to someone who already checked in on this device", () => {
  mocks.checked.mockReturnValue(true);
  render(<ApprovalCheckIn approved />);
  expect(screen.queryByText("Record it")).toBeNull();
});

it("can be skipped, and says so when the wallet doesn't confirm", async () => {
  mocks.checkIn.mockResolvedValue(false);
  const { unmount } = render(<ApprovalCheckIn approved />);
  fireEvent.click(screen.getByText("Record it"));
  expect(await screen.findByRole("alert")).toBeTruthy();
  unmount();
  render(<ApprovalCheckIn approved />);
  fireEvent.click(screen.getByText("Not now"));
  expect(mocks.report).toHaveBeenCalledWith("approve", "snoozed");
  expect(screen.queryByText("Record it")).toBeNull();
});

it("after a FlowState vote, asks with its own words and records kind vote", async () => {
  render(<ApprovalCheckIn approved kind="vote" />);
  expect(mocks.report).toHaveBeenCalledWith("vote", "shown");
  expect(screen.getByText("One more tap: check in with GoodBuild")).toBeTruthy();
  fireEvent.click(screen.getByText("Record it"));
  expect(await screen.findByText(/counted as a GoodBuild user/)).toBeTruthy();
  expect(mocks.checkIn).toHaveBeenCalledWith("vote");
});
