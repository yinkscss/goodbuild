import { brickBreaker } from "./brick-breaker";
import { classPoll } from "./class-poll";
import type { DailyBuild } from "./types";

export const DAILY_BUILDS: DailyBuild[] = [classPoll, brickBreaker];

export function dailyBuildById(id: string | null | undefined): DailyBuild | undefined {
  return DAILY_BUILDS.find((build) => build.id === id);
}
