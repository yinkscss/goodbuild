"use client";

import * as React from "react";
import { TransactionNotFoundError, TransactionReceiptNotFoundError, createPublicClient, encodeAbiParameters, http, keccak256, type Address, type Hex } from "viem";
import { celo } from "viem/chains";
import { ArrowRight, Check, ChevronLeft, Loader2, RotateCcw } from "lucide-react";

import { AIRTIME_CHIPS, AIRTIME_MAX, AIRTIME_MIN, JARA_PAY_ABI, JARA_PAY_CONTRACT, NETWORKS, orderRefOf, detectNetwork, gdText, normalisePhone, type AirtimeNetwork, type AirtimeOrderView, type AirtimeQuote, type AirtimeStatus } from "@/lib/airtime";
import { CELO, ERC20_ABI } from "@/lib/cashout/contract";
import { useAuth } from "@/lib/auth/context";
import { writeWalletContract } from "@/lib/auth/wallet-transactions";
import { cn } from "@/lib/utils";
import { BTN, CARD, FIELD, Problem } from "./sheet-ui";
import { naira } from "./use-daily";

/**
 * Airtime for G$, one tap after the details (D203, D215). The tap does four things: asks the server for a price (the
 * paying wallet is the session's, never typed), pays exactly that G$ from the person's own wallet through Jara's
 * JaraPartnerPay (approve, then pay), tells the server which pay transaction it was, then follows the order: Paying, Sending airtime, Done. GoodBuild never holds the money, and a failed
 * purchase is refunded to the same wallet.
 */

export interface AirtimeForm {
  phone: string;
  network: AirtimeNetwork | null;
  /** True once the person tapped a network themselves; stops the number from changing it. */
  picked: boolean;
  amount: number | null;
  other: boolean;
  otherText: string;
  balanceGd: number | null;
  ngnPerGd: number | null;
  error?: string;
}
/** "late": the payment came in after the price ran out, so the G$ is on its way back. "failed": the payment never happened. */
export type AirtimeStep = "paying" | "sending" | "done" | "refunding" | "refunded" | "late" | "failed";
export interface AirtimeProgress {
  step: AirtimeStep;
  orderId?: string;
  amountNgn: number;
  /** Masked: 0803•••567. */
  phone: string;
  network: AirtimeNetwork;
  gd?: string;
  txHash?: string;
  waitingForWallet?: boolean;
  /** The wallet will ask twice: first to allow the G$, then to pay (D215). */
  twoPrompts?: boolean;
  /** The wallet RPC failed after submission began, so the payment must be checked before another try. */
  uncertain?: boolean;
  recovering?: boolean;
  recoveryError?: string;
  /** It is taking longer than usual; nothing for the person to do. */
  slow?: boolean;
  /** When the wallet handed back the pay hash: how long Celo has had to see it. */
  sentAt?: number;
  /** The wallet that pays, for JaraPartnerPay's `paid` check (D239). */
  payer?: string;
  /** Why a "failed" order ended (D239): its payment never reached Celo, or Jara let it expire unpaid. */
  ended?: "dropped" | "expired";
}
export type AirtimeState = { kind: "form"; form: AirtimeForm } | { kind: "progress"; p: AirtimeProgress };

export interface AirtimeHandlers {
  onChange: (patch: Partial<Pick<AirtimeForm, "phone" | "network" | "amount" | "other" | "otherText">>) => void;
  onBuy: () => void;
  onBack: () => void;
  onRetry: () => void;
  onRecover: (txHash: string) => void;
  onDone: () => void;
}

const labelOf = (n: AirtimeNetwork) => NETWORKS.find((x) => x.id === n)?.label ?? n;

/** The form after one change. Pure, so tests can run it. */
export function patchForm(form: AirtimeForm, patch: Parameters<AirtimeHandlers["onChange"]>[0]): AirtimeForm {
  const next = { ...form, error: undefined };
  if (patch.phone !== undefined) {
    next.phone = patch.phone.replace(/[^\d+\s()-]/g, "").slice(0, 20);
    if (!next.picked) next.network = detectNetwork(next.phone) ?? next.network;
  }
  if (patch.network !== undefined) {
    next.network = patch.network;
    next.picked = true;
  }
  if (patch.amount !== undefined) {
    next.amount = patch.amount;
    next.other = false;
    next.otherText = "";
  }
  if (patch.other !== undefined) {
    next.other = patch.other;
    if (patch.other) next.amount = Number(next.otherText) || null;
  }
  if (patch.otherText !== undefined) {
    next.otherText = patch.otherText.replace(/\D/g, "").slice(0, 6);
    next.amount = Number(next.otherText) || null;
  }
  return next;
}

export function newForm(init: { phone?: string; network?: AirtimeNetwork | null; balanceGd: number | null; ngnPerGd: number | null }): AirtimeForm {
  const phone = init.phone ?? "";
  const picked = Boolean(init.network);
  return { phone, network: init.network ?? detectNetwork(phone), picked, amount: 500, other: false, otherText: "", balanceGd: init.balanceGd, ngnPerGd: init.ngnPerGd };
}

/** What the form says about itself: ready to buy, and what it should cost. */
export function readForm(f: AirtimeForm) {
  const phone = normalisePhone(f.phone);
  const amountOk = f.amount !== null && Number.isInteger(f.amount) && f.amount >= AIRTIME_MIN && f.amount <= AIRTIME_MAX;
  const estimate = f.amount && f.ngnPerGd ? f.amount / f.ngnPerGd : null;
  const missing = estimate !== null && f.balanceGd !== null && estimate > f.balanceGd ? estimate - f.balanceGd : 0;
  return { phone, amountOk, estimate, missing, short: missing > 0, ready: Boolean(phone && amountOk && f.network) };
}

export function stepFor(status: AirtimeStatus): AirtimeStep {
  switch (status) {
    case "paid":
    case "submitted":
      return "sending";
    case "done":
      return "done";
    case "refund_pending":
      return "refunding";
    case "refunded":
      return "refunded";
    case "expired":
      // Only asked after the G$ has been sent, so "expired" means it arrived too late and is on its way back.
      return "late";
    default:
      return "paying";
  }
}
const isFinalStep = (s: AirtimeStep) => s === "done" || s === "refunded" || s === "failed";

/** The airtime step's content for one state. Pure, so the dev preview and tests render every state. */
export function AirtimeView({ state, h }: { state: AirtimeState; h: AirtimeHandlers }) {
  return <div className="grid grid-cols-1 gap-3">{state.kind === "form" ? <Form f={state.form} h={h} /> : <Progress p={state.p} h={h} />}</div>;
}

function Chip({ on, children, ...rest }: { on: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" role="radio" aria-checked={on} {...rest} className={cn("rounded-full px-3.5 py-2 text-[13px] font-medium outline-none focus-visible:shadow-focus", on ? "bg-violet text-white" : "bg-tint text-violet")}>
      {children}
    </button>
  );
}

function Form({ f, h }: { f: AirtimeForm; h: AirtimeHandlers }) {
  const r = readForm(f);
  const typed = f.phone.replace(/\D/g, "").length >= 10;
  return (
    <form
      className={cn(CARD, "grid grid-cols-1 gap-4")}
      onSubmit={(e) => {
        e.preventDefault();
        if (r.ready) h.onBuy();
      }}
    >
      <div>
        <p className="font-semibold">Buy airtime with your G$</p>
        <p className="mt-0.5 text-sm text-grey-600">For any Nigerian number, paid from your own wallet.</p>
      </div>

      <div role="radiogroup" aria-label="Network" className="flex flex-wrap gap-2">
        {NETWORKS.map((n) => (
          <Chip key={n.id} on={f.network === n.id} onClick={() => h.onChange({ network: n.id })}>
            {n.label}
          </Chip>
        ))}
      </div>

      <label className="grid grid-cols-1 gap-1 text-xs font-medium text-grey-600">
        Phone number
        <input id="airtime-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="0803 123 4567" value={f.phone} onChange={(e) => h.onChange({ phone: e.target.value })} className={cn(FIELD, "font-mono tracking-wider")} aria-invalid={typed && !r.phone} />
        {typed && !r.phone && <span className="text-danger">That doesn&apos;t look like a Nigerian mobile number.</span>}
      </label>

      <div className="grid grid-cols-1 gap-2">
        <p className="text-xs font-medium text-grey-600">Amount</p>
        <div role="radiogroup" aria-label="Amount" className="flex flex-wrap gap-2">
          {AIRTIME_CHIPS.map((n) => (
            <Chip key={n} on={!f.other && f.amount === n} onClick={() => h.onChange({ amount: n })}>
              {naira(n)}
            </Chip>
          ))}
          <Chip on={f.other} onClick={() => h.onChange({ other: true })}>
            Other
          </Chip>
        </div>
        {f.other && (
          <input id="airtime-amount" inputMode="numeric" autoComplete="off" aria-label={`Amount in naira, from ${AIRTIME_MIN}`} placeholder={`From ₦${AIRTIME_MIN}`} value={f.otherText} onChange={(e) => h.onChange({ otherText: e.target.value })} className={cn(FIELD, "font-mono")} />
        )}
        {f.other && f.otherText && !r.amountOk && <p className="text-xs text-danger">Airtime starts from {naira(AIRTIME_MIN)} and goes up to {naira(AIRTIME_MAX)}.</p>}
      </div>

      <div className="rounded-[14px] bg-canvas px-3.5 py-3 text-sm">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-grey-600">It costs about</span>
          <b className="font-display text-lg tracking-[-.02em]">{r.estimate === null ? "—" : gdText(r.estimate)}</b>
        </div>
        {f.balanceGd !== null && <p className={cn("mt-1 text-xs", r.missing > 0 ? "text-warning" : "text-grey-600")}>{r.short && r.estimate !== null && f.amount ? `You need about ${gdText(r.estimate)} for ${naira(f.amount)} airtime; you have ${gdText(f.balanceGd)}.` : `You have ${gdText(f.balanceGd)}.`}</p>}
      </div>

      {f.error && <Problem text={f.error} />}

      <button type="submit" disabled={!r.ready || r.short} className={cn(BTN, "py-2 text-base")}>
        <span className="text-left">
          {r.ready && f.amount ? `Buy ${naira(f.amount)} airtime` : "Buy airtime"}
          {r.ready && f.network && <span className="block text-xs font-medium opacity-80">for {labelOf(f.network)} · {r.phone}</span>}
        </span>
        <span className="grid size-11 place-items-center rounded-full bg-pink text-violet-ink">
          <ArrowRight className="size-5" />
        </span>
      </button>
      <button type="button" onClick={h.onBack} className="-mt-1 inline-flex items-center justify-center gap-1 py-1 text-sm font-medium text-violet">
        <ChevronLeft className="size-4" /> Back
      </button>
    </form>
  );
}

const STEPS: Array<{ key: "paying" | "sending" | "done"; label: string; detail: string; past: string }> = [
  { key: "paying", label: "Paying", detail: "Your wallet is sending your G$", past: "Your G$ was sent" },
  { key: "sending", label: "Sending airtime", detail: "Buying it for you now", past: "Bought" },
  { key: "done", label: "Done", detail: "It's on the phone", past: "It's on the phone" },
];

function Progress({ p, h }: { p: AirtimeProgress; h: AirtimeHandlers }) {
  if (p.step === "refunded" || p.step === "failed") {
    const text =
      p.step === "refunded" ? ["We couldn't send the airtime this time", "Your G$ is back in your wallet. Nothing is lost. You can try again."]
      : p.ended === "expired" ? ["This order expired", "No G$ was taken from your wallet. Start a new order to buy airtime."]
      : p.ended === "dropped" ? ["Payment didn't go through", "No G$ was taken from your wallet. Please try again."]
      : ["That didn't go through", "Nothing left your wallet. You can try again."];
    return (
      <div className={CARD}>
        <span className="grid size-10 place-items-center rounded-full bg-tint text-violet">
          <RotateCcw className="size-5" />
        </span>
        <p className="mt-3 font-semibold">{text[0]}</p>
        <p className="mt-1 text-sm text-grey-600">{text[1]}</p>
        <button type="button" onClick={h.onRetry} className={cn(BTN, "mt-4")}>
          {p.ended === "expired" ? "Start a new order" : "Try again"} <span className="grid size-9 place-items-center rounded-full bg-pink text-violet-ink"><RotateCcw className="size-4" /></span>
        </button>
        <button type="button" onClick={h.onBack} className="mt-2 inline-flex w-full items-center justify-center gap-1 py-2 text-sm font-medium text-violet">
          <ChevronLeft className="size-4" /> Back to cash out
        </button>
      </div>
    );
  }
  const done = p.step === "done";
  const at = done ? 2 : p.step === "sending" || p.step === "refunding" || p.step === "late" ? 1 : 0;
  return (
    <div className={CARD} aria-live="polite">
      <p className="eyebrow">{done ? "Done" : "On its way"}</p>
      <p className="mt-1 font-display text-[28px] leading-none tracking-[-.03em] uppercase">{naira(p.amountNgn)}</p>
      <p className="mt-1 text-sm text-grey-600">{labelOf(p.network)} airtime for {p.phone}</p>
      <ol className="mt-4 grid grid-cols-1 gap-0">
        {STEPS.map((step, i) => {
          const state = i < at || done ? "ok" : i === at ? "now" : "next";
          const detail = state === "ok" ? step.past : state === "now" && p.step === "late" ? "This airtime quote expired. We're checking the order before you try again." : state === "now" && p.step === "refunding" ? "We couldn't finish it. Your G$ is coming back." : state === "now" && p.waitingForWallet ? (p.twoPrompts ? "Your wallet will ask twice: first to allow the G$, then to pay" : "Confirm in your wallet") : state === "now" && step.key === "paying" && p.txHash ? "Checking your G$ payment with Jara" : step.detail;
          return (
            <li key={step.key} className="flex gap-3 py-2.5 [&+&]:border-t [&+&]:border-hairline">
              <span className={cn("mt-0.5 grid size-6 shrink-0 place-items-center rounded-full", state === "ok" ? "bg-success text-white" : state === "now" ? "bg-tint text-violet" : "bg-canvas text-grey-400")}>
                {state === "ok" ? <Check className="size-3.5" /> : state === "now" ? <Loader2 className="size-3.5 animate-spin" /> : <span className="size-1.5 rounded-full bg-current" />}
              </span>
              <span className={cn(state === "next" && "opacity-50")}>
                <b className="block text-sm font-semibold">{step.label}</b>
                <span className="text-xs text-grey-600">{detail}</span>
              </span>
            </li>
          );
        })}
      </ol>
      {(p.uncertain || (p.slow && p.step === "paying")) && !done ? (
        <div className="mt-2 grid grid-cols-1 gap-3 rounded-[14px] bg-canvas p-3 text-xs text-grey-600">
          <p>{p.txHash ? "Your wallet returned a transaction hash, but Jara hasn't confirmed the G$ payment yet. We're checking this order. Don't try again." : "We couldn't confirm whether your wallet sent the G$. Check wallet activity and wait while we check the airtime order. Don't try again yet."}</p>
          <AirtimeRecovery key={p.txHash ?? "unknown"} disabled={Boolean(p.recovering)} error={p.recoveryError} initialTxHash={p.txHash} onRecover={h.onRecover} />
        </div>
      ) : p.slow && !done ? (
        <p className="mt-2 rounded-[14px] bg-canvas p-3 text-xs text-grey-600">This is taking longer than usual. You don&apos;t need to do anything: the airtime arrives, or your G$ comes back.</p>
      ) : null}
      {done && (
        <div className="mt-3 rounded-[14px] bg-canvas p-3 text-xs text-grey-600">
          {naira(p.amountNgn)} {labelOf(p.network)} airtime sent to {p.phone}.{p.gd ? ` You paid ${gdText(Number(p.gd))}.` : ""}
          {p.txHash && (
            <>
              {" "}
              <a className="font-medium text-violet" href={`https://celoscan.io/tx/${p.txHash}`} target="_blank" rel="noreferrer">
                See the receipt
              </a>
            </>
          )}
        </div>
      )}
      {done && (
        <button type="button" onClick={h.onDone} className="mt-3 w-full rounded-full bg-ink py-3 text-sm font-semibold text-canvas">
          Done
        </button>
      )}
      {!done && !p.waitingForWallet && (
        <button type="button" onClick={h.onBack} className="mt-3 inline-flex w-full items-center justify-center gap-1 py-2 text-sm font-medium text-violet">
          <ChevronLeft className="size-4" /> Back to cash out
        </button>
      )}
    </div>
  );
}

function AirtimeRecovery({ disabled, error, initialTxHash, onRecover }: { disabled: boolean; error?: string; initialTxHash?: string; onRecover: (txHash: string) => void }) {
  const [txHash, setTxHash] = React.useState(initialTxHash ?? "");
  const valid = /^0x[0-9a-fA-F]{64}$/.test(txHash.trim());
  return (
    <form className="grid grid-cols-1 gap-2" onSubmit={(e) => { e.preventDefault(); if (!disabled && valid) onRecover(txHash.trim()); }}>
      <label htmlFor="airtime-tx-hash" className="font-medium">{initialTxHash ? "Check the same Celo transaction again:" : "If your wallet shows the payment, paste its Celo transaction hash here. Use the most recent one from this purchase."}</label>
      <input id="airtime-tx-hash" autoComplete="off" spellCheck={false} value={txHash} onChange={(e) => setTxHash(e.target.value.trim())} placeholder="0x…" className="w-full rounded-[12px] border border-hairline bg-white px-3 py-2 font-mono text-xs text-ink outline-none focus-visible:shadow-focus" aria-invalid={Boolean(txHash) && !valid} />
      {initialTxHash && <a className="w-fit font-medium text-violet" href={"https://celoscan.io/tx/" + initialTxHash} target="_blank" rel="noreferrer">View this payment on CeloScan</a>}
      {error && <p role="alert" className="text-danger">{error}</p>}
      <button type="submit" disabled={!valid || disabled} className="w-fit rounded-full bg-ink px-4 py-2 text-xs font-semibold text-canvas disabled:opacity-50">{disabled ? "Checking payment…" : "Check payment"}</button>
    </form>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The flow: server, wallet and follow-up. Only the hook below touches the network.

class Plain extends Error {}
/** Convert wallet/RPC failures to useful, non-sensitive copy. Some providers wrap the original in `cause`. */
export function classifyAirtimeWalletError(error: unknown): { category: "cancelled" | "fee" | "gd_balance" | "chain" | "disconnected" | "ambiguous"; message: string } {
  const messages: string[] = [];
  let current: unknown = error;
  for (let i = 0; i < 5 && current && typeof current === "object"; i++) {
    const e = current as { message?: unknown; shortMessage?: unknown; cause?: unknown; code?: unknown };
    if (typeof e.shortMessage === "string") messages.push(e.shortMessage);
    if (typeof e.message === "string") messages.push(e.message);
    if (typeof e.code === "number" || typeof e.code === "string") messages.push(String(e.code));
    current = e.cause;
  }
  const text = messages.join(" ").toLowerCase();
  if (/user rejected|user denied|request rejected|cancelled by user|canceled by user|4001|action_rejected/.test(text)) {
    return { category: "cancelled", message: "You cancelled in your wallet. Nothing was paid." };
  }
  if (/erc20insufficientbalance|transfer amount exceeds balance|insufficient token|token balance|not enough g\$/.test(text)) {
    return { category: "gd_balance", message: "Your G$ balance may have changed. Refresh your balance and check it before trying again." };
  }
  if (/insufficient funds for gas|insufficient gas|insufficient.*gas|gas.*insufficient|(?:gas|fee).*(not enough|exceed)|exceeds the balance of the account|intrinsic gas too low|fee cap less than block base fee/.test(text)) {
    return { category: "fee", message: "Your wallet couldn't cover the Celo network fee. Wait a moment for the fee top-up, then check your wallet before trying again." };
  }
  if (/4901|unsupported chain|wrong chain|chain id|switch.*chain/.test(text)) {
    return { category: "chain", message: "Your wallet isn't on Celo. Switch to Celo and try again." };
  }
  if (/4900|disconnected|not connected|provider not found|no wallet|wallet is not connected/.test(text)) {
    return { category: "disconnected", message: "Your wallet disconnected. Reconnect it, then check wallet activity before trying again." };
  }
  // A timeout or unrecognised provider error can happen after the wallet broadcast the transaction.
  return { category: "ambiguous", message: "We couldn't confirm whether your wallet sent this. Check wallet activity and wait before trying again." };
}
export const airtimeWalletError = (error: unknown) => classifyAirtimeWalletError(error).message;

/** What Celo says about an order's payment. "unknown" (an RPC that failed) never ends an order. */
export type AirtimePaymentCheck = "landed" | "reverted" | "pending" | "missing" | "unknown";
/** A pay hash Celo still hasn't seen this long after the wallet returned it was dropped (D239). */
export const AIRTIME_DROPPED_AFTER_MS = 3 * 60_000;

/**
 * The key JaraPartnerPay's `paid` is read with: keccak256(abi.encode(orderRef, payer)). Checked on Celo 15 Dec 2026
 * against three real `Paid` events: `paid(orderRef)` alone reads false for all of them, this key reads true.
 */
export const paidKeyOf = (orderId: string, payer: string): Hex => keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "address" }], [orderRefOf(orderId), payer.toLowerCase() as Address]));

export interface AirtimePaymentReader {
  readContract(args: { address: Address; abi: typeof JARA_PAY_ABI; functionName: "paid"; args: readonly [Hex] }): Promise<unknown>;
  getTransactionReceipt(args: { hash: Hex }): Promise<{ status: "success" | "reverted" }>;
  getTransaction(args: { hash: Hex }): Promise<unknown>;
}

/**
 * D239: looks for the payment on Celo itself. JaraPartnerPay's `paid` is checked first: once true the G$ is with Jara
 * whatever the hash says. Then the pay transaction: mined (either way), still waiting in the network, or not found
 * anywhere. Only viem's own not-found errors count as "missing". Without a payer, `paid` can't be read, so a missing
 * hash is "unknown" rather than "missing".
 */
export async function checkAirtimePayment(reader: AirtimePaymentReader, orderId: string, payer?: string, txHash?: string): Promise<AirtimePaymentCheck> {
  if (payer) {
    try {
      const paid = await reader.readContract({ address: JARA_PAY_CONTRACT, abi: JARA_PAY_ABI, functionName: "paid", args: [paidKeyOf(orderId, payer)] });
      if (paid) return "landed";
    } catch {
      return "unknown";
    }
  }
  if (!txHash) return payer ? "missing" : "unknown";
  const hash = txHash as Hex;
  try {
    const receipt = await reader.getTransactionReceipt({ hash });
    return receipt.status === "success" ? "landed" : "reverted";
  } catch (error) {
    if (!(error instanceof TransactionReceiptNotFoundError)) return "unknown";
  }
  try {
    await reader.getTransaction({ hash });
    return "pending";
  } catch (error) {
    return error instanceof TransactionNotFoundError ? "missing" : "unknown";
  }
}

/**
 * Whether an order whose payment Jara hasn't matched can end, letting the person start again (D239). A reverted pay
 * ends it at once. A missing payment must be missed twice in a row, and then either Jara has let the order expire, or
 * the wallet returned a hash Celo still hasn't seen after a few minutes. With no hash, only expiry ends it.
 */
export function airtimeUnpaidEnd(check: AirtimePaymentCheck, status: AirtimeStatus | undefined, missingSeen: number, sentAt: number | undefined, now: number): "reverted" | "dropped" | "expired" | null {
  if (check === "reverted") return "reverted";
  if (check !== "missing" || missingSeen < 2) return null;
  if (status === "expired") return "expired";
  return sentAt !== undefined && now - sentAt >= AIRTIME_DROPPED_AFTER_MS ? "dropped" : null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const LAST = "gb:airtime:last";
const PENDING = "gb:airtime:pending";

function store<T>(key: string, value?: T | null): T | null {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else if (value !== undefined) window.localStorage.setItem(key, JSON.stringify(value));
    else return JSON.parse(window.localStorage.getItem(key) ?? "null") as T | null;
  } catch {
    // Private windows and blocked storage: the sheet works without remembering.
  }
  return null;
}
interface Pending {
  id: string;
  txHash?: string;
  amountNgn: number;
  phone: string;
  network: AirtimeNetwork;
  gd: string;
  at: number;
  /** When the wallet returned the pay hash. Set once; `at` changes on every save. */
  sentAt?: number;
  /** The wallet that started it (D239): another account signed in on this browser never sees it. */
  wallet?: string;
}

const maskPhone = (p: string) => `${p.slice(0, 4)}•••${p.slice(-3)}`;

async function call<T>(url: string, body?: unknown) {
  try {
    const res = await fetch(url, { method: body ? "POST" : "GET", headers: body ? { "Content-Type": "application/json" } : undefined, credentials: "same-origin", body: body ? JSON.stringify(body) : undefined });
    const j = (await res.json().catch(() => ({}))) as T & { message?: string; error?: string };
    return { ok: res.ok, status: res.status, j };
  } catch {
    return { ok: false, status: 0, j: {} as T & { message?: string; error?: string } };
  }
}

/** Owns the airtime step: its state, the one-tap purchase and the follow-up. */
export function useAirtime({ balanceGd, ngnPerGd, onClose }: { balanceGd: number | null; ngnPerGd: number | null; onClose: () => void }) {
  const auth = useAuth();
  const [state, setStateRaw] = React.useState<AirtimeState | null>(null);
  const stateRef = React.useRef<AirtimeState | null>(null);
  const run = React.useRef(0);
  const set = React.useCallback((s: AirtimeState | null) => {
    stateRef.current = s;
    setStateRaw(s);
  }, []);
  React.useEffect(() => () => void (run.current += 1), []);

  const reset = React.useCallback(() => {
    run.current += 1;
    set(null);
  }, [set]);
  const open = () => {
    run.current += 1;
    const last = store<{ phone: string; network: AirtimeNetwork | null }>(LAST);
    set({ kind: "form", form: newForm({ phone: last?.phone, network: last?.network, balanceGd, ngnPerGd }) });
  };

  /** The pending order as saved for a reload: the hash and when it was sent ride along. */
  const me = () => (auth.user?.wallet ?? auth.wallet?.address)?.toLowerCase();
  const savePending = (id: string, p: AirtimeProgress, at = Date.now()) => store<Pending>(PENDING, { id, txHash: p.txHash, amountNgn: p.amountNgn, phone: p.phone, network: p.network, gd: p.gd ?? "", at, sentAt: p.sentAt, wallet: me() });

  /**
   * Follow an order until it ends. Asks Jara to look at the payment while it is still "quoted", then watches the status.
   * While Jara hasn't matched the payment, Celo is asked too (D239): a payment that never landed ends the order, so the
   * person can start a new one instead of waiting on a hash that will never confirm.
   */
  async function follow(p: AirtimeProgress, id: string, my: number, known?: AirtimeStatus) {
    const alive = () => run.current === my;
    const reader = createPublicClient({ chain: celo, transport: http() });
    let quotedStill: boolean = true;
    let confirms = 0;
    let rejected = false;
    let missingSeen = 0;
    let lastStatus = known;
    /** True when the order ended here because Celo shows its payment never landed. */
    const endedUnpaid = async () => {
      const check = await checkAirtimePayment(reader, id, p.payer, p.txHash);
      if (!alive()) return true;
      missingSeen = check === "missing" ? missingSeen + 1 : 0;
      const end = airtimeUnpaidEnd(check, lastStatus, missingSeen, p.sentAt, Date.now());
      if (!end) return false;
      store(PENDING, null);
      p = { ...p, step: "failed", ended: end === "reverted" ? undefined : end, uncertain: false, slow: false, waitingForWallet: false, recovering: false, recoveryError: undefined };
      set({ kind: "progress", p });
      return true;
    };
    for (let i = 0; i < 60; i++) {
      if (i) await sleep(i < 2 ? 3000 : i < 8 ? 6000 : 10_000);
      if (!alive()) return;
      const asConfirm: boolean = quotedStill && !rejected && confirms < 12;
      if (asConfirm) confirms += 1;
      const r: { ok: boolean; status: number; j: { order?: AirtimeOrderView; message?: string; error?: string } } = asConfirm && p.txHash ? await call<{ order?: AirtimeOrderView; message?: string }>("/api/airtime/confirm", { id, txHash: p.txHash }) : await call<{ order?: AirtimeOrderView; message?: string }>(`/api/airtime/status?id=${encodeURIComponent(id)}`);
      const order: AirtimeOrderView | undefined = r.j.order;
      if (!alive()) return;
      if (!order) {
        // A 422 from confirm is Jara refusing this hash for now, not a pending transaction. Stop confirming (status
        // polls are cheaper), keep the saved hash for support, and let Celo say whether the payment ever landed.
        if (asConfirm && r.status === 422) {
          rejected = true;
          if (r.j.error === "quote_expired") lastStatus = "expired";
          p = {
            ...p,
            waitingForWallet: false,
            uncertain: true,
            recoveryError: r.j.message ?? "Jara couldn't match this G$ payment yet. Don't send G$ again; contact support with your order reference.",
          };
          if (p.orderId) savePending(p.orderId, p);
          if (alive()) set({ kind: "progress", p });
          if (await endedUnpaid()) return;
          continue;
        }
        // 410 means Jara considers the quote expired; check its status before describing a refund.
        if (r.status === 410) quotedStill = false;
        if (i === 8 && alive()) set({ kind: "progress", p: (p = { ...p, slow: true }) });
        continue;
      }
      lastStatus = order.status;
      const paymentNeedsCheck = order.status === "quoted" || (order.status === "expired" && Boolean(p.txHash || p.uncertain));
      quotedStill = paymentNeedsCheck;
      const step = order.status === "expired" && paymentNeedsCheck ? "paying" : stepFor(order.status);
      const txHash = order.txHash ?? p.txHash;
      p = {
        ...p,
        step,
        gd: order.gd,
        txHash,
        uncertain: paymentNeedsCheck ? p.uncertain || Boolean(txHash) : false,
        waitingForWallet: false,
        slow: p.slow || i >= 8,
      };
      if (isFinalStep(step)) {
        store(PENDING, null);
        p = { ...p, slow: false };
      } else if (p.orderId) {
        savePending(p.orderId, p);
      }
      if (alive()) set({ kind: "progress", p });
      if (isFinalStep(step)) return;
      if (paymentNeedsCheck && (p.txHash || order.status === "expired") && (await endedUnpaid())) return;
    }
    if (alive()) {
      p = { ...p, waitingForWallet: false, slow: true, uncertain: p.step === "paying" };
      set({ kind: "progress", p });
    }
  }

  async function buy() {
    const cur = stateRef.current;
    if (cur?.kind !== "form") return;
    const f = cur.form;
    const r = readForm(f);
    if (!r.ready || !r.phone || !f.amount || !f.network) return;
    const amountNgn = f.amount;
    const network = f.network;
    const my = ++run.current;
    const alive = () => run.current === my;
    let p: AirtimeProgress = { step: "paying", amountNgn, phone: maskPhone(r.phone), network, payer: me() };
    set({ kind: "progress", p });
    store(LAST, { phone: r.phone, network });

    let quote: AirtimeQuote | undefined;
    let hash: Hex;
    let writeStarted = false;
    try {
      const owner = (auth.wallet?.address ?? auth.user?.wallet) as Address | undefined;
      if (!owner) throw new Plain("Sign in again to buy airtime.");
      if (!auth.user?.wallet || owner.toLowerCase() !== auth.user.wallet.toLowerCase()) throw new Plain("Your wallet changed. Refresh the page and try again.");
      if (auth.wallet?.chainId !== celo.id) await auth.switchChain(celo.id);
      const connectedWallet = auth.wallet ?? await auth.ensureWallet();
      const client = await auth.getWalletClient();
      const getQuote = async () => {
        const q = await call<{ quote?: AirtimeQuote }>("/api/airtime/quote", { phone: r.phone, amountNgn, network });
        if (!q.ok || !q.j.quote) throw new Plain(q.j.message ?? "Airtime isn't available right now. Try again in a minute.");
        return q.j.quote;
      };
      quote = await getQuote();
      // A price that is nearly out of time would be paid too late (and refunded): ask for a fresh one, once.
      if (Date.parse(quote.expiresAt) - Date.now() < 60_000) quote = await getQuote();
      if (!alive()) return;
      p = { ...p, orderId: quote.id, gd: quote.gd, phone: quote.phone || p.phone, waitingForWallet: true };
      set({ kind: "progress", p });
      // Jara only accepts payments made through JaraPartnerPay (D215): approve exactly this order's G$ for it, then pay.
      // The approve moves no money, so any failure up to the pay step is safe to try again.
      const gdWei = BigInt(quote.gdWei);
      const reader = createPublicClient({ chain: celo, transport: http() });
      const allowed = await reader.readContract({ address: CELO.gd, abi: ERC20_ABI, functionName: "allowance", args: [owner, quote.payContract] }).catch(() => BigInt(0));
      if (allowed < gdWei) {
        if (alive()) set({ kind: "progress", p: (p = { ...p, twoPrompts: true }) });
        // Always the G$ contract we know, never a token address a server names.
        const approveHash = await writeWalletContract(client, connectedWallet, { account: owner, chain: celo, address: CELO.gd, abi: ERC20_ABI, functionName: "approve", args: [quote.payContract, gdWei] });
        if (!alive()) return;
        const approved = await reader.waitForTransactionReceipt({ hash: approveHash, timeout: 120_000 }).catch(() => null);
        if (!approved || approved.status !== "success") throw new Plain("Your wallet didn't finish getting ready to pay. Nothing was paid. Try again.");
      }
      if (!alive()) return;
      // Save the order before asking the wallet to pay. If its RPC times out after broadcasting, never create a second order blindly.
      store<Pending>(PENDING, { id: quote.id, amountNgn, phone: p.phone, network, gd: quote.gd, at: Date.now(), wallet: me() });
      writeStarted = true;
      hash = await writeWalletContract(client, connectedWallet, { account: owner, chain: celo, address: quote.payContract, abi: JARA_PAY_ABI, functionName: "pay", args: [quote.orderRef, gdWei] });
    } catch (e) {
      const failure = e instanceof Plain ? null : classifyAirtimeWalletError(e);
      const definitelyUnsent = failure !== null && failure.category !== "ambiguous" && failure.category !== "disconnected";
      if (!alive()) {
        if (quote && writeStarted && definitelyUnsent) {
          const pending = store<Pending>(PENDING);
          if (pending?.id === quote.id) store(PENDING, null);
        }
        return;
      }
      if (quote && writeStarted && !definitelyUnsent) {
        p = { ...p, waitingForWallet: false, uncertain: true };
        if (alive()) set({ kind: "progress", p });
        await follow(p, quote.id, my);
        return;
      }
      if (quote && writeStarted && definitelyUnsent) {
        const pending = store<Pending>(PENDING);
        if (pending?.id === quote.id) store(PENDING, null);
      }
      // Before the pay step nothing can have left the wallet (an approve moves no money), so say that plainly.
      const text = e instanceof Plain ? e.message : quote && !writeStarted ? (failure!.category === "ambiguous" || failure!.category === "disconnected" ? "Nothing was paid. Try again." : `Nothing was paid. ${failure!.message}`) : failure!.message;
      return set({ kind: "form", form: { ...f, error: text } });
    }
    if (!quote) return;

    // The G$ has left the wallet. From here on nothing is "cancelled": we keep going until the airtime is there or the G$ is back.
    p = { ...p, txHash: hash, sentAt: Date.now(), waitingForWallet: false };
    savePending(quote.id, p);
    if (alive()) set({ kind: "progress", p });
    try {
      const receipt = await createPublicClient({ chain: celo, transport: http() }).waitForTransactionReceipt({ hash, timeout: 120_000 });
      if (receipt.status !== "success") {
        store(PENDING, null);
        return alive() && set({ kind: "progress", p: { ...p, step: "failed" } });
      }
    } catch {
      // Not seen in time: the server's check below says whether it landed.
    }
    await follow(p, quote.id, my);
  }

  /** Pick up an order a closed sheet or a reload left behind. */
  async function resume() {
    const pend = store<Pending>(PENDING);
    if (!pend) return;
    // Another account's order stays saved for them; this person never started it.
    const wallet = me();
    if (pend.wallet && wallet && pend.wallet !== wallet) return;
    const my = ++run.current;
    const alive = () => run.current === my;
    const r = await call<{ order?: AirtimeOrderView }>(`/api/airtime/status?id=${encodeURIComponent(pend.id)}`);
    if (!alive()) return;
    if (!r.j.order) {
      const recoveryError = r.status === 404
        ? pend.txHash
          ? "We couldn't find this order with Jara. Your transaction hash is still saved; contact support before trying again."
          : "We couldn't find this order with Jara. Your pending airtime order is saved; contact support before trying again."
        : r.j.message ?? "We couldn't check this order right now. Your pending airtime order is saved.";
      set({ kind: "progress", p: { step: "paying", orderId: pend.id, amountNgn: pend.amountNgn, phone: pend.phone, network: pend.network, gd: pend.gd, txHash: pend.txHash, sentAt: pend.sentAt, payer: pend.wallet, uncertain: true, recoveryError } });
      return;
    }
    const step = stepFor(r.j.order.status);
    if (isFinalStep(step)) return void store(PENDING, null);
    const payer = pend.wallet ?? me();
    const view: AirtimeProgress = { step: "paying", orderId: pend.id, amountNgn: pend.amountNgn, phone: pend.phone, network: pend.network, gd: pend.gd, txHash: pend.txHash, payer };
    // An expired order whose payment Celo never saw is over: say so once and offer a new order (D239).
    if (r.j.order.status === "expired") {
      const reader = createPublicClient({ chain: celo, transport: http() });
      const first = await checkAirtimePayment(reader, pend.id, payer, pend.txHash);
      const check = first === "missing" ? await checkAirtimePayment(reader, pend.id, payer, pend.txHash) : first;
      if (!alive()) return;
      if (check === "missing" || check === "reverted") {
        store(PENDING, null);
        return set({ kind: "progress", p: { ...view, step: "failed", ended: check === "missing" ? "expired" : undefined } });
      }
    }
    // Orders saved before D239 have no sentAt: the last save is the closest thing we have.
    const sentAt = pend.txHash ? pend.sentAt ?? pend.at : undefined;
    const p: AirtimeProgress = { ...view, step: r.j.order.status === "expired" ? "paying" : step, sentAt, uncertain: !pend.txHash || r.j.order.status === "expired" };
    set({ kind: "progress", p });
    await follow(p, pend.id, my, r.j.order.status);
  }

  async function recover(txHash: string) {
    const current = stateRef.current;
    if (current?.kind !== "progress" || (!current.p.uncertain && !(current.p.slow && current.p.step === "paying"))) return;
    const orderId = current.p.orderId ?? store<Pending>(PENDING)?.id;
    if (!orderId) return set({ kind: "progress", p: { ...current.p, recoveryError: "We lost the order reference. Contact support before trying again." } });
    const my = ++run.current;
    const pending = store<Pending>(PENDING);
    const base = { ...current.p, orderId, recovering: true, recoveryError: undefined };
    set({ kind: "progress", p: base });
    const result = await call<{ order?: AirtimeOrderView; pending?: boolean; error?: string }>("/api/airtime/confirm", { id: orderId, txHash });
    if (my !== run.current) return;
    if (result.j.order) {
      const paymentNeedsCheck = result.j.order.status === "quoted" || result.j.order.status === "expired";
      const step = result.j.order.status === "expired" && paymentNeedsCheck ? "paying" : stepFor(result.j.order.status);
      const next: AirtimeProgress = { ...base, step, txHash: result.j.order.txHash ?? txHash, uncertain: paymentNeedsCheck, recovering: false };
      if (isFinalStep(step)) store(PENDING, null);
      else savePending(orderId, next, pending?.at);
      set({ kind: "progress", p: next });
      if (!isFinalStep(step)) await follow(next, orderId, my, result.j.order.status);
      return;
    }
    if (result.j.pending) {
      const next = { ...base, txHash, uncertain: false, recovering: false };
      savePending(orderId, next, pending?.at);
      set({ kind: "progress", p: next });
      await follow(next, orderId, my);
      return;
    }
    const rejectedNow: AirtimeProgress = { ...base, recovering: false, recoveryError: result.j.message ?? "We couldn't verify that transaction. Check the hash and try again." };
    set({ kind: "progress", p: rejectedNow });
    // Jara refused this hash: keep watching, so an order whose payment never reached Celo ends instead of sticking (D239).
    if (result.status === 422) await follow({ ...rejectedNow, txHash }, orderId, my, result.j.error === "quote_expired" ? "expired" : undefined);
  }

  const h: AirtimeHandlers = {
    onChange: (patch) => set(stateRef.current?.kind === "form" ? { kind: "form", form: patchForm(stateRef.current.form, patch) } : stateRef.current),
    onBuy: () => void buy(),
    onBack: () => {
      run.current += 1;
      set(null);
    },
    onRetry: open,
    onRecover: (txHash) => void recover(txHash),
    onDone: () => {
      run.current += 1;
      set(null);
      onClose();
    },
  };

  return { state, h, open, reset, resume, running: state?.kind === "progress" && !isFinalStep(state.p.step) };
}
