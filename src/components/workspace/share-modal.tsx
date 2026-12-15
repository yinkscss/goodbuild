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
  busy: boolean;
  error: string | null;
  share: () => Promise<void>;
  stop: () => Promise<void>;
}

const ERRORS: Record<string, string> = {
  nothing_to_share: "Build something first, then share it.",
};

/** The project's share link (D238): read when the dialog opens, made or stopped from it. */
export function useShare(projectId: string, open: boolean): Share {
  const [info, setInfo] = React.useState<ShareInfo | null>(null);
  const [loaded, setLoaded] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Read on load (for the dot in the top bar) and again each time the dialog opens.
  React.useEffect(() => {
    let live = true;
    void fetch(`/api/projects/${projectId}/share`)
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { share: ShareInfo | null } | null) => {
        if (!live) return;
        if (body) setInfo(body.share);
        setLoaded(true);
      })
      .catch(() => live && setLoaded(true));
    return () => {
      live = false;
    };
  }, [projectId, open]);

  const call = React.useCallback(
    async (method: "POST" | "DELETE") => {
      setBusy(true);
      setError(null);
      try {
        const res = await fetch(`/api/projects/${projectId}/share`, { method });
        const body = (await res.json().catch(() => null)) as { share?: ShareInfo | null; error?: string } | null;
        if (!res.ok) {
          setError(ERRORS[body?.error ?? ""] ?? "That didn't work. Try again in a moment.");
          return;
        }
        setInfo(body?.share ?? null);
      } catch {
        setError("You seem to be offline. Try again in a moment.");
      } finally {
        setBusy(false);
      }
    },
    [projectId],
  );

  return { info, loaded, busy, error, share: () => call("POST"), stop: () => call("DELETE") };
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
  const { info, loaded, busy, error } = share;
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
