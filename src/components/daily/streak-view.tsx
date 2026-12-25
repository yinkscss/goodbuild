"use client";

import { GrowCard } from "@/components/grow/grow-card";
import { LEVEL_WORDS } from "@/lib/streak-levels";
import * as React from "react";
import Link from "next/link";
import { Dialog as D } from "radix-ui";
import { ArrowRight, Check, Lock, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { BonusCards } from "./bonus-card";
import { BuiltToday, ChallengeCard, Countdown, DayGrid } from "./challenge";
import { CashOutWeekCard } from "./cashout-nudge";
import { GithubCard } from "./github-card";
import { useNameGuard } from "./name-gate";
import { LevelLadder, newLevel, RewardBankCard } from "./reward-bank";
import { RewardRulesCard, RewardWindowLine } from "./reward-window";
import { StreakSavedNote } from "./streak-saved";
import { VerifyStep } from "./verify-step";
import { gd, naira, positionOf, timeOf, useWalletGd, type DailyJson, type DailyProductJson } from "./use-daily";

/**
 * The 28-day build's main page (D205): the streak and earnings, one big card for today, and a small strip of days.
 * Everything here is `min-w-0` and wraps instead of scrolling sideways, so it fits a 360 px phone.
 */
export function StreakView({ data, onOpenDay, onCashOut, onReload, onVerified }: { data: DailyJson; onOpenDay: (day: number) => void; onCashOut: () => void; onReload?: () => void; onVerified?: () => unknown }) {
  const { status, products } = data;
  const [all, setAll] = React.useState(false);
  const byDay = (day: number | null) => (day ? products.find((p) => p.day === day) : undefined);
  const lastDone = status.completed.length || null;
  const today = status.doneToday ? null : status.nextDay;

  return (
    <div className="mx-auto grid w-full max-w-[560px] min-w-0 grid-cols-1 gap-3">
      {status.streakSaved && !status.doneToday && <StreakSavedNote streak={status.streak} className="bg-surface shadow-card" />}
      <NewLevelCard status={status} />
      {status.bank ? <RewardBankCard status={status} onRefresh={onReload} /> : status.verified && <RewardRulesCard status={status} />}
      <TodayCard data={data} onVerified={onVerified ?? (() => {})} lastDone={lastDone} next={status.doneToday ? undefined : byDay(status.nextDay)} onStart={() => status.nextDay && onOpenDay(status.nextDay)} />
      {status.verified && status.bank && <LevelLadder bank={status.bank} />}
      <Scoreboard data={data} onCashOut={onCashOut} />
      <CashOutWeekCard verified={status.verified} onCashOut={onCashOut} />

      {/* D259: the Grow quest's share card, once Grow is on. */}
      <GrowCard />

      <BonusCards status={status} onClaimed={onReload} />

      <section aria-label="Your days" className="min-w-0 rounded-card bg-surface p-3 shadow-card">
        <DayGrid status={status} apps={products.length} />
        <button type="button" onClick={() => setAll(true)} className="mt-1 min-h-11 px-1 text-sm font-semibold text-violet outline-none focus-visible:shadow-focus">
          See your days
        </button>
      </section>

      {status.verified && <GithubCard key={status.completed.length} initial={data.github} />}

      <AllDays open={all} onOpenChange={setAll} data={data} today={today} onOpenDay={(d) => (setAll(false), onOpenDay(d))} />
    </div>
  );
}

/** The day someone moves up a level (every 7 days in a row), and the day they finish their first 28 (D267). */
function NewLevelCard({ status }: { status: DailyJson["status"] }) {
  const level = newLevel(status);
  if (!level && !status.reached28Today) return null;
  return (
    <section aria-label="New level" className="min-w-0 rounded-card bg-violet p-5 text-white shadow-card">
      <p className="text-[13px] font-semibold text-pink">{status.streak} days in a row</p>
      <h2 className="display mt-2 text-[30px] leading-[.95] font-extrabold">{level ? `You reached Level ${level}` : "You finished 28 days"}</h2>
      <p className="mt-3 text-sm">
        {status.reached28Today && level ? "You finished your first 28 days. " : ""}
        {level ? `Now you get ${LEVEL_WORDS[level - 1]}. Keep going to earn more.` : ""}
        {status.reached28Today ? `${level ? " " : ""}Your next 28 days start tomorrow, with new apps.` : ""}
      </p>
    </section>
  );
}

function Scoreboard({ data, onCashOut }: { data: DailyJson; onCashOut: () => void }) {
  const { status, earnedNaira } = data;
  const worth = earnedNaira ?? null;
  // What the wallet holds now. "Earned so far" is what the streak has paid in total; people spend from the wallet, so
  // they see both (D211). Null while it loads or when it can't be read.
  const wallet = useWalletGd();
  // Always offered, on every screen width, and not gated on what the streak earned: the wallet may hold G$ from UBI, and
  // the sheet says what is possible ("Cash out opens at ₦…", airtime from ₦100, D203) with the real balance.
  return (
    <section aria-label="Streak and earnings" className="min-w-0 rounded-card bg-surface p-5 shadow-card">
      <div className="grid grid-cols-2 gap-4">
        <div className="min-w-0">
          <p className="eyebrow">Day streak</p>
          <p className="display mt-1 text-[44px] leading-none text-violet">{status.streak}</p>
        </div>
        <div className="min-w-0">
          <p className="eyebrow">Earned so far</p>
          <p className="display mt-1 truncate text-[28px] leading-none text-violet">{gd(status.earnedGd)}</p>
          {worth !== null && status.earnedGd > 0 && <p className="mt-1 text-xs text-grey-600">about {naira(worth)}</p>}
        </div>
      </div>
      {wallet !== null && (
        <p className="mt-4 min-w-0 rounded-[14px] bg-canvas px-3.5 py-2.5 text-sm" aria-live="polite">
          <span className="text-grey-600">In your wallet now </span>
          <b className="font-semibold">{wallet === undefined ? "…" : gd(wallet)}</b>
          <span className="block text-xs text-grey-600">Cash out and airtime use this, not the total above.</span>
        </p>
      )}
      <div className="mt-4 flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="min-w-0">
          <p className="min-w-0 text-sm text-grey-600">{status.nextDay !== null && (status.bankToday || (status.doneToday && status.bank)) ? `${status.doneToday ? "Next reward" : "Today's reward"}: ${status.bank?.level?.aimNaira ? `up to ${naira(status.bank.level.aimNaira)}` : status.doneToday ? "a share of the next bank" : "a share of the bank"}` : status.nextDay !== null ? `${status.doneToday ? "Next reward" : "Today's reward"} ${naira(status.todayNaira)}${status.owedNaira ? ` + ${naira(status.owedNaira)} owed` : ""}` : "You built every app"}</p>
          {status.nextDay !== null && <RewardWindowLine status={status} className="mt-0.5" />}
        </div>
        <button type="button" onClick={onCashOut} className="min-h-11 rounded-full bg-violet px-5 text-sm font-semibold text-white outline-none focus-visible:shadow-focus">
          Cash out
        </button>
      </div>
    </section>
  );
}

/**
 * The one big button: it opens today's day page. The run itself starts from that page's "Build today", and "See all
 * 28" can also open today's page, so a gate before a run (the name gate, #226) belongs on Build today, and can also
 * wrap this button so it asks before the day page opens.
 */
export function StartDayButton({ day, onStart, disabled }: { day: number; onStart: () => void; disabled?: boolean }) {
  const guard = useNameGuard();
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => guard(onStart)}
      className="inline-flex min-h-14 w-full items-center justify-between rounded-full bg-violet py-1.5 pr-1.5 pl-6 text-base font-semibold text-white outline-none focus-visible:shadow-focus disabled:opacity-45"
    >
      Start day {day}
      <span className="grid size-11 place-items-center rounded-full bg-pink text-violet-ink" aria-hidden>
        <ArrowRight className="size-5" />
      </span>
    </button>
  );
}

function TodayCard({ data, lastDone, next, onStart, onVerified }: { data: DailyJson; onVerified: () => unknown; lastDone: number | null; next: DailyProductJson | undefined; onStart: () => void }) {
  const { status } = data;
  const position = positionOf(status);
  if (status.nextDay === null)
    return (
      <section className="min-w-0 rounded-card bg-surface p-5 shadow-card">
        <h2 className="display text-[26px] leading-[.95] font-extrabold text-violet-ink">You built every app</h2>
        <p className="mt-2 text-sm text-grey-600">They are all live on Celo. Tap a day below to open one. More apps are coming.</p>
      </section>
    );
  if (status.doneToday)
    return (
      <section className="min-w-0 rounded-card bg-surface p-5 shadow-card">
        <h2 className="display flex items-center gap-2 text-[26px] leading-[.95] font-extrabold text-violet-ink">
          Day {lastDone ?? (position ?? 1) - 1} done <Check className="size-6 shrink-0 text-success" aria-hidden />
        </h2>
        <p className="mt-2 text-sm text-grey-600">
          Day {position} opens at {timeOf(data.nextOpensAt)}. Your next challenge is picked then.
        </p>
        {data.nextOpensAt && (
          <p className="mt-4 rounded-[16px] bg-canvas px-4 py-3 text-[15px] font-semibold text-violet">
            <Countdown data={data} />
          </p>
        )}
        {data.builtToday !== undefined && (
          <p className="mt-3 text-[13px] text-grey-600">
            <BuiltToday data={data} />
          </p>
        )}
        {next && (
          <p className="mt-4 min-w-0 rounded-[16px] bg-canvas p-3 text-sm">
            <span className="block truncate font-semibold">Next: {next.name}</span>
            <span className="block truncate text-xs text-grey-600">{next.tagline}</span>
          </p>
        )}
      </section>
    );
  return (
    <ChallengeCard data={data} product={next}>
      {!status.verified && <VerifyStep onVerified={onVerified} className="mt-4" />}
      <div className={status.verified ? "mt-5" : "mt-3"}>
        <StartDayButton day={position ?? status.nextDay} onStart={onStart} disabled={!next || !status.verified} />
      </div>
    </ChallengeCard>
  );
}

function AllDays({ open, onOpenChange, data, today, onOpenDay }: { open: boolean; onOpenChange: (v: boolean) => void; data: DailyJson; today: number | null; onOpenDay: (day: number) => void }) {
  const done = new Set(data.status.completed.map((c) => c.day));
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-violet-ink/30 data-[state=open]:animate-[gb-fade_.2s_ease-out]" />
        <D.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[85dvh] max-w-[480px] overflow-x-hidden overflow-y-auto rounded-t-[28px] bg-canvas px-4 pt-3 pb-[max(1.75rem,env(safe-area-inset-bottom))] shadow-pop outline-none data-[state=open]:animate-[gb-slide-up_.26s_cubic-bezier(.2,.8,.2,1)] sm:bottom-6 sm:rounded-[28px]"
        >
          <div className="flex items-center justify-between">
            <D.Title className="eyebrow px-1">Your days</D.Title>
            <D.Close aria-label="Close" className="grid size-11 place-items-center rounded-full outline-none focus-visible:shadow-focus">
              <X className="size-5" />
            </D.Close>
          </div>
          <ol className="mt-1 grid grid-cols-1 gap-1">
            {[...[...data.status.completed].sort((a, b) => a.gdDay.localeCompare(b.gdDay)).map((c) => c.day), ...(today ? [today] : [])].map((day, i) => {
              const p = data.products.find((x) => x.day === day);
              const isDone = done.has(day);
              const open = isDone || day === today;
              const n = i + 1;
              return (
                <li key={day} className="min-w-0">
                  <button
                    type="button"
                    disabled={!open || !p}
                    onClick={() => onOpenDay(day)}
                    className={cn("flex min-h-12 w-full min-w-0 items-center gap-3 rounded-[14px] px-2 text-left outline-none focus-visible:shadow-focus", day === today && "bg-surface shadow-card")}
                  >
                    <span className={cn("grid size-9 shrink-0 place-items-center rounded-full font-display text-xs", isDone ? "bg-violet text-white" : "bg-tint text-violet")}>{isDone ? <Check className="size-4" /> : n}</span>
                    <span className={cn("min-w-0 flex-1 truncate text-sm", open ? "font-semibold" : "text-grey-600")}>{p?.name ?? "Coming soon"}</span>
                    {!open && <Lock className="size-4 shrink-0 text-grey-400" aria-hidden />}
                  </button>
                </li>
              );
            })}
          </ol>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
