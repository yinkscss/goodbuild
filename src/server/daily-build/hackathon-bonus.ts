import { and, eq, isNull, like } from "drizzle-orm";

import { publishedAppsDomain } from "@/lib/published-host";
import type { Db } from "@/server/db/client";
import { hackathonEntries } from "@/server/db/hackathon-schema";
import { publications } from "@/server/db/publish-schema";
import { projects } from "@/server/db/schema";
import { HACKATHON_ID } from "@/server/hackathon/ids";

import { payBonus, type BonusDeps } from "./bonus";
import { bonusOn, dailyBuildEnabled } from "./rules";
import { DAILY_TEMPLATE_PREFIX, DailyError, verifiedRoot } from "./service";

/**
 * +₦15 for adding a daily build to the GoodBuild hackathon (D209). Paid right after the person's hackathon entry is
 * saved, once per person per GoodDollar day, and only when the entry's live link is the published address of one of
 * their own 28-day products. Read from the saved entry and the publications table, never from the browser.
 */

/** The app slug in a link like https://<slug>.<published apps domain>, or null for any other link. */
export function publishedSlug(link: string, domain = publishedAppsDomain()): string | null {
  try {
    const host = new URL(link).hostname.toLowerCase();
    return host.endsWith(`.${domain}`) ? host.slice(0, -(domain.length + 1)) : null;
  } catch {
    return null;
  }
}

/** Is the person's saved hackathon entry one of their own live daily-build products? */
export async function entryIsDailyBuild(db: Db, userId: string): Promise<boolean> {
  const [entry] = await db.select({ liveUrl: hackathonEntries.liveUrl }).from(hackathonEntries).where(and(eq(hackathonEntries.hackathon, HACKATHON_ID), eq(hackathonEntries.userId, userId))).limit(1);
  const slug = entry ? publishedSlug(entry.liveUrl) : null;
  if (!slug) return false;
  const [live] = await db
    .select({ id: publications.id })
    .from(publications)
    .innerJoin(projects, eq(projects.id, publications.projectId))
    .where(and(eq(publications.slug, slug), isNull(publications.unpublishedAt), isNull(publications.disabledAt), eq(projects.ownerId, userId), like(projects.templateId, `${DAILY_TEMPLATE_PREFIX}%`)))
    .limit(1);
  return Boolean(live);
}

export async function claimHackathonPostBonus(db: Db, user: { id: string; wallet: string }, deps: BonusDeps) {
  const env = deps.env ?? process.env;
  if (!dailyBuildEnabled(env)) throw new DailyError("off", "The 28-day build isn't open yet.");
  if (!bonusOn("hackathon_post", env)) throw new DailyError("off", "The hackathon bonus is paused for now.");
  const root = await verifiedRoot(db, user, deps.readIdentity, deps.now ?? new Date());
  if (!(await entryIsDailyBuild(db, user.id))) throw new DailyError("not_entered", "Add one of your 28-day builds to the hackathon first.");
  return payBonus(db, user, root, "hackathon_post", deps);
}
