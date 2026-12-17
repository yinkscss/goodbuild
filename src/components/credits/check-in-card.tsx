"use client";

import * as React from "react";
import { Loader2, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth/context";
import { cn } from "@/lib/utils";

import type { FreeStatusJson } from "./free-credits-card";
import { hasCheckedIn, reportCheckIn, useClaimCheckIn } from "./use-claim-checkin";

/** "Not now" hides the card on this device for a week. */
const SNOOZE_KEY = "goodbuild:check-in-snoozed:";
const SNOOZE_MS = 7 * 24 * 3_600_000;

function snoozed(wallet: string) {
  try {
    const at = Number(window.localStorage.getItem(SNOOZE_KEY + wallet) ?? 0);
    return Date.now() - at < SNOOZE_MS;
  } catch {
    return false;
  }
}

/**
 * Welcome back (D240). People who verified before check-ins worked never sent a transaction to a GoodBuild address, so the
 * GoodDollar Builders board can't count them. This asks them once, in plain words, for one tap. GoodBuild covers the fee the
 * first time. Shown only to verified people whose vote is done (the vote checks in on its own) and who haven't checked in on
 * this device. Never shown again after it works.
 */
export function CheckInCard() {
  const auth = useAuth();
  const checkIn = useClaimCheckIn();
  const wallet = auth.user?.wallet.toLowerCase();
  const [show, setShow] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [note, setNote] = React.useState<{ text: string; tone: "ok" | "error" } | null>(null);

  React.useEffect(() => {
    if (!wallet || hasCheckedIn(wallet) || snoozed(wallet)) return;
    let stopped = false;
    void fetch("/api/credits/free", { cache: "no-store", credentials: "same-origin" })
      .then((r) => (r.ok ? (r.json() as Promise<FreeStatusJson>) : null))
      .then((s) => {
        if (!stopped && s?.verified && !(s.welcomeNeedsVote && !s.welcomeDone)) {
          setShow(true);
          reportCheckIn("hello", "shown");
        }
      })
      .catch(() => {});
    return () => {
      stopped = true;
    };
  }, [wallet]);

  if (!show || !wallet) return null;

  async function confirm() {
    setBusy(true);
    setNote(null);
    const ok = await checkIn("hello");
    setBusy(false);
    setNote(ok ? { text: "Done. You're on the board. Thanks for building with GoodBuild.", tone: "ok" } : { text: "Your wallet didn't confirm it. You can try again any time.", tone: "error" });
    if (ok) window.setTimeout(() => setShow(false), 4000);
  }

  function later() {
    try {
      window.localStorage.setItem(SNOOZE_KEY + wallet, String(Date.now()));
    } catch {
      // Private mode: it just shows again next visit.
    }
    reportCheckIn("hello", "snoozed");
    setShow(false);
  }

  return (
    <section className="rounded-card bg-surface p-6 shadow-card" aria-label="Join the GoodDollar Builders board">
      <p className="flex items-center gap-2 font-semibold text-violet-ink">
        <Sparkles className="size-4 shrink-0 text-violet" aria-hidden />
        Put yourself on the GoodDollar Builders board
      </p>
      <p className="mt-1 text-sm text-grey-600">You&apos;re verified, so one tap in your wallet counts you as a GoodBuild builder on Celo. The network fee is tiny, and we cover it if your wallet is short.</p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button variant="primary" disabled={busy || note?.tone === "ok"} onClick={() => void confirm()}>
          {busy && <Loader2 className="animate-spin motion-reduce:animate-none" />}
          {busy ? "Confirm in your wallet…" : "Count me in"}
        </Button>
        {!busy && note?.tone !== "ok" && (
          <Button variant="ghost" onClick={later}>
            Not now
          </Button>
        )}
      </div>
      {note && (
        <p className={cn("mt-2 text-xs", note.tone === "ok" ? "text-success" : "text-danger")} role={note.tone === "ok" ? "status" : "alert"}>
          {note.text}
        </p>
      )}
    </section>
  );
}
