import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { decompressFromEncodedURIComponent } from "lz-string";
import { AuthContextProvider, unconfiguredAuth } from "@/lib/auth/context";
import { faceVerificationMessage } from "@/lib/goodid";
import { CashOutButton } from "./cash-out";

const wallet = "0x1111111111111111111111111111111111111111";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

it.each([
  { code: "not_verified", message: "Verify again with GoodDollar before cashing out.", needsVerification: true },
  { code: "insufficient_balance", message: "The amount is above your G$ balance.", needsVerification: false },
])("handles the $code refusal before asking the wallet to sign", async ({ code, message, needsVerification }) => {
  const ensureWallet = vi.fn().mockResolvedValue({ address: wallet });
  const signMessage = vi.fn().mockResolvedValue("0x1234");
  const writeContract = vi.fn();
  const getWalletClient = vi.fn().mockResolvedValue({ signMessage, writeContract });
  let currentStatus: (response: Response) => void = () => {};
  const statusResponse = new Promise<Response>(resolve => { currentStatus = resolve; });
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/account/goodid") return statusResponse;
    if (!init?.body) return Response.json({
      amountG: 25000,
      wallet,
      limits: { minimumG: 1000, maximumG: 500000 },
      banks: [{ code: "058", name: "GTBank" }],
      quote: { receive: { naira: 2500 }, fees: [], feePercent: 1 },
      networkFee: { enough: true },
    });
    const { action } = JSON.parse(String(init.body));
    if (action === "verify") return Response.json({ accountName: "ADA OBI" });
    return Response.json({ code, message }, { status: 400 });
  });
  vi.stubGlobal("fetch", fetcher);

  const user = userEvent.setup();
  render(
    <AuthContextProvider value={{ ...unconfiguredAuth, ensureWallet, getWalletClient }}>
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
  const faceCheck = screen.queryByRole("button", { name: "Start face check" });
  if (needsVerification) {
    expect(confirm).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Start face check" }));
    const frame = await screen.findByTitle("GoodDollar face verification");
    expect(frame).toHaveAttribute("allow", "camera");
    expect(frame).not.toHaveAttribute("sandbox");
    const fallback = screen.getByRole("link", { name: "Open face check in a new tab" });
    expect(fallback).toHaveAttribute("href", frame.getAttribute("src"));
    expect(fallback).toHaveAttribute("target", "_blank");
    expect(fallback).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByText(/If GoodDollar still asks you to switch devices/)).toBeVisible();
    const src = new URL(frame.getAttribute("src")!);
    expect(src.origin).toBe("https://goodid.gooddollar.org");
    expect(JSON.parse(decompressFromEncodedURIComponent(src.searchParams.get("lz")!))).toMatchObject({
      account: wallet, chain: 42220, fvsig: "0x1234", rdu: `${window.location.origin}/goodid-complete.html`,
    });
    expect(signMessage).toHaveBeenCalledWith({ account: wallet, message: faceVerificationMessage(wallet) });
    Object.defineProperty(frame, "contentWindow", { value: { location: { href: `${window.location.origin}/goodid-complete.html?isVerified=true` } } });
    fireEvent.load(frame);
    expect(screen.getByRole("status")).toHaveTextContent("Checking your wallet’s verification on Celo");
    expect(fallback).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Cash out ₦/ })).not.toBeInTheDocument();
    currentStatus(Response.json({ wallet, verified: true }));
    expect(await screen.findByText(/Your wallet is verified/)).toHaveAttribute("role", "status");
    expect(screen.queryByTitle("GoodDollar face verification")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Account number" })).toHaveValue("0123456789");
    expect(screen.getByRole("button", { name: /Cash out ₦/ })).toBeEnabled();
    expect(writeContract).not.toHaveBeenCalled();
    expect(fetcher.mock.calls.filter(([, init]) => init?.body && JSON.parse(String(init.body)).action === "start")).toHaveLength(1);
  } else {
    expect(faceCheck).not.toBeInTheDocument();
    expect(confirm).toBeEnabled();
  }
});
