/**
 * Streak levels (D264): every 7 days of streak moves a builder up a level, and a higher level gets more of the day's
 * reward bank. Weights are in half parts, so shares stay whole-number maths: 1, 1.5, 2 and 2.5 parts.
 */
export const LEVEL_DAYS = 7;
export const LEVEL_HALF_PARTS = [2, 3, 4, 5] as const;
export const TOP_LEVEL = LEVEL_HALF_PARTS.length;

/** Days 1 to 6 are Level 1, 7 to 13 Level 2, 14 to 20 Level 3, 21 and up Level 4. */
export const levelOf = (streak: number) => Math.min(TOP_LEVEL, 1 + Math.floor(Math.max(0, streak) / LEVEL_DAYS));
export const halfPartsOf = (streak: number) => LEVEL_HALF_PARTS[levelOf(streak) - 1];
/** Days of building still to go to the next level, or null at the top. */
export const daysToNextLevel = (streak: number) => (levelOf(streak) >= TOP_LEVEL ? null : levelOf(streak) * LEVEL_DAYS - Math.max(0, streak));
/** What a level gets, in words. */
export const LEVEL_WORDS = ["one share", "one and a half times a Level 1 share", "twice a Level 1 share", "two and a half times a Level 1 share"] as const;
