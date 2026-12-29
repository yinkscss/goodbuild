"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { Check } from "lucide-react";

import { useAuth } from "@/lib/auth/context";
import { walletUsedRecently } from "@/lib/auth/wallet-transactions";

import type { FreeStatusJson } from "./free-credits-card";
import { SNOOZE_KEY, TRIED_KEY, quietBlocked, quietCanRun, remember } from "./quiet-check-in-state";
import { checkInRunning, hasCheckedIn, reportCheckIn, useClaimCheckIn } from "./use-claim-checkin";

/** Seconds the notice is on screen, in full view, before anything is sent: long enough to read it and say no. */
export const NOTICE_SECONDS = 6;

type QuietState = "off" | "notice" | "sending" | "done";

/** Can the person see the notice right now? Not in a hidden tab, and not under an open window. */
const inView = () => document.visibilityState === "visible" && !document.querySelector('[role="dialog"],[role="alertdialog"]');

/**
 * The quiet check-in (D276). A verified person with an email wallet who comes back is counted on the GoodDollar Builders
 * board without tapping anything: this says what is about to happen, waits a few seconds, then their own wallet sends the
 * check-in, with the fee covered if it is short. "Not now" stops it. It never happens without the notice, because it is
 * their wallet. Once per person. Other wallets ask for every transaction, so those people keep the card (CheckInCard).
 */
export function QuietCheckIn() {
  const auth = useAuth();
  const checkIn = useClaimCheckIn();
  const wallet = auth.user?.wallet.toLowerCase();
  const eligible = quietCanRun(auth, usePathname());
  const [state, setState] = React.useState<QuietState>("off");
  const timer = React.useRef<number | undefined>(undefined);
  // Once it is sending, moving to another page doesn't undo it, so the notice stays until it ends.
  const sending = React.useRef(false);

  React.useEffect(() => {
    if (state !== "done") return;
    const hide = window.setTimeout(() => setState("off"), 4_000);
    return () => window.clearTimeout(hide);
  }, [state]);

  React.useEffect(() => {
    if (!eligible || !wallet || hasCheckedIn(wallet) || quietBlocked(wallet)) return;
    let stopped = false;
    let seen = 0;

    async function send(who: string) {
      setState("off");
      // Things may have changed while the notice was up: another check-in, a payment, "Not now" in another tab.
      if (hasCheckedIn(who) || quietBlocked(who) || checkInRunning() || walletUsedRecently()) return;
      if (!remember(TRIED_KEY, who)) return;
      sending.current = true;
      setState("sending");
      const ok = await checkIn("hello").catch(() => false);
      sending.current = false;
      setState(ok ? "done" : "off");
    }

    void fetch("/api/credits/free", { cache: "no-store", credentials: "same-origin" })
      .then((r) => (r.ok ? (r.json() as Promise<FreeStatusJson>) : null))
      .then((s) => {
        if (stopped || !s?.verified || s.checkedIn) return;
        timer.current = window.setInterval(() => {
          if (!inView()) {
            seen = 0;
            return;
          }
          if (seen === 0) {
            setState("notice");
            reportCheckIn("hello", "shown");
          }
          if (seen++ < NOTICE_SECONDS) return;
          window.clearInterval(timer.current);
          void send(wallet);
        }, 1_000);
      })
      .catch(() => {});
    return () => {
      stopped = true;
      window.clearInterval(timer.current);
      if (!sending.current) setState("off");
    };
  }, [eligible, wallet, checkIn]);

  function notNow() {
    window.clearInterval(timer.current); // First, so nothing is sent even if this device can't remember the answer.
    if (wallet) remember(SNOOZE_KEY, wallet);
    reportCheckIn("hello", "snoozed");
    setState("off");
  }

  return <QuietCheckInNotice state={state} onNotNow={notNow} />;
}

export function QuietCheckInNotice({ state, onNotNow }: { state: QuietState; onNotNow: () => void }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(max(1rem,env(safe-area-inset-bottom))+4.5rem)] z-40 flex justify-center px-4 md:bottom-6" role="status" aria-live="polite">
      {state !== "off" && (
        <div className="pointer-events-auto flex max-w-[420px] items-center gap-3 rounded-block bg-surface px-4 py-3 text-sm text-ink shadow-pop">
          {state === "done" ? (
            <>
              <Check className="size-4 shrink-0 text-success" aria-hidden />
              <span>Done. You&apos;re on the GoodDollar Builders board.</span>
            </>
          ) : (
            <>
              <span className="flex-1">Your wallet is adding you to the GoodDollar Builders board on Celo. The fee is usually under ₦1, and we pay it if you&apos;re short.</span>
              {state === "notice" && (
                <button type="button" onClick={onNotNow} className="min-h-11 shrink-0 px-2 font-medium text-violet hover:underline">
                  Not now
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
