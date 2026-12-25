"use client";

import * as React from "react";
import Image from "next/image";

import { LEVEL_DAYS, LEVEL_WORDS, POT_DAYS, POT_NAIRA, TOP_LEVEL } from "@/lib/streak-levels";
import { cn } from "@/lib/utils";
import { useNow, windowWords } from "./reward-window";
import { gd, naira, type DailyStatusJson } from "./use-daily";

/**
 * The daily reward bank (D261): what is in it, who is sharing it and what this person gets. Shown on Home and on the
 * 28-day page. It only ever shows money that is really in the wallet, and says so plainly on a day without any.
 */
export type BankJson = NonNullable<DailyStatusJson["bank"]>;

export interface BankWords {
  icon: "window" | "streak" | "stipend" | "sorry";
  title: string;
  big: string;
  small: string;
  note: string;
}

const people = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "builder" : "builders"}`;
const minutes = (ms: number) => Math.max(1, Math.ceil(ms / 60_000));

/** Every state's words, in one place. */
export function bankWords(b: BankJson, now: number): BankWords {
  const range = windowWords(b);
  const when = `between ${range.replace(" to ", " and ")}`;
  // The page can outlive a phase by a minute or two: go by the clock where the clock decides.
  const phase = b.phase === "open" && now >= Date.parse(b.closesAt) ? "sharing" : b.phase;
  const aim = b.level?.aimNaira;
  if (aim && phase !== "none") return potWords(b, phase, range, now, aim);
  if (phase === "none")
    return { icon: "sorry", title: "No reward bank today", big: "0 G$", small: "We're refilling it", note: "You can still build, and your streak still counts. We'll show the next bank here as soon as it's filled." };
  if (phase === "before") {
    const last = b.lastShareNaira ? ` ${b.lastByLevel ? `At your level, the last share was ${naira(b.lastShareNaira)}` : `Last time each person got ${naira(b.lastShareNaira)}`}.` : "";
    return b.amountGd > 0
      ? { icon: "window", title: "Next reward bank", big: gd(b.amountGd), small: `Opens at ${range.split(" to ")[0]} p.m. Nigeria time`, note: `Finish your build ${when} to get your share.${last}` }
      : { icon: "window", title: "Next reward bank", big: "Filling up", small: `Opens at ${range.split(" to ")[0]} p.m. Nigeria time`, note: `Finish your build ${when} to get your share. The amount shows here before you start.${last}` };
  }
  if (phase === "shared") {
    const all = `${people(b.builders)} shared ${gd(b.amountGd)} today.`;
    if (b.mine === "paid") return { icon: "stipend", title: "Your share is in", big: naira(b.shareNaira), small: `${gd(b.shareGd)} sent to your wallet`, note: `${all} Come back tomorrow at 1:00 p.m.` };
    if (b.mine === "sending") return { icon: "stipend", title: "Your share is on its way", big: naira(b.shareNaira), small: `${gd(b.shareGd)} to your wallet`, note: `${all} It can take a little while to reach everyone.` };
    if (b.mine === "friends") return { icon: "stipend", title: "Your share is saved", big: naira(b.shareNaira), small: `${gd(b.shareGd)} set aside for you`, note: "It's sent once enough verified friends join your apps." };
    if (b.mine === "outside") return { icon: "streak", title: "Your streak counts", big: "Built today", small: "Today's bank was already shared", note: `Finish your next build ${when} to get a share.` };
    return { icon: "window", title: "Today's bank is shared", big: b.levelNaira ? gd(b.amountGd) : `${naira(b.shareNaira)} each`, small: `${people(b.builders)} got a share`, note: `You can still build to keep your streak. For a share, finish ${when} tomorrow.` };
  }
  const waiting = b.mine === "friends" ? "Your share is set aside at 2:30 p.m. and sent once enough verified friends join your apps." : "Your final share is set at 2:30 p.m. and sent to your wallet.";
  if (phase === "sharing")
    return b.mine === "in" || b.mine === "friends"
      ? { icon: "streak", title: "Sharing today's bank", big: `About ${naira(b.shareNaira)}`, small: people(b.builders), note: b.mine === "friends" ? waiting : "We're working out the shares now. Yours is sent to your wallet in a few minutes." }
      : { icon: "window", title: "Today's bank has closed", big: gd(b.amountGd), small: `${people(b.builders)} sharing it`, note: `You can still build to keep your streak. For a share, finish ${when} tomorrow.` };
  if (b.mine === "in" || b.mine === "friends") return { icon: "streak", title: "You're in today's bank", big: `About ${naira(b.shareNaira)}`, small: `${people(b.builders)} so far`, note: waiting };
  return {
    icon: "stipend",
    title: "Today's reward bank",
    big: gd(b.amountGd),
    small: `Open now, ${minutes(Date.parse(b.closesAt) - now)} minutes left`,
    note: b.builders > 0 ? `${people(b.builders)} sharing it so far. About ${naira(b.shareNaira)} ${b.levelNaira ? "for you" : "each"} if you join now. This goes down as more people build.` : `Be the first in. It's shared by everyone who finishes by 2:30 p.m.`,
  };
}

/**
 * Level 5 and up (D267): an aim for each person, from a pot of its own. "Up to", because everyone's gets smaller by the
 * same part on a day the pot can't cover all of it.
 */
function potWords(b: BankJson, phase: Exclude<BankJson["phase"], "none">, range: string, now: number, aim: number): BankWords {
  const when = `between ${range.replace(" to ", " and ")}`;
  const name = `Level ${b.level!.level} reward`;
  const got = naira(b.shareNaira);
  const saved = "Your reward is set aside at 2:30 p.m. and sent once enough verified friends join your apps.";
  if (phase === "before") {
    const last = b.lastShareNaira ? ` Last time it was ${naira(b.lastShareNaira)}.` : "";
    return { icon: "window", title: `Next ${name}`, big: b.amountGd > 0 ? `Up to ${naira(aim)}` : "Filling up", small: `Opens at ${range.split(" to ")[0]} p.m. Nigeria time`, note: `Finish your build ${when} to get it.${last}` };
  }
  if (phase === "shared") {
    if (b.mine === "paid") return { icon: "stipend", title: "Your reward is in", big: got, small: `${gd(b.shareGd)} sent to your wallet`, note: "Come back tomorrow at 1:00 p.m." };
    if (b.mine === "sending") return { icon: "stipend", title: "Your reward is on its way", big: got, small: `${gd(b.shareGd)} to your wallet`, note: "It can take a little while to reach everyone." };
    if (b.mine === "friends") return { icon: "stipend", title: "Your reward is saved", big: got, small: `${gd(b.shareGd)} set aside for you`, note: "It's sent once enough verified friends join your apps." };
    if (b.mine === "outside") return { icon: "streak", title: "Your streak counts", big: "Built today", small: "Today's rewards were already shared", note: `Finish your next build ${when} to get your reward.` };
    return { icon: "window", title: "Today's rewards are shared", big: "Closed", small: `Your next one is up to ${naira(aim)}`, note: `You can still build to keep your streak. For a reward, finish ${when} tomorrow.` };
  }
  const inTime = b.mine === "in" || b.mine === "friends";
  if (phase === "sharing")
    return inTime
      ? { icon: "streak", title: "Sending today's rewards", big: `About ${got}`, small: name, note: b.mine === "friends" ? saved : "Yours is sent to your wallet in a few minutes." }
      : { icon: "window", title: "Today's rewards have closed", big: "Closed", small: `Your next one is up to ${naira(aim)}`, note: `You can still build to keep your streak. For a reward, finish ${when} tomorrow.` };
  if (inTime) return { icon: "streak", title: "You're in for today", big: `About ${got}`, small: name, note: b.mine === "friends" ? saved : "Your final reward is set at 2:30 p.m. and sent to your wallet." };
  return { icon: "stipend", title: `Today's ${name}`, big: `About ${got}`, small: `Open now, ${minutes(Date.parse(b.closesAt) - now)} minutes left`, note: "Finish by 2:30 p.m. to get it. It can go down if many people at Level 5 and up build today." };
}

/** The streak level strip (D264): where this person is, and what the next level brings. */
export function levelWords(b: BankJson): { title: string; filled: number; note: string } | null {
  if (!b.level || b.phase === "none") return null;
  const { level, streak, daysToNext, keep, days = streak, back = 1 } = b.level;
  // Back after a missed day, past day 28 (D267): the streak is new but the level starts at 5, not 1.
  const cameBack = days > streak;
  const inLevel = (days: number) => days % LEVEL_DAYS || (days > 0 ? LEVEL_DAYS : 0);
  // After midnight, before that day's build: waiting for 1:00 p.m. would end the streak, so say only that.
  if (keep) return { title: `Build before 1:00 p.m. today to keep your ${keep}-day streak`, filled: inLevel(days - 2), note: `If you miss it, you start again at Level ${back}. Then build again between ${windowWords(b).replace(" to ", " and ")} for your share.` };
  const built = b.mine !== "none";
  const reached = days > 0 && days / LEVEL_DAYS + 1 === level && !(cameBack && days === POT_DAYS);
  const fresh = cameBack && days === POT_DAYS;
  const gets = level > 1 && b.mine !== "outside" ? `You get ${LEVEL_WORDS[level - 1]}.` : "";
  const after = built ? "" : "After that build, ";
  const next = daysToNext === null ? "That's the top level." : `${after}${daysToNext} more ${daysToNext === 1 ? "day" : "days"} in a row to Level ${level + 1}, which gets ${LEVEL_WORDS[level]}.`;
  return {
    title: reached ? (built ? `You reached Level ${level}` : `Your next build takes you to Level ${level}`) : `Level ${level}, day ${streak} of your streak${built ? "" : " with your next build"}`,
    // Only days really built are filled in.
    filled: fresh ? 0 : built ? inLevel(days) : days % LEVEL_DAYS === 1 ? 0 : inLevel(days) - 1,
    note: [gets, next, level > 1 ? `Miss a day and you start again at Level ${back}.` : ""].filter(Boolean).join(" "),
  };
}

/** The new level someone reached with today's build, or null: every 7 days in a row is one (D264, D267). */
export function newLevel(status: Pick<DailyStatusJson, "bank" | "doneToday">): number | null {
  const l = status.bank?.level;
  if (!l || !status.doneToday || status.bank!.mine === "none" || status.bank!.phase === "none") return null;
  const days = l.days ?? l.streak;
  return days > 0 && days / LEVEL_DAYS + 1 === l.level && days === l.streak ? l.level : null;
}

/** Every level side by side, so people see that staying longer pays more. Amounts are today's when they are known. */
export function LevelLadder({ bank, className }: { bank: BankJson; className?: string }) {
  if (!bank.level || bank.phase === "none") return null;
  const shares = ["1 share", "1.5 shares", "2 shares", "2.5 shares"];
  const rows = [...shares, ...(bank.pot ? POT_NAIRA.map((n) => `Up to ${naira(n)}`) : [])];
  return (
    <section aria-label="Levels" className={cn("min-w-0 rounded-card bg-surface p-5 shadow-card", className)}>
      <h2 className="text-sm font-semibold">Every 7 days in a row, you earn more</h2>
      <ol className="mt-3 grid grid-cols-4 gap-1.5">
        {rows.map((what, i) => {
          const mine = bank.level!.level === i + 1;
          const now = i < TOP_LEVEL && bank.levelNaira?.[i];
          return (
            <li key={i} aria-current={mine ? "true" : undefined} className={cn("min-w-0 rounded-[14px] px-2 py-2.5 text-center", mine ? "bg-violet text-white" : "bg-canvas")}>
              <span className="block text-[11px] font-semibold">Level {i + 1}</span>
              <span className={cn("mt-1 block text-xs leading-tight", mine ? "text-white" : "text-grey-600")}>{now ? `About ${naira(now)}` : what}</span>
            </li>
          );
        })}
      </ol>
      <p className="mt-3 text-xs text-grey-600">Amounts change with how many people build and how much is in the wallet that day.</p>
    </section>
  );
}

/** How often the card asks again: often while people are joining, never while nothing changes. */
const REFRESH_MS = 60_000;

export function RewardBankCard({ status, className, onRefresh }: { status: Pick<DailyStatusJson, "bank" | "owedNaira">; className?: string; onRefresh?: () => void }) {
  const now = useNow();
  const b = status.bank;
  const live = !!b && (b.phase === "open" || b.phase === "sharing" || (b.phase === "before" && Math.abs(Date.parse(b.opensAt) - now) < 5 * 60_000) || b.mine === "sending");
  const refresh = React.useRef(onRefresh);
  React.useEffect(() => {
    refresh.current = onRefresh;
  }, [onRefresh]);
  React.useEffect(() => {
    if (!live) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh.current?.();
    }, REFRESH_MS);
    return () => window.clearInterval(id);
  }, [live]);
  if (!b) return null;
  const w = bankWords(b, now);
  const level = levelWords(b);
  const span = Date.parse(b.closesAt) - Date.parse(b.opensAt);
  const left = Math.min(100, Math.max(0, ((Date.parse(b.closesAt) - now) / span) * 100));
  return (
    <section aria-label="Reward bank" className={cn("grid min-w-0 gap-3 rounded-card bg-surface p-5 shadow-card", className)}>
      <div className="flex min-w-0 items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-tint" aria-hidden>
          <Image src={`/daily/reward-icons/${w.icon}.png`} alt="" width={36} height={36} unoptimized />
        </span>
        <h2 className="min-w-0 text-sm font-semibold">{w.title}</h2>
      </div>
      <div className="min-w-0">
        <p className="display text-[32px] leading-none break-words text-violet">{w.big}</p>
        {b.phase === "open" && left > 0 && (
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-tint" aria-hidden>
            <div className="h-full rounded-full bg-pink" style={{ width: `${left}%` }} />
          </div>
        )}
        <p className="mt-2 text-sm text-grey-600">{w.small}</p>
      </div>
      <p className="rounded-[14px] bg-tint px-3.5 py-3 text-sm" aria-live="polite">
        {w.note}
      </p>
      {level && (
        <div className="grid min-w-0 gap-2">
          <p className="text-sm font-semibold">{level.title}</p>
          <div className="grid grid-cols-7 gap-1" aria-hidden>
            {Array.from({ length: LEVEL_DAYS }, (_, i) => (
              <span key={i} className={cn("h-2 rounded-full", i < level.filled ? "bg-pink" : "bg-tint")} />
            ))}
          </div>
          <p className="text-xs text-grey-600">{level.note}</p>
        </div>
      )}
      {Boolean(status.owedNaira) && <p className="text-xs text-grey-600">{naira(status.owedNaira!)} from earlier days is saved for you. It&apos;s sent separately, a few people each day.</p>}
    </section>
  );
}
