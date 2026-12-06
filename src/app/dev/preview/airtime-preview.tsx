"use client";

import * as React from "react";

import { AirtimeView, newForm, patchForm, type AirtimeForm, type AirtimeHandlers, type AirtimeProgress, type AirtimeState } from "@/components/daily/airtime";

/** Example data only, for design review: 52,000 G$ (about ₦7,980) at ₦0.1535 a G$. */
const BASE = { balanceGd: 52_000, ngnPerGd: 0.1535 };
const FILLED = { ...newForm({ phone: "0803 123 4567", network: null, ...BASE }), amount: 500 };
const TX = "0x8d1c0b3f2e4a5b6c7d8e9f00112233445566778899aabbccddeeff0011223344";
const P: AirtimeProgress = { step: "paying", amountNgn: 500, phone: "0803•••567", network: "mtn", gd: "3257" };

const form = (f: Partial<AirtimeForm>): AirtimeState => ({ kind: "form", form: { ...FILLED, ...f } });
const progress = (p: Partial<AirtimeProgress>): AirtimeState => ({ kind: "progress", p: { ...P, ...p } });

const STATES: Record<string, AirtimeState> = {
  blank: { kind: "form", form: newForm({ ...BASE }) },
  form: form({}),
  other: form({ other: true, otherText: "750", amount: 750 }),
  "other-low": form({ other: true, otherText: "40", amount: 40 }),
  "bad-number": form({ phone: "0803 123 45", network: "mtn", picked: true }),
  "not-enough": form({ balanceGd: 1_200 }),
  "not-enough-exact": form({ balanceGd: 1_200, error: "You need 2,058 G$ more for this airtime. You have 1,200 G$." }),
  error: form({ error: "You cancelled it in your wallet. Nothing was sent." }),
  paying: progress({}),
  wallet: progress({ waitingForWallet: true }),
  checking: progress({ txHash: TX }),
  sending: progress({ step: "sending", txHash: TX }),
  slow: progress({ step: "sending", txHash: TX, slow: true }),
  done: progress({ step: "done", txHash: TX }),
  refunding: progress({ step: "refunding", txHash: TX }),
  refunded: progress({ step: "refunded", txHash: TX }),
  late: progress({ step: "late", txHash: TX }),
  failed: progress({ step: "failed" }),
};

/** Airtime for G$ (D203): ?airtime=blank | form | other | other-low | bad-number | not-enough | not-enough-exact | error | paying | wallet | checking | sending | slow | done | refunding | refunded | late | failed. The form is live: type, pick chips. */
export function AirtimePreview({ state }: { state: string }) {
  const [s, setS] = React.useState<AirtimeState>(STATES[state] ?? STATES.form);
  const noop = () => {};
  const h: AirtimeHandlers = {
    onChange: (patch) => setS((cur) => (cur.kind === "form" ? { kind: "form", form: patchForm(cur.form, patch) } : cur)),
    onBuy: noop,
    onBack: noop,
    onRetry: noop,
    onRecover: noop,
    onDone: noop,
  };
  return (
    <main className="flex min-h-dvh items-end justify-center bg-violet-ink/30 sm:items-center">
      <div className="w-full max-w-[480px] rounded-t-[28px] bg-canvas px-4 pt-2.5 pb-7 shadow-pop sm:rounded-[28px]">
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-grey-400/50" aria-hidden />
        <p className="eyebrow mb-3 px-1">Buy airtime</p>
        <AirtimeView state={s} h={h} />
        <p className="mt-3 text-center text-[11px] text-grey-400">Example data for design review.</p>
      </div>
    </main>
  );
}
