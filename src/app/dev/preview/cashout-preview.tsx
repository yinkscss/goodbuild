"use client";

import * as React from "react";

import { CashOutView, type CashOutHandlers, type CashOutState, type GoodCashSummary, type PaycrestSummary } from "@/components/daily/cash-out";
import type { QuoteView } from "@/lib/cashout/streak-goodcash";

/** Example data only, for design review: GTBank ••7890 for "Ada Obi", 52,000 G$ worth ₦7,980. */
const ACCOUNT = { institution: "GTBINGLA", institutionName: "GTBank", last4: "7890", accountName: "ADA OBI" };
const PAYCREST: PaycrestSummary = { provider: "paycrest", open: true, account: ACCOUNT, balanceGd: 52_000, balanceNaira: 7_980, cashable: 7_100, minNaira: 1_000, ngnPerGd: 0.1535, airtime: true };
/** GoodCash (D210): 52,000 G$ at ₦0.1535 is worth ₦7,982; its minimum is 5,050 G$ (about ₦775). */
const SUMMARY: GoodCashSummary = { provider: "goodcash", open: true, account: ACCOUNT, balanceGd: 52_000, balanceNaira: 7_982, ngnPerGd: 0.1535, minimumG: 5_050, maximumG: 200_000, defaultAmountG: 52_000, openAtNaira: 776, active: null, airtime: true };
const QUOTE: QuoteView = {
  amountG: 52_000,
  naira: 6_281,
  feePercent: 1,
  expiresAt: "2099-01-01T00:00:00.000Z",
  enough: true,
  minimumG: 5_050,
  fees: [
    { key: "gooddollar_contribution", label: "GoodDollar exit contribution (10%)", naira: 798 },
    { key: "goodcash_fee", label: "Service fee (1%)", naira: 72 },
    { key: "payout_fee", label: "Bank transfer fee", naira: 31 },
  ],
};
const BANKS = [
  { code: "ABNGNGLA", name: "Access Bank" },
  { code: "GTBINGLA", name: "GTBank" },
  { code: "OPAYNGPC", name: "OPay" },
];

const STATES: Record<string, CashOutState> = {
  closed: { kind: "closed" },
  loading: { kind: "loading" },
  "add-bank": { kind: "add-bank", banks: BANKS, checking: false },
  "bad-account": { kind: "add-bank", banks: BANKS, checking: false, error: "We couldn't find that account. Check the bank and the number." },
  confirm: { kind: "confirm-name", account: ACCOUNT },
  ready: { kind: "ready-gc", summary: SUMMARY, amountG: 52_000, quote: QUOTE, quoting: false, editing: false },
  quoting: { kind: "ready-gc", summary: SUMMARY, amountG: 52_000, quote: null, quoting: true, editing: false },
  edit: { kind: "ready-gc", summary: SUMMARY, amountG: 20_000, quote: { ...QUOTE, amountG: 20_000, naira: 2_416, fees: [{ ...QUOTE.fees[0], naira: 307 }, { ...QUOTE.fees[1], naira: 28 }, { ...QUOTE.fees[2], naira: 31 }] }, quoting: false, editing: true },
  short: { kind: "ready-gc", summary: { ...SUMMARY, balanceNaira: 640, balanceGd: 4_170, defaultAmountG: 4_170 }, amountG: 4_170, quote: null, quoting: false, editing: false },
  error: { kind: "ready-gc", summary: SUMMARY, amountG: 52_000, quote: QUOTE, quoting: false, editing: false, error: "You cancelled it in your wallet. Nothing was sent." },
  /** D227: no CELO for the network fee during Cash Out Week. */
  "network-fee": { kind: "ready-gc", summary: SUMMARY, amountG: 52_000, quote: QUOTE, quoting: false, editing: false, error: "Network fee needed. Add a little CELO to your wallet, or try again in a moment.", errorCode: "needs_network_fee" },
  "not-verified": { kind: "ready-gc", summary: SUMMARY, amountG: 52_000, quote: QUOTE, quoting: false, editing: false, error: "Your GoodDollar face check has run out. Verify again, then come back. Your G$ is safe.", errorCode: "not_verified" },
  "fees-changed": { kind: "ready-gc", summary: SUMMARY, amountG: 52_000, quote: { ...QUOTE, naira: 6_204 }, quoting: false, editing: false, error: "The fees changed while you were looking. We've updated them. Check the new amount and tap again." },
  "paycrest-ready": { kind: "ready", summary: PAYCREST, amount: PAYCREST.cashable, editing: false },
  "paycrest-short": { kind: "ready", summary: { ...PAYCREST, balanceNaira: 640, balanceGd: 4_170, cashable: 500 }, amount: 500, editing: false },
  wallet: { kind: "progress", step: "sending", amount: 6_281, account: ACCOUNT, waitingForWallet: true },
  converting: { kind: "progress", step: "converting", amount: 6_281, account: ACCOUNT, txHash: "0x8d1c0b3f2e4a5b6c7d8e9f00112233445566778899aabbccddeeff0011223344" },
  paid: { kind: "progress", step: "paid", amount: 6_281, account: ACCOUNT, txHash: "0x8d1c0b3f2e4a5b6c7d8e9f00112233445566778899aabbccddeeff0011223344" },
  refunded: { kind: "progress", step: "refunded", amount: 6_281, account: ACCOUNT },
  expired: { kind: "progress", step: "expired", amount: 6_281, account: ACCOUNT },
  failed: { kind: "progress", step: "failed", amount: 6_281, account: ACCOUNT },
};

const noop = () => {};
const H: CashOutHandlers = { onAddBank: noop, onConfirmName: noop, onChangeBank: noop, onAmount: noop, onAmountG: noop, onToggleEdit: noop, onCashOut: noop, onRetry: noop, onClose: noop, onAirtime: noop };

/** One-tap cash out (D210, GoodCash): ?cashout=add-bank | bad-account | confirm | ready | quoting | edit | short | error | not-verified | fees-changed | wallet | converting | paid | refunded | expired | failed | closed | loading | paycrest-ready | paycrest-short. */
export function CashOutPreview({ state }: { state: string }) {
  return (
    <main className="flex min-h-dvh items-end justify-center bg-violet-ink/30 sm:items-center">
      <div className="w-full max-w-[480px] rounded-t-[28px] bg-canvas px-4 pt-2.5 pb-7 shadow-pop sm:rounded-[28px]">
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-grey-400/50" aria-hidden />
        <p className="eyebrow mb-3 px-1">Cash out to your bank</p>
        <CashOutView state={STATES[state] ?? STATES.ready} h={H} airtime />
        <p className="mt-3 text-center text-[11px] text-grey-400">Example data for design review.</p>
      </div>
    </main>
  );
}
