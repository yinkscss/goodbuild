"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

interface Post {
  id: string;
  text: string;
}
export interface XPostsData {
  configured: boolean;
  /** The connected username, or null. */
  connected: string | null;
  posting: boolean;
  refusedToday: string | null;
  unclear: string | null;
  queue: Post[];
  waiting: (Post & { why: string })[];
  sent: { id: string; day: string | null; url: string | null; skipped: boolean }[];
}

const RESULTS: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "Connected. Press Start posting when you're ready." },
  failed: { ok: false, text: "X didn't connect. Press Connect X to try again." },
  wrong_account: { ok: false, text: "That isn't @goodbuildit, so nothing was saved. Sign in to X as @goodbuildit in this browser, then press Connect X again." },
  no_keys: { ok: false, text: "The X keys aren't on the server yet." },
};

const main = "inline-flex min-h-12 items-center justify-center rounded-full bg-violet px-6 text-sm font-semibold text-white outline-none focus-visible:shadow-focus disabled:opacity-45";
const quiet = "inline-flex min-h-11 items-center justify-center rounded-full bg-tint px-5 text-sm font-semibold text-violet outline-none focus-visible:shadow-focus disabled:opacity-45";

/** What goes out on X each day, and the owner's few buttons (D278). */
export function XPosts({ data, result }: { data: XPostsData; result: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const note = result && !(result === "connected" && data.posting) ? RESULTS[result] : undefined;
  const wrong = data.connected !== null && data.connected.toLowerCase() !== "goodbuildit";

  async function act(action: string, id?: string) {
    setBusy(action + (id ?? ""));
    setError(null);
    try {
      const res = await fetch("/api/x/posts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, id }) });
      if (!res.ok) throw new Error();
      router.refresh();
    } catch {
      setError("That didn't save. Try again.");
    } finally {
      setBusy(null);
    }
  }
  const button = (style: string, action: string, words: string, id?: string) => (
    <button type="button" className={style} disabled={busy !== null} onClick={() => void act(action, id)}>
      {busy === action + (id ?? "") ? <Loader2 className="size-4 animate-spin" aria-label="Saving" /> : words}
    </button>
  );

  return (
    <div className="mt-8 grid min-w-0 gap-10">
      <section className="grid min-w-0 justify-items-start gap-4 rounded-card bg-surface p-5 shadow-card sm:p-6">
        <p className="text-base">
          {!data.connected
            ? "Not connected. Sign in to X as @goodbuildit in this browser first."
            : wrong
              ? `Posting is off: X says this account is @${data.connected}, not @goodbuildit. Sign in to X as @goodbuildit, then press Connect again.`
            : data.posting
              ? `On. One post a day goes to @${data.connected} from 11:00 a.m. Nigeria time.`
              : `Connected to @${data.connected}. Nothing goes out until you start.`}
        </p>
        {!data.configured && <p className="text-sm text-grey-600">The X keys aren&apos;t on the server yet, so Connect X won&apos;t work.</p>}
        {data.unclear && (
          <div role="alert" className="grid gap-3 rounded-[16px] bg-tint p-4 text-sm">
            <p>X didn&apos;t clearly answer about &quot;{data.unclear}&quot;, so posting is paused. Look at the account: is it there?</p>
            <div className="flex flex-wrap gap-2">
              {button(quiet, "was_posted", "Yes, it's on X")}
              {button(quiet, "was_not_posted", "No, it isn't")}
            </div>
          </div>
        )}
        {data.refusedToday && (
          <div role="alert" className="grid gap-3 rounded-[16px] bg-tint p-4 text-sm">
            <p className="break-words">X refused today&apos;s post: {data.refusedToday}</p>
            <div>{button(quiet, "retry", "Try again today")}</div>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {data.connected && !wrong && (data.posting ? button(quiet, "stop", "Stop posting") : button(main, "start", "Start posting"))}
          {data.configured && (
            // A plain link: it leaves the site, and the page must not be fetched ahead of a click.
            <a href="/api/x/connect" className={data.connected ? quiet : main}>{data.connected ? "Connect again" : "Connect X"}</a>
          )}
        </div>
        {(error || note) && <p role="status" className={`text-sm ${!error && note?.ok ? "text-success" : "text-danger"}`}>{error ?? note?.text}</p>}
      </section>

      <Row title={`Next, in order (${data.queue.length})`} empty="Nothing left to post. Ask Claude for more." posts={data.queue} foot={(p) => button(quiet, "skip", "Skip this one", p.id)} />
      {data.waiting.length > 0 && <Row title="Not yet" posts={data.waiting} foot={(p) => <p className="text-sm text-grey-600">{(p as Post & { why: string }).why}</p>} />}

      {data.sent.length > 0 && (
        <section className="grid min-w-0 gap-3">
          <h2 className="text-lg font-semibold">Done</h2>
          <ul className="grid gap-2">
            {data.sent.map((s) => (
              <li key={s.id} className="flex min-h-11 flex-wrap items-center justify-between gap-2 text-sm">
                <span>{s.id}</span>
                {s.skipped ? button(quiet, "unskip", "Skipped. Put it back", s.id) : s.url ? <a href={s.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-semibold text-violet">{s.day} on X</a> : <span className="text-grey-600">{s.day}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Row({ title, posts, foot, empty }: { title: string; posts: Post[]; foot: (p: Post) => React.ReactNode; empty?: string }) {
  return (
    <section className="grid min-w-0 gap-4">
      <h2 className="text-lg font-semibold">{title}</h2>
      {!posts.length && empty && <p className="text-sm text-grey-600">{empty}</p>}
      <ul className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {posts.map((p) => (
          <li key={p.id} className="flex min-w-0 flex-col gap-4 overflow-hidden rounded-card bg-surface p-4 shadow-card">
            {/* Read from disk behind the admin check, so next/image can't fetch it. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/x/graphic/${p.id}`} alt="" width={1080} height={1350} loading="lazy" className="h-auto w-full rounded-[16px]" />
            <p className="flex-1 text-sm break-words whitespace-pre-wrap">{p.text}</p>
            <div>{foot(p)}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}
