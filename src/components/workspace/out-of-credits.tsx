"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";
import { AddCreditsSheet } from "@/components/credits/add-credits";
import { FreeCreditsCard } from "@/components/credits/free-credits-card";

/**
 * D184: the one thing a person sees when credits run out, wherever it happens (a send refused, a build stopped, the
 * next part waiting). One line and one button. "Add credits" opens the sheet with an amount that covers what's
 * waiting; once the credit lands the server carries the build on by itself, and `onPaid` lets the screen catch up
 * (refresh, or send the message that was refused). When they already have enough, the button just carries on.
 * Replaces D129's pop-up, the "Paused: your credits ran low" card and the separate pay strip.
 */
export function OutOfCreditsCard({
  line = "Add credits and it carries on by itself.",
  suggestedMicro,
  enough = false,
  freeCredits = false,
  onPaid,
  onContinue,
  onRefresh,
  disabled = false,
  perBuildMicro,
}: {
  line?: string;
  /** What would cover what's waiting; the sheet rounds it up to a tidy amount. */
  suggestedMicro?: number;
  /** They have enough already (credit landed some other way): the button carries on instead. */
  enough?: boolean;
  freeCredits?: boolean;
  onPaid?: () => void;
  onContinue?: () => void;
  onRefresh?: () => unknown;
  disabled?: boolean;
  perBuildMicro?: number;
}) {
  const [open, setOpen] = React.useState(false);
  const [free, setFree] = React.useState(false);
  return (
    <div className="rounded-block bg-tint p-4" role="status">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{enough ? "Ready to carry on" : "Out of credits"}</p>
          <p className="text-sm text-grey-600">{enough ? "Your credits are in." : line}</p>
        </div>
        {enough && onContinue ? (
          <Button variant="primary" size="sm" onClick={onContinue} disabled={disabled} className="max-sm:w-full">
            Carry on
          </Button>
        ) : (
          <Button variant="primary" size="sm" onClick={() => setOpen(true)} disabled={disabled} className="max-sm:w-full">
            Add credits
          </Button>
        )}
      </div>
      {freeCredits && !enough && (
        <div className="mt-2 text-xs text-grey-600">
          {free ? (
            <FreeCreditsCard
              compact
              onChange={async () => {
                await onRefresh?.();
              }}
            />
          ) : (
            <button type="button" className="font-semibold text-ink underline underline-offset-2" onClick={() => setFree(true)}>
              Or get free credits
            </button>
          )}
        </div>
      )}
      <AddCreditsSheet open={open} onOpenChange={setOpen} suggestedMicro={suggestedMicro} onPaid={onPaid} perBuildMicro={perBuildMicro} />
    </div>
  );
}
