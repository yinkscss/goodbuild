"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { LEVEL_HALF_PARTS } from "@/lib/streak-levels";

export interface FundingJson {
  bankDay: string | null;
  bankGd: number;
  heldGd: number;
  heldPeople: number;
  sharesGd: number;
  paybackGd: number;
  walletGd: number;
  walletCelo: number;
  addGd: number;
  addCelo: number;
  debtNaira: number;
  builders: number;
}

const n = (v: number) => Math.round(v).toLocaleString("en-US");
const row = "flex min-w-0 items-baseline justify-between gap-3 text-sm";

/** The daily reward bank's one number and one button (D261), with exactly what to add to the rewards wallet. */
export function BankForm({ started, bankGd, funding, price, capNaira, levelCounts = null }: { started: boolean; bankGd: number; funding: FundingJson | null; price: number | null; capNaira: number; levelCounts?: number[] | null }) {
  const router = useRouter();
  const [text, setText] = React.useState(n(bankGd));
  const [busy, setBusy] = React.useState(false);
  const [note, setNote] = React.useState<{ ok: boolean; text: string } | null>(null);
  const amount = Number(text.replace(/[^\d]/g, ""));
  // What changes while typing is only the bank; the rest of the need is the server's.
  const add = funding ? Math.max(0, funding.heldGd + funding.sharesGd + funding.paybackGd + amount + (funding.bankGd - bankGd > 0 ? funding.bankGd - bankGd : 0) - funding.walletGd) : null;
  // What each streak level would get (D264) with the last bank's builders.
  const parts = levelCounts ? levelCounts.reduce((sum, count, i) => sum + count * LEVEL_HALF_PARTS[i], 0) : 0;
  const each = price && parts ? LEVEL_HALF_PARTS.map((w) => Math.min(capNaira, ((amount * w) / parts) * price)) : null;

  async function save() {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/daily/bank", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bankGd: amount }) });
      const json = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) throw new Error(json.message ?? "That didn't save. Try again.");
      setNote({ ok: true, text: `Saved. The next bank is ${n(amount)} G$, and every day after it until you change it.` });
      router.refresh();
    } catch (e) {
      setNote({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-8 grid min-w-0 gap-4 rounded-card bg-surface p-5 shadow-card">
      <label className="grid gap-2 text-sm font-semibold">
        G$ in each day&apos;s bank
        <input
          inputMode="numeric"
          value={text}
          onChange={(e) => setText(e.target.value.replace(/[^\d]/g, "") ? n(Number(e.target.value.replace(/[^\d]/g, ""))) : "")}
          className="min-h-14 w-full min-w-0 rounded-[16px] bg-tint px-4 font-display text-[24px] text-violet outline-none focus-visible:shadow-focus"
        />
      </label>
      <dl className="grid gap-2">
        {each?.map((naira, i) => <div key={i} className={row}><dt className="text-grey-600">Level {i + 1}, {n(levelCounts![i])} last time</dt><dd className="font-semibold">about ₦{n(naira)} each</dd></div>)}
        {funding && (
          <>
            {funding.heldPeople > 0 && <div className={row}><dt className="text-grey-600">{n(funding.heldPeople)} people paid first</dt><dd className="font-semibold">{n(funding.heldGd)} G$</dd></div>}
            {funding.sharesGd > 0 && <div className={row}><dt className="text-grey-600">Shares set aside</dt><dd className="font-semibold">{n(funding.sharesGd)} G$</dd></div>}
            {funding.paybackGd > 0 && <div className={row}><dt className="text-grey-600">Old rewards, a day</dt><dd className="font-semibold">{n(funding.paybackGd)} G$</dd></div>}
            <div className={row}><dt className="text-grey-600">Wallet has</dt><dd className="font-semibold">{n(funding.walletGd)} G$, {funding.walletCelo.toFixed(2)} CELO</dd></div>
            <div className={row}>
              <dt className="text-grey-600">Still to add</dt>
              <dd className={add! > 0 || funding.addCelo > 0 ? "font-semibold text-danger" : "font-semibold text-success"}>{add! > 0 || funding.addCelo > 0 ? `${n(add!)} G$, ${funding.addCelo} CELO` : "Nothing, it's covered"}</dd>
            </div>
            {funding.debtNaira > 0 && <div className={row}><dt className="text-grey-600">Old rewards left to pay</dt><dd className="font-semibold">₦{n(funding.debtNaira)}</dd></div>}
          </>
        )}
      </dl>
      {!funding && <p className="text-xs text-grey-600">We couldn&apos;t read the rewards wallet just now. You can still set the amount.</p>}
      <button type="button" disabled={busy || !text} onClick={() => void save()} className="inline-flex min-h-12 items-center justify-center rounded-full bg-violet px-5 text-sm font-semibold text-white outline-none focus-visible:shadow-focus disabled:opacity-45">
        {busy ? <Loader2 className="size-4 animate-spin" aria-label="Saving" /> : started ? "Set the bank" : "Start the reward bank"}
      </button>
      {!started && <p className="text-xs text-grey-600">It starts at the next 1:00 p.m. Until then, today&apos;s rules carry on.</p>}
      {note && <p role="status" className={`text-sm ${note.ok ? "text-success" : "text-danger"}`}>{note.text}</p>}
      <p className="text-xs text-grey-600">If the wallet holds less at 1:00 p.m., people see the smaller, real amount.</p>
    </div>
  );
}
