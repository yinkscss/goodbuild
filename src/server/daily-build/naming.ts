import "server-only";

import { and, eq, inArray, ne, sql } from "drizzle-orm";

import type { DailyBuild } from "@/server/agent/daily-builds/types";
import type { Db } from "@/server/db/client";
import { publications } from "@/server/db/publish-schema";
import { projects } from "@/server/db/schema";

import { cleanName, nameCandidates, nameParts, pickName, type GeneratedName, type NameInput } from "./names";

/**
 * Which names are already in use (D202): project names and published-app addresses. Looks at every candidate for every
 * product in one pass, so the day page costs two queries however many products it lists.
 */
async function takenAmong(db: Db, userId: string, candidates: GeneratedName[]): Promise<Set<string>> {
  const names = [...new Set(candidates.map((c) => c.name.toLowerCase()))];
  const slugs = [...new Set(candidates.map((c) => c.slug))];
  const taken = new Set<string>();
  if (!names.length) return taken;
  const [byName, bySlug] = await Promise.all([
    // Never the person's own projects: a name they already hold is theirs, so a reload must keep showing it.
    db.select({ name: projects.name }).from(projects).where(and(inArray(sql`lower(${projects.name})`, names), ne(projects.ownerId, userId))),
    db
      .select({ slug: publications.slug })
      .from(publications)
      .innerJoin(projects, eq(projects.id, publications.projectId))
      .where(and(inArray(publications.slug, slugs), ne(projects.ownerId, userId))),
  ]);
  for (const r of byName) taken.add(r.name.toLowerCase());
  for (const r of bySlug) taken.add(r.slug);
  return taken;
}

const inputFor = (seed: string, build: Pick<DailyBuild, "id" | "day" | "name">): NameInput => ({ seed, day: build.day, productId: build.id, productName: build.name });

/** The generated name for each product, for one person, with names already taken skipped. Same person, same day: same name. */
export async function generatedNames(db: Db, userId: string, builds: Array<Pick<DailyBuild, "id" | "day" | "name">>): Promise<Map<string, GeneratedName>> {
  const inputs = builds.map((b) => ({ build: b, input: inputFor(userId, b) }));
  const taken = await takenAmong(db, userId, inputs.flatMap(({ input }) => nameCandidates(input)));
  return new Map(inputs.map(({ build, input }) => [build.id, pickName(input, taken)]));
}

/**
 * The name a day is built under. What the person edited the name to (tidied) wins, and the contract is that name plus
 * the person's suffix. Left as it was shown or as the product's original name, they get their generated name.
 */
export async function chooseName(db: Db, userId: string, build: Pick<DailyBuild, "id" | "day" | "name">, requested: string | undefined): Promise<GeneratedName> {
  const generated = (await generatedNames(db, userId, [build])).get(build.id)!;
  const typed = requested ? cleanName(requested) : null;
  if (!typed || typed === build.name || typed === generated.name) return generated;
  return nameParts(typed, userId, build.day);
}
