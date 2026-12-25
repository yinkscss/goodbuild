"use client";

import * as React from "react";
import { ArrowRight, Check, ExternalLink, Loader2 } from "lucide-react";

import { useClaimCheckIn } from "@/components/credits/use-claim-checkin";

/** GET /api/daily/github (D266). */
export interface GithubChallengeJson {
  on: boolean;
  connected: boolean;
  login: string | null;
  next: { projectId: string; name: string } | null;
  done: Array<{ projectId: string; name: string; url: string }>;
}

const CONNECT = `/api/github/connect?returnTo=${encodeURIComponent("/home/daily")}`;

/** The app whose tap on Celo didn't go through, kept on this device so closing the page doesn't lose the retry. */
const UNRECORDED = "gb-github-unrecorded";
const readUnrecorded = () => {
  try {
    return window.localStorage.getItem(UNRECORDED);
  } catch {
    return null;
  }
};
const keepUnrecorded = (projectId: string | null) => {
  try {
    if (projectId) window.localStorage.setItem(UNRECORDED, projectId);
    else window.localStorage.removeItem(UNRECORDED);
  } catch {
    // Private browsing: the retry lasts as long as the page does.
  }
};

/** GitHub's own mark, in the ink around it. */
function GithubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

/**
 * The GitHub challenge (D266): put a daily app's code in your own public repository. One button at a time: connect
 * GitHub, then send the app. Optional, so it says nothing until a person has built an app, and never blocks a day.
 */
export function GithubCard({ initial }: { initial?: GithubChallengeJson }) {
  const [data, setData] = React.useState<GithubChallengeJson | null>(initial ?? null);
  const [busy, setBusy] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);
  const checkIn = useClaimCheckIn();
  const [unrecorded, setUnrecorded] = React.useState<string | null>(() => (typeof window === "undefined" ? null : readUnrecorded()));
  const [recording, setRecording] = React.useState(false);

  React.useEffect(() => {
    if (initial) return;
    let live = true;
    void fetch("/api/daily/github", { cache: "no-store", credentials: "same-origin" })
      .then(async (res) => {
        const json = res.ok ? ((await res.json()) as GithubChallengeJson) : null;
        if (!live || !json) return;
        setData(json);
        // Back from GitHub without a connection: say so, instead of the same button with no reason.
        const back = new URLSearchParams(window.location.search).get("github");
        if (back === "failed" && !json.connected) setNote("GitHub didn’t connect. Tap to try again.");
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [initial]);

  if (!data?.on || (!data.next && !data.done.length)) return null;
  const { next, done } = data;

  /** Their own wallet records it on Celo, like every other step here. It counts with or without this. */
  const record = async (projectId: string) => {
    setRecording(true);
    keepUnrecorded(projectId);
    const ok = await checkIn("github");
    if (ok) keepUnrecorded(null);
    setUnrecorded(ok ? null : projectId);
    setRecording(false);
  };

  const send = async () => {
    if (!next || busy) return;
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/daily/github", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectId: next.projectId }) });
      const json = (await res.json().catch(() => ({}))) as GithubChallengeJson & { error?: string; message?: string };
      if (res.ok) {
        setData(json);
        void record(next.projectId);
        return;
      }
      if (json.error === "github_connect") setData((d) => (d ? { ...d, connected: false } : d));
      setNote(json.message ?? "That didn’t go through. Tap to try again.");
    } catch {
      setNote("That didn’t go through. Tap to try again.");
    } finally {
      setBusy(false);
    }
  };

  const button = "inline-flex min-h-12 w-full min-w-0 items-center justify-between gap-3 rounded-full bg-violet py-1.5 pr-1.5 pl-5 text-left text-[15px] font-semibold text-white outline-none focus-visible:shadow-focus disabled:opacity-60";
  const disc = (
    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-tint text-violet" aria-hidden>
      {busy ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
    </span>
  );
  return (
    <section aria-label="GitHub challenge" className="min-w-0 rounded-card bg-surface p-5 shadow-card">
      <div className="flex min-w-0 items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-ink text-white">
          <GithubMark className="size-6" />
        </span>
        <div className="min-w-0">
          <h2 className="text-[17px] leading-snug font-semibold">{done.length ? `${done.length} ${done.length === 1 ? "app" : "apps"} on your GitHub` : "GitHub challenge"}</h2>
          <p className="mt-0.5 text-sm text-grey-600">{done.length ? "Your code is public, under your name." : "Show the world your code. Put an app you built in your own public GitHub."}</p>
        </div>
      </div>
      {done.length > 0 && (
        <ul className="mt-3 grid gap-1">
          {done.slice(0, 3).map((d) => (
            <li key={d.projectId} className="min-w-0">
              <a href={d.url} target="_blank" rel="noreferrer" className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-[14px] bg-canvas px-3 text-sm font-semibold outline-none focus-visible:shadow-focus">
                <Check className="size-4 shrink-0 text-success" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{d.name}</span>
                <ExternalLink className="size-4 shrink-0 text-grey-600" aria-label="Opens on GitHub" />
              </a>
            </li>
          ))}
        </ul>
      )}
      {unrecorded && done.some((d) => d.projectId === unrecorded) && (
        <button type="button" onClick={() => void record(unrecorded)} disabled={recording} className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-tint px-5 text-sm font-semibold text-violet outline-none focus-visible:shadow-focus disabled:opacity-60">
          {recording && <Loader2 className="size-4 animate-spin" aria-hidden />}
          {recording ? "Check your wallet…" : "Record it on Celo"}
        </button>
      )}
      {next && (
        <div className="mt-4">
          {data.connected ? (
            <button type="button" onClick={() => void send()} disabled={busy} className={button}>
              <span className="min-w-0 truncate">{busy ? "Sending your code…" : `Put ${next.name} on GitHub`}</span>
              {disc}
            </button>
          ) : (
            <a href={CONNECT} className={button}>
              <span className="min-w-0 truncate">Connect GitHub</span>
              {disc}
            </a>
          )}
          <p className="mt-2.5 text-center text-[13px] text-grey-600">{data.connected ? "Anyone will be able to see this app’s code." : "Free account. Your app’s code will be public."}</p>
        </div>
      )}
      {note && (
        <p role="alert" className="mt-3 flex items-start gap-2 text-sm">
          <span className="mt-1.5 size-2 shrink-0 rounded-full bg-danger" aria-hidden />
          {note}
        </p>
      )}
    </section>
  );
}
