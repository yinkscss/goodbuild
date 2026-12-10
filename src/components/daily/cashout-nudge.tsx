"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { cashOutWeekOn, NUDGE, nudgeText } from "@/lib/cashout/cashout-week";
import { cn } from "@/lib/utils";
import { CARD } from "./sheet-ui";

/**
 * Cash Out Week (D227): one card on the streak page and Home, and one line after a streak reward. Shown only to people
 * whose wallet GoodCash would cash out right now (the server asks GoodCash for a quote), and only until the week ends.
 * Nobody else sees anything: no balance to compare, no countdown.
 */

/** The dev preview sets the answer and the clock here instead of asking the server. */
export const NudgeOverride = React.createContext<{ canCashOut: boolean; bonus?: boolean; now?: number } | null>(null);

type Answer = { canCashOut: boolean; bonus: boolean };
const NO: Answer = { canCashOut: false, bonus: false };

/** Undefined while asking, then the server's answer. Always "no" after the week, without a request. */
export function useCashOutNudge(enabled = true): Answer | undefined {
  const override = React.useContext(NudgeOverride);
  const on = override ? cashOutWeekOn(override.now) : cashOutWeekOn();
  const [answer, setAnswer] = React.useState<Answer | undefined>(undefined);
  React.useEffect(() => {
    if (override || !on || !enabled || typeof fetch === "undefined") return;
    let live = true;
    void fetch("/api/cashout/nudge", { cache: "no-store", credentials: "same-origin" })
      .then(async (res) => (res.ok ? ((await res.json()) as Partial<Answer>) : null))
      .then((j) => live && setAnswer({ canCashOut: j?.canCashOut === true, bonus: j?.bonus === true }))
      .catch(() => live && setAnswer(NO));
    return () => {
      live = false;
    };
  }, [override, on, enabled]);
  if (!on) return NO;
  return override ? { canCashOut: override.canCashOut, bonus: override.bonus ?? true } : answer;
}

/** Just whether this person can cash out now (for the line after a reward). */
export function useCanCashOut(enabled = true): boolean | undefined {
  const a = useCashOutNudge(enabled);
  return a?.canCashOut;
}

/** The preview's clock, or undefined for now. */
export function useNudgeNow(): number | undefined {
  return React.useContext(NudgeOverride)?.now;
}

/**
 * The card. `onCashOut` opens the cash-out sheet in place; `href` goes to it from another page (Home). The ₦300 sentence
 * needs both the page's verified flag and the server's live face-check read.
 */
export function CashOutWeekCard({ verified, onCashOut, href, className }: { verified: boolean; onCashOut?: () => void; href?: string; className?: string }) {
  const a = useCashOutNudge();
  const now = useNudgeNow();
  if (!a?.canCashOut) return null;
  const button = "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full bg-violet py-1.5 pr-1.5 pl-5 text-sm font-semibold text-white outline-none focus-visible:shadow-focus";
  const inner = (
    <>
      {NUDGE.button}
      <span className="grid size-8 place-items-center rounded-full bg-pink text-violet-ink" aria-hidden>
        <ArrowRight className="size-4" />
      </span>
    </>
  );
  return (
    <section aria-label="Cash out to your bank" className={cn(CARD, "p-5", className)}>
      <p className="min-w-0 text-[15px] font-semibold text-ink">{nudgeText(verified && a.bonus, now)}</p>
      <div className="mt-3 flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="text-[11px] text-grey-600">{NUDGE.poweredBy}</p>
        {href ? (
          <Link href={href} className={button}>
            {inner}
          </Link>
        ) : (
          <button type="button" onClick={onCashOut} className={button}>
            {inner}
          </button>
        )}
      </div>
    </section>
  );
}
