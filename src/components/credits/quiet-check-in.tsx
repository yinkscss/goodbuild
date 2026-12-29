"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { Check } from "lucide-react";

import { useAuth } from "@/lib/auth/context";

import { hasCheckedIn, reportCheckIn, useClaimCheckIn } from "./use-claim-checkin";
import { SNOOZE_KEY, TRIED_KEY, quietBlocked, remember } from "./quiet-check-in-state";

/** Long enough to read the notice and say no. */
export const NOTICE_MS = 6_000;
/** Pages where the wallet may be busy with something the person asked for, which already counts on its own. */
const BUSY = /^\/(p|home\/daily)(\/|$)/;

/**
 * The quiet check-in (D276). A verified person with an email wallet who comes back is counted on the GoodDollar Builders
 * board without tapping anything: this says what is about to happen, waits a few seconds, then their own wallet sends the
 * check-in, with the fee covered if it is short. "Not now" stops it. It never happens without the notice, because it is their
 * wallet. Once per wallet. Other wallets ask for every transaction, so those people keep the card (CheckInCard).
 */
export function QuietCheckIn() {
  const auth = useAuth();
  const checkIn = useClaimCheckIn();
  const busy = BUSY.test(usePathname() ?? "");
  const wallet = auth.user?.wallet.toLowerCase();
  // The wallet itself must be back too, or sending would have to ask the person to reconnect.
  const eligible = Boolean(auth.user?.verified && auth.user.walletKind === "embedded" && auth.wallet?.kind === "embedded" && auth.wallet.address.toLowerCase() === wallet && !busy);
  const [state, setState] = React.useState<"off" | "notice" | "sending" | "done">("off");

  React.useEffect(() => {
    if (!eligible || !wallet || hasCheckedIn(wallet) || quietBlocked(wallet)) return;
    let stopped = false;
    let hide: number | undefined;
    // Not in the effect itself: the page has settled, and a re-run cancels the first try before anything is sent.
    const show = window.setTimeout(() => {
      setState("notice");
      reportCheckIn("hello", "shown");
    }, 0);
    const send = window.setTimeout(async () => {
      if (quietBlocked(wallet)) return;
      remember(TRIED_KEY, wallet);
      setState("sending");
      const ok = await checkIn("hello");
      if (stopped) return;
      setState(ok ? "done" : "off");
      if (ok) hide = window.setTimeout(() => setState("off"), 4_000);
    }, NOTICE_MS);
    return () => {
      stopped = true;
      window.clearTimeout(show);
      window.clearTimeout(send);
      window.clearTimeout(hide);
      setState("off");
    };
  }, [eligible, wallet, checkIn]);

  function notNow() {
    if (wallet) remember(SNOOZE_KEY, wallet);
    reportCheckIn("hello", "snoozed");
    setState("off");
  }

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
              <span className="flex-1">Your wallet is adding you to the GoodDollar Builders board on Celo. The fee is under ₦1, and we pay it if you&apos;re short.</span>
              {state === "notice" && (
                <button type="button" onClick={notNow} className="min-h-11 shrink-0 px-2 font-medium text-violet hover:underline">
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
