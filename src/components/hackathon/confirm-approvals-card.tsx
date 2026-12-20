"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";

import { useClaimTap } from "@/components/credits/use-claim-checkin";
import { useAuth } from "@/lib/auth/context";

const BTN = "inline-flex items-center gap-2 rounded-full bg-violet px-4 py-2 text-sm font-medium text-white outline-none focus-visible:shadow-focus disabled:opacity-50";

type Status = { untapped: number; thanksCredits: number };

/**
 * D249 win-back: "Confirm your approvals". Shown to anyone whose hackathon approvals were saved without the on-chain tap
 * (before approving became the tap, or when the tap stopped on our side). One tap from their own wallet records an approval
 * on Celo, so they count on the GoodDollar Builders board, and the first one earns a thank-you in credits. Hidden when there
 * is nothing to confirm. `refreshKey` lets a page ask it to look again after a new approval.
 */
export function ConfirmApprovalsCard({ refreshKey = 0, onShown }: { refreshKey?: number; onShown?: (shown: boolean) => void }) {
  const { user } = useAuth();
  const tap = useClaimTap();
  const [status, setStatus] = React.useState<Status | null>(null);
  const [state, setState] = React.useState<"ask" | "busy" | "error">("ask");
  const [message, setMessage] = React.useState("");
  const [thanked, setThanked] = React.useState(0);

  const load = React.useCallback(async () => {
    try {
      const res = await fetch("/api/hackathon/approval-taps", { cache: "no-store", credentials: "same-origin" });
      setStatus(res.ok ? ((await res.json()) as Status) : null);
    } catch {
      setStatus(null);
    }
  }, []);

  React.useEffect(() => {
    if (!user) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data after sign-in
    void load();
  }, [user, load, refreshKey]);

  async function confirm() {
    setState("busy");
    setMessage("");
    const result = await tap("approve");
    if (!result.ok) {
      setState("error");
      setMessage(result.refused ? "Your wallet said no. Tap again and confirm it." : "That didn't go through. Please try again in a minute.");
      return;
    }
    const res = await fetch("/api/hackathon/approval-taps", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ txHash: result.hash }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => ({}))) as { left?: number; thanksCredits?: number; message?: string } | undefined;
    if (!res?.ok) {
      setState("error");
      setMessage(data?.message ?? "We couldn't save that. Please try again.");
      return;
    }
    if (data?.thanksCredits) setThanked(data.thanksCredits);
    setState("ask");
    setStatus((s) => (s ? { ...s, untapped: data?.left ?? 0 } : s));
  }

  const shown = !!user && !!status && status.untapped > 0;
  React.useEffect(() => {
    onShown?.(shown);
  }, [shown, onShown]);

  if (!user || !status) return null;
  if (status.untapped === 0) {
    return thanked ? <p role="status" className="rounded-card bg-violet-soft p-4 text-sm text-success">Thank you! Your approvals are recorded, and {thanked} credits are in your balance.</p> : null;
  }

  const many = status.untapped > 1;
  return (
    <div className="rounded-card bg-violet-soft p-4 text-left sm:p-5" aria-label="Confirm your approvals">
      <p className="text-sm font-semibold text-violet-ink">Confirm your {many ? `${status.untapped} approvals` : "approval"}</p>
      <p className="mt-1 text-sm text-grey-600">
        {many ? "One tap for each records it" : "One tap records it"} on Celo, so you count as a GoodBuild supporter.
        {status.thanksCredits > 0 && !thanked ? ` You get ${status.thanksCredits} free credits as a thank-you.` : ""} The fee is tiny, and we cover it if your wallet is short.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" className={BTN} disabled={state === "busy"} onClick={() => void confirm()}>
          {state === "busy" && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />}
          {state === "busy" ? "Confirm in your wallet…" : "Confirm"}
        </button>
      </div>
      {thanked > 0 && <p role="status" className="mt-2 text-xs text-success">{thanked} credits added. Thank you!</p>}
      {message && <p role="alert" className="mt-2 text-xs text-danger">{message}</p>}
    </div>
  );
}

/**
 * One card, one button: the approvals card when there is something to confirm, otherwise the general check-in card (D240).
 * A confirmed approval tap is a check-in too, so the two never stack.
 */
export function ConfirmOrCheckIn({ checkIn }: { checkIn: React.ReactNode }) {
  const [confirming, setConfirming] = React.useState(false);
  return (
    <>
      <ConfirmApprovalsCard onShown={setConfirming} />
      {!confirming && checkIn}
    </>
  );
}
