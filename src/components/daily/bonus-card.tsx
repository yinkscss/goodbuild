"use client";

import * as React from "react";
import { Check, Loader2 } from "lucide-react";

import { naira, type DailyStatusJson } from "./use-daily";

/**
 * Two small bonuses on the streak page (D209).
 *  - +₦200 for following GoodBuild on X: the person opens our profile, follows, and uploads a screenshot showing
 *    "Following". The server checks it (or the owner does) and pays once per verified person.
 *  - +₦15 a day for adding today's build to the hackathon. Nothing to claim here: it is paid by the server right after the
 *    hackathon entry is saved, and this row only points the way and shows it was paid.
 * Each shows until it is paid, never blocks the streak, and says nothing when there is nothing to do.
 */
export const X_PROFILE = "https://x.com/goodbuildit";
export const FOLLOW_NAIRA = 200;
export const HACKATHON_NAIRA = 15;

type Note = { kind: "ok" | "info"; text: string };

const REASON: Record<string, string> = {
  rewards_off: "Rewards are paused right now. Try again later.",
  no_price: "We can't price G$ right now. Try again in a bit.",
  day_cap: "Today's rewards are used up. Try again tomorrow.",
  no_rewards_key: "Rewards are paused right now. Try again later.",
};

export function BonusCards({ status, onClaimed }: { status: DailyStatusJson; onClaimed?: () => void }) {
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [opened, setOpened] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [note, setNote] = React.useState<Note | null>(null);
  const [paid, setPaid] = React.useState(false);
  const [waiting, setWaiting] = React.useState(false);
  const [addingHackathon, setAddingHackathon] = React.useState(false);
  const [hackathonAdded, setHackathonAdded] = React.useState(false);
  const [hackathonNote, setHackathonNote] = React.useState<Note | null>(null);

  if (!status.enabled || !status.verified) return null;

  const upload = async (image: File) => {
    setBusy(true);
    try {
      const form = new FormData();
      form.set("image", image);
      const res = await fetch("/api/daily/bonus/follow", { method: "POST", credentials: "same-origin", body: form });
      const json = (await res.json().catch(() => ({}))) as { status?: string; reason?: string; message?: string };
      if (res.ok && (json.status === "confirmed" || json.status === "signed")) {
        setPaid(true);
        setNote({ kind: "ok", text: json.status === "confirmed" ? "Sent to your wallet." : "On its way to your wallet." });
        onClaimed?.();
      } else if (res.ok && json.status === "rejected") {
        setNote({ kind: "info", text: "We couldn't confirm the follow. Try a clearer screenshot." });
      } else if (res.ok && json.status === "pending") {
        setWaiting(true);
        setNote({ kind: "info", text: "Got it. We'll look at your screenshot and add the bonus." });
      } else if (res.ok && json.status === "needs_review") {
        setNote({ kind: "info", text: "We're checking this one. It will show in your earnings." });
      } else {
        setNote({ kind: "info", text: (json.reason && REASON[json.reason]) || json.message || "That didn't go through. Try again." });
      }
    } catch {
      setNote({ kind: "info", text: "That didn't go through. Try again." });
    } finally {
      setBusy(false);
    }
  };

  const follow = !(status.bonusesClaimed ?? []).includes("follow_x") && (!status.followPending || waiting || paid);
  const showFollow = follow || paid;
  const showHackathon = status.doneToday || status.hackathonPaidToday;
  const todayProjectId = status.doneToday ? status.completed[0]?.projectId : null;
  if (!showFollow && !showHackathon) return null;

  const addToHackathon = async () => {
    if (!todayProjectId) {
      setHackathonNote({ kind: "info", text: "Today's build isn't ready to add yet. Refresh and try again." });
      return;
    }
    setAddingHackathon(true);
    setHackathonNote(null);
    try {
      const res = await fetch("/api/hackathon/projects/from-build", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ projectId: todayProjectId }),
      });
      const json = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) throw new Error(json.message ?? "We couldn't add today's build. Try again.");
      setHackathonAdded(true);
      setHackathonNote({ kind: "ok", text: "Added to the hackathon." });
      onClaimed?.();
    } catch (e) {
      setHackathonNote({ kind: "info", text: (e as Error).message || "We couldn't add today's build. Try again." });
    } finally {
      setAddingHackathon(false);
    }
  };

  const BTN = "inline-flex min-h-11 shrink-0 items-center justify-center rounded-full px-5 text-sm font-semibold outline-none focus-visible:shadow-focus disabled:opacity-45";
  return (
    <section aria-label="Bonuses" className="min-w-0 rounded-card bg-surface p-4 shadow-card">
      <ul className="grid grid-cols-1 gap-2">
        {showHackathon && (
          <li className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <p className="min-w-0 flex-1 text-sm font-semibold">
              Add today&apos;s build to the hackathon<span className="text-violet"> · +{naira(HACKATHON_NAIRA)}</span>
            </p>
            {status.hackathonPaidToday ? (
              <span className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-success">
                <Check className="size-4" aria-hidden /> Paid
              </span>
            ) : hackathonAdded ? (
              <span className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-success">
                <Check className="size-4" aria-hidden /> Added
              </span>
            ) : (
              <button type="button" disabled={addingHackathon} onClick={() => void addToHackathon()} className={`${BTN} gap-1.5 bg-tint text-violet`}>
                {addingHackathon ? <><Loader2 className="size-4 animate-spin" aria-label="Adding" /> Adding…</> : "Add"}
              </button>
            )}
          </li>
        )}
        {showHackathon && hackathonNote && (
          <li>
            <p role="status" className={`text-xs ${hackathonNote.kind === "ok" ? "text-success" : "text-grey-600"}`}>
              {hackathonNote.text}
            </p>
          </li>
        )}
        {showFollow && (
          <li className="min-w-0">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <p className="min-w-0 flex-1 text-sm font-semibold">
                Follow us on X<span className="text-violet"> · +{naira(FOLLOW_NAIRA)}</span>
              </p>
              {paid ? (
                <span className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-success">
                  <Check className="size-4" aria-hidden /> Paid
                </span>
              ) : waiting ? null : opened ? (
                <>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    aria-label="Screenshot of your follow"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) void upload(f);
                    }}
                  />
                  <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className={`${BTN} bg-violet text-white`}>
                    {busy ? <Loader2 className="size-4 animate-spin" aria-label="Checking" /> : "Upload screenshot"}
                  </button>
                </>
              ) : (
                <a href={X_PROFILE} target="_blank" rel="noopener noreferrer" onClick={() => setOpened(true)} className={`${BTN} bg-tint text-violet`}>
                  Follow
                </a>
              )}
            </div>
            {note && (
              <p role="status" className={`mt-1 text-xs ${note.kind === "ok" ? "text-success" : "text-grey-600"}`}>
                {note.text}
              </p>
            )}
          </li>
        )}
      </ul>
    </section>
  );
}
