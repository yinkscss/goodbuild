"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

/** Approve or reject one pending follow claim (D209). The server deletes the picture on either. */
export function FollowClaimActions({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<"approve" | "reject" | null>(null);
  const [note, setNote] = React.useState<string | null>(null);

  async function decide(action: "approve" | "reject") {
    setBusy(action);
    setNote(null);
    try {
      const res = await fetch("/api/daily/follow-claims", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action }) });
      const json = (await res.json().catch(() => ({}))) as { status?: string; reason?: string; message?: string };
      if (!res.ok) throw new Error(json.message ?? "That didn't work. Try again.");
      if (json.status === "skipped") setNote(`Approved, not paid yet (${json.reason ?? "try again"}). It pays on their next claim.`);
      router.refresh();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "That didn't work. Try again.");
    } finally {
      setBusy(null);
    }
  }

  const btn = "inline-flex min-h-11 items-center justify-center rounded-full px-5 text-sm font-semibold outline-none focus-visible:shadow-focus disabled:opacity-45";
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <button type="button" disabled={busy !== null} onClick={() => void decide("approve")} className={`${btn} bg-violet text-white`}>
        {busy === "approve" ? <Loader2 className="size-4 animate-spin" aria-label="Approving" /> : "Approve ₦200"}
      </button>
      <button type="button" disabled={busy !== null} onClick={() => void decide("reject")} className={`${btn} bg-tint text-violet`}>
        {busy === "reject" ? <Loader2 className="size-4 animate-spin" aria-label="Rejecting" /> : "Reject"}
      </button>
      {note && <p role="status" className="w-full text-xs text-grey-600">{note}</p>}
    </div>
  );
}
