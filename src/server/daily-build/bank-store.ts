import { and, desc, eq, gt, inArray, lt } from "drizzle-orm";

import { daysToNextLevel, halfPartsOf, LEVEL_DAYS, LEVEL_HALF_PARTS, levelOf } from "@/lib/streak-levels";
import { gdDayKey } from "@/server/credits/free-grants";
import type { Db } from "@/server/db/client";
import { dailyBanks, dailyBankSettings, dailyCompletions, dailyRewards, type DailyBank, type DailyBankSettings } from "@/server/db/daily-build-schema";

import { addDays, gdDayStartUtc, type DailySettings } from "./rules";

/**
 * The daily reward bank (D261): what it holds, which day it is for, and what every other payout must leave alone.
 * Reads and plain rows only; the split and the payouts are in bank.ts and service.ts.
 *
 * A day's reward row (`daily_rewards`, kind "day", status "skipped") on a bank day carries one of these reasons:
 */
/** Built in time; the bank isn't split yet. */
export const BANK_PENDING = "bank_pending";
/** The share is fixed in `amount_wei` and waits to be sent. Its G$ is set aside. */
export const BANK_SHARE = "bank_share";
/** Built in time but counted after the split: owed the same share, from outside the bank. */
export const BANK_LATE = "bank_late";
/** Built outside the window: the streak counts, no G$. */
export const BANK_CLOSED = "bank_closed";
/** Built in time on a day whose bank held nothing. */
export const BANK_EMPTY = "bank_empty";
/** Same text as grow.ts's WAITING_FRIENDS; repeated here so this file imports nothing that imports it back. */
const WAITING = "waiting_friends";

const ZERO = BigInt(0);
export const GD = BigInt(10) ** BigInt(18);
export const gdWei = (gd: number) => BigInt(Math.max(0, Math.floor(gd))) * GD;
export const wholeGd = (wei: bigint) => Number(wei / GD);

/** Minutes after the window closes before the split, for builds that landed in time but are still being counted. */
export const BANK_GRACE_MINUTES = 6;
/** What a G$ transfer really burns, for CELO estimates (measured about 215,500). The signed limit is higher. */
export const TYPICAL_PAYOUT_GAS = BigInt(220_000);
/** Builders to expect before any bank has been split. */
const EXPECTED_BUILDERS = 110;

export async function bankSettings(db: Db): Promise<DailyBankSettings | null> {
  const [row] = await db.select().from(dailyBankSettings).where(eq(dailyBankSettings.id, 1)).limit(1);
  return row ?? null;
}

export async function bankFor(db: Db, gdDay: string): Promise<DailyBank | null> {
  const [row] = await db.select().from(dailyBanks).where(eq(dailyBanks.gdDay, gdDay)).limit(1);
  return row ?? null;
}

/** Is this GoodDollar day paid from a bank? Always decided by the day itself, never by the time now. */
export const bankOn = (s: Pick<DailyBankSettings, "startDay"> | null, gdDay: string) => !!s?.startDay && gdDay >= s.startDay;

/** A bank day's window. The bank always has one, even if the older rule's switch is off. */
export function bankWindow(gdDay: string, s: Pick<DailySettings, "windowMinutes">) {
  const opensAt = gdDayStartUtc(gdDay);
  return { opensAt, closesAt: new Date(opensAt.getTime() + (s.windowMinutes > 0 ? s.windowMinutes : 90) * 60_000) };
}

export function builtInTime(c: { gdDay: string; finishedAt: Date | null; createdAt: Date }, s: Pick<DailySettings, "windowMinutes">): boolean {
  const w = bankWindow(c.gdDay, s);
  const at = (c.finishedAt ?? c.createdAt).getTime();
  return at >= w.opensAt.getTime() && at < w.closesAt.getTime();
}

/** Everyone who built in time that day. */
export async function onTimeBuilders(db: Db, gdDay: string, s: Pick<DailySettings, "windowMinutes">) {
  const rows = await db.select().from(dailyCompletions).where(eq(dailyCompletions.gdDay, gdDay)).orderBy(dailyCompletions.createdAt);
  return rows.filter((c) => builtInTime(c, s));
}

/** The next bank that hasn't opened: today's until its row exists, then tomorrow's. Null when none is due within a day. */
export async function upcomingBankDay(db: Db, settings: DailyBankSettings | null, now: Date): Promise<string | null> {
  if (!settings?.startDay) return null;
  const today = gdDayKey(now);
  const next = addDays(today, 1);
  if (bankOn(settings, today) && !(await bankFor(db, today))) return today;
  return bankOn(settings, next) ? next : null;
}

/** What the most recent split left over for the next bank. */
export async function rolloverGd(db: Db): Promise<number> {
  const [last] = await db.select({ gd: dailyBanks.rolloverGd }).from(dailyBanks).orderBy(desc(dailyBanks.gdDay)).limit(1);
  return last?.gd ?? 0;
}

export async function expectedBuilders(db: Db): Promise<number> {
  const [last] = await db.select({ n: dailyBanks.builders }).from(dailyBanks).where(and(eq(dailyBanks.state, "split"), gt(dailyBanks.builders, 0))).orderBy(desc(dailyBanks.gdDay)).limit(1);
  return last?.n ?? EXPECTED_BUILDERS;
}

/** Shares already fixed but not sent: today's, and Grow days still waiting for friends (D259). */
export async function unsentShares(db: Db): Promise<{ count: number; wei: bigint }> {
  const rows = await db
    .select({ wei: dailyRewards.amountWei })
    .from(dailyRewards)
    .where(and(eq(dailyRewards.kind, "day"), eq(dailyRewards.status, "skipped"), inArray(dailyRewards.error, [BANK_SHARE, WAITING])));
  const set = rows.map((r) => BigInt(r.wei)).filter((w) => w > ZERO);
  return { count: set.length, wei: set.reduce((a, b) => a + b, ZERO) };
}

/**
 * Who is asking for money (D261):
 *   bank   a share of a split bank: its G$ was set aside for it.
 *   held   a day earned in full before the bank, or a share counted late: leaves alone any open bank and unsent shares,
 *          but comes before a bank that hasn't opened.
 *   other  everything else (bonuses, friends, old ₦100s): also leaves the next bank alone.
 */
export type PayClaim = "bank" | "held" | "other";

/** What this payout must leave in the rewards wallet. Nothing at all while the bank isn't on. */
export async function setAside(db: Db, claim: PayClaim, now: Date): Promise<{ gdWei: bigint; payouts: number }> {
  if (claim === "bank") return { gdWei: ZERO, payouts: 0 };
  const settings = await bankSettings(db);
  if (!settings?.startDay) return { gdWei: ZERO, payouts: 0 };
  const shares = await unsentShares(db);
  const open = await db.select({ funded: dailyBanks.fundedGd }).from(dailyBanks).where(eq(dailyBanks.state, "open"));
  const expected = await expectedBuilders(db);
  let wei = shares.wei + open.reduce((sum, b) => sum + gdWei(b.funded), ZERO);
  let payouts = shares.count + open.length * expected;
  if (claim === "other" && (await upcomingBankDay(db, settings, now))) {
    wei += gdWei(settings.bankGd + (await rolloverGd(db)));
    payouts += expected;
  }
  return { gdWei: wei, payouts };
}

// ---------------------------------------------------------------- what people see

export interface BankView {
  gdDay: string;
  /** before: not open yet. open: 1:00 to 2:30. sharing: closed, being split. shared: split. none: no money that day. */
  phase: "before" | "open" | "sharing" | "shared" | "none";
  opensAt: string;
  closesAt: string;
  /** G$ really in the bank (before it opens: what the wallet can already cover of it). */
  amountGd: number;
  builders: number;
  /** Open: each person's share if it closed now, counting this person. Shared: what each person got. */
  shareGd: number;
  shareNaira: number;
  /** The last split's share, in naira, or null before the first one. */
  lastShareNaira: number | null;
  /** Streak level (D264), counting that day's build. Null on a bank shared equally, or for nobody in particular. */
  level: { level: number; streak: number; daysToNext: number | null; keep: number | null } | null;
  /** Was the last bank shared by level? Then `lastShareNaira` is for this person's level. */
  lastByLevel: boolean;
  /** What each level gets, in naira, Level 1 first. Null on a bank shared equally or not open yet. */
  levelNaira: number[] | null;
  /** This person: not built that day, built in time, share on its way, paid, built outside the window, waiting for friends. */
  mine: "none" | "in" | "sending" | "paid" | "outside" | "friends";
}

/** The Lagos calendar date (UTC+1 all year). */
export const lagosDate = (now: Date) => new Date(now.getTime() + 3_600_000).toISOString().slice(0, 10);

/** `weight` out of `total` of the bank: whole G$, never over the naira limit or the payout maximum. */
export function shareOf(fundedGd: number, total: number, ngnPerGd: number, s: Pick<DailySettings, "capNaira" | "payoutMaxGd">, weight = 1): number {
  if (!(fundedGd > 0) || !(ngnPerGd > 0)) return 0;
  return Math.max(0, Math.floor(Math.min((fundedGd * weight) / Math.max(weight, total), s.capNaira / ngnPerGd, s.payoutMaxGd)));
}

export const totalHalfParts = (people: Array<{ streak: number }>) => people.reduce((sum, p) => sum + halfPartsOf(p.streak), 0);

/** One person's share of a split bank, by their streak that day (D264), or the one equal share of an older bank. */
export function bankShare(bank: DailyBank, streak: number, s: Pick<DailySettings, "capNaira" | "payoutMaxGd">): { gd: number; naira: number } {
  if (!bank.levels) return { gd: bank.shareGd, naira: bank.shareNaira };
  const price = Number(bank.ngnPerGd ?? 0);
  const gd = shareOf(bank.fundedGd, bank.halfParts, price, s, halfPartsOf(streak));
  return { gd, naira: Math.round(gd * price) };
}

/** How many of the last shared bank's builders were at each level, Level 1 first: the owner's estimate (D264). */
export async function lastLevelCounts(db: Db, s: Pick<DailySettings, "windowMinutes">): Promise<number[] | null> {
  const [last] = await db.select({ gdDay: dailyBanks.gdDay }).from(dailyBanks).where(and(eq(dailyBanks.state, "split"), gt(dailyBanks.builders, 0))).orderBy(desc(dailyBanks.gdDay)).limit(1);
  if (!last) return null;
  const counts = LEVEL_HALF_PARTS.map(() => 0);
  for (const c of await onTimeBuilders(db, last.gdDay, s)) counts[levelOf(c.streak) - 1]++;
  return counts;
}

/** This person's streak with a build on a given day. `keep`: a live streak that ends unless they build before that day starts. */
export type StreakOn = (gdDay: string) => { streak: number; keep: number | null };

/** The bank to show now: today's until midnight in Lagos, then the next one. Null while the bank isn't on. */
export async function bankView(db: Db, root: string | null, s: DailySettings, now: Date, streakOn: StreakOn = () => ({ streak: 1, keep: null })): Promise<BankView | null> {
  const settings = await bankSettings(db);
  if (!settings?.startDay) return null;
  const today = gdDayKey(now);
  const showNext = !bankOn(settings, today) || lagosDate(now) > today;
  const gdDay = showNext ? addDays(today, 1) : today;
  if (!bankOn(settings, gdDay)) return null;
  const w = bankWindow(gdDay, s);
  const times = { gdDay, opensAt: w.opensAt.toISOString(), closesAt: w.closesAt.toISOString() };
  const next = streakOn(gdDay);
  const levelFor = (streak: number, keep: number | null) => (root ? { level: levelOf(streak), streak, daysToNext: daysToNextLevel(streak), keep } : null);
  const [last] = await db.select().from(dailyBanks).where(and(eq(dailyBanks.state, "split"), gt(dailyBanks.builders, 0), lt(dailyBanks.gdDay, gdDay))).orderBy(desc(dailyBanks.gdDay)).limit(1);
  const lastByLevel = !!last?.levels;
  const lastShareNaira = last && (root || !lastByLevel) ? bankShare(last, next.streak, s).naira : null;
  const bank = await bankFor(db, gdDay);
  const price = Number(bank?.ngnPerGd ?? settings.lastNgnPerGd ?? 0);
  if (!bank) {
    const amountGd = Math.min(settings.bankGd + (await rolloverGd(db)), settings.readyGd);
    // The minute between opening and the first check still reads as "before", never as an empty day.
    return { ...times, phase: "before", amountGd, builders: 0, shareGd: 0, shareNaira: 0, lastShareNaira, lastByLevel, level: levelFor(next.streak, next.keep), levelNaira: null, mine: "none" };
  }
  const people = bank.state === "split" ? [] : await onTimeBuilders(db, gdDay, s);
  const builders = bank.state === "split" ? bank.builders : people.length;
  const [c] = root ? await db.select().from(dailyCompletions).where(and(eq(dailyCompletions.root, root), eq(dailyCompletions.gdDay, gdDay))).limit(1) : [];
  const [row] = c ? await db.select({ status: dailyRewards.status, error: dailyRewards.error }).from(dailyRewards).where(and(eq(dailyRewards.completionId, c.id), eq(dailyRewards.kind, "day"))).limit(1) : [];
  const mine: BankView["mine"] = !c ? "none" : !builtInTime(c, s) ? "outside" : row?.status === "confirmed" ? "paid" : row?.error === WAITING ? "friends" : bank.state === "split" ? "sending" : "in";
  const open = now.getTime() < w.closesAt.getTime();
  const streak = c?.streak ?? next.streak;
  const joining = mine === "none" && open;
  // The bank as it would split now, counting this person if they can still join.
  const total = (bank.levels ? totalHalfParts(people) : builders) + (joining ? (bank.levels ? halfPartsOf(streak) : 1) : 0);
  const share = (at: number) => {
    if (bank.state === "split") return bankShare(bank, at, s);
    const gd = shareOf(bank.fundedGd, total, price, s, bank.levels ? halfPartsOf(at) : 1);
    return { gd, naira: Math.round(gd * price) };
  };
  const { gd: shareGd, naira: shareNaira } = share(streak);
  const levelNaira = bank.levels ? LEVEL_HALF_PARTS.map((_, i) => share(i * LEVEL_DAYS).naira) : null;
  const phase: BankView["phase"] = bank.fundedGd <= 0 ? "none" : bank.state === "split" ? "shared" : open ? "open" : "sharing";
  return { ...times, phase, amountGd: bank.fundedGd, builders, shareGd, shareNaira, lastShareNaira, lastByLevel, level: bank.levels ? levelFor(streak, c ? null : next.keep) : null, levelNaira, mine };
}

/** Rows owed from before the bank, still waiting for the wallet: paid first. */
export const heldRows = (db: Db) =>
  db
    .select({ id: dailyRewards.id, completionId: dailyRewards.completionId, root: dailyRewards.root, naira: dailyRewards.naira, wei: dailyRewards.amountWei, error: dailyRewards.error })
    .from(dailyRewards)
    .where(and(eq(dailyRewards.kind, "day"), eq(dailyRewards.status, "skipped"), inArray(dailyRewards.error, ["day_cap", "wallet_low", BANK_LATE])))
    .orderBy(dailyRewards.createdAt);
