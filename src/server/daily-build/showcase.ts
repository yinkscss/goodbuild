import "server-only";

import { and, desc, eq, isNull, lte, sql } from "drizzle-orm";

import { publishedAppUrl } from "@/lib/published-host";
import type { Db } from "@/server/db/client";
import { dailyCompletions, dailyShowcase } from "@/server/db/daily-build-schema";
import { publications } from "@/server/db/publish-schema";
import { projects, users } from "@/server/db/schema";

import { DailyError, productForProject } from "./service";

const domain = () => process.env.APP_DOMAIN?.trim() || "goodbuildit.xyz";

/**
 * Add a finished, published day to the 28-day showcase. The name, link and words are filled in from the project; the
 * person only confirms. Only a day they really completed on Celo, and only once per product.
 */
export async function addToShowcase(db: Db, user: { id: string }, projectId: string) {
  const [project] = await db.select().from(projects).where(and(eq(projects.id, projectId), eq(projects.ownerId, user.id))).limit(1);
  const build = productForProject(project?.templateId);
  if (!project || !build) throw new DailyError("not_found", "That build isn't part of the 28-day build.");
  const [done] = await db.select({ id: dailyCompletions.id, root: dailyCompletions.root, gdDay: dailyCompletions.gdDay }).from(dailyCompletions).where(and(eq(dailyCompletions.projectId, projectId), eq(dailyCompletions.userId, user.id))).limit(1);
  if (!done) throw new DailyError("no_completion", "Finish the day first, then add it.");
  const [pub] = await db.select({ slug: publications.slug }).from(publications).where(and(eq(publications.projectId, projectId), isNull(publications.unpublishedAt), isNull(publications.disabledAt))).limit(1);
  if (!pub) throw new DailyError("not_found", "Publish it first, so people have a link to open.");
  // The person's own day number: the products are drawn at random (D253), so it is how many days they had built by then.
  const position = (await db.select({ id: dailyCompletions.id }).from(dailyCompletions).where(and(eq(dailyCompletions.root, done.root), lte(dailyCompletions.gdDay, done.gdDay)))).length;
  const entry = {
    userId: user.id,
    day: build.day,
    name: project.name,
    url: publishedAppUrl(pub.slug, null, domain()),
    description: `Day ${position || 1} of my 28-day build. ${build.tagline}`,
  };
  const [row] = await db.insert(dailyShowcase).values(entry).onConflictDoUpdate({ target: [dailyShowcase.userId, dailyShowcase.day], set: { name: entry.name, url: entry.url, description: entry.description } }).returning();
  return row;
}

export async function latestShowcase(db: Db, limit = 60) {
  // `daily_showcase.day` is the product's number. People see the builder's own day, as on their 28 squares.
  const day = sql<number>`coalesce((select (select count(*) from ${dailyCompletions} b where b.root = c.root and b.gd_day <= c.gd_day) from ${dailyCompletions} c where c.user_id = ${dailyShowcase.userId} and c.day = ${dailyShowcase.day} order by c.gd_day limit 1), 1)::int`;
  return db
    .select({ id: dailyShowcase.id, day, name: dailyShowcase.name, url: dailyShowcase.url, description: dailyShowcase.description, createdAt: dailyShowcase.createdAt, wallet: users.wallet })
    .from(dailyShowcase)
    .innerJoin(users, eq(dailyShowcase.userId, users.id))
    .orderBy(desc(dailyShowcase.createdAt))
    .limit(limit);
}
