import "server-only";

import { bankSettings } from "@/server/daily-build/bank-store";
import { dailySettings } from "@/server/daily-build/rules";
import type { Db } from "@/server/db/client";
import { githubConfig } from "@/server/github/api";
import { jaraEnabled } from "@/server/partners/jara";

import type { Need } from "./posts";

/** What is really on right now, so nothing is announced before it works (D278). */
export async function whatIsOn(db: Db): Promise<Record<Need, boolean>> {
  const bank = await bankSettings(db);
  const banks = Boolean(bank?.startDay) && (bank?.bankGd ?? 0) > 0;
  return {
    "reward-bank": banks,
    "top-levels": banks && (bank?.potGd ?? 0) > 0,
    airtime: jaraEnabled(),
    github: githubConfig() !== null,
    "cash-out-780": dailySettings().cashOutMinNaira === 780,
  };
}

export const NEED_WORDS: Record<Need, string> = {
  "reward-bank": "the reward bank is on",
  "top-levels": "the pot for Levels 5 to 8 is above 0",
  airtime: "airtime is on",
  github: "GitHub is set up",
  "cash-out-780": "the lowest cash out is ₦780",
};
