"use client";

import * as React from "react";

import type { GithubChallengeJson } from "./github-card";

export interface DailyStatusJson {
  enabled: boolean;
  verified: boolean;
  rewardsOn: boolean;
  streak: number;
  /** The streak is alive only because of a day GoodBuild failed (D245). */
  streakSaved?: boolean;
  /** The catalog product today's quest builds (D253), 0 while today is done, null when every app is built (D267). */
  nextDay: number | null;
  /** The person's own day number (29 and up in the second 28 days) for the build shown now. Older servers don't send it. */
  position?: number | null;
  daysDone?: number;
  /** Today's build was the 28th day in a row, for the first time (D267). */
  reached28Today?: boolean;
  /** The level today's build brought them up to (D267), or null. */
  newLevel?: number | null;
  /** Today's quest (D253). */
  quest?: { type: string; label: string; line: string; target: number | null; productId: string; level?: 1 | 2 | 3 | null } | null;
  doneToday: boolean;
  todayNaira: number;
  earnedGd: number;
  /** One-off bonuses already claimed (D209): "vote", "follow_x". */
  bonusesClaimed?: string[];
  /** Today's hackathon bonus (D209) has been paid. */
  hackathonPaidToday?: boolean;
  /** A follow screenshot is waiting for a manual check. */
  followPending?: boolean;
  sharePaidToday?: boolean;
  sharePending?: boolean;
  /** Those bonuses are being paid (D260). Older servers don't send these. */
  shareBonusOn?: boolean;
  hackathonBonusOn?: boolean;
  shareApp?: { name: string; url: string } | null;
  cashOutMinNaira: number;
  /** The reward window (D258): today's, ISO, or null when the rule is off. Older servers don't send these. */
  window?: { opensAt: string; closesAt: string } | null;
  stipendNaira?: number;
  owedNaira?: number;
  heldBefore?: number;
  /** The daily reward bank (D261), or null while days are paid the older way. Older servers don't send these. */
  bank?: {
    gdDay: string;
    phase: "before" | "open" | "sharing" | "shared" | "none";
    opensAt: string;
    closesAt: string;
    amountGd: number;
    builders: number;
    shareGd: number;
    shareNaira: number;
    lastShareNaira: number | null;
    /** Streak level (D264), counting that day's build. Null or missing on a bank shared equally. */
    level?: { level: number; streak: number; daysToNext: number | null; keep?: number | null; days?: number; back?: number; aimNaira?: number | null } | null;
    lastByLevel?: boolean;
    levelNaira?: number[] | null;
    /** The pot for Level 5 and up (D267), or null without one. For someone in it, `amountGd` and `builders` are the pot's. */
    pot?: { amountGd: number; builders: number } | null;
    mine: "none" | "in" | "sending" | "paid" | "outside" | "friends";
  } | null;
  /** Today's build is paid from the bank: the older amounts don't apply to it. */
  bankToday?: boolean;
  followBonusOn?: boolean;
  completed: Array<{ day: number; projectId: string | null; gdDay: string; deployed: string | null }>;
}

/** The person's own day number for a product they built: the order they built it in (D253). */
export function builtPosition(status: DailyStatusJson, productDay: number): number | null {
  const order = [...status.completed].sort((a, b) => a.gdDay.localeCompare(b.gdDay));
  const i = order.findIndex((c) => c.day === productDay);
  return i < 0 ? null : i + 1;
}

/** The day number to show for today's (or the next) build. */
export const positionOf = (status: DailyStatusJson) => status.position ?? (status.nextDay ? status.completed.length + 1 : null);

export interface DailyProductJson {
  id: string;
  day: number;
  kind: "game" | "app";
  name: string;
  tagline: string;
  slots: Array<{ key: string; label: string; default: string }>;
  /** The fill-in sentence, `{key}` per slot. */
  sentence: string;
  image: string | null;
}

export interface DailyJson {
  status: DailyStatusJson;
  products: DailyProductJson[];
  /** What the G$ earned so far is worth in naira at the live price; null when the price is unavailable. */
  earnedNaira?: number | null;
  /** When the next GoodDollar day (and so the next build) opens, ISO. */
  nextOpensAt?: string;
  /** How many verified people have built today (D265). */
  builtToday?: number;
  /** Only for previews and tests: the GitHub card loads its own state. */
  github?: GithubChallengeJson;
}

/** "1:00 PM" in the person's own time zone. */
export const timeOf = (iso: string | undefined) => (iso ? new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "tomorrow");

/** The 28-day build for the signed-in person (GET /api/daily). Null while loading, or when signed out. */
export function useDaily(enabled = true) {
  const [data, setData] = React.useState<DailyJson | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const load = React.useCallback(async () => {
    try {
      const res = await fetch("/api/daily", { cache: "no-store", credentials: "same-origin" });
      if (!res.ok) {
        setError(res.status === 401 ? "signed_out" : "unavailable");
        return;
      }
      setData((await res.json()) as DailyJson);
      setError(null);
    } catch {
      setError("unavailable");
    }
  }, []);
  React.useEffect(() => {
    if (!enabled) return;
    const id = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(id);
  }, [enabled, load]);
  return { data, error, reload: load };
}

export const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;
export const gd = (n: number) => `${Math.round(n).toLocaleString("en-US")} G$`;

/**
 * The G$ in the person's wallet right now, from the cash-out summary (it reads the chain). Undefined while loading, null when it
 * can't be read. Not the streak's "earned so far": that is a running total, this is what can be spent.
 */
export function useWalletGd(enabled = true): number | null | undefined {
  const [balance, setBalance] = React.useState<number | null | undefined>(undefined);
  React.useEffect(() => {
    if (!enabled || typeof fetch === "undefined") return;
    let live = true;
    void (async () => {
      try {
        const res = await fetch("/api/cashout/summary", { cache: "no-store", credentials: "same-origin" });
        const json = res.ok ? ((await res.json()) as { balanceGd?: number | null }) : null;
        if (live) setBalance(typeof json?.balanceGd === "number" ? json.balanceGd : null);
      } catch {
        if (live) setBalance(null);
      }
    })();
    return () => {
      live = false;
    };
  }, [enabled]);
  return balance;
}
