import { APP_BUILDS } from "./apps";
import { GAME_BUILDS } from "./games";
import type { DailyBuild } from "./types";

/** All 28 daily builds (D196), in day order. */
export const DAILY_BUILDS: DailyBuild[] = [...GAME_BUILDS, ...APP_BUILDS].sort((a, b) => a.day - b.day);

export function dailyBuildById(id: string | null | undefined): DailyBuild | undefined {
  return DAILY_BUILDS.find((build) => build.id === id);
}
