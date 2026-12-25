"use client";

import * as React from "react";
import { ArrowRight, Check, ExternalLink, Loader2 } from "lucide-react";

import { useClaimTap } from "@/components/credits/use-claim-checkin";
import { cn } from "@/lib/utils";

/** GET /api/daily/github (D266). */
export interface GithubChallengeJson {
  on: boolean;
  connected: boolean;
  login: string | null;
  next: { projectId: string; name: string } | null;
  done: Array<{ projectId: string; name: string; url: string }>;
  /** Daily apps they have built, on GitHub or not. */
  built: number;
  /** How strongly to ask for the first app. It grows with each day built since they connected. */
  ask: "easy" | "ready" | "now";
  /** Their newest app on GitHub isn't recorded on Celo yet. The server knows, so a lost answer or a closed page never loses the button. */
  unrecorded: boolean;
}

const KEPT = "goodbuild:github-check-in:";

/** A check-in their wallet made that GoodBuild may not have heard about yet. Kept on this device until it has. */
function keptCheckIn(projectId: string): string | null {
  try {
    return window.localStorage.getItem(KEPT + projectId);
  } catch {
    return null;
  }
}

/** Tell GoodBuild about a check-in, a few times if needed. What still doesn't arrive is sent when the page next opens. */
async function deliverCheckIn(projectId: string, txHash: string) {
  try {
    window.localStorage.setItem(KEPT + projectId, txHash);
  } catch {
    // Private mode: the tries below are all there is.
  }
  for (let i = 0; i < 3; i++) {
    if (i) await new Promise((t) => setTimeout(t, 2000 * i));
    const res = await fetch("/api/daily/github", { method: "PATCH", credentials: "same-origin", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectId, txHash }) }).catch(() => null);
    if (!res?.ok) continue;
    try {
      window.localStorage.removeItem(KEPT + projectId);
    } catch {
      // Nothing was kept.
    }
    return;
  }
}

/** Check-ins waiting in the wallet right now. The card and the after-build screen share it, so neither opens a second one. */
const waiting = new Set<string>();

const CONNECT = `/api/github/connect?returnTo=${encodeURIComponent("/home/daily")}`;

/** GitHub's own mark, in the ink around it. */
function GithubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

/** Where the person is in the challenge, and the two things they can do: send an app, and record it on Celo. */
function useGithubChallenge(initial?: GithubChallengeJson) {
  const [data, setData] = React.useState<GithubChallengeJson | null>(initial ?? null);
  const [busy, setBusy] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);
  const tap = useClaimTap();
  const [recording, setRecording] = React.useState(false);

  React.useEffect(() => {
    if (initial) return;
    let live = true;
    void fetch("/api/daily/github", { cache: "no-store", credentials: "same-origin" })
      .then(async (res) => {
        const json = res.ok ? ((await res.json()) as GithubChallengeJson) : null;
        if (!live || !json?.on) return;
        const kept = json.done.map((d) => [d.projectId, keptCheckIn(d.projectId)] as const);
        for (const [id, hash] of kept) if (hash) void deliverCheckIn(id, hash);
        setData(kept[0] && (kept[0][1] || waiting.has(kept[0][0])) ? { ...json, unrecorded: false } : json);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [initial]);

  /** Their own wallet records it on Celo, like every other step here. It counts with or without this. */
  const record = async (projectId: string) => {
    if (waiting.has(projectId)) return;
    waiting.add(projectId);
    setRecording(true);
    const result = await tap("github").catch(() => ({ ok: false }) as const);
    if (result.ok) {
      setData((d) => d && (d.done[0]?.projectId === projectId ? { ...d, unrecorded: false } : d));
      void deliverCheckIn(projectId, result.hash);
    }
    waiting.delete(projectId);
    setRecording(false);
  };

  const send = async () => {
    const next = data?.next;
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

  return { data, busy, note, setNote, recording, record, send };
}

/** The words for each step (D266): connect first, then a slowly growing ask to add the first app. */
function words({ connected, login, next, done, built, ask }: GithubChallengeJson): { title: string; text: string } {
  if (done.length) return { title: `${done.length} ${done.length === 1 ? "app" : "apps"} on your GitHub`, text: "Your code is public, under your name." };
  if (!connected) return { title: "Connect your GitHub", text: "GitHub is where builders show their work. Connect yours now, and add an app when you’re ready." };
  if (!next) return { title: "GitHub is connected", text: `You’re in as ${login}. Build your first app, then you can add it here.` };
  if (ask === "now") return { title: "Time to add your first app", text: `You’ve built ${built} apps. Add your first one to the challenge now.` };
  if (ask === "ready") return { title: "Your GitHub is ready for an app", text: `You’ve built ${built} apps. Pick up the last step and add your first one.` };
  return { title: "GitHub is connected", text: `You’re in as ${login}. When you’re ready, add an app you built.` };
}

/** The two steps, until the first app is on GitHub. */
function Steps({ connected }: { connected: boolean }) {
  return (
    <ol className="mt-4 grid gap-2 text-sm">
      {[
        { label: "Connect GitHub", done: connected, now: !connected },
        { label: "Add your first app", done: false, now: connected },
      ].map((s, i) => (
        <li key={s.label} aria-current={s.now ? "step" : undefined} className="flex min-w-0 items-center gap-2.5">
          <span className={cn("grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold", s.done ? "bg-success text-white" : s.now ? "bg-violet text-white" : "bg-tint text-violet")} aria-hidden>
            {s.done ? <Check className="size-3.5" /> : i + 1}
          </span>
          <span className={s.now ? "font-semibold" : "text-grey-600"}>
            {s.label}
            {s.done && <span className="sr-only">, done</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Problem({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="mt-3 flex items-start gap-2 text-left text-sm">
      <span className="mt-1.5 size-2 shrink-0 rounded-full bg-danger" aria-hidden />
      {children}
    </p>
  );
}

/**
 * The GitHub challenge (D266): connect GitHub, then put a daily app's code in your own public repository. Connecting is
 * its own first step and can come before the first build. Optional, and it never blocks a day.
 */
export function GithubCard({ initial }: { initial?: GithubChallengeJson }) {
  const { data, busy, note, setNote, recording, record, send } = useGithubChallenge(initial);
  const card = React.useRef<HTMLElement>(null);
  const on = Boolean(data?.on);
  const connectedNow = Boolean(data?.connected);
  // Back from GitHub: the card sits low on the page, so bring it into view with the news. Once only: the answer is then
  // taken out of the address, or every return to this page would jump here again.
  React.useEffect(() => {
    if (!on) return;
    const url = new URL(window.location.href);
    const back = url.searchParams.get("github");
    if (!back) return;
    if (back === "failed" && !connectedNow) setNote("GitHub didn’t connect. Tap to try again.");
    card.current?.scrollIntoView?.({ block: "center" });
    url.searchParams.delete("github");
    window.history.replaceState(window.history.state, "", url);
  }, [on, connectedNow, setNote]);
  if (!data?.on) return null;
  const { next, done, connected } = data;
  const { title, text } = words(data);
  // Just connected: the button is there, but it doesn't shout.
  const quiet = connected && !done.length && data.ask === "easy";

  const button = cn("inline-flex min-h-12 w-full min-w-0 items-center justify-between gap-3 rounded-full py-1.5 pr-1.5 pl-5 text-left text-[15px] font-semibold outline-none focus-visible:shadow-focus disabled:opacity-60", quiet ? "bg-tint text-violet" : "bg-violet text-white");
  const disc = (
    <span className={cn("grid size-9 shrink-0 place-items-center rounded-full text-violet", quiet ? "bg-surface" : "bg-tint")} aria-hidden>
      {busy ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
    </span>
  );
  return (
    <section ref={card} aria-label="GitHub challenge" className="min-w-0 rounded-card bg-surface p-5 shadow-card">
      <div className="flex min-w-0 items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-ink text-white">
          <GithubMark className="size-6" />
        </span>
        <div className="min-w-0">
          <h2 className="text-[17px] leading-snug font-semibold">{title}</h2>
          <p className="mt-0.5 text-sm break-words text-grey-600">{text}</p>
        </div>
      </div>
      {!done.length && <Steps connected={connected} />}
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
      {data.unrecorded && done.length > 0 && (
        <button type="button" onClick={() => void record(done[0].projectId)} disabled={recording} className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-tint px-5 text-sm font-semibold text-violet outline-none focus-visible:shadow-focus disabled:opacity-60">
          {recording && <Loader2 className="size-4 animate-spin" aria-hidden />}
          {recording ? "Check your wallet…" : "Record it on Celo"}
        </button>
      )}
      {(connected ? next : next || !done.length) && (
        <div className="mt-4">
          {connected && next ? (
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
          <p className="mt-2.5 text-center text-[13px] text-grey-600">{connected ? "Anyone will be able to see this app’s code." : done.length ? "Connect it again to add more apps." : "It’s free. No app is added until you choose."}</p>
        </div>
      )}
      {note && <Problem>{note}</Problem>}
    </section>
  );
}

/**
 * The same step on the screen after a build, where people are proudest of the app: only for someone who has connected
 * GitHub already. Connecting isn't offered here, because it leaves the page and this screen can't be opened again.
 */
export function GithubAfterBuild({ projectId, initial }: { projectId: string; initial?: GithubChallengeJson }) {
  const { data, busy, note, recording, send } = useGithubChallenge(initial);
  if (!data?.on) return null;
  const added = data.done.find((d) => d.projectId === projectId);
  const row = "flex min-h-14 w-full min-w-0 items-center gap-3 text-left text-sm outline-none focus-visible:shadow-focus disabled:opacity-60";
  const box = "mt-4 rounded-[20px] bg-surface p-4 shadow-card";
  if (added)
    return (
      <div className={box}>
        <a href={added.url} target="_blank" rel="noreferrer" className={row}>
          <Check className="size-5 shrink-0 text-success" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{added.name} is on your GitHub</span>
            <span className="block text-xs text-grey-600">{recording ? "Check your wallet to record it on Celo…" : "Open it to see your code."}</span>
          </span>
          <ExternalLink className="size-4 shrink-0 text-grey-600" aria-label="Opens on GitHub" />
        </a>
      </div>
    );
  if (data.next?.projectId !== projectId || (!data.connected && !note)) return null;
  return (
    <div className={box}>
      {data.connected && (
        <button type="button" onClick={() => void send()} disabled={busy} className={row}>
          <GithubMark className="size-6 shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{busy ? "Sending your code…" : `Add ${data.next.name} to your GitHub`}</span>
            <span className="block text-xs text-grey-600">Anyone will be able to see this app’s code.</span>
          </span>
          {busy ? <Loader2 className="size-4 shrink-0 animate-spin text-violet" aria-hidden /> : <ArrowRight className="size-4 shrink-0 text-violet" aria-hidden />}
        </button>
      )}
      {note && <Problem>{data.connected ? note : "GitHub isn’t connected any more. You can connect it again on your 28-day page."}</Problem>}
    </div>
  );
}
