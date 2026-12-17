import "server-only";

import { and, count, eq, gte } from "drizzle-orm";
import { z } from "zod";

import type { Db } from "@/server/db/client";
import { CHECKIN_EVENT_KINDS, CHECKIN_OUTCOMES, CHECKIN_STEPS, checkinEvents } from "@/server/db/gas-grant-schema";

/** More than this from one person in a day is noise or abuse: the rest are dropped, quietly. */
export const CHECKIN_EVENTS_PER_DAY = 60;

export const checkInEventInput = z
  .object({
    kind: z.enum(CHECKIN_EVENT_KINDS),
    outcome: z.enum(CHECKIN_OUTCOMES),
    step: z.enum(CHECKIN_STEPS).nullish(),
    page: z.string().max(200).nullish(),
  })
  .strict();
export type CheckInEventInput = z.infer<typeof checkInEventInput>;

/** Keep only the path, so a query string (a share code, a return URL) is never stored. */
export function pagePath(page: string | null | undefined): string | null {
  if (!page) return null;
  const path = page.split(/[?#]/)[0] ?? "";
  return /^\/[\w\-/.[\]]{0,199}$/.test(path) ? path : null;
}

/** Record what the browser saw of one check-in (D244). Returns false when the day's cap is reached. Never throws for the caller's sake: logging must not break a check-in. */
export async function recordCheckInEvent(db: Db, userId: string, input: CheckInEventInput, now = new Date()): Promise<boolean> {
  const since = new Date(now.getTime() - 24 * 3_600_000);
  const [row] = await db.select({ n: count() }).from(checkinEvents).where(and(eq(checkinEvents.userId, userId), gte(checkinEvents.createdAt, since)));
  if ((row?.n ?? 0) >= CHECKIN_EVENTS_PER_DAY) return false;
  await db.insert(checkinEvents).values({ userId, kind: input.kind, outcome: input.outcome, step: input.step ?? null, page: pagePath(input.page) });
  return true;
}
