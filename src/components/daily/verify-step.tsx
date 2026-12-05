"use client";

import { BadgeCheck, Loader2 } from "lucide-react";

import { useGoodIdVerify } from "@/components/auth/use-goodid-verify";
import { LINK_WALLET_GUIDE } from "@/lib/goodid";
import { cn } from "@/lib/utils";

/**
 * The GoodDollar face check, done in place (D207). Replaces the old "do it first, then come back" dead end on the
 * 28-day build: one button, and when GoodDollar sends the person back, `onVerified` reloads the daily status so
 * Start enables with no page reload. `compact` is just the button and its notes, for a card that has its own text.
 */
export function VerifyStep({ onVerified, compact = false, className }: { onVerified: () => unknown; compact?: boolean; className?: string }) {
  const { busy, note, showLinkGuide, verify } = useGoodIdVerify(onVerified);
  return (
    <div className={cn("min-w-0", !compact && "rounded-[16px] bg-tint p-4", className)}>
      {!compact && (
        <>
          <p className="flex items-center gap-2 text-sm font-semibold text-violet-ink">
            <BadgeCheck className="size-4 shrink-0 text-violet" aria-hidden />
            Verify you&apos;re a real person
          </p>
          <p className="mt-1 text-[13px] text-grey-600">A quick GoodDollar face check. You only do it once.</p>
        </>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => void verify()}
        className={cn(
          "inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-white outline-none hover:bg-ink/85 focus-visible:shadow-focus disabled:opacity-45",
          !compact && "mt-3",
        )}
      >
        {busy && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />}
        {busy ? "Checking…" : "Verify with GoodDollar"}
      </button>
      {note && (
        <p role="alert" className="mt-2 text-xs break-words text-danger">
          {note}
        </p>
      )}
      {showLinkGuide && (
        <p className="mt-1 text-xs text-grey-600">
          If you verified on another wallet,{" "}
          <a href={LINK_WALLET_GUIDE} target="_blank" rel="noreferrer" className="inline-block py-2 text-violet underline">
            link this one to it
          </a>
          , then press Verify.
        </p>
      )}
    </div>
  );
}
