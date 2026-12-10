import { expect, it } from "vitest";
import { CASH_OUT_WEEK_ENDS, cashOutWeekOn, nudgeText, walletLacksCelo } from "./cashout-week";

const END = Date.parse(CASH_OUT_WEEK_ENDS);

it("runs until 15 Dec 23:59:59 Lagos time and stops after (D227)", () => {
  expect(CASH_OUT_WEEK_ENDS).toBe("2026-12-15T22:59:59Z");
  expect(cashOutWeekOn(Date.parse("2026-12-10T09:00:00Z"))).toBe(true);
  expect(cashOutWeekOn(END)).toBe(true);
  expect(cashOutWeekOn(END + 1000)).toBe(false);
});

it("promises the ₦300 only to verified people, and only during the week", () => {
  const during = Date.parse("2026-12-12T10:00:00Z");
  expect(nudgeText(true, during)).toBe("Cash out your streak G$ to your bank. First cash out this week gets ₦300 extra.");
  expect(nudgeText(false, during)).toBe("Cash out your streak G$ to your bank.");
  expect(nudgeText(true, END + 1000)).toBe("Cash out your streak G$ to your bank.");
});

it("spots a wallet that can't pay the network fee, but never for MiniPay", () => {
  const err = { shortMessage: "The total cost (gas * gas fee + value) of executing this transaction exceeds the balance", cause: { message: "insufficient funds for gas * price + value" } };
  expect(walletLacksCelo(err, false)).toBe(true);
  expect(walletLacksCelo(err, true)).toBe(false);
  expect(walletLacksCelo(new Error("User rejected the request."), false)).toBe(false);
});
