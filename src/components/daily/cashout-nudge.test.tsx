import { afterEach, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { CashOutWeekCard, NudgeOverride } from "./cashout-nudge";

const DURING = Date.parse("2026-12-12T10:00:00Z");
const AFTER = Date.parse("2026-12-15T23:00:00Z");
afterEach(() => vi.unstubAllGlobals());

const card = (canCashOut: boolean, verified: boolean, now = DURING) =>
  render(
    <NudgeOverride.Provider value={{ canCashOut, now }}>
      <CashOutWeekCard verified={verified} onCashOut={() => {}} />
    </NudgeOverride.Provider>,
  );

it("shows the ₦300 card to a verified person who can cash out, with GoodCash named (D227)", () => {
  card(true, true);
  expect(screen.getByText("Cash out your streak G$ to your bank. First cash out this week gets ₦300 extra.")).toBeInTheDocument();
  expect(screen.getByText("Powered by GoodCash")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Cash out/ })).toBeInTheDocument();
});

it("leaves the ₦300 out for someone who isn't verified", () => {
  const { container } = card(true, false);
  expect(screen.getByText("Cash out your streak G$ to your bank.")).toBeInTheDocument();
  expect(container.textContent).not.toMatch(/₦300/);
});

it("shows nothing to someone who can't cash out yet, and nothing after the week", () => {
  expect(card(false, true).container).toBeEmptyDOMElement();
  expect(card(true, true, AFTER).container).toBeEmptyDOMElement();
});

it("leaves the ₦300 out when the server says the face check has run out", () => {
  const { container } = render(
    <NudgeOverride.Provider value={{ canCashOut: true, bonus: false, now: DURING }}>
      <CashOutWeekCard verified onCashOut={() => {}} />
    </NudgeOverride.Provider>,
  );
  expect(container.textContent).not.toMatch(/₦300/);
});

it("opens the cash-out sheet", async () => {
  const onCashOut = vi.fn();
  render(
    <NudgeOverride.Provider value={{ canCashOut: true, now: DURING }}>
      <CashOutWeekCard verified onCashOut={onCashOut} />
    </NudgeOverride.Provider>,
  );
  await userEvent.click(screen.getByRole("button", { name: /Cash out/ }));
  expect(onCashOut).toHaveBeenCalled();
});

it("asks the server and shows nothing while waiting or when it says no", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(DURING);
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ canCashOut: false })));
  vi.stubGlobal("fetch", fetcher);
  const { container } = render(<CashOutWeekCard verified onCashOut={() => {}} />);
  expect(container).toBeEmptyDOMElement();
  await waitFor(() => expect(fetcher).toHaveBeenCalledWith("/api/cashout/nudge", expect.anything()));
  expect(container).toBeEmptyDOMElement();
  vi.useRealTimers();
});
