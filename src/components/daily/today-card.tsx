"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { CASH_OUT_HREF } from "@/components/home/nav";
import { cn } from "@/lib/utils";
import { CashOutWeekCard } from "./cashout-nudge";
import { Countdown } from "./challenge";
import { RewardBankCard } from "./reward-bank";
import { RewardRulesCard, RewardWindowLine } from "./reward-window";
import { StreakSavedNote } from "./streak-saved";
import { VerifyStep } from "./verify-step";
import { positionOf, timeOf, useDaily, type DailyJson } from "./use-daily";

/**
 * Home's streak card (D197, D205): the first thing on Home. The streak, today's product and one button. Mount it only
 * while the 28-day build is on; it shows a same-height skeleton while it loads so nothing jumps, and nothing if the
 * feature turns out to be off.
 */
export function TodayBuildCard({ initial, className }: { initial?: DailyJson; className?: string } = {}) {
  const { data: live, error, reload } = useDaily(!initial);
  const data = live ?? initial ?? null;
  if (!data) return error ? null : <div className={cn("skeleton h-[176px] rounded-card motion-reduce:animate-none", className)} />;
  if (!data.status.enabled) return null;
  const { status, products } = data;
  const next = status.doneToday ? null : (products.find((p) => p.day === status.nextDay) ?? null);
  const position = positionOf(status);

  return (
    <div className={cn("grid min-w-0 grid-cols-1 gap-3", className)}>
    {status.bank ? <RewardBankCard status={status} onRefresh={() => void reload()} /> : status.verified && <RewardRulesCard status={status} />}
    <section aria-label="Your streak" className="grid min-w-0 gap-4 rounded-card bg-surface p-5 shadow-card">
      {status.streakSaved && !status.doneToday && <StreakSavedNote streak={status.streak} />}
      <div className="flex min-w-0 items-center gap-4">
        <p className="display shrink-0 text-[56px] leading-none text-violet">{status.streak}</p>
        <div className="min-w-0">
          <p className="eyebrow">Day streak</p>
          <p className="mt-1 truncate text-sm font-semibold">
            {!status.verified ? "Verify you're a real person to start" : status.nextDay === null ? "You built every app" : status.doneToday ? `Day ${position} opens at ${timeOf(data.nextOpensAt)}` : next ? `${status.quest ? `${status.quest.label} · ` : `Day ${position} · `}${next.name}` : `Day ${position}`}
          </p>
          {data.nextOpensAt && status.nextDay !== null && status.verified && <p className="mt-0.5 text-[13px] text-grey-600"><Countdown data={data} /></p>}
          {status.verified && status.nextDay !== null && !status.doneToday && <RewardWindowLine status={status} className="mt-0.5" />}
        </div>
      </div>
      {!status.verified ? (
        <VerifyStep compact onVerified={reload} />
      ) : (
      <Link
        href="/home/daily"
        className="inline-flex min-h-12 w-full items-center justify-between rounded-full bg-violet py-1.5 pr-1.5 pl-6 text-[15px] font-semibold text-white outline-none focus-visible:shadow-focus"
      >
        {status.nextDay !== null && !status.doneToday ? `Start day ${position}` : "Open your streak"}
        <span className="grid size-10 place-items-center rounded-full bg-pink text-violet-ink" aria-hidden>
          <ArrowRight className="size-4" />
        </span>
      </Link>
      )}
      {status.verified && (
        <Link href={CASH_OUT_HREF} className="inline-flex min-h-10 w-fit items-center rounded-full text-sm font-semibold text-violet outline-none focus-visible:shadow-focus">
          Cash out or buy airtime
        </Link>
      )}
    </section>
    {status.verified && <CashOutWeekCard verified href={CASH_OUT_HREF} />}
    </div>
  );
}
