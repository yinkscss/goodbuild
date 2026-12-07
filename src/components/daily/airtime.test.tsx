import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const mocks = vi.hoisted(() => ({ write: vi.fn(), switchChain: vi.fn(), fetch: vi.fn(), allowance: vi.fn(), receipt: vi.fn() }));
const WALLET = "0xabcdef0000000000000000000000000000000001";

vi.mock("@/lib/auth/context", () => ({
  useAuth: () => ({ wallet: { address: WALLET, chainId: 42220 }, user: { wallet: WALLET }, switchChain: mocks.switchChain, getWalletClient: async () => ({ writeContract: mocks.write }) }),
}));
vi.mock("viem", async (original) => ({
  ...(await original<typeof import("viem")>()),
  createPublicClient: () => ({ waitForTransactionReceipt: mocks.receipt, readContract: mocks.allowance }),
}));

import { AIRTIME_MIN, JARA_PAY_CONTRACT, detectNetwork, normalisePhone, orderRefOf } from "@/lib/airtime";
import { AirtimeView, airtimeWalletError, classifyAirtimeWalletError, newForm, patchForm, readForm, stepFor, useAirtime, type AirtimeHandlers, type AirtimeState } from "./airtime";

const TX = `0x${"cd".repeat(32)}`;
const base = { balanceGd: 52_000, ngnPerGd: 0.1535 };
const noop = () => {};
const H: AirtimeHandlers = { onChange: noop, onBuy: noop, onBack: noop, onRetry: noop, onRecover: noop, onDone: noop };
const progress = (p: Partial<Extract<AirtimeState, { kind: "progress" }>["p"]>): AirtimeState => ({ kind: "progress", p: { step: "paying", amountNgn: 500, phone: "0803•••567", network: "mtn", ...p } });

describe("phone numbers and networks", () => {
  it("cleans up what people type", () => {
    for (const v of ["08031234567", "0803 123 4567", "+234 803 123 4567", "2348031234567", "803-123-4567", "(0803) 123 4567"]) expect(normalisePhone(v)).toBe("08031234567");
    for (const v of ["", "12345", "0803123456", "08031234567890", "09999999999", "01234567890"]) expect(normalisePhone(v)).toBeNull();
  });
  it("guesses the network from the first digits", () => {
    expect(detectNetwork("0803")).toBe("mtn");
    expect(detectNetwork("+234 802 111 2222")).toBe("airtel");
    expect(detectNetwork("0805")).toBe("glo");
    expect(detectNetwork("0809")).toBe("9mobile");
    expect(detectNetwork("08")).toBeNull();
    expect(detectNetwork("0700")).toBeNull();
  });
  it("keeps the client's minimum equal to Jara's", async () => {
    vi.doMock("server-only", () => ({}));
    expect((await import("@/server/partners/jara")).AIRTIME_MIN_NGN).toBe(AIRTIME_MIN);
  });
});

describe("the form", () => {
  it("picks the network from the number until the person picks one", () => {
    let f = newForm({ ...base });
    f = patchForm(f, { phone: "0802 555" });
    expect(f.network).toBe("airtel");
    f = patchForm(f, { network: "glo" });
    f = patchForm(f, { phone: "0803 555" });
    expect(f.network).toBe("glo");
  });
  it("is ready only with a real number, a network and an amount from ₦100", () => {
    let f = newForm({ ...base });
    expect(readForm(f).ready).toBe(false);
    f = patchForm(f, { phone: "08031234567" });
    expect(readForm(f).ready).toBe(true);
    f = patchForm(f, { other: true });
    f = patchForm(f, { otherText: "99" });
    expect(readForm(f).ready).toBe(false);
    f = patchForm(f, { otherText: "250" });
    expect(readForm(f)).toMatchObject({ ready: true });
    expect(f.amount).toBe(250);
    f = patchForm(f, { amount: 1000 });
    expect(f).toMatchObject({ other: false, otherText: "", amount: 1000 });
  });
  it("estimates the G$ and what is missing", () => {
    const f = patchForm(newForm({ ...base, balanceGd: 1_000 }), { amount: 500 });
    const r = readForm(f);
    expect(r.estimate).toBeCloseTo(3257.5, 0);
    expect(r.missing).toBeCloseTo(2257.5, 0);
  });
  it("starts from the last number used", () => {
    expect(newForm({ ...base, phone: "08061234567", network: "mtn" })).toMatchObject({ phone: "08061234567", network: "mtn", picked: true });
  });

  it("renders the chips, the G$ cost and one button that names the amount", async () => {
    const onChange = vi.fn();
    const onBuy = vi.fn();
    const form = patchForm(newForm({ ...base, phone: "08031234567" }), { amount: 500 });
    render(<AirtimeView state={{ kind: "form", form }} h={{ ...H, onChange, onBuy }} />);
    expect(screen.getAllByRole("radio", { name: /MTN|Airtel|Glo|9mobile/ })).toHaveLength(4);
    expect(screen.getByRole("radio", { name: "MTN" })).toHaveAttribute("aria-checked", "true");
    for (const n of ["₦100", "₦200", "₦500", "₦1,000", "Other"]) expect(screen.getByRole("radio", { name: n })).toBeInTheDocument();
    expect(screen.getByText("3,258 G$")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: "Airtel" }));
    expect(onChange).toHaveBeenCalledWith({ network: "airtel" });
    await userEvent.click(screen.getByRole("button", { name: /Buy ₦500 airtime/ }));
    expect(onBuy).toHaveBeenCalled();
  });
  it("keeps the button off until the details are right, and says what is wrong", () => {
    const form = patchForm(newForm({ ...base }), { phone: "0803 123 45" });
    const { rerender } = render(<AirtimeView state={{ kind: "form", form }} h={H} />);
    expect(screen.getByRole("button", { name: "Buy airtime" })).toBeDisabled();
    rerender(<AirtimeView state={{ kind: "form", form: patchForm(newForm({ ...base }), { phone: "0803123456789" }) }} h={H} />);
    expect(screen.getByText(/doesn.t look like a Nigerian mobile number/)).toBeInTheDocument();
  });
  it("says how much more G$ is needed", () => {
    render(<AirtimeView state={{ kind: "form", form: patchForm(newForm({ ...base, balanceGd: 1_200, phone: "08031234567" }), { amount: 500 }) }} h={H} />);
    expect(screen.getByText("You need about 3,258 G$ for ₦500 airtime; you have 1,200 G$.")).toBeInTheDocument();
    // Nothing to tap that would only fail.
    expect(screen.getByRole("button", { name: /Buy/ })).toBeDisabled();
  });
  it("shows a problem in plain words", () => {
    render(<AirtimeView state={{ kind: "form", form: { ...newForm({ ...base }), error: "You cancelled in your wallet. Nothing was paid." } }} h={H} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Nothing was paid");
  });
});

describe("wallet failures", () => {
  it("explains fee, G$ balance, chain and disconnected-wallet failures", () => {
    expect(airtimeWalletError(new Error("insufficient funds for gas * price + value"))).toMatch(/Celo network fee/);
    expect(airtimeWalletError(new Error("ERC20InsufficientBalance"))).toMatch(/G\$ balance may have changed/);
    expect(classifyAirtimeWalletError(new Error("insufficient funds")).category).toBe("ambiguous");
    expect(airtimeWalletError(new Error("unsupported chain id"))).toMatch(/Switch to Celo/);
    expect(airtimeWalletError(new Error("Provider disconnected"))).toMatch(/wallet disconnected/i);
  });

  it("does not claim nothing was sent after an ambiguous provider error", () => {
    const message = airtimeWalletError(new Error("RPC request timed out"));
    expect(message).toMatch(/Check wallet activity/);
    expect(message).not.toMatch(/Nothing (left|was sent)/i);
  });
});

describe("progress", () => {
  it("walks Paying, Sending airtime, Done", () => {
    const { rerender } = render(<AirtimeView state={progress({ waitingForWallet: true })} h={H} />);
    expect(screen.getByText("Confirm in your wallet")).toBeInTheDocument();
    rerender(<AirtimeView state={progress({ step: "sending", txHash: TX })} h={H} />);
    expect(screen.getByText("Buying it for you now")).toBeInTheDocument();
    rerender(<AirtimeView state={progress({ step: "done", gd: "3260", txHash: TX })} h={H} />);
    expect(screen.getByText(/₦500 MTN airtime sent to 0803•••567\. You paid 3,260 G\$\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See the receipt" })).toHaveAttribute("href", `https://celoscan.io/tx/${TX}`);
    expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();
  });
  it("tells a refund plainly, and never names the provider", () => {
    const { container, rerender } = render(<AirtimeView state={progress({ step: "refunded" })} h={H} />);
    expect(screen.getByText(/Your G\$ is back in your wallet\. Nothing is lost\./)).toBeInTheDocument();
    for (const step of ["refunding", "late", "failed", "slow"] as const) {
      rerender(<AirtimeView state={progress(step === "slow" ? { step: "sending", slow: true } : { step })} h={H} />);
      expect(container.textContent).not.toMatch(/jara/i);
    }
  });
  it("maps every status", () => {
    expect(["quoted", "paid", "submitted", "done", "refund_pending", "refunded", "expired"].map((s) => stepFor(s as never))).toEqual(["paying", "sending", "sending", "done", "refunding", "refunded", "late"]);
  });
});

/** The real flow with a fake wallet and a fake server. */
function Harness() {
  const a = useAirtime({ ...base, onClose: noop });
  return (
    <div>
      <button onClick={a.open}>open</button>
      <button onClick={a.reset}>reset</button>
      <button onClick={a.resume}>resume</button>
      {a.state ? <AirtimeView state={a.state} h={a.h} /> : <p>Cash out options ready</p>}
    </div>
  );
}
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const quote = (over: Record<string, unknown> = {}) => ({ id: "pa_1", network: "mtn", phone: "0803•••567", amountNgn: 500, gd: "3260", gdWei: "3260000000000000000000", payContract: JARA_PAY_CONTRACT, orderRef: orderRefOf("pa_1"), expiresAt: new Date(Date.now() + 14 * 60_000).toISOString(), ...over });
const orderView = (status: string) => ({ id: "pa_1", status, network: "mtn", phone: "0803•••567", amountNgn: 500, gd: "3260", txHash: TX });

describe("one tap", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", mocks.fetch);
    mocks.write.mockReset().mockResolvedValue(TX);
    mocks.fetch.mockReset();
    // Most tests start with the G$ already approved (a retry), so the wallet is asked only to pay.
    mocks.allowance.mockReset().mockResolvedValue(BigInt(10) ** BigInt(30));
    mocks.receipt.mockReset().mockResolvedValue({ status: "success" });
    window.localStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function fill() {
    render(<Harness />);
    await userEvent.click(screen.getByText("open"));
    await userEvent.type(screen.getByLabelText("Phone number"), "08031234567");
  }

  it("approves exactly the order's G$ for JaraPartnerPay, waits for it, then pays and confirms with the pay hash", async () => {
    await fill();
    const APPROVE = `0x${"ee".repeat(32)}`;
    mocks.allowance.mockResolvedValue(BigInt(0));
    let approveDone!: (hash: string) => void;
    mocks.write.mockImplementationOnce(() => new Promise((resolve) => { approveDone = resolve; })).mockResolvedValueOnce(TX);
    mocks.fetch.mockImplementation(async (url: string) => (url === "/api/airtime/quote" ? reply(201, { quote: quote() }) : reply(200, { order: orderView("done") })));
    fireEvent.click(screen.getByRole("button", { name: /Buy ₦500 airtime/ }));
    // While the approve prompt is open, people are told the wallet asks twice.
    expect(await screen.findByText("Your wallet will ask twice: first to allow the G$, then to pay")).toBeInTheDocument();
    await act(async () => approveDone(APPROVE));
    await waitFor(() => expect(mocks.write).toHaveBeenCalledTimes(2));
    expect(mocks.allowance.mock.calls[0][0]).toMatchObject({ functionName: "allowance", args: [WALLET, JARA_PAY_CONTRACT] });
    expect(mocks.write.mock.calls[0][0]).toMatchObject({ address: "0x62B8B11039FcfE5aB0C56E502b1C372A3d2a9c7A", functionName: "approve", args: [JARA_PAY_CONTRACT, BigInt("3260000000000000000000")] });
    expect(mocks.receipt).toHaveBeenCalledWith(expect.objectContaining({ hash: APPROVE }));
    expect(mocks.write.mock.calls[1][0]).toMatchObject({ address: JARA_PAY_CONTRACT, functionName: "pay", args: [orderRefOf("pa_1"), BigInt("3260000000000000000000")] });
    await waitFor(() => expect(mocks.fetch.mock.calls.some((c) => c[0] === "/api/airtime/confirm")).toBe(true));
    const confirm = mocks.fetch.mock.calls.find((c) => c[0] === "/api/airtime/confirm")!;
    expect(JSON.parse(String(confirm[1].body)).txHash).toBe(TX);
  });

  it("an unclear wallet error while approving says nothing was paid", async () => {
    await fill();
    mocks.allowance.mockResolvedValue(BigInt(0));
    mocks.write.mockRejectedValueOnce(new Error("request timed out"));
    mocks.fetch.mockResolvedValue(reply(201, { quote: quote() }));
    fireEvent.click(screen.getByRole("button", { name: /Buy ₦500 airtime/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nothing was paid. Try again.");
    expect(window.localStorage.getItem("gb:airtime:pending")).toBeNull();
  });

  it("a failed approval pays nothing, keeps no pending order, and lets the person try again", async () => {
    await fill();
    mocks.allowance.mockResolvedValue(BigInt(0));
    mocks.write.mockResolvedValueOnce(`0x${"ee".repeat(32)}`);
    mocks.receipt.mockResolvedValue({ status: "reverted" });
    mocks.fetch.mockResolvedValue(reply(201, { quote: quote() }));
    fireEvent.click(screen.getByRole("button", { name: /Buy ₦500 airtime/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nothing was paid");
    expect(mocks.write).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem("gb:airtime:pending")).toBeNull();
    expect(screen.getByRole("button", { name: /Buy ₦500 airtime/ })).toBeEnabled();
  });

  it("quotes, pays the exact G$ from the person's wallet, confirms, then follows to Done", async () => {
    await fill();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls: string[] = [];
    mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (url === "/api/airtime/quote") return reply(201, { quote: quote() });
      if (url === "/api/airtime/confirm") return reply(200, { order: orderView("paid") });
      return reply(200, { order: orderView(calls.filter((c) => c.includes("status")).length > 1 ? "done" : "submitted") });
    });
    fireEvent.click(screen.getByRole("button", { name: /Buy ₦500 airtime/ }));
    await waitFor(() => expect(mocks.write).toHaveBeenCalledTimes(1));
    // Already allowed: one wallet prompt, so no "ask twice" warning.
    expect(screen.queryByText(/Your wallet will ask twice/)).toBeNull();
    const arg = mocks.write.mock.calls[0][0];
    expect(arg).toMatchObject({ address: JARA_PAY_CONTRACT, functionName: "pay", args: [orderRefOf("pa_1"), BigInt("3260000000000000000000")] });
    expect(JSON.parse(String(mocks.fetch.mock.calls[0][1].body))).toEqual({ phone: "08031234567", amountNgn: 500, network: "mtn" });
    await waitFor(() => expect(screen.getByText("Buying it for you now")).toBeInTheDocument());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(12_000);
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument());
    expect(screen.getByText(/airtime sent to 0803•••567/)).toBeInTheDocument();
    expect(window.localStorage.getItem("gb:airtime:pending")).toBeNull();
    expect(JSON.parse(window.localStorage.getItem("gb:airtime:last") ?? "{}")).toEqual({ phone: "08031234567", network: "mtn" });
  });

  it("asks for a fresh price once when the first is nearly out of time", async () => {
    await fill();
    mocks.fetch.mockImplementation(async (url: string) => {
      if (url === "/api/airtime/quote") {
        const stale = mocks.fetch.mock.calls.filter((c) => c[0] === "/api/airtime/quote").length === 1;
        return reply(201, { quote: quote(stale ? { id: "stale", expiresAt: new Date(Date.now() + 10_000).toISOString() } : {}) });
      }
      return reply(200, { order: orderView("done") });
    });
    fireEvent.click(screen.getByRole("button", { name: /Buy ₦500 airtime/ }));
    await waitFor(() => expect(mocks.write).toHaveBeenCalledTimes(1));
    expect(mocks.fetch.mock.calls.filter((c) => c[0] === "/api/airtime/quote")).toHaveLength(2);
    expect(JSON.parse(String(mocks.fetch.mock.calls.find((c) => c[0] === "/api/airtime/confirm")?.[1].body)).id).toBe("pa_1");
  });

  it("says how much more G$ is needed and sends nothing", async () => {
    await fill();
    mocks.fetch.mockResolvedValue(reply(422, { error: "not_enough_gd", message: "You need 2,060 G$ more for this airtime. You have 1,200 G$." }));
    fireEvent.click(screen.getByRole("button", { name: /Buy ₦500 airtime/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("You need 2,060 G$ more for this airtime. You have 1,200 G$.");
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it("goes back to the form when the wallet is cancelled", async () => {
    await fill();
    mocks.fetch.mockResolvedValue(reply(201, { quote: quote() }));
    mocks.write.mockRejectedValue(new Error("User rejected the request."));
    fireEvent.click(screen.getByRole("button", { name: /Buy ₦500 airtime/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("You cancelled in your wallet. Nothing was paid.");
    expect(screen.getByRole("button", { name: /Buy ₦500 airtime/ })).toBeEnabled();
  });

  it("clears only its quoted order when a closed wallet prompt is definitively cancelled", async () => {
    await fill();
    let rejectWrite!: (error: Error) => void;
    mocks.fetch.mockResolvedValue(reply(201, { quote: quote() }));
    mocks.write.mockImplementation(() => new Promise((_resolve, reject) => { rejectWrite = reject; }));
    fireEvent.click(screen.getByRole("button", { name: /Buy ₦500 airtime/ }));
    await waitFor(() => expect(mocks.write).toHaveBeenCalledTimes(1));
    expect(JSON.parse(window.localStorage.getItem("gb:airtime:pending") ?? "{}")).toMatchObject({ id: "pa_1" });
    fireEvent.click(screen.getByRole("button", { name: "reset" }));
    await act(async () => rejectWrite(new Error("User rejected the request.")));
    expect(window.localStorage.getItem("gb:airtime:pending")).toBeNull();
  });

  it("keeps a pending order when the wallet disconnects after submission started", async () => {
    await fill();
    let rejectWrite!: (error: Error) => void;
    mocks.fetch.mockResolvedValue(reply(201, { quote: quote() }));
    mocks.write.mockImplementation(() => new Promise((_resolve, reject) => { rejectWrite = reject; }));
    fireEvent.click(screen.getByRole("button", { name: /Buy ₦500 airtime/ }));
    await waitFor(() => expect(mocks.write).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "reset" }));
    await act(async () => rejectWrite(new Error("Provider disconnected")));
    expect(JSON.parse(window.localStorage.getItem("gb:airtime:pending") ?? "{}")).toMatchObject({ id: "pa_1" });
  });

  it("preserves an old order and shows recovery guidance when Jara no longer finds it", async () => {
    window.localStorage.setItem("gb:airtime:pending", JSON.stringify({ id: "pa_old", txHash: TX, amountNgn: 100, phone: "0912•••672", network: "airtel", gd: "657", at: Date.now() - 25 * 60 * 60_000 }));
    mocks.fetch.mockResolvedValue(reply(404, { message: "We couldn't find that airtime order." }));
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "resume" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/transaction hash is still saved/);
    expect(JSON.parse(window.localStorage.getItem("gb:airtime:pending") ?? "{}")).toMatchObject({ id: "pa_old", txHash: TX });
  });

  it("keeps an ambiguous wallet submission pending and checks the Jara order instead of retrying", async () => {
    await fill();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mocks.fetch.mockImplementation(async (url: string) => {
      if (url === "/api/airtime/quote") return reply(201, { quote: quote() });
      return reply(200, { order: { ...orderView("quoted"), txHash: null } });
    });
    mocks.write.mockRejectedValue(new Error("RPC request timed out"));
    fireEvent.click(screen.getByRole("button", { name: /Buy ₦500 airtime/ }));
    expect(await screen.findByText(/Check wallet activity and wait while we check the airtime order/)).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem("gb:airtime:pending") ?? "{}")).toMatchObject({ id: "pa_1", amountNgn: 500 });
    expect(screen.queryByRole("button", { name: /Buy ₦500 airtime/ })).toBeNull();
  });

  it("lets the person recover an ambiguous payment by confirming its wallet transaction hash", async () => {
    await fill();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let confirms = 0;
    mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/airtime/quote") return reply(201, { quote: quote() });
      if (url === "/api/airtime/confirm") {
        confirms++;
        const body = JSON.parse(String(init?.body));
        expect(body).toEqual({ id: "pa_1", txHash: TX });
        return reply(200, { order: orderView(confirms > 1 ? "done" : "paid") });
      }
      return reply(200, { order: { ...orderView("quoted"), txHash: null } });
    });
    mocks.write.mockRejectedValue(new Error("RPC request timed out"));
    fireEvent.click(screen.getByRole("button", { name: /Buy ₦500 airtime/ }));
    const hashInput = await screen.findByLabelText(/transaction hash/i);
    fireEvent.change(hashInput, { target: { value: TX } });
    fireEvent.click(screen.getByRole("button", { name: "Check payment" }));
    expect(await screen.findByRole("button", { name: "Done" })).toBeInTheDocument();
    expect(window.localStorage.getItem("gb:airtime:pending")).toBeNull();
  });

  it("offers the same transaction for recheck when Jara still reports a quoted order", async () => {
    await fill();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let confirms = 0;
    mocks.fetch.mockImplementation(async (url: string) => {
      if (url === "/api/airtime/quote") return reply(201, { quote: quote() });
      if (url === "/api/airtime/confirm") {
        confirms++;
        return reply(200, { order: confirms === 1 ? { ...orderView("quoted"), txHash: null } : orderView("done") });
      }
      return reply(200, { order: { ...orderView("quoted"), txHash: null } });
    });
    fireEvent.click(screen.getByRole("button", { name: /Buy ₦500 airtime/ }));
    expect(await screen.findByText(/Jara hasn't confirmed the G\$ payment yet/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Check the same Celo transaction again/)).toHaveValue(TX);
    expect(screen.getByRole("link", { name: "View this payment on CeloScan" })).toHaveAttribute("href", "https://celoscan.io/tx/" + TX);
    fireEvent.click(screen.getByRole("button", { name: "Check payment" }));
    expect(await screen.findByRole("button", { name: "Done" })).toBeInTheDocument();
    expect(confirms).toBe(2);
    expect(window.localStorage.getItem("gb:airtime:pending")).toBeNull();
  });

  it("stops automatic confirms after Jara rejects the transfer and keeps the hash for support", async () => {
    await fill();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let confirms = 0;
    mocks.fetch.mockImplementation(async (url: string) => {
      if (url === "/api/airtime/quote") return reply(201, { quote: quote() });
      if (url === "/api/airtime/confirm") {
        confirms++;
        return reply(422, { error: "confirmation_rejected", message: "Jara hasn't matched this G$ transfer to your order yet. Don't send G$ again." });
      }
      return reply(200, { order: { ...orderView("expired"), txHash: null } });
    });
    fireEvent.click(screen.getByRole("button", { name: /Buy ₦500 airtime/ }));
    expect(await screen.findByText(/Jara hasn't matched this G\$ transfer to your order yet/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Check the same Celo transaction again/)).toHaveValue(TX);
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(confirms).toBe(1);
    expect(JSON.parse(window.localStorage.getItem("gb:airtime:pending") ?? "{}")).toMatchObject({ id: "pa_1", txHash: TX });
  });

  it("returns to cash out without deleting a pending Airtime order", async () => {
    await fill();
    mocks.fetch.mockImplementation(async (url: string) => {
      if (url === "/api/airtime/quote") return reply(201, { quote: quote() });
      if (url === "/api/airtime/confirm") return reply(422, { error: "confirmation_rejected", message: "Jara hasn't matched this G$ transfer to your order yet. Don't send G$ again." });
      return reply(200, { order: { ...orderView("expired"), txHash: null } });
    });
    fireEvent.click(screen.getByRole("button", { name: /Buy ₦500 airtime/ }));
    expect(await screen.findByText(/Jara hasn't matched this G\$ transfer to your order yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to cash out" }));
    expect(screen.getByText("Cash out options ready")).toBeInTheDocument();
    expect(screen.queryByText(/Buy airtime with your G\$/)).toBeNull();
    expect(JSON.parse(window.localStorage.getItem("gb:airtime:pending") ?? "{}")).toMatchObject({ id: "pa_1", txHash: TX });
  });

  it("doesn't claim an expired quote is being refunded until Jara confirms the payment", async () => {
    await fill();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mocks.fetch.mockImplementation(async (url: string) => {
      if (url === "/api/airtime/quote") return reply(201, { quote: quote() });
      return reply(200, { order: { ...orderView("expired"), txHash: null } });
    });
    fireEvent.click(screen.getByRole("button", { name: /Buy ₦500 airtime/ }));
    expect(await screen.findByText(/Jara hasn't confirmed the G[$] payment yet/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Check the same Celo transaction again/)).toHaveValue(TX);
    expect(screen.queryByText(/going back to your wallet/i)).toBeNull();
  });

  it("shows the refund when the airtime can't be bought", async () => {
    await fill();
    mocks.fetch.mockImplementation(async (url: string) => (url === "/api/airtime/quote" ? reply(201, { quote: quote() }) : reply(200, { order: orderView("refunded") })));
    fireEvent.click(screen.getByRole("button", { name: /Buy ₦500 airtime/ }));
    expect(await screen.findByText(/Your G\$ is back in your wallet/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Try again/ })).toBeInTheDocument();
  });
});
