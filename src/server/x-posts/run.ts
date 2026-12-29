import "server-only";

import { and, eq, lt } from "drizzle-orm";

import type { Db } from "@/server/db/client";
import { xAccount, xPosts, type XPostRow } from "@/server/db/x-posts-schema";
import { decryptToken, encryptToken } from "@/server/github/crypto";

import { createPost, getMe, postUrl, refreshX, uploadImage, X_USERNAME, xConfig, XError } from "./api";
import { NEED_WORDS, whatIsOn } from "./needs";
import { inDates, loadPosts, readGraphic, SHORT_LIMIT, xLength, type Need, type UpdatePost } from "./posts";

/**
 * One post a day on X, by itself (D278). The owner approves the words and the picture by merging them; after that this
 * picks the next one that is true today and posts it. Anything it isn't sure of stops it and tells the owner.
 */
export const X_TOKEN_PURPOSE = "x-token-v1";
/** Posts go out from 11:00 a.m. in Lagos, before the 1:00 p.m. build window. After 6:00 p.m. it waits for tomorrow. */
export const POST_FROM_HOUR = 11;
export const POST_UNTIL_HOUR = 18;
/** Tell the owner to add more when this many are left. */
export const LOW_QUEUE = 3;
const STALE_MS = 10 * 60_000;
/** Asking X about the account costs money each time, so a post waiting for Premium looks again once an hour. */
const PREMIUM_WAIT_MS = 60 * 60_000;
let premiumAsked = 0;

/** Lagos is one hour ahead of UTC all year. */
export function lagos(now: Date): { day: string; hour: number } {
  const d = new Date(now.getTime() + 60 * 60_000);
  return { day: d.toISOString().slice(0, 10), hour: d.getUTCHours() };
}

/** Posts still to come that may go out on this day, in order. */
export function ready(posts: UpdatePost[], rows: Pick<XPostRow, "postId" | "status">[], on: Record<Need, boolean>, today: string): UpdatePost[] {
  const done = new Set(rows.filter((r) => r.status !== "refused").map((r) => r.postId));
  return posts.filter((p) => !done.has(p.id) && inDates(p, today) && (!p.needs || on[p.needs]));
}

export interface XPostDeps {
  db: Db;
  now?: () => Date;
  fetcher?: typeof fetch;
  notify: (text: string) => Promise<unknown>;
  posts?: UpdatePost[];
  graphic?: (id: string) => Buffer | null;
  on?: Record<Need, boolean>;
}

const title = (p: UpdatePost) => p.text.split("\n")[0].slice(0, 120);

/** Tests only: forget when Premium was last looked for. */
export const forgetPremiumWait = () => { premiumAsked = 0; };

/** Saves a fresh sign-in and gives the access token. One caller at a time, because X kills the old refresh token. */
async function signIn(db: Db, fetcher: typeof fetch): Promise<string> {
  return db.transaction(async (tx) => {
    const [a] = await tx.select().from(xAccount).where(eq(xAccount.id, 1)).for("update").limit(1);
    const old = a?.refreshEnc ? decryptToken(a.refreshEnc, X_TOKEN_PURPOSE) : null;
    if (!old) throw new XError(401, "the X sign-in can't be read", true);
    const t = await refreshX(old, fetcher);
    await tx.update(xAccount).set({ refreshEnc: encryptToken(t.refreshToken, X_TOKEN_PURPOSE), updatedAt: new Date() }).where(eq(xAccount.id, 1));
    return t.accessToken;
  });
}

export type XTick = "off" | "waiting" | "done_today" | "stuck" | "nothing" | "problem" | "refused" | "unclear" | "sent";

/** Called every few minutes. Posts at most once a Lagos day, however often or by how many workers it is called. */
export async function xPostTick(deps: XPostDeps): Promise<XTick> {
  const { db, notify, fetcher = fetch } = deps;
  const now = (deps.now ?? (() => new Date()))();
  const { day, hour } = lagos(now);
  const [account] = await db.select().from(xAccount).where(eq(xAccount.id, 1)).limit(1);
  if (!account?.posting || !account.refreshEnc || !xConfig()) return "off";

  /** The same problem is told once a day. It counts as told only once Telegram has it. */
  const tell = async (what: string, text: string) => {
    const key = `${day}:${what}`;
    const [a] = await db.select({ last: xAccount.lastAlert }).from(xAccount).where(eq(xAccount.id, 1)).limit(1);
    if (a?.last === key) return;
    if ((await notify(text)) !== false) await db.update(xAccount).set({ lastAlert: key }).where(eq(xAccount.id, 1));
  };

  // A worker that stopped mid-post leaves "sending": nobody knows whether X has it.
  await db.update(xPosts).set({ status: "unclear", error: "GoodBuild restarted while posting" }).where(and(eq(xPosts.status, "sending"), lt(xPosts.createdAt, new Date(now.getTime() - STALE_MS))));
  const rows = await db.select().from(xPosts);
  if (rows.some((r) => r.status === "sending")) return "waiting";
  const stuck = rows.find((r) => r.status === "unclear");
  if (stuck) {
    await tell("unclear", `Daily X posts are paused. I can't tell if "${stuck.postId}" went out (${stuck.error ?? "no answer from X"}).\nLook at https://x.com/${X_USERNAME}, then say which on https://goodbuildit.xyz/hackathon/admin/x-posts`);
    return "stuck";
  }
  if (rows.some((r) => r.day === day)) return "done_today";
  if (hour < POST_FROM_HOUR || hour >= POST_UNTIL_HOUR) return "waiting";

  const on = deps.on ?? (await whatIsOn(db));
  const queue = ready(deps.posts ?? loadPosts(), rows, on, day);
  const next = queue[0];
  if (!next) {
    await tell("empty", "No X post today: the list is empty. Ask Claude for new ones in docs/updates.");
    return "nothing";
  }
  const png = (deps.graphic ?? readGraphic)(next.id);
  if (!png) {
    await tell("graphic", `No X post today: "${next.id}" has no graphic.`);
    return "problem";
  }

  if (now.getTime() - premiumAsked < PREMIUM_WAIT_MS && now.getTime() >= premiumAsked && xLength(next.text) > SHORT_LIMIT) return "problem";

  // Nothing here can put anything on X, so a failure is safe to try again in a few minutes.
  let accessToken: string;
  let mediaId: string;
  try {
    accessToken = await signIn(db, fetcher);
    const me = await getMe(accessToken, fetcher);
    if (me.username.toLowerCase() !== X_USERNAME) {
      // Told first: once posting is off, nothing here runs again to repeat it. The owner page says it too.
      await tell("account", `Daily X posts are off: the connected account is @${me.username}, not @${X_USERNAME}. Nothing was posted. Connect the right one on https://goodbuildit.xyz/hackathon/admin/x-posts`);
      await db.update(xAccount).set({ posting: false, username: me.username }).where(eq(xAccount.id, 1));
      return "problem";
    }
    if (!me.premium && xLength(next.text) > SHORT_LIMIT) {
      premiumAsked = now.getTime();
      await tell("premium", `No X post yet: "${next.id}" is longer than ${SHORT_LIMIT} characters and @${X_USERNAME} has no X Premium. It goes out by itself once Premium is on.`);
      return "problem";
    }
    mediaId = await uploadImage(accessToken, png, fetcher);
  } catch (e) {
    const x = e instanceof XError ? e : null;
    if (x && x.certain && (x.status === 400 || x.status === 401)) await tell("signin", `X didn't accept our sign-in (${x.message}). Press Connect X again on https://goodbuildit.xyz/hackathon/admin/x-posts`);
    else await tell("before", `The X post hasn't gone out yet: ${(e as Error).message}. I keep trying until 6:00 p.m. today.`);
    return "problem";
  }

  // From here on X may have it. The row comes first, and only one worker can make it.
  const [claim] = await db.insert(xPosts).values({ postId: next.id, day, status: "sending", createdAt: now }).onConflictDoNothing().returning();
  if (!claim) return "waiting";
  let tweetId: string;
  try {
    tweetId = await createPost(accessToken, { text: next.text, mediaId, aiArt: next.aiArt, key: `goodbuild-${next.id}-${claim.id}` }, fetcher);
  } catch (e) {
    const certain = e instanceof XError && e.certain;
    const error = (e as Error).message.slice(0, 500);
    await db.update(xPosts).set({ status: certain ? "refused" : "unclear", error }).where(eq(xPosts.id, claim.id));
    if (certain) await tell("refused", `X refused today's post, "${next.id}": ${error}. It is not on X. I'll try again tomorrow, or press Try again today on https://goodbuildit.xyz/hackathon/admin/x-posts`);
    else await tell("unclear", `X didn't clearly answer about today's post, "${next.id}": ${error}. Posts are paused so it can't go out twice.\nLook at https://x.com/${X_USERNAME}, then say which on https://goodbuildit.xyz/hackathon/admin/x-posts`);
    return certain ? "refused" : "unclear";
  }
  await db.update(xPosts).set({ status: "sent", tweetId, error: null }).where(eq(xPosts.id, claim.id));
  const left = queue.slice(1);
  await notify([`Posted on X: ${title(next)}\n${postUrl(tweetId)}`, left[0] ? `Tomorrow: ${title(left[0])}` : "", left.length <= LOW_QUEUE ? `Only ${left.length} left. Ask Claude for more in docs/updates.` : ""].filter(Boolean).join("\n\n"));
  return "sent";
}

/** What the owner page shows. */
export async function xPostsOverview(db: Db, now = new Date()) {
  const [[account], rows, on] = await Promise.all([db.select().from(xAccount).where(eq(xAccount.id, 1)).limit(1), db.select().from(xPosts), whatIsOn(db)]);
  const posts = loadPosts();
  const { day } = lagos(now);
  const queue = ready(posts, rows, on, day);
  const byId = new Map(rows.filter((r) => r.status !== "refused").map((r) => [r.postId, r]));
  return {
    configured: xConfig() !== null,
    connected: account?.refreshEnc ? account.username : null,
    posting: Boolean(account?.posting),
    refusedToday: rows.find((r) => r.status === "refused" && r.day === day)?.error ?? null,
    unclear: rows.find((r) => r.status === "unclear")?.postId ?? null,
    queue: queue.map((p) => ({ id: p.id, text: p.text })),
    waiting: posts.filter((p) => !byId.has(p.id) && !queue.includes(p)).map((p) => ({ id: p.id, text: p.text, why: p.needs && !on[p.needs] ? `Waits until ${NEED_WORDS[p.needs]}.` : p.from && day < p.from ? `Waits until ${p.from}.` : `Its last day was ${p.until}.` })),
    sent: rows.filter((r) => r.status === "sent" || r.status === "skipped").sort((a, b) => b.id - a.id).map((r) => ({ id: r.postId, day: r.day, url: r.tweetId ? postUrl(r.tweetId) : null, skipped: r.status === "skipped" })),
  };
}
export type XPostsOverview = Awaited<ReturnType<typeof xPostsOverview>>;

export type XPostAction = { action: "start" | "stop" | "retry" } | { action: "skip" | "unskip"; id: string } | { action: "was_posted" | "was_not_posted" };

/** The owner's buttons. */
export async function xPostAct(db: Db, a: XPostAction, now = new Date()): Promise<void> {
  if (a.action === "start" || a.action === "stop") {
    await db.update(xAccount).set({ posting: a.action === "start", lastAlert: null, updatedAt: now }).where(eq(xAccount.id, 1));
  } else if (a.action === "retry") {
    await db.delete(xPosts).where(and(eq(xPosts.status, "refused"), eq(xPosts.day, lagos(now).day)));
    await db.update(xAccount).set({ lastAlert: null }).where(eq(xAccount.id, 1));
  } else if (a.action === "was_posted") {
    await db.update(xPosts).set({ status: "sent", error: null }).where(eq(xPosts.status, "unclear"));
  } else if (a.action === "was_not_posted") {
    await db.update(xPosts).set({ status: "refused" }).where(eq(xPosts.status, "unclear"));
  } else if (a.action === "skip") {
    if (loadPosts().some((p) => p.id === a.id)) await db.insert(xPosts).values({ postId: a.id, status: "skipped" }).onConflictDoNothing();
  } else if (a.action === "unskip") {
    await db.delete(xPosts).where(and(eq(xPosts.postId, a.id), eq(xPosts.status, "skipped")));
  }
}

/** Keeps a new sign-in. Only @goodbuildit is ever kept. Posting stays as it was: off the first time. */
export async function saveXAccount(db: Db, me: { id: string; username: string }, refreshToken: string): Promise<boolean> {
  if (me.username.toLowerCase() !== X_USERNAME) return false;
  const values = { xUserId: me.id, username: me.username, refreshEnc: encryptToken(refreshToken, X_TOKEN_PURPOSE), lastAlert: null, updatedAt: new Date() };
  await db.insert(xAccount).values({ id: 1, ...values }).onConflictDoUpdate({ target: xAccount.id, set: values });
  return true;
}
