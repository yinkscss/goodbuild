import { and, desc, eq, isNull, sql } from "drizzle-orm";

import { publishedAppsDomain } from "@/lib/published-host";
import type { Db } from "@/server/db/client";
import { appFriends, dailyDraws, dailyRewards } from "@/server/db/daily-build-schema";
import { publications } from "@/server/db/publish-schema";
import { projects, users } from "@/server/db/schema";

import { questTarget } from "./quests";

/**
 * The Grow quest (D259, built on D253): on Grow days (6, 13, 20, 27) the builder still builds and keeps their streak,
 * and the day's G$ waits until enough verified friends have joined their app: 3, 5, 8, then 10, counted over the whole
 * challenge. A friend is someone who opened the builder's friend link, is GoodDollar face-verified, voted for GoodBuild
 * on FlowState, and sent `claim("friend")` from their own wallet (app_friends).
 *
 * Off until the owner sets `DAILY_GROW_FROM` to a GoodDollar day (`2026-12-27` style): Grow days before it are paid as
 * before, so nobody already mid-streak is surprised.
 */

type Env = Record<string, string | undefined>;

export interface GrowSettings {
  /** The first GoodDollar day whose Grow pay waits for friends; null = off. */
  from: string | null;
  /** The most builders one friend can count for. */
  maxBuildersPerFriend: number;
}

export function growSettings(env: Env = process.env): GrowSettings {
  const from = env.DAILY_GROW_FROM?.trim();
  const max = Number(env.GROW_MAX_BUILDERS_PER_FRIEND);
  return {
    from: from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : null,
    maxBuildersPerFriend: Number.isFinite(max) && max >= 1 ? Math.floor(max) : 3,
  };
}

/** The reason a held Grow day's reward row carries. Not one of HELD_REASONS: the low-wallet sweep must never pay it. */
export const WAITING_FRIENDS = "waiting_friends";

/** Verified friends this builder has brought, over the whole challenge. */
export async function friendCount(db: Db, builderUserId: string): Promise<number> {
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(appFriends).where(eq(appFriends.builderUserId, builderUserId));
  return row?.n ?? 0;
}

export interface GrowGate {
  /** True when this day's reward waits for friends. */
  waits: boolean;
  target: number | null;
  friends: number;
}

/** Does this completed day's reward wait for friends? Only a Grow day drawn on or after `from`, short of its target. */
export async function growGate(db: Db, c: { userId: string; root: string; gdDay: string }, env: Env = process.env): Promise<GrowGate> {
  const s = growSettings(env);
  if (!s.from || c.gdDay < s.from) return { waits: false, target: null, friends: 0 };
  const [draw] = await db.select().from(dailyDraws).where(and(eq(dailyDraws.root, c.root), eq(dailyDraws.gdDay, c.gdDay))).limit(1);
  if (draw?.questType !== "grow") return { waits: false, target: null, friends: 0 };
  const target = questTarget("grow", draw.position);
  const friends = await friendCount(db, c.userId);
  return { waits: target !== null && friends < target, target, friends };
}

export class GrowError extends Error {
  constructor(
    readonly code: "self" | "builder_unverified" | "too_many_builders" | "tap_used",
    message: string,
  ) {
    super(message);
  }
}

export type FriendResult = { counted: boolean; already: boolean; friends: number };

/**
 * Count a friend for a builder. The caller has already checked the friend is signed in, verified, has voted, and that
 * `txHash` is their own `claim("friend")` on Celo. Idempotent per builder and friend.
 */
export async function recordFriend(
  db: Db,
  input: { builderUserId: string; builderRoot: string | null; projectId: string | null; friendUserId: string; friendRoot: string; txHash: string },
  env: Env = process.env,
): Promise<FriendResult> {
  const root = input.friendRoot.toLowerCase();
  if (input.builderUserId === input.friendUserId || input.builderRoot?.toLowerCase() === root) {
    throw new GrowError("self", "You can't be a friend of your own app. Share the link with someone else.");
  }
  // Without the builder's GoodDollar identity we can't tell their second account from a real friend: count nobody.
  if (!input.builderRoot) throw new GrowError("builder_unverified", "This app's builder hasn't verified with GoodDollar yet, so friends can't count for them.");
  const s = growSettings(env);
  return db.transaction(async (raw) => {
    const t = raw as unknown as Db;
    await t.execute(sql`select pg_advisory_xact_lock(hashtext(${`grow:friend:${root}`}))`);
    const [mine] = await t.select({ id: appFriends.id }).from(appFriends).where(and(eq(appFriends.builderUserId, input.builderUserId), eq(appFriends.friendRoot, root))).limit(1);
    if (mine) return { counted: false, already: true, friends: await friendCount(t, input.builderUserId) };
    const [used] = await t.select({ id: appFriends.id }).from(appFriends).where(eq(appFriends.txHash, input.txHash.toLowerCase())).limit(1);
    if (used) throw new GrowError("tap_used", "That wallet tap was already used. Tap again.");
    const [{ n }] = await t.select({ n: sql<number>`count(*)::int` }).from(appFriends).where(eq(appFriends.friendRoot, root));
    if (n >= s.maxBuildersPerFriend) {
      throw new GrowError("too_many_builders", `You've already helped ${s.maxBuildersPerFriend} builders, the most one person can. Thank you!`);
    }
    await t.insert(appFriends).values({ builderUserId: input.builderUserId, projectId: input.projectId, friendUserId: input.friendUserId, friendRoot: root, txHash: input.txHash.toLowerCase() });
    return { counted: true, already: false, friends: await friendCount(t, input.builderUserId) };
  });
}

// ---------------------------------------------------------------- what the pages show

export interface GrowApp {
  projectId: string;
  name: string;
  slug: string;
  /** The live app. */
  url: string;
  /** The page a friend opens: GoodBuild's, so they can verify, vote and say hi (`/f/<slug>`). */
  friendPath: string;
}

const liveApps = and(isNull(publications.unpublishedAt), isNull(publications.disabledAt));

/** The builder's live apps, newest first, for the "Grow your app" picker. */
export async function builderApps(db: Db, userId: string, domain = publishedAppsDomain()): Promise<GrowApp[]> {
  const rows = await db
    .select({ projectId: projects.id, name: projects.name, slug: publications.slug })
    .from(publications)
    .innerJoin(projects, eq(projects.id, publications.projectId))
    .where(and(eq(projects.ownerId, userId), liveApps))
    .orderBy(desc(publications.publishedAt))
    .limit(30);
  return rows.map((r) => ({ ...r, url: `https://${r.slug}.${domain}`, friendPath: `/f/${r.slug}` }));
}

/** A live app by its address, with its builder, for the friend page. Null when it isn't live. */
export async function appForFriends(db: Db, slug: string, domain = publishedAppsDomain()) {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  const [row] = await db
    .select({ projectId: projects.id, name: projects.name, slug: publications.slug, builderUserId: users.id, builderName: users.displayName, builderRoot: users.goodidRoot })
    .from(publications)
    .innerJoin(projects, eq(projects.id, publications.projectId))
    .innerJoin(users, eq(users.id, projects.ownerId))
    .where(and(eq(publications.slug, slug), liveApps))
    .limit(1);
  return row ? { ...row, url: `https://${row.slug}.${domain}` } : null;
}

export interface GrowStatus {
  on: boolean;
  friends: number;
  /** The next Grow target above what they have (3, 5, 8, 10), or null past 10. */
  nextTarget: number | null;
  /** Grow days whose G$ is waiting for friends, and their naira. */
  waitingDays: number;
  waitingNaira: number;
  apps: GrowApp[];
}

export async function growStatus(db: Db, userId: string, env: Env = process.env): Promise<GrowStatus> {
  const [friends, apps, waiting] = await Promise.all([
    friendCount(db, userId),
    builderApps(db, userId),
    db
      .select({ n: sql<number>`count(*)::int`, naira: sql<number>`coalesce(sum(${dailyRewards.naira}), 0)::int` })
      .from(dailyRewards)
      .where(and(eq(dailyRewards.userId, userId), eq(dailyRewards.status, "skipped"), eq(dailyRewards.error, WAITING_FRIENDS))),
  ]);
  const nextTarget = [3, 5, 8, 10].find((t) => t > friends) ?? null;
  return { on: !!growSettings(env).from, friends, nextTarget, waitingDays: waiting[0]?.n ?? 0, waitingNaira: waiting[0]?.naira ?? 0, apps };
}
