import { cn } from "@/lib/utils";

/** 28 bars: done in violet, today in pink (the one pink moment), the rest tinted. */
export function StreakDots({ done, today, className }: { done: number[]; today: number | null; className?: string }) {
  const set = new Set(done);
  return (
    <div className={cn("grid grid-cols-[repeat(28,minmax(0,1fr))] gap-[3px]", className)} aria-label={`${set.size} of 28 days built`} role="img">
      {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
        <span key={d} className={cn("h-1.5 rounded-full", set.has(d) ? "bg-violet" : d === today ? "bg-pink" : "bg-tint")} />
      ))}
    </div>
  );
}
