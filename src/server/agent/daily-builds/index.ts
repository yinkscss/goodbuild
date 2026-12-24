import { APP_BUILDS } from "./apps";
import { GAME_BUILDS } from "./games";
import { STUDIO_BUILDS } from "./studio";
import type { DailyBuild } from "./types";

/** The first 28 daily builds (D196), then the 50 quest apps (D265), by catalog number. */
export const DAILY_BUILDS: DailyBuild[] = [...GAME_BUILDS, ...APP_BUILDS, ...STUDIO_BUILDS].sort((a, b) => a.day - b.day);

export function dailyBuildById(id: string | null | undefined): DailyBuild | undefined {
  return DAILY_BUILDS.find((build) => build.id === id);
}
