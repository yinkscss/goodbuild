/**
 * The 28-day build's rules (D196, D197). Pure: no database, chain or clock of its own. Every number is a setting with a
 * default here, read from the environment so the owner changes it without a release.
 */

type Env = Record<string, string | undefined>;

const num = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return v !== undefined && v.trim() !== "" && Number.isFinite(n) && n >= 0 ? n : fallback;
};

export interface DailySettings {
  /** Naira the first day is worth, the step each next day of a streak adds, and the most a day is worth. */
  startNaira: number;
  stepNaira: number;
  capNaira: number;
  /** G$ the person's UBI claim is taken to cover each day (the UBI counts toward the day's naira). */
  ubiGd: number;
  /** The most G$ one payout may be, whatever the price says. */
  payoutMaxGd: number;
  /** Naira a person needs before cash out opens. */
  cashOutMinNaira: number;
  /** A price outside this band (naira per G$) is not trusted. */
  minNgnPerGd: number;
  maxNgnPerGd: number;
  /** Used only when no live price has been seen yet and the live source is down. 0 = never guess. */
  fallbackNgnPerGd: number;
}

export function dailySettings(env: Env = process.env): DailySettings {
  return {
    startNaira: num(env.DAILY_START_NAIRA, 250),
    stepNaira: num(env.DAILY_STEP_NAIRA, 50),
    capNaira: num(env.DAILY_CAP_NAIRA, 500),
    ubiGd: num(env.DAILY_UBI_GD, 126),
    payoutMaxGd: num(env.DAILY_PAYOUT_MAX_GD, 6_000),
    cashOutMinNaira: num(env.DAILY_CASHOUT_MIN_NAIRA, 1_000),
    minNgnPerGd: num(env.DAILY_MIN_NGN_PER_GD, 0.01),
    maxNgnPerGd: num(env.DAILY_MAX_NGN_PER_GD, 2),
    fallbackNgnPerGd: num(env.DAILY_FALLBACK_NGN_PER_GD, 0),
  };
}

/** The feature is on (pages and the daily contract flow). Payouts have their own switch, `daily_rewards`. */
export const dailyBuildEnabled = (env: Env = process.env) => env.DAILY_BUILD?.trim() === "on";

/** What a day of a streak is worth in naira: ₦250 on day 1, +₦50 each next day, at most ₦500 (by default). */
export function nairaFor(streak: number, s: DailySettings): number {
  const n = Math.max(1, Math.floor(streak));
  return Math.min(s.capNaira, s.startNaira + (n - 1) * s.stepNaira);
}

/** G$ the rewards wallet sends: the day's naira in G$, less what the UBI claim already gave, within the payout max. */
export function topUpGd(naira: number, ngnPerGd: number, s: DailySettings): number {
  if (!(ngnPerGd > 0)) return 0;
  const total = naira / ngnPerGd;
  return Math.max(0, Math.min(s.payoutMaxGd, Math.round(total - s.ubiGd)));
}

/** The day before a `2026-12-04` style day key. */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * GoodDollar days that don't break a streak because GoodBuild failed, not the person (D245). On 18 Dec 2026 the gas
 * fund ran empty and nobody could get their deploy fee covered. `DAILY_GRACE_DAYS` (comma-separated day keys) replaces
 * the list without a release; set it to an empty string to turn the pass off.
 */
export const DEFAULT_GRACE_DAYS = ["2026-12-18"];

export function graceDays(env: Env = process.env): Set<string> {
  const raw = env.DAILY_GRACE_DAYS;
  const list = raw === undefined ? DEFAULT_GRACE_DAYS : raw.split(",").map((d) => d.trim()).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  return new Set(list);
}

/** The earliest day a last build can be on and still carry the streak into `today`: yesterday, or earlier when the days in between are grace days. */
function streakReach(today: string, grace: Set<string>): string {
  let d = addDays(today, -1);
  // At most a month back, so a long list can never loop for ever.
  for (let i = 0; i < 31 && grace.has(d); i++) d = addDays(d, -1);
  return d;
}

const carries = (gdDay: string, today: string, grace: Set<string>) => gdDay < today && gdDay >= streakReach(today, grace);

/** A completion today continues a streak that ended yesterday (or before a grace day); anything else starts again at 1. */
export function nextStreak(previous: { gdDay: string; streak: number } | null, today: string, grace: Set<string> = new Set()): number {
  if (!previous) return 1;
  if (previous.gdDay === today) return previous.streak;
  return carries(previous.gdDay, today, grace) ? previous.streak + 1 : 1;
}

/** The streak to show: still alive if the last day was today or yesterday (or before a grace day), otherwise 0. */
export function liveStreak(previous: { gdDay: string; streak: number } | null, today: string, grace: Set<string> = new Set()): number {
  if (!previous) return 0;
  return previous.gdDay === today || carries(previous.gdDay, today, grace) ? previous.streak : 0;
}

/** The streak is alive today only because a grace day was skipped: the person missed a day we caused. */
export function streakSavedByGrace(previous: { gdDay: string; streak: number } | null, today: string, grace: Set<string>): boolean {
  if (!previous || previous.gdDay === today) return false;
  return previous.gdDay < addDays(today, -1) && carries(previous.gdDay, today, grace);
}

/** The product for a person's next day: one after the most recent product they finished, from 1 to 28. */
export function nextProductDay(lastProductDay: number | null): number | null {
  if (lastProductDay === null) return 1;
  return lastProductDay >= 28 ? null : lastProductDay + 1;
}
