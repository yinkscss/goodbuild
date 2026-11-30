"use client";

import * as React from "react";
import { Plus } from "lucide-react";

import { START_BUILD_MICRO, formatCreditsShort } from "@/lib/credits-math";
import { cn } from "@/lib/utils";
import { AddCreditsSheet } from "./add-credits";

/**
 * D184: the credits a person has, always on screen on a phone, and one tap from adding more. Secondary pill
 * (DESIGN_SYSTEM §3): white, shadow-card. Below about one build's worth it turns warning-tinted.
 */
export function CreditsChip({ balanceMicro, lowMicro = START_BUILD_MICRO, className, onPaid, perBuildMicro }: { balanceMicro: number | null; lowMicro?: number; className?: string; onPaid?: () => void; perBuildMicro?: number }) {
  const [open, setOpen] = React.useState(false);
  const low = balanceMicro !== null && balanceMicro < lowMicro;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={balanceMicro === null ? "Add credits" : `${formatCreditsShort(balanceMicro)} credits. Add credits`}
        className={cn(
          "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full py-1 pr-1 pl-3 text-xs font-semibold max-[379px]:px-0.5 shadow-card outline-none focus-visible:shadow-focus",
          low ? "bg-warning/10 text-warning" : "bg-surface text-ink",
          className,
        )}
      >
        {/* The smallest phones keep just the + so the header still fits; the label says the balance. */}
        {balanceMicro !== null && <span className="max-[379px]:hidden">{formatCreditsShort(Math.max(0, balanceMicro))}</span>}
        <span className={cn("grid size-7 place-items-center rounded-full text-white", low ? "bg-warning" : "bg-violet")} aria-hidden>
          <Plus className="size-3.5" strokeWidth={2.5} />
        </span>
      </button>
      <AddCreditsSheet open={open} onOpenChange={setOpen} onPaid={onPaid} perBuildMicro={perBuildMicro} />
    </>
  );
}
