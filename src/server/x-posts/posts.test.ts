// @vitest-environment node
// D278: every post in docs/updates is ready to go out by itself, and no shipped change is forgotten.
import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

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

describe("reading a post", () => {
  it("refuses a setting it doesn't know, so a typo can't let one out early", () => {
    expect(() => parsePost("x", "---\norder: 1\ndecisions: none\nai_art: no\nneed: airtime\n---\nHello")).toThrow();
    expect(parsePost("x", "---\norder: 1\ndecisions: D1, D2\nai_art: no\nneeds: airtime\n---\nHello\n")).toMatchObject({ text: "Hello", decisions: ["D1", "D2"], needs: "airtime", aiArt: false });
  });
  it("counts naira signs and emoji as two", () => expect(xLength("₦5 é 👍")).toBe(8));
  it("never reads outside the folder", () => expect(readGraphic("../../public/brand")).toBeNull());
});
