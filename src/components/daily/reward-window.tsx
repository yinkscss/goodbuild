"use client";

import * as React from "react";
import Image from "next/image";

import { cn } from "@/lib/utils";
import { naira, type DailyStatusJson } from "./use-daily";

/**
 * The reward window (D258): a day pays its full reward only if the build finishes between 1:00 and 2:30 p.m. Lagos
 * time (the first 90 minutes of the GoodDollar day). Any other time the streak still counts and ₦100 is added to the
 * person's next in-window reward. These are the words and the live line every screen uses for it.
 */

type WindowStatus = Pick<DailyStatusJson, "window" | "stipendNaira" | "owedNaira" | "todayNaira" | "doneToday"> & Partial<Pick<DailyStatusJson, "quest" | "bankToday" | "bank">>;
export type WindowPhase = "off" | "before" | "open" | "closed";

const lagos = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" }).replace(" AM", " a.m.").replace(" PM", " p.m.");

/** "1:00 to 2:30 p.m." from the window's own times, in Lagos time. */
export function windowWords(w: NonNullable<DailyStatusJson["window"]>): string {
  const open = lagos(w.opensAt);
  const close = lagos(w.closesAt);
  return `${open.replace(/ [ap]\.m\.$/, "")} to ${close}`;
}

export function windowPhase(status: WindowStatus, now: number): WindowPhase {
  const w = status.window;
  if (!w) return "off";
  if (now < Date.parse(w.opensAt)) return "before";
  return now < Date.parse(w.closesAt) ? "open" : "closed";
}

const minutesLeft = (iso: string, now: number) => Math.max(1, Math.ceil((Date.parse(iso) - now) / 60_000));

/** One line on today's reward: the full amount and the window, or what a build now earns. */
export function rewardLine(status: WindowStatus, now: number): string {
  const owed = status.owedNaira ? ` + ${naira(status.owedNaira)} owed` : "";
  const phase = windowPhase(status, now);
  // D259: once Grow is on, a Grow day's reward also waits for the builder's verified friends (the quest then has a target).
  const grow = status.quest?.type === "grow" && status.quest.target !== null ? ", paid once your friends join" : "";
  // D261: on a bank day there is no fixed amount and no ₦100 later: an equal share, or the streak alone.
  if (status.bankToday && phase !== "off") {
    if (status.bank?.phase === "none") return "Builds your streak. No reward bank today";
    if (status.bank?.phase === "shared") return "Builds your streak. Today's reward bank is already shared";
    if (phase === "open") return `Reward bank open, ${minutesLeft(status.window!.closesAt, now)}m left: finish now for an equal share${grow}`;
    if (phase === "before") return `Finish between ${windowWords(status.window!).replace(" to ", " and ")} for an equal share of the reward bank${grow}`;
    return "Builds your streak. Today's reward bank has closed";
  }
  if (phase === "off") return `Worth about ${naira(status.todayNaira)} in G$${grow}`;
  const w = status.window!;
  if (phase === "open") return `Reward window open, ${minutesLeft(w.closesAt, now)}m left: ${naira(status.todayNaira)}${owed}${grow}`;
  if (phase === "before") return `Full reward ${naira(status.todayNaira)}${owed} if you finish ${windowWords(w)}${grow}`;
  return `Window closed. Today adds ${naira(status.stipendNaira ?? 100)} to your next full reward`;
}

/** The time now, ticking every 30 seconds so the window line stays true. */
export function useNow(every = 30_000): number {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), every);
    return () => window.clearInterval(id);
  }, [every]);
  return now;
}

/** The small line under today's build. Says nothing extra once today is done. */
export function RewardWindowLine({ status, className }: { status: WindowStatus; className?: string }) {
  const now = useNow();
  if (status.doneToday) return null;
  // Green only while a build now really earns: a day with no bank (D261) doesn't.
  const phase = status.bankToday && status.bank && status.bank.phase !== "open" ? "closed" : windowPhase(status, now);
  return (
    <p className={cn("min-w-0 text-xs", phase === "open" ? "font-semibold text-success" : "text-grey-600", className)} aria-live="polite">
      {rewardLine(status, now)}
    </p>
  );
}

/** Just the words of `rewardLine`, kept live. */
export function RewardWindowText({ status }: { status: WindowStatus }) {
  return <>{rewardLine(status, useNow())}</>;
}

const SEEN_KEY = "gb-reward-window-card-v1";
const seenOnDevice = () => {
  try {
    return window.localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
};
const noSubscribe = () => () => {};

function Icon({ name, size = 40 }: { name: "sorry" | "stipend" | "window" | "streak"; size?: number }) {
  return (
    <span className="grid shrink-0 place-items-center rounded-[14px] bg-tint" style={{ width: size, height: size }} aria-hidden>
      <Image src={`/daily/reward-icons/${name}.png`} alt="" width={Math.round(size * 0.8)} height={Math.round(size * 0.8)} unoptimized />
    </span>
  );
}

/**
 * The apology and the new rules (D258), once per person until they tap "Got it". People who had rewards held when the
 * wallet ran low see their own ₦100s; everyone else sees the new times.
 */
export function RewardRulesCard({ status, className, force }: { status: Pick<DailyStatusJson, "window" | "stipendNaira" | "owedNaira" | "heldBefore">; className?: string; force?: boolean }) {
  // Hidden on the server render, then read from this device: no flash of the card for people who closed it.
  const seen = React.useSyncExternalStore(noSubscribe, seenOnDevice, () => true);
  const [closed, setClosed] = React.useState(false);
  if (!status.window || closed || (seen && !force)) return null;
  const held = status.heldBefore ?? 0;
  const stipend = naira(status.stipendNaira ?? 100);
  const close = () => {
    try {
      window.localStorage.setItem(SEEN_KEY, "1");
    } catch {}
    setClosed(true);
  };
  return (
    <section aria-label="New reward times" className={cn("grid min-w-0 gap-4 rounded-card bg-surface p-5 shadow-card", className)}>
      <div className="flex min-w-0 items-start gap-3">
        <Icon name={held ? "sorry" : "window"} size={48} />
        <div className="min-w-0">
          <p className="eyebrow">{held ? "Sorry about your rewards" : "New reward times"}</p>
          <h2 className="display mt-1 text-[20px] leading-tight text-violet-ink">{held ? "The reward jar ran low" : `Full reward: ${windowWords(status.window)}`}</h2>
          <p className="mt-1.5 text-sm text-grey-600">
            {held
              ? `So many of you built that the rewards wallet ran out. Your held ${held === 1 ? "reward becomes" : `rewards become`} ${stipend} each, added to your next full reward.`
              : "So many of you are building that we need a set time to keep rewards going for everyone."}
          </p>
        </div>
      </div>
      {held > 0 && (
        <div className="flex min-w-0 items-center gap-3 rounded-[16px] bg-tint p-3.5">
          <Icon name="stipend" />
          <p className="min-w-0 text-sm">
            <b className="display text-[18px] text-violet">+{naira(held * (status.stipendNaira ?? 100))}</b>
            <span className="block text-xs text-grey-600">
              {stipend} for each of your {held} held {held === 1 ? "day" : "days"}
            </span>
          </p>
        </div>
      )}
      <ul className="grid gap-3">
        <li className="flex min-w-0 items-center gap-3">
          <Icon name="window" />
          <p className="min-w-0 text-sm">
            <b className="font-semibold">Finish your build {windowWords(status.window)}</b>
            <span className="block text-xs text-grey-600">Nigeria time, every day. That day pays its full reward.</span>
          </p>
        </li>
        <li className="flex min-w-0 items-center gap-3">
          <Icon name="streak" />
          <p className="min-w-0 text-sm">
            <b className="font-semibold">Any other time, your streak still counts</b>
            <span className="block text-xs text-grey-600">{stipend} is added to your next full reward instead.</span>
          </p>
        </li>
      </ul>
      <button type="button" onClick={close} className="min-h-11 rounded-full bg-violet px-5 text-sm font-semibold text-white outline-none focus-visible:shadow-focus">
        Got it
      </button>
    </section>
  );
}
