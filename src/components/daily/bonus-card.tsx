"use client";

import * as React from "react";
import { Check, Loader2 } from "lucide-react";

import { naira, type DailyStatusJson } from "./use-daily";

/**
 * Two small one-off bonuses on the streak page (D209): +₦200 for following GoodBuild on X, +₦50 for voting in the
 * hackathon. Each shows until it is paid, never blocks the streak, and says nothing when there is nothing to do.
 * The follow bonus: the person opens our X profile, follows, and uploads a screenshot showing "Following"; the server
 * checks it and pays once per verified person (3 tries a day). The vote bonus is checked against the vote we recorded.
 */
export const X_PROFILE = "https://x.com/goodbuildit";
export const FOLLOW_NAIRA = 200;
export const VOTE_NAIRA = 50;

type Kind = "follow_x" | "vote";
type Note = { kind: "ok" | "info"; text: string };

const REASON: Record<string, string> = {
  rewards_off: "Rewards are paused right now. Try again later.",
  no_price: "We can't price G$ right now. Try again in a bit.",
  day_cap: "Today's rewards are used up. Try again tomorrow.",
  no_rewards_key: "Rewards are paused right now. Try again later.",
};

export function BonusCards({ status, onClaimed }: { status: DailyStatusJson; onClaimed?: () => void }) {
  const claimed = new Set(status.bonusesClaimed ?? []);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [opened, setOpened] = React.useState(false);
  const [busy, setBusy] = React.useState<Kind | null>(null);
  const [notes, setNotes] = React.useState<Partial<Record<Kind, Note>>>({});
  const [done, setDone] = React.useState<Set<Kind>>(new Set());

  if (!status.enabled || !status.verified) return null;

  const claim = async (kind: Kind, image?: File) => {
    setBusy(kind);
    try {
      let init: RequestInit = { method: "POST", credentials: "same-origin" };
      if (image) {
        const form = new FormData();
        form.set("image", image);
        init = { ...init, body: form };
      }
      const res = await fetch(kind === "vote" ? "/api/daily/bonus" : "/api/daily/bonus/follow", init);
      const json = (await res.json().catch(() => ({}))) as { status?: string; reason?: string; message?: string };
      if (res.ok && (json.status === "confirmed" || json.status === "signed")) {
        setDone((d) => new Set(d).add(kind));
        setNotes((n) => ({ ...n, [kind]: { kind: "ok", text: json.status === "confirmed" ? "Sent to your wallet." : "On its way to your wallet." } }));
        onClaimed?.();
      } else if (res.ok && json.status === "rejected") {
        setNotes((n) => ({ ...n, [kind]: { kind: "info", text: "We couldn't confirm the follow. Try a clearer screenshot." } }));
      } else if (res.ok && json.status === "pending") {
        setNotes((n) => ({ ...n, [kind]: { kind: "info", text: "Got it. We'll check your screenshot and add the bonus." } }));
      } else if (res.ok && json.status === "needs_review") {
        setNotes((n) => ({ ...n, [kind]: { kind: "info", text: "We're checking this one. It will show in your earnings." } }));
      } else {
        setNotes((n) => ({ ...n, [kind]: { kind: "info", text: (json.reason && REASON[json.reason]) || json.message || "That didn't go through. Try again." } }));
      }
    } catch {
      setNotes((n) => ({ ...n, [kind]: { kind: "info", text: "That didn't go through. Try again." } }));
    } finally {
      setBusy(null);
    }
  };

  const follow = !claimed.has("follow_x") && !status.followPending;
  const vote = !claimed.has("vote") && Boolean(status.hasVoted);
  // A bonus just paid stays on screen with its confirmation until the page reloads.
  const rows: Array<{ kind: Kind; show: boolean }> = [
    { kind: "vote", show: vote || done.has("vote") },
    { kind: "follow_x", show: follow || done.has("follow_x") || notes.follow_x?.text.startsWith("Got it") === true },
  ];
  if (!rows.some((r) => r.show)) return null;

  const BTN = "inline-flex min-h-11 shrink-0 items-center justify-center rounded-full px-5 text-sm font-semibold outline-none focus-visible:shadow-focus disabled:opacity-45";
  return (
    <section aria-label="Bonuses" className="min-w-0 rounded-card bg-surface p-4 shadow-card">
      <ul className="grid grid-cols-1 gap-2">
        {rows
          .filter((r) => r.show)
          .map(({ kind }) => {
            const paid = done.has(kind);
            const note = notes[kind];
            return (
              <li key={kind} className="min-w-0">
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2">
                  <p className="min-w-0 flex-1 text-sm font-semibold">
                    {kind === "follow_x" ? "Follow us on X" : "You voted"}
                    <span className="text-violet"> · +{naira(kind === "follow_x" ? FOLLOW_NAIRA : VOTE_NAIRA)}</span>
                  </p>
                  {paid ? (
                    <span className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-success">
                      <Check className="size-4" aria-hidden /> Paid
                    </span>
                  ) : kind === "vote" ? (
                    <button type="button" disabled={busy !== null} onClick={() => void claim("vote")} className={`${BTN} bg-violet text-white`}>
                      {busy === "vote" ? <Loader2 className="size-4 animate-spin" aria-label="Sending" /> : "Claim"}
                    </button>
                  ) : opened ? (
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
                          if (f) void claim("follow_x", f);
                        }}
                      />
                      <button type="button" disabled={busy !== null} onClick={() => fileRef.current?.click()} className={`${BTN} bg-violet text-white`}>
                        {busy === "follow_x" ? <Loader2 className="size-4 animate-spin" aria-label="Checking" /> : "Upload screenshot"}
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
            );
          })}
      </ul>
    </section>
  );
}
