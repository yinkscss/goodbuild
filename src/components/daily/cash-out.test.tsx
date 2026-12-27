import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/lib/auth/context", () => ({ useAuth: () => ({}) }));

import { CashOutView, type CashOutHandlers, type CashOutState, type GoodCashSummary, type PaycrestSummary } from "./cash-out";

const account = { institution: "GTBINGLA", institutionName: "GTBank", last4: "7890", accountName: "ADA OBI" };
const summary: PaycrestSummary = { open: true, account, balanceGd: 52_000, balanceNaira: 7_980, cashable: 7_100, minNaira: 1_000, ngnPerGd: 0.1535, airtime: true };
const noop = () => {};
const H: CashOutHandlers = { onAddBank: noop, onConfirmName: noop, onChangeBank: noop, onAmount: noop, onAmountG: noop, onToggleEdit: noop, onCashOut: noop, onRetry: noop, onClose: noop, onAirtime: noop };

it("explains the shortfall when fees and rounding leave less than the minimum (D268)", () => {
  // ₦850 is over ₦780, but only ₦700 of it can go out.
  render(<CashOutView state={{ kind: "ready", summary: { ...summary, balanceNaira: 850, cashable: 700, minNaira: 780 }, amount: 700, editing: false }} h={H} airtime />);
  expect(screen.getByText("Cash out opens at ₦889")).toBeInTheDocument();
  expect(screen.getByText(/About ₦39 to go/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Cash out ₦/ })).toBeNull();
});

describe("the airtime entry in the cash-out sheet", () => {
  it("shows when airtime is on, opens the airtime step, and never names the provider", async () => {
    const onAirtime = vi.fn();
    const { container } = render(<CashOutView state={{ kind: "ready", summary, amount: 7_100, editing: false }} h={{ ...H, onAirtime }} airtime />);
    await userEvent.click(screen.getByRole("button", { name: /Buy airtime/ }));
    expect(onAirtime).toHaveBeenCalled();
    expect(container.textContent).not.toMatch(/jara/i);
  });

  it("shows even while cash out itself is closed, and when the balance is short", () => {
    const states: CashOutState[] = [{ kind: "closed" }, { kind: "ready", summary: { ...summary, balanceNaira: 640, cashable: 500 }, amount: 500, editing: false }];
    for (const state of states) {
      const { unmount } = render(<CashOutView state={state} h={H} airtime />);
      expect(screen.getByRole("button", { name: /Buy airtime/ })).toBeInTheDocument();
      unmount();
    }
  });

  it("is absent when the server has airtime off, and while loading or cashing out", () => {
    const states: Array<[CashOutState, boolean]> = [
      [{ kind: "ready", summary: { ...summary, airtime: false }, amount: 7_100, editing: false }, false],
      [{ kind: "loading" }, true],
      [{ kind: "progress", step: "sending", amount: 7_100, account }, true],
    ];
    for (const [state, airtime] of states) {
      const { unmount } = render(<CashOutView state={state} h={H} airtime={airtime} />);
      expect(screen.queryByRole("button", { name: /Buy airtime/ })).toBeNull();
      unmount();
    }
  });
});

const gc: GoodCashSummary = { provider: "goodcash", open: true, account, balanceGd: 52_000, balanceNaira: 7_982, ngnPerGd: 0.1535, minimumG: 5_050, maximumG: 200_000, defaultAmountG: 52_000, openAtNaira: 776, active: null, airtime: true };
const quote = {
  amountG: 52_000, naira: 6_281, feePercent: 1, expiresAt: "2099-01-01T00:00:00.000Z", enough: true, minimumG: 5_050,
  fees: [
    { key: "gooddollar_contribution", label: "GoodDollar exit contribution (10%)", naira: 798 },
    { key: "goodcash_fee", label: "Service fee (1%)", naira: 72 },
    { key: "payout_fee", label: "Bank transfer fee", naira: 31 },
  ],
};

describe("the streak cash-out sheet (D210)", () => {
  it("shows every fee line with its naira, then what the bank gets, and names GoodCash only in its \"Powered by\" line (D227)", async () => {
    const onCashOut = vi.fn();
    const { container } = render(<CashOutView state={{ kind: "ready-gc", summary: gc, amountG: 52_000, quote, quoting: false, editing: false }} h={{ ...H, onCashOut }} airtime />);
    for (const f of quote.fees) expect(screen.getByText(f.label)).toBeInTheDocument();
    expect(container.textContent).toContain("−₦798");
    expect(container.textContent).toContain("−₦72");
    expect(container.textContent).toContain("−₦31");
    expect(container.textContent).toContain("₦6,281");
    expect(container.textContent?.replace("Powered by GoodCash", "")).not.toMatch(/goodcash|paycrest|jara/i);
    await userEvent.click(screen.getByRole("button", { name: /Cash out ₦6,281/ }));
    expect(onCashOut).toHaveBeenCalled();
  });

  it("disables the button while the quote loads, and when GoodCash says the amount is too small", () => {
    const { unmount } = render(<CashOutView state={{ kind: "ready-gc", summary: gc, amountG: 52_000, quote: null, quoting: true, editing: false }} h={H} airtime={false} />);
    expect(screen.getByRole("button", { name: /to GTBank/ })).toBeDisabled();
    unmount();
    render(<CashOutView state={{ kind: "ready-gc", summary: gc, amountG: 5_050, quote: { ...quote, enough: false }, quoting: false, editing: false }} h={H} airtime={false} />);
    expect(screen.getByRole("button", { name: /to GTBank/ })).toBeDisabled();
  });

  it("says when cash out opens until the minimum is reached", () => {
    render(<CashOutView state={{ kind: "ready-gc", summary: { ...gc, balanceGd: 4_170, balanceNaira: 640 }, amountG: 4_170, quote: null, quoting: false, editing: false }} h={H} airtime={false} />);
    expect(screen.getByText("Cash out opens at ₦776")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Cash out/ })).toBeNull();
  });

  it("offers a verify link for a lapsed face check, and a plain message for an expired order", () => {
    const { container, unmount } = render(<CashOutView state={{ kind: "ready-gc", summary: gc, amountG: 52_000, quote, quoting: false, editing: false, error: "Your GoodDollar face check has run out.", errorCode: "not_verified" }} h={H} airtime={false} />);
    expect(screen.getByRole("link", { name: /Verify again/ })).toHaveAttribute("href", "https://wallet.gooddollar.org");
    unmount();
    const r = render(<CashOutView state={{ kind: "progress", step: "expired", amount: 6_281, account }} h={H} airtime={false} />);
    expect(r.container.textContent).toMatch(/timed out/i);
    expect(container.textContent).not.toMatch(/goodcash/i);
  });
});

describe("no CELO for the network fee during Cash Out Week (D227)", () => {
  const gc: GoodCashSummary = { provider: "goodcash", open: true, account, balanceGd: 52_000, balanceNaira: 7_982, ngnPerGd: 0.1535, minimumG: 5_050, maximumG: 200_000, defaultAmountG: 52_000, openAtNaira: 776, active: null, airtime: false };
  const state: CashOutState = { kind: "ready-gc", summary: gc, amountG: 52_000, quote: null, quoting: false, editing: false, error: "Network fee needed.", errorCode: "needs_network_fee" };

  it("links GoodCash's help during the week", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse("2026-12-12T10:00:00Z"));
    render(<CashOutView state={state} h={H} airtime={false} />);
    expect(screen.getByRole("alert").textContent).toBe("You need a little CELO for the network fee. This week GoodCash pays it for you at goodcash.xyz.");
    expect(screen.getByRole("link", { name: "goodcash.xyz" })).toHaveAttribute("href", "https://goodcash.xyz");
    vi.useRealTimers();
  });

  it("falls back to the usual message after the week", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse("2026-12-16T10:00:00Z"));
    render(<CashOutView state={state} h={H} airtime={false} />);
    expect(screen.getByRole("alert").textContent).toContain("Network fee needed.");
    expect(screen.queryByRole("link", { name: "goodcash.xyz" })).not.toBeInTheDocument();
    vi.useRealTimers();
  });
});

it("offers to check the same cash out again when it couldn't be confirmed, and never to send again (D272)", async () => {
  const onCheckAgain = vi.fn();
  render(<CashOutView state={{ kind: "progress", step: "converting", amount: 6_281, account, stopped: true }} h={{ ...H, onCheckAgain }} airtime={false} />);
  expect(screen.getByText(/don't cash out again/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /Check again/ }));
  expect(onCheckAgain).toHaveBeenCalledOnce();
  expect(screen.queryByRole("button", { name: /Try again/ })).toBeNull();
});
