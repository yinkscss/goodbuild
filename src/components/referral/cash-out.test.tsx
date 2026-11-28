import { afterEach, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AuthContextProvider, unconfiguredAuth } from "@/lib/auth/context";
import { CashOutButton } from "./cash-out";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

it.each([
  { code: "not_verified", message: "Verify again with GoodDollar before cashing out.", needsVerification: true },
  { code: "insufficient_balance", message: "The amount is above your G$ balance.", needsVerification: false },
])("handles the $code refusal before asking the wallet to sign", async ({ code, message, needsVerification }) => {
  const ensureWallet = vi.fn();
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (!init?.body) return Response.json({
      amountG: 25000,
      limits: { minimumG: 1000, maximumG: 500000 },
      banks: [{ code: "058", name: "GTBank" }],
      quote: { receive: { naira: 2500 }, fees: [], feePercent: 1 },
      networkFee: { enough: true },
    });
    const { action } = JSON.parse(String(init.body));
    if (action === "verify") return Response.json({ accountName: "ADA OBI" });
    return Response.json({ code, message }, { status: 400 });
  }));

  const user = userEvent.setup();
  render(
    <AuthContextProvider value={{ ...unconfiguredAuth, ensureWallet }}>
      <CashOutButton payoutId="payout" amountG={25000} onChanged={vi.fn()} />
    </AuthContextProvider>,
  );
  await user.click(screen.getByRole("button", { name: "Cash out to Naira" }));
  await user.selectOptions(await screen.findByRole("combobox", { name: "Bank" }), "058");
  await user.type(screen.getByRole("textbox", { name: "Account number" }), "0123456789");
  const confirm = screen.getByRole("button", { name: /Cash out ₦/ });
  await waitFor(() => expect(confirm).toBeEnabled());
  await user.click(confirm);

  expect(await screen.findByRole("alert")).toHaveTextContent(message);
  expect(ensureWallet).not.toHaveBeenCalled();
  expect(confirm).toBeEnabled();
  const link = screen.queryByRole("link", { name: "Verify with GoodDollar" });
  if (needsVerification) {
    expect(link).toHaveAttribute("href", "https://wallet.gooddollar.org");
    expect(link).toHaveAttribute("target", "_blank");
  } else {
    expect(link).not.toBeInTheDocument();
  }
});
