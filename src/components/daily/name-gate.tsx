"use client";

import * as React from "react";
import { Dialog as D } from "radix-ui";
import { ArrowRight, Loader2 } from "lucide-react";

import { AvatarPicker } from "@/components/profile/avatar-picker";
import { NameField } from "@/components/profile/profile-editor";
import { SavedToast, useProfileSave } from "@/components/profile/use-profile-save";
import { useAuth } from "@/lib/auth/context";
import { avatarIdOf, nameProblem, tidyName } from "@/lib/profile";

type Guard = (go: () => void) => void;
const GateContext = React.createContext<Guard | null>(null);

/**
 * Runs `go` now when the person already has a name, otherwise asks "What should we call you?" first and runs it
 * after they save. Outside a `NameGate` (or signed out) it just runs, so nothing else has to know about the gate.
 */
export function useNameGuard(): Guard {
  return React.useContext(GateContext) ?? ((go) => go());
}

/**
 * The mini onboarding for the 28-day build (D204): wrap whatever shows the build, and its "Build" or "Start" button
 * calls `useNameGuard()`. A person without a name sees the question the first time they open the page, and again if
 * they close it and try to start. The name is required to start; it can be changed later in the profile.
 */
export function NameGate({ children, forceOpen }: { children: React.ReactNode; forceOpen?: boolean }) {
  const auth = useAuth();
  const needsName = Boolean(auth.ready && auth.user && !auth.user.displayName);
  // Open on arrival while there is no name, until it is closed once. After that only a tap on Build asks again.
  const [arrivalClosed, setArrivalClosed] = React.useState(false);
  const [asking, setAsking] = React.useState(false);
  // While a save is in flight the name already shows (optimistic), but the question stays until the server agrees.
  const [busy, setBusy] = React.useState(false);
  const open = asking || ((needsName || busy) && !arrivalClosed);
  const pending = React.useRef<(() => void) | null>(null);

  const guard = React.useCallback<Guard>(
    (go) => {
      if (!needsName) return go();
      pending.current = go;
      setAsking(true);
    },
    [needsName],
  );

  return (
    <GateContext.Provider value={guard}>
      {children}
      {(needsName || busy || forceOpen) && auth.user && (
        <NameSheet
          open={open || Boolean(forceOpen)}
          onBusy={setBusy}
          onClose={() => {
            pending.current = null;
            setArrivalClosed(true);
            setAsking(false);
          }}
          onDone={() => {
            const go = pending.current;
            pending.current = null;
            setArrivalClosed(true);
            setAsking(false);
            go?.();
          }}
        />
      )}
    </GateContext.Provider>
  );
}

/** "What should we call you?": the name, a picture (the default is chosen for them), and one button. */
export function NameSheet({ open, onClose, onDone, onBusy }: { open: boolean; onClose: () => void; onDone: () => void; onBusy?: (busy: boolean) => void }) {
  const auth = useAuth();
  const { save, saving, saved, error } = useProfileSave();
  const [name, setName] = React.useState("");
  const [avatar, setAvatar] = React.useState(() => avatarIdOf(auth.user));
  const [touched, setTouched] = React.useState(false);
  const problem = touched ? nameProblem(name) : null;

  const submit = async () => {
    setTouched(true);
    if (nameProblem(name)) return;
    onBusy?.(true);
    const ok = await save({ displayName: tidyName(name), avatar });
    onBusy?.(false);
    if (ok) onDone();
  };

  return (
    <>
      <D.Root open={open} onOpenChange={(v) => !v && onClose()}>
        <D.Portal>
          <D.Overlay className="fixed inset-0 z-50 bg-violet-ink/30 backdrop-blur-[2px] data-[state=open]:animate-[gb-fade_.2s_ease-out]" />
          <D.Content
            className="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[92dvh] w-full max-w-[480px] overflow-x-hidden overflow-y-auto rounded-t-[28px] bg-canvas px-5 pt-2.5 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-pop outline-none data-[state=open]:animate-[gb-slide-up_.26s_cubic-bezier(.2,.8,.2,1)] sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 sm:rounded-[28px] sm:pt-6"
            aria-describedby={undefined}
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-grey-400/50 sm:hidden" aria-hidden />
            <p className="eyebrow text-center">28-day build</p>
            <D.Title className="display mt-2 text-center text-[26px] leading-[.95] font-extrabold text-violet-ink">What should we call you?</D.Title>
            <p className="mx-auto mt-2 max-w-[34ch] text-center text-sm text-grey-600">Your name shows up on your streak. You can change it any time.</p>
            <NameField value={name} onChange={setName} onSubmit={() => void submit()} problem={problem} label="Your name" autoFocus className="mt-5" />
            <p className="mt-5 mb-2.5 text-xs font-semibold text-grey-600">Pick a picture</p>
            <AvatarPicker value={avatar} onChange={setAvatar} />
            {error && (
              <p role="alert" className="mt-3 text-[13px] text-danger">
                {error}
              </p>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => void submit()}
              className="mt-6 inline-flex w-full items-center justify-between rounded-full bg-violet py-1.5 pr-1.5 pl-6 text-[15px] font-semibold text-white outline-none focus-visible:shadow-focus disabled:opacity-45"
            >
              Start my streak
              <span className="grid size-9 place-items-center rounded-full bg-pink text-violet-ink" aria-hidden>
                {saving ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
              </span>
            </button>
          </D.Content>
        </D.Portal>
      </D.Root>
      <SavedToast show={saved} />
    </>
  );
}
