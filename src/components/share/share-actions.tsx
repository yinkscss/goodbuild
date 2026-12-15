"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, Play } from "lucide-react";

import { useSendGate } from "@/components/auth/send-gate";
import { ActionButton, Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth/context";
import { takePendingPrompt } from "@/lib/pending-prompt";
import { PENDING_REMIX_KEY } from "@/lib/share";

const REMIX_ERRORS: Record<string, string> = {
  not_found: "This link isn't shared any more.",
  own_project: "This is your own app. Open it to keep building.",
  too_many: "You've made a lot of remixes today. Try again tomorrow.",
  region_blocked: "GoodBuild isn't available in your region.",
};

/**
 * Remix this app (D238). Signed out: remember the link, open sign-in, and remix as soon as they're
 * back, so they never tap twice. Then go straight to their own copy.
 */
export function RemixAction({ code, ownProjectId }: { code: string; ownProjectId: string | null }) {
  const auth = useAuth();
  const { openConnect } = useSendGate();
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const started = React.useRef(false);

  const remix = React.useCallback(async () => {
    if (started.current) return;
    started.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/share/${code}/remix`, { method: "POST" });
      const body = (await res.json().catch(() => null)) as { id?: string; error?: string } | null;
      if (res.ok && body?.id) {
        router.push(`/p/${body.id}`);
        return;
      }
      setError(REMIX_ERRORS[body?.error ?? ""] ?? "That didn't work. Try again in a moment.");
      // Signed in just now as the owner: the page still thinks they're a visitor. Ask it again, so it offers "Open your app".
      if (body?.error === "own_project") router.refresh();
    } catch {
      setError("You seem to be offline. Try again in a moment.");
    }
    started.current = false;
    setBusy(false);
  }, [code, router]);

  // Back from sign-in with a remix waiting for this link: run it once.
  React.useEffect(() => {
    if (!auth.user) return;
    let pending: string | null = null;
    try {
      pending = window.sessionStorage.getItem(PENDING_REMIX_KEY);
      if (pending) window.sessionStorage.removeItem(PENDING_REMIX_KEY);
    } catch {
      pending = null;
    }
    // After this render: the remix sets state. No cleanup: `started` already stops a second run.
    if (pending === code) window.setTimeout(() => void remix(), 0);
  }, [auth.user, code, remix]);

  if (ownProjectId) {
    return (
      <Button asChild>
        <a href={`/p/${ownProjectId}`}>Open your app</a>
      </Button>
    );
  }

  const onClick = () => {
    if (auth.user) return void remix();
    try {
      window.sessionStorage.setItem(PENDING_REMIX_KEY, code);
      // The last thing they chose wins: a prompt saved earlier must not also start a project after sign-in.
      takePendingPrompt();
    } catch {
      // Private mode: they tap Remix again after signing in.
    }
    openConnect("remix");
  };

  return (
    <div className="space-y-3">
      <ActionButton type="button" onClick={onClick} disabled={busy || !auth.ready}>
        {busy ? "Making your copy…" : "Remix this app"}
      </ActionButton>
      <p className="text-[13px] text-grey-600">Free. You get your own copy to change by chatting, then put it live from your own wallet.</p>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

type PreviewState = { kind: "idle" } | { kind: "building" } | { kind: "ready"; url: string } | { kind: "failed" };

/** Try the shared app right on the page: built on the first tap, so a visit that only reads costs nothing. */
export function SharePreview({ code, name }: { code: string; name: string }) {
  const [state, setState] = React.useState<PreviewState>({ kind: "idle" });
  const [device, setDevice] = React.useState<"desktop" | "mobile">("desktop");

  const start = async () => {
    setState({ kind: "building" });
    try {
      const res = await fetch(`/api/share/${code}/preview`, { method: "POST" });
      const body = (await res.json().catch(() => null)) as { url?: string } | null;
      setState(res.ok && body?.url ? { kind: "ready", url: body.url } : { kind: "failed" });
    } catch {
      setState({ kind: "failed" });
    }
  };

  if (state.kind === "ready") {
    return (
      <div className="flex h-full min-h-[480px] flex-col gap-3">
        <div className="flex rounded-full bg-tint p-1 text-sm self-start" role="tablist" aria-label="Screen size">
          {(["desktop", "mobile"] as const).map((d) => (
            <button
              key={d}
              type="button"
              role="tab"
              aria-selected={device === d}
              onClick={() => setDevice(d)}
              className={`rounded-full px-4 py-1.5 capitalize ${device === d ? "bg-surface font-medium shadow-card" : "text-grey-600"}`}
            >
              {d === "desktop" ? "Computer" : "Phone"}
            </button>
          ))}
        </div>
        <iframe
          title={`${name}, a preview`}
          src={state.url}
          className={`min-h-[480px] w-full flex-1 rounded-block border-0 bg-surface shadow-card ${device === "mobile" ? "mx-auto max-w-[390px]" : ""}`}
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
          allow="clipboard-write"
        />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-[320px] flex-col items-center justify-center gap-4 rounded-block bg-tint p-8 text-center">
      <p className="max-w-[36ch] text-sm text-grey-600">
        {state.kind === "failed" ? "The preview couldn't load right now. You can still remix it and see it in your own copy." : "See the app working before you remix it."}
      </p>
      <Button variant="secondary" onClick={() => void start()} disabled={state.kind === "building"}>
        {state.kind === "building" ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> : <Play className="size-4" aria-hidden />}
        {state.kind === "building" ? "Getting it ready…" : state.kind === "failed" ? "Try again" : "Try it here"}
      </Button>
    </div>
  );
}
