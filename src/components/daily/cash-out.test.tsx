import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/lib/auth/context", () => ({ useAuth: () => ({}) }));

import { CashOutView, type CashOutHandlers, type CashOutState, type Summary } from "./cash-out";

const account = { institution: "GTBINGLA", institutionName: "GTBank", last4: "7890", accountName: "ADA OBI" };
const summary: Summary = { open: true, account, balanceGd: 52_000, balanceNaira: 7_980, cashable: 7_100, minNaira: 1_000, ngnPerGd: 0.1535, airtime: true };
const noop = () => {};
const H: CashOutHandlers = { onAddBank: noop, onConfirmName: noop, onChangeBank: noop, onAmount: noop, onToggleEdit: noop, onCashOut: noop, onRetry: noop, onClose: noop, onAirtime: noop };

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
