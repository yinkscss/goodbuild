"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { Check, Gem, Gamepad2, Link2, Megaphone, PartyPopper, Rocket, Sprout, Waves, type LucideIcon } from "lucide-react";

import { LAUNCH_DAY, LEVEL_LABEL, roundEnd, roundOf, QUEST_TYPE_COLOUR, QUEST_TYPE_LABEL, questTypeFor, timeLeft, type QuestLevel, type QuestType } from "@/lib/daily/quest-types";
import { cn } from "@/lib/utils";
import { useNow } from "./reward-window";
import { positionOf, type DailyJson, type DailyProductJson, type DailyStatusJson } from "./use-daily";

/**
 * What makes the 28 days feel like a daily challenge (D265): today's card turns over once a day in its type's colour,
 * a clock counts down to the next one, and 28 squares fill in as the days are built. Every number here is real.
 */

export const QUEST_ICON: Record<QuestType, LucideIcon> = { ship: Rocket, own: Gem, play: Gamepad2, move: Waves, connect: Link2, grow: Sprout, show: Megaphone, launch: PartyPopper };

const isType = (t: string | undefined): t is QuestType => Boolean(t && t in QUEST_TYPE_COLOUR);

/** Today's type: the quest's own, or the one the person's day number gives. */
export const typeOf = (status: DailyStatusJson): QuestType => (isType(status.quest?.type) ? status.quest.type : questTypeFor(positionOf(status) ?? 1));

/** "4h 12m left today", or "Next challenge in 4h 12m" once today is built. Nothing when the time isn't known. */
export function Countdown({ data, className }: { data: DailyJson; className?: string }) {
  const now = useNow();
  if (!data.nextOpensAt) return null;
  const ms = Date.parse(data.nextOpensAt) - now;
  // The page was left open past the change of day: what it shows is yesterday's. It isn't reloaded under someone mid-build.
  if (ms <= 0) return <span className={className}>A new day has started. Refresh to see it</span>;
  const left = timeLeft(ms);
  return <span className={cn("tabular-nums", className)}>{data.status.doneToday ? `Next challenge in ${left}` : `${left} left today`}</span>;
}

/** How many people have built today. A real count from the server; nothing is shown when it wasn't sent. */
export function BuiltToday({ data }: { data: DailyJson }) {
  const n = data.builtToday;
  if (n === undefined) return null;
  const others = data.status.doneToday ? n - 1 : n;
  if (data.status.doneToday) return <>{others > 0 ? `You and ${others.toLocaleString("en-US")} ${others === 1 ? "other" : "others"} built today` : "You’re the first to build today"}</>;
  return <>{n === 0 ? "Nobody has built today yet. Be the first" : `${n.toLocaleString("en-US")} ${n === 1 ? "person has" : "people have"} built today`}</>;
}

function Level({ level }: { level: QuestLevel }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="flex gap-1" aria-hidden>
        {[1, 2, 3].map((n) => (
          <i key={n} className={cn("size-2 rounded-full bg-current", n > level && "opacity-30")} />
        ))}
      </span>
      {LEVEL_LABEL[level]}
    </span>
  );
}

const SEEN = "gb-challenge-seen";
const unseen = (key: string) => {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SEEN) !== key;
  } catch {
    return false;
  }
};
/** True the first time a person sees today's card in this browser: only then does it turn over. */
function useFirstLook(key: string): boolean {
  const [look, setLook] = React.useState(() => ({ key, first: unseen(key) }));
  // The page was open when the day changed: tomorrow's card turns over too. Read here, before the effect stores it.
  if (look.key !== key) setLook({ key, first: unseen(key) });
  React.useEffect(() => {
    try {
      window.localStorage.setItem(SEEN, key);
    } catch {
      // Private browsing: the card just turns over again next time.
    }
  }, [key]);
  // Taken away by the clock as well, so a phone that pauses animations never leaves the card covered.
  React.useEffect(() => {
    const id = window.setTimeout(() => setLook({ key, first: false }), 1_400);
    return () => window.clearTimeout(id);
  }, [key]);
  return look.key === key && look.first;
}

/** Today's challenge: the type, the mission, the app they'll ship, then whatever comes under it (the one button). */
export function ChallengeCard({ data, product, children }: { data: DailyJson; product: DailyProductJson | undefined; children?: React.ReactNode }) {
  const { status } = data;
  const position = positionOf(status);
  const type = typeOf(status);
  const Icon = QUEST_ICON[type];
  const { bg, ink } = QUEST_TYPE_COLOUR[type];
  const first = useFirstLook(`${data.nextOpensAt ?? ""}:${position}`);
  const level = status.quest?.level;
  return (
    <section aria-label="Today's challenge" className="relative min-w-0 overflow-hidden rounded-card bg-surface shadow-card">
      <div className="min-w-0 p-5" style={{ background: bg, color: ink }}>
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[13px] font-semibold">
          <span>Day {position} of {roundEnd(position ?? 1, data.products.length)}</span>
          <Countdown data={data} />
        </div>
        <div className="mt-4 flex min-w-0 items-end justify-between gap-4">
          <div className="min-w-0 pb-1">
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] font-semibold">
              <span className="inline-flex items-center gap-1.5">
                <Icon className="size-4" aria-hidden /> {QUEST_TYPE_LABEL[type]} challenge
              </span>
              {level && <Level level={level} />}
            </p>
            <h2 className={cn("display mt-2 leading-[.95] font-extrabold break-words", /\S{10}/.test(product?.name ?? "") ? "text-[20px]" : "text-[26px]")}>{product ? product.name : "Coming soon"}</h2>
          </div>
          {product?.image && (
            <span className="-mb-5 block h-[132px] w-[92px] shrink-0 overflow-hidden rounded-t-[14px] bg-surface shadow-card">
              <Image src={product.image} alt="" width={184} height={399} className="h-auto w-full" />
            </span>
          )}
        </div>
      </div>
      <div className="min-w-0 p-5">
        <p className="text-[15px] font-semibold">{status.quest ? status.quest.line : (product?.tagline ?? "This day’s app isn’t ready yet.")}</p>
        {status.quest && product && product.tagline !== status.quest.line && <p className="mt-1.5 text-sm text-grey-600">{product.tagline}</p>}
        {children}
        {data.builtToday !== undefined && (
          <p className="mt-3 text-center text-[13px] text-grey-600">
            <BuiltToday data={data} />
          </p>
        )}
      </div>
      {first && (
        // The card's back: decoration only, so it never takes a tap and isn't there at all with reduced motion.
        <div aria-hidden className="gb-cover absolute inset-0 grid place-items-center" style={{ background: bg, color: ink }}>
          <div className="grid justify-items-center gap-3">
            <Icon className="size-14" strokeWidth={1.75} />
            <span className="display text-[34px] leading-none font-extrabold">Day {position}</span>
          </div>
        </div>
      )}
    </section>
  );
}

/** The 28 squares: four weeks of seven, so each column is one type. Built days open the app; the rest wait. After day 28 it shows the next 28 (D267). */
export function DayGrid({ status, apps }: { status: DailyStatusJson; apps: number }) {
  // Today's round, and still the finished one on the day it is finished.
  const round = roundOf(status.doneToday || status.nextDay === null ? status.completed.length : (positionOf(status) ?? 1));
  const first = (round - 1) * LAUNCH_DAY;
  const last = roundEnd(first + 1, apps);
  const built = [...status.completed].sort((a, b) => a.gdDay.localeCompare(b.gdDay)).slice(first, last);
  const today = status.nextDay !== null && !status.doneToday ? positionOf(status) : null;
  const cell = "relative grid aspect-square w-full place-items-center rounded-[12px] font-display text-[13px] outline-none focus-visible:shadow-focus";
  return (
    <div>
      {round > 1 && <p className="px-1 pb-2 text-sm font-semibold">Days {first + 1} to {last}</p>}
      <ul aria-hidden className="grid grid-cols-7 gap-1 pb-1.5 text-center text-[10px] font-semibold tracking-tight text-grey-600">
        {[1, 2, 3, 4, 5, 6, 7].map((n) => (
          <li key={n}>{QUEST_TYPE_LABEL[questTypeFor(n)]}</li>
        ))}
      </ul>
      <ol className="grid grid-cols-7 gap-1">
        {Array.from({ length: last - first }, (_, i) => {
          const day = first + i + 1;
          const type = questTypeFor(day);
          const done = built[i];
          const colour = { background: QUEST_TYPE_COLOUR[type].bg, color: QUEST_TYPE_COLOUR[type].ink };
          if (done)
            return (
              <li key={day}>
                {done.projectId ? (
                  <Link href={`/p/${done.projectId}`} aria-label={`Day ${day}, open your app`} className={cell} style={colour}>
                    {day}
                  </Link>
                ) : (
                  <span role="img" aria-label={`Day ${day} built`} className={cell} style={colour}>
                    <Check className="size-4" aria-hidden />
                  </span>
                )}
              </li>
            );
          return (
            <li key={day}>
              <span
                role="img"
                aria-label={`Day ${day}, ${QUEST_TYPE_LABEL[type]}${day === today ? ", today" : ""}`}
                className={cn(cell, "bg-canvas text-grey-600", day === today && "bg-surface text-violet ring-[3px] ring-violet ring-inset")}
              >
                {type === "launch" ? <Rocket className="size-4" aria-hidden /> : day}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
