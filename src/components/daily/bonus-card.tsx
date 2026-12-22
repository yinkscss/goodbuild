"use client";

import * as React from "react";
import { Check, Loader2 } from "lucide-react";

import { naira, type DailyStatusJson } from "./use-daily";

/**
 * Small bonuses on the streak page (D209, D216).
 *  - +₦75 every day for posting on X about their latest live 28-day app and tagging @goodbuildit: the person picks a
 *    ready-made post, X opens with it filled in, they post, then upload a screenshot of the posted post. Checked the
 *    same way as the follow.
 *  - +₦200 for following GoodBuild on X: the person opens our profile, follows, and uploads a screenshot showing
 *    "Following". The server checks it (or the owner does) and pays once per verified person.
 *  - +₦15 a day for adding today's build to the hackathon. Nothing to claim here: it is paid by the server right after the
 *    hackathon entry is saved, and this row only points the way and shows it was paid.
 * The X post and hackathon bonuses can be paused (D260): the post row is then hidden, and the hackathon row stays without an amount.
 * Each shows until it is paid, never blocks the streak, and says nothing when there is nothing to do.
 */
export const X_PROFILE = "https://x.com/goodbuildit";
export const FOLLOW_NAIRA = 200;
export const HACKATHON_NAIRA = 15;
export const SHARE_NAIRA = 75;

/** The ready-made posts. Each names the app, links it and tags us, so the check can find @goodbuildit. */
export function shareTemplates(app: { name: string; url: string }, day: number): string[] {
  return [
    `I built ${app.name} on @goodbuildit, no code needed. Try it: ${app.url}`,
    `Day ${day} of my 28-day build with @goodbuildit: ${app.name} is live on Celo 🚀 ${app.url}`,
    `Made my own app with @goodbuildit 👇\n${app.name}: ${app.url}\n#GoodDollar #Celo`,
  ];
}
/** X's post composer with the text filled in. Works on the web and opens the X app on phones. */
export const xIntent = (text: string) => `https://x.com/intent/post?text=${encodeURIComponent(text)}`;

type Note = { kind: "ok" | "info"; text: string };

const REASON: Record<string, string> = {
  rewards_off: "Rewards are paused right now. Try again later.",
  no_price: "We can't price G$ right now. Try again in a bit.",
  day_cap: "Today's rewards are used up. Try again tomorrow.",
  wallet_low: "We're topping up the rewards. Tap again in a little while.",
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
  // D261: while the follow bonus is paused, only someone whose screenshot is already with us still sees the row.
  const showFollow = (follow && (status.followBonusOn !== false || waiting)) || paid;
  const showHackathon = status.doneToday || status.hackathonPaidToday;
  const todayProjectId = status.doneToday ? status.completed[0]?.projectId : null;
  const showShare = (status.shareBonusOn !== false && Boolean(status.shareApp)) || Boolean(status.sharePending) || Boolean(status.sharePaidToday);
  if (!showFollow && !showHackathon && !showShare) return null;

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
        {showShare && <ShareRow app={status.shareApp ?? null} day={Math.max(1, status.completed.length)} paidToday={Boolean(status.sharePaidToday)} pending={Boolean(status.sharePending)} onClaimed={onClaimed} />}
        {showHackathon && (
          <li className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <p className="min-w-0 flex-1 text-sm font-semibold">
              Add today&apos;s build to the hackathon{status.hackathonBonusOn !== false && <span className="text-violet"> · +{naira(HACKATHON_NAIRA)}</span>}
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

const BTN_ROW = "inline-flex min-h-11 shrink-0 items-center justify-center rounded-full px-5 text-sm font-semibold outline-none focus-visible:shadow-focus disabled:opacity-45";

/** Post about your build on X, every day (D216): pick a post, X opens it filled in, then upload a screenshot of it. */
export function ShareRow(props: { app: { name: string; url: string } | null; day: number; paidToday: boolean; pending: boolean; onClaimed?: () => void }) {
  const { app, day, onClaimed } = props;
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [step, setStep] = React.useState<"idle" | "pick" | "posted">("idle");
  const [busy, setBusy] = React.useState(false);
  const [paid, setPaid] = React.useState(false);
  const [waiting, setWaiting] = React.useState(false);
  const [note, setNote] = React.useState<Note | null>(null);
  const paidToday = paid || props.paidToday;
  const pending = waiting || props.pending;

  const upload = async (image: File) => {
    setBusy(true);
    try {
      const form = new FormData();
      form.set("image", image);
      const res = await fetch("/api/daily/bonus/share", { method: "POST", credentials: "same-origin", body: form });
      const json = (await res.json().catch(() => ({}))) as { status?: string; reason?: string; message?: string };
      if (res.ok && (json.status === "confirmed" || json.status === "signed")) {
        setPaid(true);
        setNote({ kind: "ok", text: json.status === "confirmed" ? "Sent to your wallet. Post again tomorrow for more." : "On its way to your wallet. Post again tomorrow for more." });
        onClaimed?.();
      } else if (res.ok && json.status === "rejected") {
        setNote({ kind: "info", text: "We couldn't see a posted post that tags @goodbuildit. Post it first, then send a screenshot of the post." });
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

  return (
    <li className="min-w-0">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">
            Post about your build on X<span className="text-violet"> · +{naira(SHARE_NAIRA)} a day</span>
          </p>
          {!paidToday && !pending && step === "idle" && <p className="text-xs text-grey-600">Tag @goodbuildit. Every day you post, you get paid.</p>}
        </div>
        {paidToday ? (
          <span className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-success">
            <Check className="size-4" aria-hidden /> Paid today
          </span>
        ) : pending ? null : step === "posted" ? (
          <>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              aria-label="Screenshot of your post"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void upload(f);
              }}
            />
            <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className={`${BTN_ROW} bg-violet text-white`}>
              {busy ? <Loader2 className="size-4 animate-spin" aria-label="Checking" /> : "Upload screenshot"}
            </button>
          </>
        ) : step === "idle" && app ? (
          <button type="button" onClick={() => setStep("pick")} className={`${BTN_ROW} bg-tint text-violet`}>
            Post
          </button>
        ) : null}
      </div>
      {!paidToday && !pending && step === "pick" && app && (
        <div className="mt-2 grid gap-2">
          <p className="text-xs text-grey-600">Pick a post. X opens with it ready; just tap Post there.</p>
          {shareTemplates(app, day).map((text) => (
            <a
              key={text}
              href={xIntent(text)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setStep("posted")}
              className="block min-w-0 whitespace-pre-line break-words rounded-[16px] bg-canvas p-3 text-sm outline-none hover:bg-tint focus-visible:shadow-focus"
            >
              {text}
            </a>
          ))}
        </div>
      )}
      {!paidToday && !pending && step !== "posted" && app && (
        // Phone browsers often reload the page after a trip to X: let people go straight to the upload.
        <button type="button" onClick={() => setStep("posted")} className="mt-1 min-h-11 text-xs font-semibold text-violet outline-none focus-visible:shadow-focus">
          Already posted today? Upload a screenshot
        </button>
      )}
      {!paidToday && !pending && step === "posted" && !note && (
        <p className="mt-1 text-xs text-grey-600">Posted it? Send a screenshot of your post (not the draft) to get paid.</p>
      )}
      {note && (
        <p role="status" className={`mt-1 text-xs ${note.kind === "ok" ? "text-success" : "text-grey-600"}`}>
          {note.text}
        </p>
      )}
      {pending && !note && <p className="mt-1 text-xs text-grey-600">We&apos;re looking at today&apos;s screenshot. The bonus will show in your earnings.</p>}
    </li>
  );
}
