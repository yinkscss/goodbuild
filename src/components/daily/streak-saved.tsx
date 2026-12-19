import { HeartHandshake } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * The apology for a day GoodBuild failed (D245): shown only while a person's streak is alive because that day was
 * skipped, and gone once they build today. The card's own "Start day" button is the one action.
 */
export function StreakSavedNote({ streak, className }: { streak: number; className?: string }) {
  return (
    <div role="status" className={cn("flex min-w-0 items-start gap-3 rounded-[16px] bg-canvas p-3.5 text-sm", className)}>
      <HeartHandshake className="mt-0.5 size-5 shrink-0 text-violet" aria-hidden />
      <div className="min-w-0">
        <p className="font-semibold">Sorry, that was our fault</p>
        <p className="mt-0.5 text-grey-600">
          Our free fee fund ran out on 18 Dec, so you couldn&apos;t build. Your {streak}-day streak is safe. Build today to keep it going.
        </p>
      </div>
    </div>
  );
}
