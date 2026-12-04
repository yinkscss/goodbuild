"use client";

import * as React from "react";

import { CashOutView, type CashOutHandlers, type CashOutState, type Summary } from "@/components/daily/cash-out";

/** Example data only, for design review: GTBank ••7890 for "Ada Obi", 52,000 G$ worth ₦7,980. */
const ACCOUNT = { institution: "GTBINGLA", institutionName: "GTBank", last4: "7890", accountName: "ADA OBI" };
const SUMMARY: Summary = { open: true, account: ACCOUNT, balanceGd: 52_000, balanceNaira: 7_980, cashable: 7_100, minNaira: 1_000, ngnPerGd: 0.1535, airtime: true };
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
  ready: { kind: "ready", summary: SUMMARY, amount: SUMMARY.cashable, editing: false },
  edit: { kind: "ready", summary: SUMMARY, amount: 3_000, editing: true },
  short: { kind: "ready", summary: { ...SUMMARY, balanceNaira: 640, balanceGd: 4_170, cashable: 500 }, amount: 500, editing: false },
  error: { kind: "ready", summary: SUMMARY, amount: SUMMARY.cashable, editing: false, error: "You cancelled it in your wallet. Nothing was sent." },
  wallet: { kind: "progress", step: "sending", amount: 7_100, account: ACCOUNT, waitingForWallet: true },
  converting: { kind: "progress", step: "converting", amount: 7_100, account: ACCOUNT, txHash: "0x8d1c0b3f2e4a5b6c7d8e9f00112233445566778899aabbccddeeff0011223344" },
  paid: { kind: "progress", step: "paid", amount: 7_100, account: ACCOUNT, txHash: "0x8d1c0b3f2e4a5b6c7d8e9f00112233445566778899aabbccddeeff0011223344" },
  refunded: { kind: "progress", step: "refunded", amount: 7_100, account: ACCOUNT },
};

const noop = () => {};
const H: CashOutHandlers = { onAddBank: noop, onConfirmName: noop, onChangeBank: noop, onAmount: noop, onToggleEdit: noop, onCashOut: noop, onRetry: noop, onClose: noop, onAirtime: noop };

/** One-tap cash out (D201): ?cashout=add-bank | bad-account | confirm | ready | edit | short | error | wallet | converting | paid | refunded | closed | loading. */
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
