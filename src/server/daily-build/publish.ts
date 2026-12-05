import "server-only";

import { randomBytes } from "node:crypto";

import { and, eq } from "drizzle-orm";

import { publishedAppUrl, publishedAppsDomain } from "@/lib/published-host";
import type { Db } from "@/server/db/client";
import { publications } from "@/server/db/publish-schema";
import { projects } from "@/server/db/schema";
import { PublishError, publishApp } from "@/server/publish/service";

import { nameParts } from "./names";
import { productForProject } from "./service";

/**
 * Publish a finished daily product as a normal GoodBuild published app (D208): the same `publications` record the builder's
 * Publish button writes, so it appears in the apps directory and counts in every published-app total. Automatic and
 * idempotent: a product that is already live is left as it is (no second build), and a retry gives the same address.
 * Never throws: the day is already counted, so a failure here only means the app isn't listed yet.
 */
export async function publishDailyProduct(
  db: Db,
  user: { id: string },
  projectId: string,
  deps: { publish?: typeof publishApp; build?: Parameters<typeof publishApp>[3] } = {},
): Promise<{ url: string; slug: string } | null> {
  try {
    const [project] = await db.select().from(projects).where(and(eq(projects.id, projectId), eq(projects.ownerId, user.id))).limit(1);
    const build = productForProject(project?.templateId);
    if (!project || !build) return null;
    const url = (slug: string) => ({ slug, url: publishedAppUrl(slug, null, publishedAppsDomain()) });
    const [existing] = await db.select().from(publications).where(eq(publications.projectId, project.id)).limit(1);
    if (existing?.disabledAt) return null;
    if (existing && !existing.unpublishedAt) return url(existing.slug);
    const publish = deps.publish ?? publishApp;
    // The address the person's name was given when the day started; an earlier address of this project always wins.
    const first = existing?.slug ?? nameParts(project.name, user.id, build.day).slug;
    try {
      await publish(db, project, first, deps.build);
      return url(first);
    } catch (error) {
      if (!(error instanceof PublishError) || error.code !== "slug_taken" || existing) throw error;
      const again = `${first.slice(0, 50).replace(/-+$/, "")}-${randomBytes(2).toString("hex")}`;
      await publish(db, project, again, deps.build);
      return url(again);
    }
  } catch (error) {
    console.warn("[daily-build] publish failed:", projectId, (error as { code?: string }).code, (error as Error).message);
    return null;
  }
}
