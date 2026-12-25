import { POT_DAYS } from "@/lib/streak-levels";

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
  /**
   * The reward window (D258): a day pays its full reward only if the build finished in the first `windowMinutes` of
   * the GoodDollar day (12:00 UTC, 1:00 p.m. Lagos). 0 turns the rule off. Days before `windowFrom` are never judged.
   */
  windowMinutes: number;
  windowFrom: string;
  /** Naira a day outside the window (or a reward held before D258) adds to the person's next in-window reward. */
  stipendNaira: number;
  /** The most owed naira one in-window payout carries; the rest waits for the next one. */
  stipendMaxNaira: number;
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
    windowMinutes: env.DAILY_REWARD_WINDOW?.trim() === "off" ? 0 : num(env.DAILY_REWARD_WINDOW_MINUTES, 90),
    windowFrom: /^\d{4}-\d{2}-\d{2}$/.test(env.DAILY_REWARD_WINDOW_FROM?.trim() ?? "") ? env.DAILY_REWARD_WINDOW_FROM!.trim() : "2026-12-21",
    stipendNaira: num(env.DAILY_STIPEND_NAIRA, 100),
    stipendMaxNaira: num(env.DAILY_STIPEND_MAX_NAIRA, 1_000),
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

/** When a GoodDollar day starts: 12:00 UTC on its key's date. */
export const gdDayStartUtc = (gdDay: string) => new Date(`${gdDay}T12:00:00Z`);

/** The reward window of a GoodDollar day (D258), or null when the rule is off or the day is before it began. */
export function rewardWindow(gdDay: string, s: DailySettings): { opensAt: Date; closesAt: Date } | null {
  if (!(s.windowMinutes > 0) || gdDay < s.windowFrom) return null;
  const opensAt = gdDayStartUtc(gdDay);
  return { opensAt, closesAt: new Date(opensAt.getTime() + s.windowMinutes * 60_000) };
}

/** A day built at `finishedAt` earns its full reward: no window that day, or it finished inside it. */
export function inRewardWindow(gdDay: string, finishedAt: Date, s: DailySettings): boolean {
  const w = rewardWindow(gdDay, s);
  return !w || (finishedAt.getTime() >= w.opensAt.getTime() && finishedAt.getTime() < w.closesAt.getTime());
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

/** The first products (D196), built in this order when DAILY_QUESTS=off. */
export const FIRST_PRODUCTS = 28;

/**
 * The number a product's transaction carries (D265). `GoodBuildDaily.complete(day, ...)` only takes 1 to 28, and the
 * catalog is longer than that, so numbers past 28 wrap round. It depends on the product alone, so a retry or a recovery
 * always asks for the same one; the CREATE2 address, not this number, is what proves which product was deployed.
 */
export const chainDay = (productDay: number): number => ((productDay - 1) % FIRST_PRODUCTS) + 1;

/**
 * The days that set today's level (D267). They follow the streak, except that someone who once reached day 28 starts
 * again from day 28 after a miss, not from day 1.
 */
export function nextLevelDays(previous: { gdDay: string; streak: number; levelDays?: number | null } | null, reached28: boolean, today: string, grace: Set<string> = new Set()): number {
  if (previous && (previous.gdDay === today || carries(previous.gdDay, today, grace))) return (previous.levelDays ?? previous.streak) + (previous.gdDay === today ? 0 : 1);
  return reached28 ? POT_DAYS : 1;
}

/** The product for a person's next day in the old order: the first they haven't built, the first 28 before the quest apps. */
export function nextProductDay(done: Iterable<number>, products = FIRST_PRODUCTS): number | null {
  const built = new Set(done);
  for (let day = 1; day <= products; day++) if (!built.has(day)) return day;
  return null;
}

/**
 * Is this bonus being paid (D260)? The X post and hackathon bonuses are off by default since 22 Dec 2026, because they
 * drained the rewards wallet. The X follow bonus joined them with the daily reward bank (D261). `DAILY_BONUS_SHARE=on`,
 * `DAILY_BONUS_HACKATHON=on` and `DAILY_BONUS_FOLLOW=on` bring each back.
 */
const BONUS_SWITCH: Record<string, string> = { hackathon_post: "DAILY_BONUS_HACKATHON", share_x: "DAILY_BONUS_SHARE", follow_x: "DAILY_BONUS_FOLLOW" };
export const bonusOn = (kind: string, env: Env = process.env): boolean => {
  const name = BONUS_SWITCH[kind];
  return !name || env[name]?.trim() === "on";
};
