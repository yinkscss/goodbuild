"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";

import { hasCheckedIn, reportCheckIn, useClaimCheckIn } from "@/components/credits/use-claim-checkin";
import { useAuth } from "@/lib/auth/context";

const BTN = "inline-flex items-center gap-2 rounded-full bg-violet px-4 py-2 text-sm font-medium text-white outline-none focus-visible:shadow-focus disabled:opacity-50";
const BTN_SECONDARY = "rounded-full bg-surface px-4 py-2 text-sm font-medium text-violet outline-none focus-visible:shadow-focus disabled:opacity-50";

/**
 * After an approval is saved (D244): one more tap sends `claim("approve")` to GoodBuild's Claims contract from the person's
 * own wallet. Approvals live only in GoodBuild's database, so without it a verified person who comes to approve never shows
 * on the GoodDollar Builders board. Asked once per wallet on this device; never blocks the approval, which is already saved.
 * The fee is covered once if the wallet is short, as for every check-in (D240).
 */
const COPY = {
  approve: {
    title: "One more tap: record your approval",
    body: "It counts you as a GoodBuild user on the GoodDollar Builders board. Your approval is already saved either way.",
  },
  vote: {
    title: "One more tap: check in with GoodBuild",
    body: "Your vote is in. This counts you as a GoodBuild user on the GoodDollar Builders board too.",
  },
} as const;

/** The same one tap after a FlowState vote (D247): the vote goes to the FlowState council, which the board doesn't count. */
export function ApprovalCheckIn({ approved, onClose, kind = "approve" }: { approved: boolean; onClose?: () => void; kind?: "approve" | "vote" }) {
  const auth = useAuth();
  const checkIn = useClaimCheckIn();
  const wallet = auth.user?.wallet.toLowerCase();
  const [state, setState] = React.useState<"ask" | "busy" | "done" | "error" | "closed">("ask");
  const asked = React.useRef(false);
  const box = React.useRef<HTMLDivElement>(null);
  const needed = approved && !!wallet && !hasCheckedIn(wallet);

  React.useEffect(() => {
    if (needed && !asked.current) {
      asked.current = true;
      reportCheckIn(kind, "shown");
      // People approve from a row far down the list: bring the one tap to them.
      box.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    }
  }, [needed, kind]);

  if (!needed && state !== "done") return null;
  if (state === "closed") return null;

  async function record() {
    setState("busy");
    setState((await checkIn(kind)) ? "done" : "error");
  }

  function skip() {
    reportCheckIn(kind, "snoozed");
    setState("closed");
    onClose?.();
  }

  if (state === "done") {
    return <p role="status" className="mt-3 text-sm text-success">Recorded. You&apos;re counted as a GoodBuild user on the GoodDollar Builders board.</p>;
  }

  return (
    <div ref={box} className="mt-3 rounded-card bg-violet-soft p-4 text-left" aria-label={COPY[kind].title}>
      <p className="text-sm font-semibold text-violet-ink">{COPY[kind].title}</p>
      <p className="mt-1 text-sm text-grey-600">{COPY[kind].body} The network fee is tiny, and we cover it if your wallet is short.</p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" className={BTN} disabled={state === "busy"} onClick={() => void record()}>
          {state === "busy" && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />}
          {state === "busy" ? "Confirm in your wallet…" : "Record it"}
        </button>
        {state !== "busy" && (
          <button type="button" className={BTN_SECONDARY} onClick={skip}>
            Not now
          </button>
        )}
      </div>
      {state === "error" && <p role="alert" className="mt-2 text-xs text-danger">Your wallet didn&apos;t confirm it. You can try again.</p>}
    </div>
  );
}
