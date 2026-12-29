// @vitest-environment node
// D278: every post in docs/updates is ready to go out by itself, and no shipped change is forgotten.
import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { createTestDb } from "@/server/db/client";
import { dailyBankSettings } from "@/server/db/daily-build-schema";

import { whatIsOn } from "./needs";
import { loadPosts, LONG_LIMIT, parsePost, readGraphic, SHORT_LIMIT, xLength } from "./posts";

const posts = loadPosts();
const decisions = readFileSync("docs/DECISIONS.md", "utf8");

describe("the posts in docs/updates", () => {
  it("has some, each with its own place in the order", () => {
    expect(posts.length).toBeGreaterThan(0);
    expect(new Set(posts.map((p) => p.order)).size).toBe(posts.length);
  });

  it.each(posts.map((p) => [p.id, p] as const))("%s is ready", (id, p) => {
    expect(xLength(p.text)).toBeLessThanOrEqual(LONG_LIMIT);
    // X folds a long post, so the first paragraph has to make sense alone.
    expect(xLength(p.text.split("\n\n")[0])).toBeLessThanOrEqual(SHORT_LIMIT);
    expect(p.text).not.toMatch(/[—–]/);
    // X forbids automated posts that tag people who didn't ask.
    expect(p.text).not.toMatch(/(^|\s)@\w/);
    const png = readGraphic(id)!;
    expect(png, "graphic.png").not.toBeNull();
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1350]);
    expect(png.length).toBeLessThan(5_000_000);
    for (const d of p.decisions) expect(decisions).toContain(`### ${d}.`);
  });

  it("is inside the release", () => {
    expect(readFileSync(".github/workflows/deploy.yml", "utf8")).toContain('- "docs/updates/**"');
    expect(readFileSync(".dockerignore", "utf8")).toMatch(/^!docs\/updates$/m);
  });
});

describe("nothing shipped is forgotten", () => {
  // From D278 on, each decision either has a post or says why not.
  it("has a post, or a reason, for every decision", () => {
    const announced = new Set(posts.flatMap((p) => p.decisions));
    const sections = decisions.split(/^### (?=D\d+\.)/m).slice(1);
    const forgotten = sections
      .map((s) => ({ id: s.match(/^D\d+/)![0], s }))
      .filter(({ id }) => Number(id.slice(1)) >= 278)
      .filter(({ id, s }) => !announced.has(id) && !/^- \*\*X post:\*\* none, because \S/m.test(s))
      .map(({ id }) => id);
    expect(forgotten, 'Add a post in docs/updates (see its README), or write "- **X post:** none, because ..." in the decision').toEqual([]);
  });
});

describe("what is on", () => {
  it("is all off until it is really switched on, and the top levels need both the bank and their pot", async () => {
    for (const k of ["JARA_PARTNER_KEY", "GITHUB_CLIENT_ID", "DAILY_GROW_FROM"]) vi.stubEnv(k, "");
    const db = await createTestDb();
    const now = new Date("2027-01-05T14:00:00Z");
    expect(await whatIsOn(db, now)).toEqual({ "reward-bank": false, "top-levels": false, airtime: false, github: false, "cash-out-780": true, "grow-days": false });
    await db.insert(dailyBankSettings).values({ id: 1, startDay: "2026-12-23", bankGd: 100_000, potGd: 0 });
    vi.stubEnv("DAILY_GROW_FROM", "2027-01-06");
    expect(await whatIsOn(db, now)).toMatchObject({ "reward-bank": true, "top-levels": false, "grow-days": false });
    await db.update(dailyBankSettings).set({ potGd: 150_000 });
    vi.stubEnv("DAILY_GROW_FROM", "2027-01-05");
    vi.stubEnv("DAILY_CASHOUT_MIN_NAIRA", "1000");
    expect(await whatIsOn(db, now)).toMatchObject({ "top-levels": true, "grow-days": true, "cash-out-780": false });
  });
});

describe("reading a post", () => {
  it("refuses a setting it doesn't know, so a typo can't let one out early", () => {
    expect(() => parsePost("x", "---\norder: 1\ndecisions: none\nneed: airtime\n---\nHello")).toThrow();
    // Daniel's hard rule (29 Dec 2026): no post carries X's "Made with AI" label, so there is no setting for it.
    expect(() => parsePost("x", "---\norder: 1\ndecisions: none\nai_art: yes\n---\nHello")).toThrow();
    expect(parsePost("x", "---\norder: 1\ndecisions: D1, D2\nneeds: airtime\n---\nHello\n")).toMatchObject({ text: "Hello", decisions: ["D1", "D2"], needs: "airtime" });
  });
  it("counts naira signs and emoji as two", () => expect(xLength("₦5 é 👍")).toBe(8));
  it("never reads outside the folder", () => expect(readGraphic("../../public/brand")).toBeNull());
});
