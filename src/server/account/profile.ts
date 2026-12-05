import "server-only";

import { eq } from "drizzle-orm";

import type { ProfileJson } from "@/lib/profile";
import { createRateLimiter } from "@/server/app-data/limits";
import type { Db } from "@/server/db/client";
import { users } from "@/server/db/schema";

const PATCHES_PER_MINUTE = 10;
let limiter = createRateLimiter();

/** True when this person has changed their profile too often in the last minute. */
export function profileTooOften(userId: string): boolean {
  return limiter.hit(`profile:${userId}`, PATCHES_PER_MINUTE) > 0;
}

/** For tests: forget everyone's counts. */
export function resetProfileLimits() {
  limiter = createRateLimiter();
}

/** What a person asked to be called and which picture they chose (D204). Lives only in this table, never on-chain. */
export async function readProfile(db: Db, userId: string): Promise<ProfileJson> {
  const [row] = await db.select({ displayName: users.displayName, avatar: users.avatar }).from(users).where(eq(users.id, userId)).limit(1);
  return { displayName: row?.displayName ?? null, avatar: row?.avatar ?? null };
}

/** Only the fields present in `patch` change. The caller has already validated them. */
export async function saveProfile(db: Db, userId: string, patch: Partial<ProfileJson>): Promise<ProfileJson> {
  const set: Partial<ProfileJson> = {};
  if (patch.displayName !== undefined) set.displayName = patch.displayName;
  if (patch.avatar !== undefined) set.avatar = patch.avatar;
  if (Object.keys(set).length) await db.update(users).set(set).where(eq(users.id, userId));
  return readProfile(db, userId);
}
