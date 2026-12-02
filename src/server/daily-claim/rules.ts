/**
 * "Claim today" rules (D194). Pure: no database, no chain, no clock of its own. Every number here is a
 * setting in the proposal (docs/DAILY_CLAIM_MODEL.md section 3.3).
 */

export const CREDIT_MICRO = 10_000; // one credit is one cent
export const BASE_CREDITS = 2;
/** Streak days that open a chest, and the credits in it. */
export const CHESTS: Readonly<Record<number, number>> = { 3: 3, 7: 15, 14: 25, 21: 10, 28: 10, 30: 40 };
/** A streak that reaches this day earns one streak freeze. */
export const FREEZE_DAY = 7;
export const MAX_FREEZES = 2;

export const LEVELS = [
  { level: 1, name: "Spark", fromDays: 1, dailyCredits: 2 },
  { level: 2, name: "Maker", fromDays: 7, dailyCredits: 2 },
  { level: 3, name: "Builder", fromDays: 21, dailyCredits: 3 },
  { level: 4, name: "Shipper", fromDays: 50, dailyCredits: 4 },
  { level: 5, name: "Legend", fromDays: 100, dailyCredits: 4 },
] as const;

export function levelFor(lifetimeDays: number) {
  let current: (typeof LEVELS)[number] = LEVELS[0];
  for (const l of LEVELS) if (lifetimeDays >= l.fromDays) current = l;
  return current;
}

/** The day before a `2026-12-02` style day key. */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export interface PreviousClaim {
  gdDay: string;
  streak: number;
  lifetimeDays: number;
  freezes: number;
}

export interface Progress {
  streak: number;
  lifetimeDays: number;
  freezes: number;
  usedFreeze: boolean;
  level: (typeof LEVELS)[number];
  /** Credits for the day, whole credits: the daily amount plus a chest if today opens one. */
  credits: number;
  chestCredits: number;
  earnedFreeze: boolean;
}

/**
 * Where a claim on `day` leaves a person whose last claim was `previous` (null for a first claim).
 * - claimed yesterday: the streak goes up one.
 * - missed exactly one day and holds a freeze: the freeze covers it and the streak goes up one.
 * - anything else: the streak starts again at 1. The level stays (it comes from lifetime days).
 * Claiming the same day twice is the caller's job to refuse.
 */
export function progressFor(previous: PreviousClaim | null, day: string): Progress {
  let streak = 1;
  let freezes = previous?.freezes ?? 0;
  let usedFreeze = false;
  if (previous) {
    if (previous.gdDay === addDays(day, -1)) streak = previous.streak + 1;
    else if (previous.gdDay === addDays(day, -2) && freezes > 0) {
      streak = previous.streak + 1;
      freezes -= 1;
      usedFreeze = true;
    }
  }
  const lifetimeDays = (previous?.lifetimeDays ?? 0) + 1;
  const earnedFreeze = streak === FREEZE_DAY && freezes < MAX_FREEZES;
  if (earnedFreeze) freezes += 1;
  const level = levelFor(lifetimeDays);
  const chestCredits = CHESTS[streak] ?? 0;
  return { streak, lifetimeDays, freezes, usedFreeze, level, credits: level.dailyCredits + chestCredits, chestCredits, earnedFreeze };
}

/** The streak a person has right now: still alive today or yesterday (or held by a freeze), else 0. */
export function liveStreak(previous: PreviousClaim | null, today: string): number {
  if (!previous) return 0;
  if (previous.gdDay === today || previous.gdDay === addDays(today, -1)) return previous.streak;
  if (previous.gdDay === addDays(today, -2) && previous.freezes > 0) return previous.streak;
  return 0;
}
