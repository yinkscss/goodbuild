"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { StreakDots } from "./streak-dots";
import { naira, useDaily, type DailyJson } from "./use-daily";

/**
 * Home's "Today's build" card (D197): the next product, the streak and one button. Shows nothing until the feature is
 * on, so it is safe on every Home.
 */
export function TodayBuildCard({ initial }: { initial?: DailyJson } = {}) {
  const { data: live } = useDaily(!initial);
  const data = live ?? initial ?? null;
  if (!data?.status.enabled) return null;
  const { status, products } = data;
  const next = products.find((p) => p.day === status.nextDay) ?? null;
  const done = status.completed.map((c) => c.day);

  return (
    <section aria-label="Today's build" className="mt-8 grid gap-3.5 rounded-card bg-surface p-5 shadow-card sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <p className="eyebrow">28-day build{status.nextDay ? ` · Day ${status.nextDay}` : ""}</p>
        {status.streak > 0 && <span className="rounded-full bg-ink px-2.5 py-0.5 text-[11px] font-bold text-canvas">{status.streak}-day streak</span>}
      </div>
      <StreakDots done={done} today={status.doneToday ? null : status.nextDay} />
      {!status.verified ? (
        <p className="text-sm text-grey-600">The 28-day build is for GoodDollar-verified people. Do your face check, then come back to build a finished app or game every day and earn G$.</p>
      ) : status.doneToday ? (
        <p className="text-sm text-grey-600">Today&apos;s build is live. Day {status.nextDay ?? 28} opens tomorrow.</p>
      ) : status.nextDay === null ? (
        <p className="text-sm text-grey-600">You finished all 28 days.</p>
      ) : (
        <div>
          <h3 className="text-base font-semibold">{next ? next.name : "Coming soon"}</h3>
          <p className="mt-0.5 text-[13px] text-grey-600">
            {next ? `A ${next.kind}, already built. Change the highlighted parts, then build it.` : "This day's product isn't ready yet."} Worth about {naira(status.todayNaira)} in G$.
          </p>
        </div>
      )}
      <Link
        href="/home/daily"
        className="inline-flex w-full items-center justify-between rounded-full bg-violet py-1.5 pr-1.5 pl-5 text-sm font-semibold text-white outline-none focus-visible:shadow-focus"
      >
        {status.doneToday || !status.verified ? "Open the 28 days" : "Build today"}
        <span className="grid size-8 place-items-center rounded-full bg-pink text-violet-ink" aria-hidden>
          <ArrowRight className="size-4" />
        </span>
      </Link>
    </section>
  );
}
