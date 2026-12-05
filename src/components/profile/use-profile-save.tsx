"use client";

import * as React from "react";
import { Check } from "lucide-react";

import { useAuth } from "@/lib/auth/context";
import type { ProfileJson } from "@/lib/profile";

type Patch = Partial<ProfileJson>;

/**
 * Saves the name and/or picture (D204). The screen changes at once (optimistic), the server answers, and a refusal
 * puts back exactly what was there. The error is a plain sentence, ready to show.
 */
export function useProfileSave() {
  const auth = useAuth();
  const authRef = React.useRef(auth);
  React.useEffect(() => {
    authRef.current = auth;
  });
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState(false);
  const timer = React.useRef<number | undefined>(undefined);
  React.useEffect(() => () => window.clearTimeout(timer.current), []);

  const save = React.useCallback(async (patch: Patch): Promise<boolean> => {
    const a = authRef.current;
    const before: Patch = {};
    if (patch.displayName !== undefined) before.displayName = a.user?.displayName ?? null;
    if (patch.avatar !== undefined) before.avatar = a.user?.avatar ?? null;
    setError(null);
    setSaving(true);
    a.updateProfile(patch);
    try {
      const res = await fetch("/api/me/profile", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const body = (await res.json().catch(() => ({}))) as Partial<ProfileJson> & { message?: string };
      if (!res.ok) throw new Error(body.message ?? "We couldn't save that. Try again.");
      authRef.current.updateProfile({ displayName: body.displayName ?? null, avatar: body.avatar ?? null });
      setSaved(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setSaved(false), 1800);
      return true;
    } catch (e) {
      authRef.current.updateProfile(before);
      setError(e instanceof Error && e.message !== "Failed to fetch" ? e.message : "We couldn't save that. Check your connection and try again.");
      return false;
    } finally {
      setSaving(false);
    }
  }, []);

  return { save, saving, saved, error, clearError: React.useCallback(() => setError(null), []) };
}

/** A quiet "Saved" that appears for a moment and goes. Announced to screen readers, never in the way. */
export function SavedToast({ show }: { show: boolean }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] z-[70] flex justify-center px-4" role="status" aria-live="polite">
      {show && (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-[13px] font-medium text-canvas shadow-pop">
          <Check className="size-3.5" aria-hidden /> Saved
        </span>
      )}
    </div>
  );
}
