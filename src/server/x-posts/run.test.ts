// @vitest-environment node
// D278: one post a day on X, never twice, never from the wrong account, and it stops when it isn't sure. X is a stand-in here.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { createTestDb, type Db } from "@/server/db/client";
import { xAccount, xPosts } from "@/server/db/x-posts-schema";
import { decryptToken } from "@/server/github/crypto";

import type { Need, UpdatePost } from "./posts";
import { forgetPremiumWait, lagos, saveXAccount, X_TOKEN_PURPOSE, xPostAct, xPostTick, type XPostDeps } from "./run";

const at = (iso: string) => new Date(iso);
const TEN = at("2027-01-05T10:00:00Z"); // 11:00 a.m. in Lagos
const NEXT_DAY = at("2027-01-06T10:00:00Z");
const allOn: Record<Need, boolean> = { "reward-bank": true, "top-levels": true, airtime: true, github: true, "cash-out-780": true, "grow-days": true };
const post = (id: string, over: Partial<UpdatePost> = {}): UpdatePost => ({ id, text: `${id} words`, order: 1, decisions: [], aiArt: true, ...over });
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

let db: Db;
let notify: ReturnType<typeof vi.fn<(text: string) => Promise<boolean>>>;

/** X, with a refresh token that works once, as the real one does. */
function fakeX(over: { username?: string; premium?: string | null; create?: () => Response | Promise<Response>; media?: () => Response } = {}) {
  const x = { good: "r0", n: 0, created: [] as { text: string; made_with_ai?: boolean; media: { media_ids: string[] } }[], calls: [] as string[] };
  const fetcher = vi.fn(async (input: unknown, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    x.calls.push(path);
    if (path === "/2/oauth2/token") {
      const sent = new URLSearchParams(String(init?.body)).get("refresh_token");
      if (sent !== x.good) return reply({ error: "invalid_request", error_description: "Value passed for the token was invalid." }, 400);
      x.good = `r${++x.n}`;
      return reply({ access_token: `a${x.n}`, refresh_token: x.good });
    }
    if (path === "/2/users/me") return reply({ data: { id: "9", username: over.username ?? "goodbuildit", ...(over.premium === null ? {} : { subscription_type: over.premium ?? "Basic" }) } });
    if (path === "/2/media/upload") return over.media?.() ?? reply({ data: { id: "77" } });
    if (path === "/2/tweets") {
      if (over.create) return over.create();
      x.created.push(JSON.parse(String(init?.body)));
      return reply({ data: { id: `${1000 + x.created.length}` } }, 201);
    }
    throw new Error(`unexpected ${path}`);
  });
  return { x, fetcher: fetcher as unknown as typeof fetch };
}
const run = (fetcher: typeof fetch, over: Partial<XPostDeps> = {}) =>
  xPostTick({ db, fetcher, notify, now: () => TEN, posts: [post("one"), post("two", { order: 2 })], graphic: () => Buffer.from("png"), on: allOn, ...over });
const rows = () => db.select().from(xPosts);

beforeEach(async () => {
  vi.stubEnv("X_CLIENT_ID", "id");
  vi.stubEnv("X_CLIENT_SECRET", "secret");
  db = await createTestDb();
  forgetPremiumWait();
  notify = vi.fn(async () => true);
  await saveXAccount(db, { id: "9", username: "goodbuildit" }, "r0");
  await xPostAct(db, { action: "start" });
});

describe("one post a day", () => {
  it("posts the next one with its picture, tells X about AI artwork, and tells the owner", async () => {
    const { x, fetcher } = fakeX();
    expect(await run(fetcher)).toBe("sent");
    expect(x.created).toEqual([{ text: "one words", media: { media_ids: ["77"] }, made_with_ai: true }]);
    expect(await rows()).toMatchObject([{ postId: "one", day: "2027-01-05", status: "sent", tweetId: "1001" }]);
    expect(notify.mock.calls[0][0]).toContain("https://x.com/goodbuildit/status/1001");
    expect(notify.mock.calls[0][0]).toContain("Tomorrow: two words");
    expect(notify.mock.calls[0][0]).toContain("Only 1 left");
  });

  it("posts nothing more that day, and the second one the next day with the saved sign-in", async () => {
    const { x, fetcher } = fakeX();
    await run(fetcher);
    expect(await run(fetcher)).toBe("done_today");
    expect(await run(fetcher, { now: () => NEXT_DAY })).toBe("sent");
    expect(x.created.map((c) => c.text)).toEqual(["one words", "two words"]);
    const [a] = await db.select().from(xAccount);
    expect(a.refreshEnc).not.toContain("r2");
    expect(decryptToken(a.refreshEnc!, X_TOKEN_PURPOSE)).toBe("r2");
  });

  it("posts once when two workers run together", async () => {
    const { x, fetcher } = fakeX();
    const done = await Promise.all([run(fetcher), run(fetcher)]);
    expect(done.filter((d) => d === "sent")).toHaveLength(1);
    expect(x.created).toHaveLength(1);
  });

  it("keeps to its hours in Lagos", async () => {
    const { x, fetcher } = fakeX();
    expect(await run(fetcher, { now: () => at("2027-01-05T09:59:00Z") })).toBe("waiting");
    expect(await run(fetcher, { now: () => at("2027-01-05T17:00:00Z") })).toBe("waiting");
    expect(x.calls).toEqual([]);
    expect(lagos(at("2027-01-05T23:30:00Z")).day).toBe("2027-01-06");
  });

  it("does nothing until it is started, or without the X keys", async () => {
    const { x, fetcher } = fakeX();
    await xPostAct(db, { action: "stop" });
    expect(await run(fetcher)).toBe("off");
    await xPostAct(db, { action: "start" });
    vi.stubEnv("X_CLIENT_SECRET", "");
    expect(await run(fetcher)).toBe("off");
    expect(x.calls).toEqual([]);
  });
});

describe("only what is true today", () => {
  it("passes over a post whose feature is off, one past its last day, and a skipped one", async () => {
    const { x, fetcher } = fakeX();
    const posts = [post("levels", { needs: "top-levels" }), post("old", { until: "2027-01-04" }), post("early", { from: "2027-01-06" }), post("no"), post("yes")];
    await db.insert(xPosts).values({ postId: "no", status: "skipped" });
    expect(await run(fetcher, { posts, on: { ...allOn, "top-levels": false } })).toBe("sent");
    expect(x.created.map((c) => c.text)).toEqual(["yes words"]);
  });

  it("tells the owner once a day when there is nothing to post", async () => {
    const { fetcher } = fakeX();
    expect(await run(fetcher, { posts: [] })).toBe("nothing");
    await run(fetcher, { posts: [] });
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("tells again when Telegram didn't take the message", async () => {
    const { fetcher } = fakeX();
    notify.mockResolvedValueOnce(false);
    await run(fetcher, { posts: [] });
    await run(fetcher, { posts: [] });
    expect(notify).toHaveBeenCalledTimes(2);
  });
});

describe("the account", () => {
  it("never keeps or posts to another account, and switches itself off", async () => {
    expect(await saveXAccount(db, { id: "1", username: "boysod_" }, "x")).toBe(false);
    const { x, fetcher } = fakeX({ username: "boysod_" });
    expect(await run(fetcher)).toBe("problem");
    expect(x.created).toEqual([]);
    expect(await rows()).toEqual([]);
    expect(notify.mock.calls[0][0]).toContain("@boysod_");
    expect((await db.select().from(xAccount))[0]).toMatchObject({ posting: false, username: "boysod_" });
  });

  it("holds a long post until the account has Premium, and lets a short one through", async () => {
    const long = [post("long", { text: "a".repeat(281) })];
    const free = fakeX({ premium: "None" });
    expect(await run(free.fetcher, { posts: long })).toBe("problem");
    expect(free.x.created).toEqual([]);
    expect(notify.mock.calls[0][0]).toContain("Premium");
    expect(await run(free.fetcher)).toBe("sent");
  });

  it("asks X about Premium once an hour while it waits, then posts", async () => {
    const long = [post("long", { text: "a".repeat(281) })];
    const { x, fetcher } = fakeX({ premium: "None" });
    await run(fetcher, { posts: long });
    const asked = x.calls.length;
    await run(fetcher, { posts: long, now: () => new Date(TEN.getTime() + 30 * 60_000) });
    expect(x.calls).toHaveLength(asked);
    const paid = fakeX();
    paid.x.good = x.good;
    expect(await run(paid.fetcher, { posts: long, now: () => new Date(TEN.getTime() + 61 * 60_000) })).toBe("sent");
  });

  it("tries a long post when X doesn't say whether there is Premium", async () => {
    const { x, fetcher } = fakeX({ premium: null });
    expect(await run(fetcher, { posts: [post("long", { text: "a".repeat(281) })] })).toBe("sent");
    expect(x.created).toHaveLength(1);
  });

  it("asks for a new sign-in when X refuses the old one", async () => {
    const { x, fetcher } = fakeX();
    x.good = "something else";
    expect(await run(fetcher)).toBe("problem");
    expect(notify.mock.calls[0][0]).toContain("Connect X again");
    expect(await rows()).toEqual([]);
  });
});

describe("when X fails", () => {
  it("tries again after a failed picture, because nothing was posted", async () => {
    const bad = fakeX({ media: () => reply({ detail: "down" }, 503) });
    expect(await run(bad.fetcher)).toBe("problem");
    expect(await rows()).toEqual([]);
    const { fetcher, x } = fakeX();
    x.good = bad.x.good;
    expect(await run(fetcher)).toBe("sent");
  });

  it("stops everything after an unclear answer, until the owner says", async () => {
    const bad = fakeX({ create: () => { throw new Error("timed out"); } });
    expect(await run(bad.fetcher)).toBe("unclear");
    const { fetcher, x } = fakeX();
    x.good = bad.x.good;
    expect(await run(fetcher, { now: () => NEXT_DAY })).toBe("stuck");
    expect(x.created).toEqual([]);
    await xPostAct(db, { action: "was_posted" });
    expect(await run(fetcher, { now: () => NEXT_DAY })).toBe("sent");
    expect(x.created.map((c) => c.text)).toEqual(["two words"]);
  });

  it.each([500, 503, 408, 409])("treats a %i from X as unclear", async (status) => {
    expect(await run(fakeX({ create: () => reply({ title: "?" }, status) }).fetcher)).toBe("unclear");
  });

  it("sends it another day when the owner says it isn't there", async () => {
    const bad = fakeX({ create: () => reply({}, 500) });
    await run(bad.fetcher);
    await xPostAct(db, { action: "was_not_posted" });
    const { fetcher, x } = fakeX();
    x.good = bad.x.good;
    expect(await run(fetcher)).toBe("done_today");
    expect(await run(fetcher, { now: () => NEXT_DAY })).toBe("sent");
    expect(x.created.map((c) => c.text)).toEqual(["one words"]);
  });

  it("treats a worker that stopped mid-post as unclear, not as a reason to post again", async () => {
    await db.insert(xPosts).values({ postId: "one", day: "2027-01-05", status: "sending", createdAt: at("2027-01-05T10:00:00Z") });
    const { fetcher, x } = fakeX();
    expect(await run(fetcher, { now: () => at("2027-01-05T10:05:00Z") })).toBe("waiting");
    expect(await run(fetcher, { now: () => at("2027-01-05T10:11:00Z") })).toBe("stuck");
    expect(x.calls).toEqual([]);
  });

  it("keeps a refused post for later, and the owner can try again the same day", async () => {
    const poor = fakeX({ create: () => reply({ title: "CreditsDepleted", detail: "Your account has no credits." }, 402) });
    expect(await run(poor.fetcher)).toBe("refused");
    expect(notify.mock.calls[0][0]).toContain("no credits");
    const { fetcher, x } = fakeX();
    x.good = poor.x.good;
    expect(await run(fetcher)).toBe("done_today");
    await xPostAct(db, { action: "retry" }, TEN);
    expect(await run(fetcher)).toBe("sent");
    expect(x.created.map((c) => c.text)).toEqual(["one words"]);
  });
});
