"use client";

import * as React from "react";

export interface DailyStatusJson {
  enabled: boolean;
  verified: boolean;
  rewardsOn: boolean;
  streak: number;
  /** The streak is alive only because of a day GoodBuild failed (D245). */
  streakSaved?: boolean;
  nextDay: number | null;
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
  shareApp?: { name: string; url: string } | null;
  cashOutMinNaira: number;
  completed: Array<{ day: number; projectId: string | null; gdDay: string; deployed: string | null }>;
}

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
