"use client";

import * as React from "react";
import { Check, Copy, Loader2, Share2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { sharePath } from "@/lib/share";
import { cn } from "@/lib/utils";

export interface ShareInfo {
  code: string;
  versionNumber: number;
  currentVersion: number;
  remixCount: number;
}

export interface Share {
  info: ShareInfo | null;
  loaded: boolean;
  /** The link's status couldn't be read: say so and offer to check again, never show "Get a link" by mistake. */
  failed: boolean;
  busy: boolean;
  error: string | null;
  share: () => Promise<void>;
  stop: () => Promise<void>;
  reload: () => void;
}

const ERRORS: Record<string, string> = {
  nothing_to_share: "Build something first, then share it.",
  busy: "Your link changed in another tab. This is how it is now.",
};

/** The project's share link (D238): read when the dialog opens, made or stopped from it. */
export function useShare(projectId: string, open: boolean): Share {
  const [info, setInfo] = React.useState<ShareInfo | null>(null);
  const [loaded, setLoaded] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [reads, setReads] = React.useState(0);
  // Only the newest read may set what the dialog shows, and never while a change is saving: a read can
  // start before the change lands (reopening the dialog), so the change's own answer is the one to keep.
  const latest = React.useRef(0);
  const changing = React.useRef(0);

  // Read on load (for the dot in the top bar), each time the dialog opens, and on "Check again".
  React.useEffect(() => {
    const ticket = ++latest.current;
    void fetch(`/api/projects/${projectId}/share`)
      .then((r) => (r.ok ? (r.json() as Promise<{ share: ShareInfo | null }>) : Promise.reject(new Error(String(r.status)))))
      .then((body) => {
        if (ticket !== latest.current || changing.current) return;
        setInfo(body.share);
        setFailed(false);
        setLoaded(true);
      })
      .catch(() => {
        if (ticket !== latest.current || changing.current) return;
        setFailed(true);
        setLoaded(true);
      });
  }, [projectId, open, reads]);

  const reload = React.useCallback(() => setReads((n) => n + 1), []);

  const call = React.useCallback(
    async (method: "POST" | "DELETE") => {
      // Reads already on their way may predate this change: they no longer count.
      latest.current++;
      changing.current++;
      setBusy(true);
      setError(null);
      try {
        const res = await fetch(`/api/projects/${projectId}/share`, { method });
        const body = (await res.json().catch(() => null)) as { share?: ShareInfo | null; error?: string } | null;
        if (!res.ok) {
          setError(ERRORS[body?.error ?? ""] ?? "That didn't work. Try again in a moment.");
          if (body?.error === "busy") reload();
          return;
        }
        setInfo(body?.share ?? null);
        setFailed(false);
        setLoaded(true);
      } catch {
        setError("You seem to be offline. Try again in a moment.");
      } finally {
        changing.current--;
        // Reads that started during the change were dropped.
        latest.current++;
        setBusy(false);
      }
    },
    [projectId, reload],
  );

  return { info, loaded, failed, busy, error, share: () => call("POST"), stop: () => call("DELETE"), reload };
}

/** Share in the top bar: a round icon like GitHub's, with a dot while the app is shared. */
export function ShareButton({ shared, onOpen, className }: { shared: boolean; onOpen: () => void; className?: string }) {
  const label = shared ? "Shared: anyone with the link can remix it" : "Share";
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={label}
      title={label}
      className={cn("relative grid size-10 shrink-0 place-items-center rounded-full bg-surface text-ink shadow-card transition-colors duration-200 ease-gb outline-none hover:bg-tint focus-visible:shadow-focus", className)}
    >
      <Share2 className="size-4" aria-hidden />
      {shared && <span aria-hidden className="absolute top-1 right-1 size-2.5 rounded-full bg-violet ring-2 ring-surface" />}
    </button>
  );
}

/** Get a link, copy it, update it to the newest version, or stop sharing. No settings: plain words only. */
export function ShareModal({
  share,
  open,
  onOpenChange,
  projectName,
  hasVersion,
}: {
  share: Share;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectName: string;
  hasVersion: boolean;
}) {
  const { info, loaded, failed, busy, error } = share;
  const [copied, setCopied] = React.useState(false);
  const [confirmStop, setConfirmStop] = React.useState(false);
  const url = info ? (typeof window === "undefined" ? sharePath(info.code) : `${window.location.origin}${sharePath(info.code)}`) : "";
  const behind = info ? info.currentVersion > info.versionNumber : false;

  const onOpen = (next: boolean) => {
    if (!next) {
      setCopied(false);
      setConfirmStop(false);
    }
    onOpenChange(next);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  const nativeShare = typeof navigator !== "undefined" && "share" in navigator;

  return (
    <Dialog open={open} onOpenChange={onOpen}>
      <DialogContent className="sm:max-w-[480px]">
        <div className="flex items-center gap-3 pr-10">
          <span className="grid size-10 place-items-center rounded-full bg-tint text-violet">
            <Share2 className="size-4" aria-hidden />
          </span>
          <DialogTitle className="text-xl font-semibold">Share and remix</DialogTitle>
        </div>

        {!loaded ? (
          <div className="skeleton mt-5 h-24 rounded-block motion-reduce:animate-none" aria-busy="true" aria-label="Loading" />
        ) : failed && !info ? (
          <>
            <DialogDescription className="mt-5 text-sm text-grey-600">We couldn&rsquo;t check whether {projectName} is shared. Check your connection and try again.</DialogDescription>
            <Button variant="secondary" className="mt-6 w-full" onClick={share.reload}>
              Check again
            </Button>
          </>
        ) : !info ? (
          <>
            <DialogDescription className="mt-5 text-sm text-grey-600">
              Get a link to {projectName}. Anyone who opens it can see the app and make their own copy to change. Your chat, your contracts and your app&rsquo;s saved data stay yours.
            </DialogDescription>
            <Button className="mt-6 w-full" onClick={() => void share.share()} disabled={busy || !hasVersion}>
              {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {busy ? "Making your link…" : "Get a link"}
            </Button>
            {!hasVersion && <p className="mt-3 text-[13px] text-grey-600">Build something first, then share it.</p>}
          </>
        ) : (
          <div className="mt-5">
            <DialogDescription className="text-sm text-grey-600">Anyone with this link can see {projectName} and make their own copy.</DialogDescription>
            <div className="mt-4 flex items-center gap-2 rounded-block bg-tint p-2 pl-4">
              <span className="min-w-0 flex-1 truncate font-mono text-[13px]" title={url}>
                {url}
              </span>
              <Button size="sm" onClick={() => void copy()} aria-live="polite">
                {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
            {nativeShare && (
              <Button variant="secondary" className="mt-3 w-full" onClick={() => void navigator.share({ title: projectName, text: `Try ${projectName}, and remix it on GoodBuild`, url }).catch(() => undefined)}>
                Send the link
              </Button>
            )}
            <p className="mt-4 text-[13px] text-grey-600">
              {info.remixCount === 0 ? "Nobody has remixed it yet." : `${info.remixCount} ${info.remixCount === 1 ? "person has" : "people have"} remixed it.`}
              {behind ? ` The link shows version ${info.versionNumber}. Your newer changes aren't shared yet.` : ""}
            </p>
            {behind && (
              <Button variant="secondary" className="mt-3 w-full" onClick={() => void share.share()} disabled={busy}>
                {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
                Share my newest version
              </Button>
            )}
            {confirmStop ? (
              <div className="mt-5 rounded-block bg-canvas p-4">
                <p className="text-sm">Stop sharing? The link stops working. Copies people already made stay theirs.</p>
                <div className="mt-3 flex gap-2">
                  <Button size="sm" onClick={() => void share.stop().then(() => setConfirmStop(false))} disabled={busy}>
                    Stop sharing
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirmStop(false)}>
                    Keep sharing
                  </Button>
                </div>
              </div>
            ) : (
              <Button variant="ghost" size="sm" className="mt-4" onClick={() => setConfirmStop(true)}>
                Stop sharing
              </Button>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm text-danger">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
