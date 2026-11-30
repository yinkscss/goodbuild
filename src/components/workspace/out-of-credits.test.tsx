import * as React from "react";
import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/components/credits/free-credits-card", () => ({ FreeCreditsCard: () => <p>Free credits card</p> }));
const sheet = vi.fn();
vi.mock("@/components/credits/add-credits", () => ({
  AddCreditsSheet: (props: { open: boolean; suggestedMicro?: number; onPaid?: () => void }) => {
    sheet(props);
    return props.open ? <button onClick={props.onPaid}>Pay in sheet</button> : null;
  },
}));

import { OutOfCreditsCard } from "./out-of-credits";

/** D184: one card, one button; paying carries on with nothing else to press. */
it("has one Add credits button that opens the sheet with the amount, and paying carries on", async () => {
  const onPaid = vi.fn();
  render(<OutOfCreditsCard suggestedMicro={400_000} onPaid={onPaid} />);
  expect(screen.getByText("Out of credits")).toBeInTheDocument();
  expect(screen.getAllByRole("button")).toHaveLength(1);
  await userEvent.click(screen.getByRole("button", { name: "Add credits" }));
  expect(sheet).toHaveBeenLastCalledWith(expect.objectContaining({ open: true, suggestedMicro: 400_000 }));
  await userEvent.click(screen.getByRole("button", { name: "Pay in sheet" }));
  expect(onPaid).toHaveBeenCalledOnce();
});

it("tucks free credits behind one line, and says Carry on when the credit is already in", async () => {
  const onContinue = vi.fn();
  const { rerender } = render(<OutOfCreditsCard freeCredits />);
  expect(screen.queryByText("Free credits card")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Or get free credits" }));
  expect(screen.getByText("Free credits card")).toBeInTheDocument();
  rerender(<OutOfCreditsCard freeCredits enough onContinue={onContinue} />);
  await userEvent.click(screen.getByRole("button", { name: "Carry on" }));
  expect(onContinue).toHaveBeenCalledOnce();
});
