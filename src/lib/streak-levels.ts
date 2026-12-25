/**
 * Streak levels (D264, D267): every 7 days of streak is a new level, and a higher level earns more.
 *
 * Levels 1 to 4 (the first 28 days) share the day's reward bank. Weights are in half parts, so shares stay whole-number
 * maths: 1, 1.5, 2 and 2.5 parts. Levels 5 to 8 (day 28 of a streak and on) aim for a naira amount each, from their own
 * daily pot, on a day whose pot is on. Without the pot, Level 4 is the top.
 */
export const LEVEL_DAYS = 7;
export const LEVEL_HALF_PARTS = [2, 3, 4, 5] as const;
export const TOP_LEVEL = LEVEL_HALF_PARTS.length;

/** What Levels 5 to 8 aim for a day, in naira. */
export const POT_NAIRA = [500, 600, 700, 800] as const;
export const POT_LEVEL = TOP_LEVEL + 1;
export const TOP_POT_LEVEL = TOP_LEVEL + POT_NAIRA.length;
/** The streak day Level 5 starts on. Someone who reached it once never goes below it again. */
export const POT_DAYS = TOP_LEVEL * LEVEL_DAYS;

const top = (pot: boolean) => (pot ? TOP_POT_LEVEL : TOP_LEVEL);

/** Days 1 to 6 are Level 1, 7 to 13 Level 2, 14 to 20 Level 3, 21 to 27 Level 4, then with a pot 28 to 34 Level 5 up to Level 8 from day 49. */
export const levelOf = (days: number, pot = false) => Math.min(top(pot), 1 + Math.floor(Math.max(0, days) / LEVEL_DAYS));
export const halfPartsOf = (days: number) => LEVEL_HALF_PARTS[levelOf(days) - 1];
/** Days of building still to go to the next level, or null at the top. */
export const daysToNextLevel = (days: number, pot = false) => (levelOf(days, pot) >= top(pot) ? null : levelOf(days, pot) * LEVEL_DAYS - Math.max(0, days));
/** The naira a day aims for from the pot, or null for a day that shares the bank. */
export const potNairaOf = (days: number): number | null => (days >= POT_DAYS ? POT_NAIRA[levelOf(days, true) - POT_LEVEL] : null);

/** The new level a build brings, or null: every 7 days in a row is one, up to the top. Coming back after a miss isn't one. */
export const newLevelAt = (streak: number, days: number, pot = false): number | null => (days > 0 && days === streak && days / LEVEL_DAYS + 1 === levelOf(days, pot) ? levelOf(days, pot) : null);

/** What each level gets, in words, Level 1 first. */
export const LEVEL_WORDS = ["one share", "one and a half times a Level 1 share", "twice a Level 1 share", "two and a half times a Level 1 share", ...POT_NAIRA.map((n) => `up to ₦${n} a day`)];
