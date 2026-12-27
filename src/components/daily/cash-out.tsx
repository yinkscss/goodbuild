"use client";

import * as React from "react";
import { Dialog as D } from "radix-ui";
import { createPublicClient, http, maxUint256, parseSignature, parseUnits, type Address, type Hex } from "viem";
import { celo } from "viem/chains";
import { ArrowRight, Check, Landmark, Loader2, RotateCcw, Smartphone } from "lucide-react";

import { GOODDOLLAR_MAINNET } from "@/config/gooddollar";
import { useAuth } from "@/lib/auth/context";
import { AlreadySentError } from "@/lib/auth/already-sent";
import { writeWalletContract } from "@/lib/auth/wallet-transactions";
import { balanceNeededNaira } from "@/lib/cashout/amounts";
import { CASHOUT_ABI, GD_PERMIT_DOMAIN, PERMIT_TYPES, ZERO_PERMIT } from "@/lib/cashout/contract";
import { endedText, type QuoteView, type StreakStep } from "@/lib/cashout/streak-goodcash";
import { cashOutWeekOn, GOODCASH_URL, NUDGE, walletLacksCelo } from "@/lib/cashout/cashout-week";
import { GOODCASH_ROUTER, TRANSFER_AND_CALL_ABI, checkCashOutTx, type CashOutOrder, type CashOutTx } from "@/lib/goodcash/cashout";
import { cn } from "@/lib/utils";
import { AirtimeView, useAirtime } from "./airtime";
import { BTN, CARD, Problem } from "./sheet-ui";
import { naira } from "./use-daily";

/**
 * One-tap cash out to a Nigerian bank (D201). The sheet shows the G$ in naira and one button: "Cash out ₦X to GTBank ••7890".
 * Behind the tap: the server creates the Paycrest order, the person's wallet makes one GoodBuildCashout call (and, the
 * first time only, signs a G$ permit) that swaps G$ and pays Paycrest exactly, and Paycrest pays the bank. GoodBuild
 * never holds the money. The bank is added once and checked with Paycrest ("Is this you?").
 */

export interface Account {
  institution: string;
  institutionName: string;
  last4: string;
  accountName: string;
}
/** The sheet's numbers when GoodCash pays (D210, the default). The amount is in G$; the minimum is GoodCash's, read live. */
export interface GoodCashSummary {
  provider: "goodcash";
  open: boolean;
  account: Account | null;
  balanceGd: number | null;
  balanceNaira: number | null;
  ngnPerGd: number | null;
  minimumG: number | null;
  maximumG: number | null;
  defaultAmountG: number;
  openAtNaira: number | null;
  /** A cash out whose G$ has gone and that hasn't landed yet: the sheet follows it instead of offering another. */
  active: { id: string; step: StreakStep; naira: number; bankName: string; accountName: string; last4: string; txHash: string | null } | null;
  airtime: boolean;
}
export interface PaycrestSummary {
  provider?: "paycrest";
  open: boolean;
  account: Account | null;
  balanceGd: number | null;
  balanceNaira: number | null;
  cashable: number;
  minNaira: number;
  /** Naira per G$ (for the airtime price estimate), or null when the price isn't available. */
  ngnPerGd: number | null;
  /** The server has Jara's key and airtime isn't switched off (D203). Decided at runtime. */
  airtime: boolean;
}
export type Summary = GoodCashSummary | PaycrestSummary;
export type Step = StreakStep;
export type CashOutState =
  | { kind: "loading" }
  | { kind: "closed" }
  | { kind: "add-bank"; banks: Array<{ code: string; name: string }>; checking: boolean; error?: string }
  | { kind: "confirm-name"; account: Account }
  | { kind: "ready"; summary: PaycrestSummary; amount: number; editing: boolean; error?: string }
  | { kind: "ready-gc"; summary: GoodCashSummary; amountG: number; quote: QuoteView | null; quoting: boolean; editing: boolean; error?: string; errorCode?: string }
  | { kind: "progress"; step: Step; amount: number; account: Account; txHash?: string; waitingForWallet?: boolean; /** We stopped asking before it finished. */ stopped?: boolean };

export interface CashOutHandlers {
  onAddBank: (institution: string, institutionName: string, accountIdentifier: string) => void;
  onConfirmName: () => void;
  onChangeBank: () => void;
  onAmount: (n: number) => void;
  /** GoodCash: the amount in G$. */
  onAmountG: (n: number) => void;
  onToggleEdit: () => void;
  onCashOut: () => void;
  onRetry: () => void;
  /** Ask about the same cash out again. Never sends anything. */
  onCheckAgain?: () => void;
  onClose: () => void;
  onAirtime: () => void;
}

const bankLabel = (a: Pick<Account, "institutionName" | "last4">) => `${a.institutionName} ••${a.last4}`;

/** The sheet's content for one state. Pure, so the dev preview and tests render every state. */
export function CashOutView({ state, h, airtime }: { state: CashOutState; h: CashOutHandlers; airtime: boolean }) {
  return (
    <div className="grid grid-cols-1 gap-3">
      {state.kind === "loading" && (
        <div className={cn(CARD, "grid grid-cols-1 gap-3")} aria-busy>
          <div className="h-4 w-24 animate-pulse rounded bg-tint" />
          <div className="h-9 w-40 animate-pulse rounded bg-tint" />
          <div className="h-12 animate-pulse rounded-full bg-tint" />
        </div>
      )}

      {state.kind === "closed" && (
        <div className={CARD}>
          <p className="font-semibold">Cash out opens soon</p>
          <p className="mt-1 text-sm text-grey-600">Your G$ stays safe in your wallet until then.</p>
        </div>
      )}

      {state.kind === "add-bank" && <AddBank banks={state.banks} checking={state.checking} error={state.error} onAdd={h.onAddBank} />}

      {state.kind === "confirm-name" && (
        <div className={CARD}>
          <p className="eyebrow">Is this you?</p>
          <p className="mt-2 font-display text-[22px] leading-tight tracking-[-.02em] uppercase">{state.account.accountName}</p>
          <p className="mt-1 text-sm text-grey-600">{bankLabel(state.account)}</p>
          <button type="button" onClick={h.onConfirmName} className={cn(BTN, "mt-4")}>
            Yes, that&apos;s me <span className="grid size-9 place-items-center rounded-full bg-pink text-violet-ink"><ArrowRight className="size-4" /></span>
          </button>
          <button type="button" onClick={h.onChangeBank} className="mt-2 w-full py-2 text-sm font-medium text-violet">
            No, change the account
          </button>
        </div>
      )}

      {state.kind === "ready" && <Ready s={state} h={h} />}

      {state.kind === "ready-gc" && <ReadyGoodCash s={state} h={h} />}

      {state.kind === "progress" && <Progress s={state} h={h} />}

      {airtime && state.kind !== "progress" && state.kind !== "loading" && (
        <button type="button" onClick={h.onAirtime} className={cn(CARD, "flex w-full items-center gap-3 text-left text-sm outline-none focus-visible:shadow-focus")}>
          <Smartphone className="size-5 text-violet" />
          <span className="flex-1">
            <b className="block">Buy airtime</b>
            <span className="text-xs text-grey-600">Any network, paid with your G$</span>
          </span>
          <ArrowRight className="size-4 text-violet" />
        </button>
      )}
    </div>
  );
}

function AddBank({ banks, checking, error, onAdd }: { banks: Array<{ code: string; name: string }>; checking: boolean; error?: string; onAdd: CashOutHandlers["onAddBank"] }) {
  const [bank, setBank] = React.useState("");
  const [acct, setAcct] = React.useState("");
  const field = "w-full rounded-[14px] bg-canvas px-3.5 py-3 text-[15px] outline-none focus-visible:shadow-focus";
  const ok = bank && acct.length === 10 && !checking;
  return (
    <form
      className={cn(CARD, "grid grid-cols-1 gap-3")}
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) onAdd(bank, banks.find((b) => b.code === bank)?.name ?? bank, acct);
      }}
    >
      <div>
        <p className="font-semibold">Where should we send your money?</p>
        <p className="mt-0.5 text-sm text-grey-600">You only do this once.</p>
      </div>
      <label className="grid grid-cols-1 gap-1 text-xs font-medium text-grey-600">
        Bank
        <select id="cashout-bank" value={bank} onChange={(e) => setBank(e.target.value)} className={field}>
          <option value="">{banks.length ? "Choose your bank" : "Loading banks…"}</option>
          {banks.map((b) => (
            <option key={b.code} value={b.code}>
              {b.name}
            </option>
          ))}
        </select>
      </label>
      <label className="grid grid-cols-1 gap-1 text-xs font-medium text-grey-600">
        Account number
        <input id="cashout-account" inputMode="numeric" autoComplete="off" maxLength={10} placeholder="10 digits" value={acct} onChange={(e) => setAcct(e.target.value.replace(/\D/g, ""))} className={cn(field, "font-mono tracking-wider")} />
      </label>
      {error && <Problem text={error} />}
      <button type="submit" disabled={!ok} className={BTN}>
        {checking ? "Checking the account…" : "Continue"}
        <span className="grid size-9 place-items-center rounded-full bg-pink text-violet-ink">{checking ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}</span>
      </button>
    </form>
  );
}

function Ready({ s, h }: { s: Extract<CashOutState, { kind: "ready" }>; h: CashOutHandlers }) {
  const { summary, amount } = s;
  const account = summary.account!;
  // The margin and the ₦100 steps come off first, so a balance a little over the minimum may still not be enough.
  const short = summary.balanceNaira !== null && summary.cashable < summary.minNaira;
  const needed = balanceNeededNaira(summary.minNaira);
  const ok = !short && amount >= summary.minNaira && amount <= summary.cashable;
  return (
    <>
      <div className={CARD}>
        <p className="eyebrow">Your G$ is worth about</p>
        <p className="mt-1 font-display text-[40px] leading-none tracking-[-.04em] text-violet">{summary.balanceNaira === null ? "—" : naira(summary.balanceNaira)}</p>
        {summary.balanceGd !== null && <p className="mt-1 text-sm text-grey-600">You have {gAmount(summary.balanceGd)} in your wallet now.</p>}
        <button type="button" onClick={h.onChangeBank} className="mt-3 flex w-full items-center gap-2 rounded-[14px] bg-canvas px-3 py-2.5 text-left text-sm">
          <Landmark className="size-4 text-violet" />
          <span className="min-w-0 flex-1 truncate">
            {bankLabel(account)} · <span className="text-grey-600">{account.accountName}</span>
          </span>
          <span className="text-xs font-medium text-violet">Change</span>
        </button>
      </div>

      {short ? (
        <div className={CARD}>
          <p className="font-semibold">Cash out opens at {naira(needed)}</p>
          <p className="mt-1 text-sm text-grey-600">About {naira(Math.max(1, Math.ceil(needed - (summary.balanceNaira ?? 0))))} to go. Keep your streak and you&apos;ll get there.</p>
        </div>
      ) : (
        <>
          <button type="button" disabled={!ok} onClick={h.onCashOut} className={cn(BTN, "py-2 text-base")}>
            <span className="text-left">
              Cash out {naira(amount)}
              <span className="block text-xs font-medium opacity-80">to {bankLabel(account)}</span>
            </span>
            <span className="grid size-11 place-items-center rounded-full bg-pink text-violet-ink">
              <ArrowRight className="size-5" />
            </span>
          </button>
          {s.editing ? (
            <label className="grid grid-cols-1 gap-1 px-1 text-xs font-medium text-grey-600">
              Amount, from {naira(summary.minNaira)} to {naira(summary.cashable)}
              <input id="cashout-amount" type="number" inputMode="numeric" min={summary.minNaira} max={summary.cashable} step={100} value={amount || ""} onChange={(e) => h.onAmount(Number(e.target.value))} className="rounded-[14px] bg-surface px-3.5 py-3 text-[15px] shadow-card outline-none focus-visible:shadow-focus" />
            </label>
          ) : (
            <button type="button" onClick={h.onToggleEdit} className="py-1 text-sm font-medium text-violet">
              Cash out a different amount
            </button>
          )}
          <p className="px-1 text-center text-xs text-grey-600">Usually in your bank within minutes. If anything fails, the money comes back to your wallet.</p>
        </>
      )}
      {s.error && <Problem text={s.error} retry={h.onRetry} />}
    </>
  );
}

const gAmount = (n: number) => `${Math.round(n).toLocaleString("en-US")} G$`;

/**
 * GoodCash's sheet (D210). The amount is in G$ (the whole balance by default). Every fee line is the quote's own, with its
 * naira, then what the bank gets: the fee shown is the fee charged, because the quote's fee percent goes back with the tap.
 */
function ReadyGoodCash({ s, h }: { s: Extract<CashOutState, { kind: "ready-gc" }>; h: CashOutHandlers }) {
  const { summary, amountG, quote } = s;
  const account = summary.account!;
  const min = summary.minimumG ?? 0;
  const max = Math.min(summary.balanceGd ?? 0, summary.maximumG ?? Infinity);
  const short = summary.balanceGd !== null && summary.balanceGd < min;
  const inRange = amountG >= min && amountG <= max;
  const ok = !short && inRange && !s.quoting && quote !== null && quote.enough;
  return (
    <>
      <div className={CARD}>
        <p className="eyebrow">Your G$ is worth about</p>
        <p className="mt-1 font-display text-[40px] leading-none tracking-[-.04em] text-violet">{summary.balanceNaira === null ? "—" : naira(summary.balanceNaira)}</p>
        {summary.balanceGd !== null && <p className="mt-1 text-sm text-grey-600">You have {gAmount(summary.balanceGd)} in your wallet now.</p>}
        <button type="button" onClick={h.onChangeBank} className="mt-3 flex w-full items-center gap-2 rounded-[14px] bg-canvas px-3 py-2.5 text-left text-sm">
          <Landmark className="size-4 text-violet" />
          <span className="min-w-0 flex-1 truncate">
            {bankLabel(account)} · <span className="text-grey-600">{account.accountName}</span>
          </span>
          <span className="text-xs font-medium text-violet">Change</span>
        </button>
      </div>

      {short ? (
        <div className={CARD}>
          <p className="font-semibold">Cash out opens at {summary.openAtNaira === null ? gAmount(min) : naira(summary.openAtNaira)}</p>
          <p className="mt-1 text-sm text-grey-600">
            {summary.openAtNaira !== null && summary.balanceNaira !== null ? `About ${naira(Math.max(0, summary.openAtNaira - summary.balanceNaira))} to go. ` : ""}Keep your streak and you&apos;ll get there.
          </p>
        </div>
      ) : (
        <>
          <div className={CARD} aria-busy={s.quoting}>
            <p className="eyebrow">Cashing out {gAmount(amountG)}</p>
            {quote && !s.quoting ? (
              <dl className="mt-2 grid grid-cols-1 gap-1.5 text-sm">
                {quote.fees.map((f) => (
                  <div key={f.key} className="flex items-baseline justify-between gap-3">
                    <dt className="min-w-0 text-grey-600">{f.label}</dt>
                    <dd className="shrink-0 tabular-nums">{f.naira === null ? "" : `−${naira(f.naira)}`}</dd>
                  </div>
                ))}
                <div className="mt-1 flex items-baseline justify-between gap-3 border-t border-hairline pt-2">
                  <dt className="font-semibold">You get</dt>
                  <dd className="font-display text-[22px] leading-none tracking-[-.02em] text-violet tabular-nums">{naira(quote.naira)}</dd>
                </div>
              </dl>
            ) : (
              <div className="mt-3 grid grid-cols-1 gap-2" aria-hidden>
                <div className="h-4 animate-pulse rounded bg-tint" />
                <div className="h-4 animate-pulse rounded bg-tint" />
                <div className="h-6 w-1/2 animate-pulse rounded bg-tint" />
              </div>
            )}
          </div>
          <button type="button" disabled={!ok} onClick={h.onCashOut} className={cn(BTN, "py-2 text-base")}>
            <span className="min-w-0 text-left">
              Cash out {quote ? naira(quote.naira) : ""}
              <span className="block truncate text-xs font-medium opacity-80">to {bankLabel(account)}</span>
            </span>
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-pink text-violet-ink">
              <ArrowRight className="size-5" />
            </span>
          </button>
          {s.editing ? (
            <label className="grid grid-cols-1 gap-1 px-1 text-xs font-medium text-grey-600">
              Amount in G$, from {min.toLocaleString("en-US")} to {Math.floor(max).toLocaleString("en-US")}
              <input id="cashout-amount" type="number" inputMode="numeric" min={min} max={Math.floor(max)} step={1} value={amountG || ""} onChange={(e) => h.onAmountG(Math.floor(Number(e.target.value)))} className="rounded-[14px] bg-surface px-3.5 py-3 text-[15px] shadow-card outline-none focus-visible:shadow-focus" />
            </label>
          ) : (
            <button type="button" onClick={h.onToggleEdit} className="py-1 text-sm font-medium text-violet">
              Cash out a different amount
            </button>
          )}
          <p className="px-1 text-center text-xs text-grey-600">Usually in your bank within minutes. If anything fails, the money comes back to your wallet.</p>
        </>
      )}
      {s.error && s.errorCode === "needs_network_fee" && cashOutWeekOn() ? (
        <p role="alert" className="flex items-start gap-2 rounded-[14px] bg-surface p-3 text-sm shadow-card">
          <span className="mt-1.5 size-2 shrink-0 rounded-full bg-danger" aria-hidden />
          <span className="min-w-0 flex-1">
            {NUDGE.networkFee}{" "}
            <a href={GOODCASH_URL} target="_blank" rel="noreferrer" className="font-semibold text-violet underline underline-offset-2">
              goodcash.xyz
            </a>
            .
          </span>
        </p>
      ) : s.error && (
        <>
          <Problem text={s.error} retry={s.errorCode === "not_verified" ? undefined : h.onRetry} />
          {s.errorCode === "not_verified" && (
            <a href="https://wallet.gooddollar.org" target="_blank" rel="noreferrer" className={cn(BTN, "no-underline")}>
              Verify again <span className="grid size-9 place-items-center rounded-full bg-pink text-violet-ink"><ArrowRight className="size-4" /></span>
            </a>
          )}
        </>
      )}
    </>
  );
}

const STEPS: Array<{ key: Exclude<Step, "refunded" | "failed" | "expired">; label: string; detail: string }> = [
  { key: "sending", label: "Sending", detail: "Your wallet is sending your G$" },
  { key: "converting", label: "Converting", detail: "Turning it into naira" },
  { key: "paid", label: "Paid to your bank", detail: "Check your bank app" },
];

function Progress({ s, h }: { s: Extract<CashOutState, { kind: "progress" }>; h: CashOutHandlers }) {
  if (s.step === "refunded" || s.step === "failed" || s.step === "expired") {
    const ended = endedText(s.step);
    return (
      <div className={CARD}>
        <span className="grid size-10 place-items-center rounded-full bg-tint text-violet">
          <RotateCcw className="size-5" />
        </span>
        <p className="mt-3 font-semibold">{ended.title}</p>
        <p className="mt-1 text-sm text-grey-600">{ended.body}</p>
        <button type="button" onClick={h.onRetry} className={cn(BTN, "mt-4")}>
          Try again <span className="grid size-9 place-items-center rounded-full bg-pink text-violet-ink"><RotateCcw className="size-4" /></span>
        </button>
      </div>
    );
  }
  const at = STEPS.findIndex((x) => x.key === s.step);
  const done = s.step === "paid";
  return (
    <div className={CARD} aria-live="polite">
      <p className="eyebrow">{done ? "Done" : "On its way"}</p>
      <p className="mt-1 font-display text-[28px] leading-none tracking-[-.03em] uppercase">{naira(s.amount)}</p>
      <p className="mt-1 text-sm text-grey-600">to {bankLabel(s.account)} · {s.account.accountName}</p>
      <ol className="mt-4 grid grid-cols-1 gap-0">
        {STEPS.map((step, i) => {
          const state = i < at || done ? "ok" : i === at ? "now" : "next";
          return (
            <li key={step.key} className="flex gap-3 py-2.5 [&+&]:border-t [&+&]:border-hairline">
              <span className={cn("mt-0.5 grid size-6 shrink-0 place-items-center rounded-full", state === "ok" ? "bg-success text-white" : state === "now" ? "bg-tint text-violet" : "bg-canvas text-grey-400")}>
                {state === "ok" ? <Check className="size-3.5" /> : state === "now" ? <Loader2 className={cn("size-3.5", !s.stopped && "animate-spin")} /> : <span className="size-1.5 rounded-full bg-current" />}
              </span>
              <span className={cn(state === "next" && "opacity-50")}>
                <b className="block text-sm font-semibold">{step.label}</b>
                <span className="text-xs text-grey-600">{state === "now" && s.waitingForWallet ? "Confirm in your wallet" : step.detail}</span>
              </span>
            </li>
          );
        })}
      </ol>
      {s.stopped && !done && (
        <div className="mt-3" role="status">
          <p className="text-sm text-grey-600">We couldn&apos;t confirm this yet. Your G$ may already be on its way, so check your wallet and don&apos;t cash out again.</p>
          <button type="button" onClick={h.onCheckAgain} className={cn(BTN, "mt-3")}>
            Check again <span className="grid size-9 place-items-center rounded-full bg-pink text-violet-ink"><RotateCcw className="size-4" /></span>
          </button>
        </div>
      )}
      {done && (
        <div className="mt-3 rounded-[14px] bg-canvas p-3 text-xs text-grey-600">
          {naira(s.amount)} paid to {s.account.accountName}, {bankLabel(s.account)}.
          {s.txHash && (
            <>
              {" "}
              <a className="font-medium text-violet" href={`https://celoscan.io/tx/${s.txHash}`} target="_blank" rel="noreferrer">
                See the receipt
              </a>
            </>
          )}
        </div>
      )}
      {done && (
        <button type="button" onClick={h.onClose} className="mt-3 w-full rounded-full bg-ink py-3 text-sm font-semibold text-canvas">
          Done
        </button>
      )}
    </div>
  );
}

interface Started {
  id: string;
  naira: number;
  call: { contract: Address; maxGdIn: string; usdmMax: string; usdcOut: string; payTo: Address; orderRef: Hex };
  permit: { nonce: string; deadline: string } | null;
}

const json = async <T,>(res: Response) => (await res.json().catch(() => ({}))) as T & { message?: string };

/** The sheet, wired to the API and the wallet. */
export function CashOutSheet({ open, onOpenChange, minNaira }: { open: boolean; onOpenChange: (v: boolean) => void; minNaira: number }) {
  const auth = useAuth();
  const [state, setState] = React.useState<CashOutState>({ kind: "loading" });
  const summaryRef = React.useRef<Summary | null>(null);
  const [summary, setSummary] = React.useState<Summary | null>(null);
  const air = useAirtime({ balanceGd: summary?.balanceGd ?? null, ngnPerGd: summary?.ngnPerGd ?? null, onClose: () => onOpenChange(false) });

  const { running, reset, resume } = air;
  React.useEffect(() => {
    // Stop hidden polling when the sheet closes; the saved order resumes from the same ID/hash when reopened.
    if (!open) reset();
    else if (!running) reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on sheet open/close transitions
  }, [open]);
  const wantsResume = open && summary?.airtime === true;
  React.useEffect(() => {
    if (wantsResume) void resume();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resume only needs to run when the sheet opens with airtime on
  }, [wantsResume]);

  const load = React.useCallback(async () => {
    setState({ kind: "loading" });
    const res = await fetch("/api/cashout/summary", { credentials: "same-origin" });
    const s = res.ok ? await json<Summary>(res) : null;
    setSummary(s);
    if (!s || !s.open) return setState({ kind: "closed" });
    summaryRef.current = s;
    if (s.provider === "goodcash" && s.active) {
      // A cash out is already on its way (the sheet was closed on it): follow it instead of offering another.
      const a = s.active;
      const account = { institution: "", institutionName: a.bankName, last4: a.last4, accountName: a.accountName };
      setState({ kind: "progress", step: a.step, amount: a.naira, account, txHash: a.txHash ?? undefined });
      return void follow(a.id, a.naira, account, (a.txHash ?? undefined) as Hex | undefined);
    }
    if (!s.account) return showBanks();
    if (s.provider === "goodcash") {
      const canCash = s.minimumG !== null && (s.balanceGd ?? 0) >= s.minimumG;
      setState({ kind: "ready-gc", summary: s, amountG: s.defaultAmountG, quote: null, quoting: canCash, editing: false });
      if (canCash) fetchQuote(s.defaultAmountG);
      return;
    }
    setState({ kind: "ready", summary: s, amount: s.cashable, editing: false });
  }, []);

  const quoteSeq = React.useRef(0);
  const quoteTimer = React.useRef<number | undefined>(undefined);
  const attemptRef = React.useRef<string | null>(null);

  /** GoodCash's quote for an amount, after a short pause while the person is still typing. A newer ask wins. */
  function fetchQuote(amountG: number, delay = 0) {
    window.clearTimeout(quoteTimer.current);
    const seq = ++quoteSeq.current;
    quoteTimer.current = window.setTimeout(async () => {
      const res = await fetch(`/api/cashout/quote?amountG=${amountG}`, { credentials: "same-origin" }).catch(() => null);
      const j = res ? await json<{ quote?: QuoteView }>(res) : { quote: undefined, message: "We can't get the amount right now. Try again in a minute." };
      if (seq !== quoteSeq.current) return;
      setState((st) => (st.kind === "ready-gc" && st.amountG === amountG ? { ...st, quote: j.quote ?? null, quoting: false, error: j.quote ? undefined : j.message ?? "We can't get the amount right now. Try again in a minute." } : st));
    }, delay);
  }

  async function showBanks(error?: string) {
    setState({ kind: "add-bank", banks: [], checking: false, error });
    const res = await fetch("/api/cashout/banks", { credentials: "same-origin" });
    const j = res.ok ? await json<{ banks: Array<{ code: string; name: string }> }>(res) : { banks: [] };
    setState({ kind: "add-bank", banks: j.banks ?? [], checking: false, error });
  }

  React.useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [open, load]);

  async function addBank(institution: string, institutionName: string, accountIdentifier: string) {
    setState((s) => (s.kind === "add-bank" ? { ...s, checking: true, error: undefined } : s));
    const res = await fetch("/api/cashout/account", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ institution, institutionName, accountIdentifier }) });
    const j = await json<{ account?: Account }>(res);
    if (!res.ok || !j.account) return setState((s) => (s.kind === "add-bank" ? { ...s, checking: false, error: j.message ?? "We couldn't check that account. Try again." } : s));
    setState({ kind: "confirm-name", account: j.account });
  }

  async function cashOut() {
    const s = state.kind === "ready" ? state : null;
    if (!s?.summary.account) return;
    const account = s.summary.account;
    const amount = s.amount;
    setState({ kind: "progress", step: "sending", amount, account });
    try {
      const owner = (auth.wallet?.address ?? auth.user?.wallet) as Address;
      if (!auth.user?.wallet || owner.toLowerCase() !== auth.user.wallet.toLowerCase()) throw new Plain("Your wallet changed. Refresh the page and try again.");
      if (auth.wallet?.chainId !== celo.id) await auth.switchChain(celo.id);
      const client = await auth.getWalletClient();
      const res = await fetch("/api/cashout/start", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ naira: amount }) });
      const j = await json<{ cashOut?: Started }>(res);
      if (!res.ok || !j.cashOut) throw new Plain(j.message ?? "Cash out isn't available right now. Try again in a minute.");
      const c = j.cashOut;
      const connectedWallet = auth.wallet ?? await auth.ensureWallet();
      setState({ kind: "progress", step: "sending", amount, account, waitingForWallet: true });
      let permit: { value: bigint; deadline: bigint; v: number; r: Hex; s: Hex } | typeof ZERO_PERMIT = ZERO_PERMIT;
      if (c.permit) {
        // First cash out only: one signature (no fee) lets every later cash out be a single transaction.
        const sig = await client.signTypedData({ account: owner, domain: GD_PERMIT_DOMAIN, types: PERMIT_TYPES, primaryType: "Permit", message: { owner, spender: c.call.contract, value: maxUint256, nonce: BigInt(c.permit.nonce), deadline: BigInt(c.permit.deadline) } });
        const p = parseSignature(sig);
        permit = { value: maxUint256, deadline: BigInt(c.permit.deadline), v: Number(p.v ?? BigInt(27 + (p.yParity ?? 0))), r: p.r, s: p.s };
      }
      const feeRes = await fetch("/api/cashout/fee", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ orderId: c.id, permit: { value: permit.value.toString(), deadline: permit.deadline.toString(), v: permit.v, r: permit.r, s: permit.s } }) });
      const fee = await json<{ message?: string }>(feeRes);
      if (!feeRes.ok) throw new Plain(fee.message ?? "Network fee needed. Add a little CELO, or try again in a moment.");
      const hash = await writeWalletContract(client, connectedWallet, {
        account: owner,
        chain: celo,
        address: c.call.contract,
        abi: CASHOUT_ABI,
        functionName: "cashOut",
        args: [BigInt(c.call.maxGdIn), BigInt(c.call.usdmMax), BigInt(c.call.usdcOut), c.call.payTo, c.call.orderRef, permit],
      });
      setState({ kind: "progress", step: "sending", amount, account, txHash: hash });
      const receipt = await createPublicClient({ chain: celo, transport: http() }).waitForTransactionReceipt({ hash, timeout: 180_000 });
      if (receipt.status !== "success") throw new Plain("That didn't go through. Nothing left your wallet.");
      await fetch("/api/cashout/order", { method: "PATCH", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ orderId: c.id, txHash: hash }) });
      setState({ kind: "progress", step: "converting", amount, account, txHash: hash });
      await follow(c.id, amount, account, hash);
    } catch (e) {
      const text = e instanceof Plain || e instanceof AlreadySentError ? e.message : /user rejected|denied|cancel/i.test((e as Error).message ?? "") ? "You cancelled it in your wallet. Nothing was sent." : "We couldn't finish it. Nothing left your wallet.";
      const sum = summaryRef.current;
      if (sum && sum.provider !== "goodcash") setState({ kind: "ready", summary: sum, amount, editing: false, error: text });
    }
  }

  /**
   * One tap with GoodCash (D210). The server has made the order and checked the transaction; the browser checks it again
   * against the amount it asked for, then the person's own wallet signs the single transfer. Once a hash exists nothing
   * goes back to "ready": the transfer may be on its way, so we only follow its status and never offer a retry.
   */
  async function cashOutGoodCash() {
    const s = state.kind === "ready-gc" ? state : null;
    if (!s?.summary.account || !s.quote) return;
    const { account } = s.summary;
    const { amountG } = s;
    let quote = s.quote;
    // An old quote is refreshed first; if the amount moved, the person sees the new one and taps again.
    if (Date.parse(quote.expiresAt) < Date.now() + 10_000) {
      setState({ ...s, quoting: true, error: undefined });
      const res = await fetch(`/api/cashout/quote?amountG=${amountG}`, { credentials: "same-origin" });
      const j = await json<{ quote?: QuoteView }>(res);
      if (!j.quote) return setState({ ...s, quoting: false, error: j.message ?? "We can't get the amount right now. Try again in a minute." });
      quote = j.quote;
      return setState({ ...s, quote, quoting: false, error: "We updated the amount. Check it and tap again." });
    }
    attemptRef.current ??= crypto.randomUUID().replaceAll("-", "");
    const attemptKey = attemptRef.current;
    const naira$ = quote.naira;
    setState({ kind: "progress", step: "sending", amount: naira$, account });
    let hash: Hex | undefined;
    let id: string | undefined;
    try {
      const owner = await auth.ensureWallet();
      if (!auth.user?.wallet || owner.address.toLowerCase() !== auth.user.wallet.toLowerCase()) throw new Plain("Your wallet changed. Refresh the page and try again.");
      if (owner.chainId !== celo.id) await auth.switchChain(celo.id);
      const client = await auth.getWalletClient();
      const res = await fetch("/api/cashout/start", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ amountG, feePercentShown: quote.feePercent, attemptKey }) });
      const j = await json<{ cashOut?: StartedGc; error?: string }>(res);
      if (!res.ok || !j.cashOut) {
        attemptRef.current = null;
        if (j.error === "fee_mismatch") fetchQuote(amountG);
        throw new Plain(j.message ?? "Cash out isn't available right now. Try again in a minute.", j.error);
      }
      const c = j.cashOut;
      id = c.cashOut.id;
      // Our own check, against the amount we asked for, not any figure the server sent back.
      const check = checkCashOutTx(c.transaction, c.order, parseUnits(String(amountG), 18), { testMode: c.testMode });
      if (!check.ok) throw new Plain("Something didn't look right with this cash out, so we stopped it. Nothing was sent. Please try again.", "unsafe");
      if (c.testMode) throw new Plain("Cash out is in practice mode right now, so nothing was sent.", "test_mode");
      setState({ kind: "progress", step: "sending", amount: naira$, account, waitingForWallet: true });
      hash = await writeWalletContract(client, owner, { account: owner.address as Address, chain: celo, address: GOODDOLLAR_MAINNET, abi: TRANSFER_AND_CALL_ABI, functionName: "transferAndCall", args: [GOODCASH_ROUTER, check.amountWei, check.data] });
    } catch (e) {
      if (id && e instanceof AlreadySentError) {
        // D272: it was sent, only its hash is missing. The status check finds it by wallet and amount, so follow it like any other.
        attemptRef.current = null;
        setState({ kind: "progress", step: "converting", amount: naira$, account });
        return follow(id, naira$, account);
      }
      if (!hash) {
        attemptRef.current = null;
        // D227: no CELO for the network fee, from our server (fee not covered) or from a CELO-paying wallet. MiniPay pays
        // fees in stablecoins and keeps its own message.
        const miniPay = auth.wallet?.externalId === "minipay";
        const noCelo = !(e instanceof Plain) && walletLacksCelo(e, miniPay);
        const raw = e instanceof Plain ? e.code : noCelo ? "needs_network_fee" : undefined;
        const code = raw === "needs_network_fee" && miniPay ? "network_fee" : raw;
        const text = e instanceof Plain ? e.message : noCelo ? "You need a little CELO for the network fee. Nothing was sent." : /user rejected|denied|cancel/i.test((e as Error).message ?? "") ? "You cancelled it in your wallet. Nothing was sent." : "We couldn't finish it. Nothing was sent from your wallet.";
        return setState({ ...s, quote, quoting: false, error: text, errorCode: code });
      }
    }
    if (!hash || !id) return;
    attemptRef.current = null;
    setState({ kind: "progress", step: "converting", amount: naira$, account, txHash: hash });
    // Tell GoodCash which transfer it was. If this keeps failing the status poll still finds it by wallet and amount, so just carry on.
    for (let i = 0; i < 10; i++) {
      const rep = await fetch("/api/cashout/status", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ id, txHash: hash }) }).catch(() => null);
      if (rep?.ok) break;
      await new Promise((r) => setTimeout(r, 3000));
    }
    await follow(id, naira$, account, hash);
  }

  /** The cash out being followed, so "Check again" asks about this one and never starts another. */
  const followed = React.useRef<Parameters<typeof follow> | null>(null);
  async function follow(id: string, amount: number, account: Account, txHash?: Hex) {
    followed.current = [id, amount, account, txHash];
    for (let i = 0; i < 150; i++) {
      await new Promise((r) => setTimeout(r, 4000));
      const res = await fetch(`/api/cashout/status?id=${encodeURIComponent(id)}`, { credentials: "same-origin" }).catch(() => null);
      if (!res?.ok) continue;
      const j = await json<{ step: Step; txHash?: string | null; naira?: number }>(res);
      setState({ kind: "progress", step: j.step, amount: j.naira ?? amount, account, txHash: txHash ?? (j.txHash as Hex | undefined) ?? undefined });
      if (j.step === "paid" || j.step === "refunded" || j.step === "failed" || j.step === "expired") return;
    }
    setState((s) => (s.kind === "progress" ? { ...s, stopped: true } : s));
  }
  function checkAgain() {
    if (!followed.current) return;
    setState((s) => (s.kind === "progress" ? { ...s, stopped: false } : s));
    void follow(...followed.current);
  }

  const h: CashOutHandlers = {
    onAddBank: (a, b, c) => void addBank(a, b, c),
    onConfirmName: () => void load(),
    onChangeBank: () => void showBanks(),
    onAmount: (n) => setState((s) => (s.kind === "ready" ? { ...s, amount: n } : s)),
    onAmountG: (n) => {
      setState((s) => (s.kind === "ready-gc" ? { ...s, amountG: n, quote: null, quoting: true, error: undefined, errorCode: undefined } : s));
      if (n > 0) fetchQuote(n, 450);
    },
    onToggleEdit: () => setState((s) => (s.kind === "ready" || s.kind === "ready-gc" ? { ...s, editing: !s.editing } : s)),
    onCashOut: () => void (state.kind === "ready-gc" ? cashOutGoodCash() : cashOut()),
    onRetry: () => void load(),
    onCheckAgain: checkAgain,
    onClose: () => onOpenChange(false),
    onAirtime: air.open,
  };

  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-violet-ink/30 data-[state=open]:animate-[gb-fade_.2s_ease-out]" />
        <D.Content
          aria-describedby={undefined}
          data-min={minNaira}
          className="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[90dvh] max-w-[480px] overflow-x-hidden overflow-y-auto rounded-t-[28px] bg-canvas px-4 pt-2.5 pb-[max(1.75rem,env(safe-area-inset-bottom))] shadow-pop outline-none data-[state=open]:animate-[gb-slide-up_.26s_cubic-bezier(.2,.8,.2,1)] sm:bottom-6 sm:rounded-[28px]"
        >
          <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-grey-400/50" aria-hidden />
          <D.Title className="eyebrow mb-3 px-1">{air.state ? "Buy airtime" : "Cash out to your bank"}</D.Title>
          {air.state ? <AirtimeView state={air.state} h={air.h} /> : <CashOutView state={state} h={h} airtime={summary?.airtime ?? false} />}
          {/* D227: GoodCash asks for this line on every cash-out screen it powers. */}
          {!air.state && summary?.provider === "goodcash" && <p className="mt-3 text-center text-[11px] text-grey-600">{NUDGE.poweredBy}</p>}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

class Plain extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

interface StartedGc {
  cashOut: { id: string };
  transaction: CashOutTx;
  order: CashOutOrder;
  testMode: boolean;
}
