import "server-only";

import { bankSettings } from "@/server/daily-build/bank-store";
import { gdDayKey } from "@/server/credits/free-grants";
import { growSettings } from "@/server/daily-build/grow";
import { dailySettings } from "@/server/daily-build/rules";
import type { Db } from "@/server/db/client";
import { githubConfig } from "@/server/github/api";
import { jaraEnabled } from "@/server/partners/jara";

import type { Need } from "./posts";

function growing(now: Date): boolean {
  const { from } = growSettings();
  return from !== null && gdDayKey(now) >= from;
}

/** What is really on right now, so nothing is announced before it works (D278). */
export async function whatIsOn(db: Db, now = new Date()): Promise<Record<Need, boolean>> {
  const bank = await bankSettings(db);
  const banks = Boolean(bank?.startDay) && (bank?.bankGd ?? 0) > 0;
  return {
    "reward-bank": banks,
    "top-levels": banks && (bank?.potGd ?? 0) > 0,
    airtime: jaraEnabled(),
    github: githubConfig() !== null,
    "cash-out-780": dailySettings().cashOutMinNaira === 780,
    "grow-days": growing(now),
  };
}

export const NEED_WORDS: Record<Need, string> = {
  "reward-bank": "the reward bank is on",
  "top-levels": "the pot for Levels 5 to 8 is above 0",
  airtime: "airtime is on",
  github: "GitHub is set up",
  "cash-out-780": "the lowest cash out is ₦780",
  "grow-days": "Grow days have started",
};
