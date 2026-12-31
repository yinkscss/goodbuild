// @vitest-environment node
import { describe, expect, it } from "vitest";

import { DAILY_BUILDS } from "@/server/agent/daily-builds";
import { PAGE_TEMPLATES } from "@/config/page-template-data";
import { categoryForTemplate, browseApps, directoryHref, parseDirectoryParams, DIRECTORY_PAGE_SIZE } from "./directory";

describe("published app directory", () => {
  const app = (name: string, slug: string, templateId: string | null = null) => ({ name, slug, templateId });
  const rows = [
    app("Custom Money Game", "custom-money-game"),
    app("Unexpected name", "treasury", "daily:savings-circle"),
    app("Jolly Esusu", "jolly-esusu-9f3e", "daily:ajo-ring"),
    app("Tiny Arcades", "tiny-arcades", "daily:brick-breaker"),
    app("Happy Doors", "happy-doors", "daily:next-up"),
  ];

  it("classifies from known catalog metadata, not names or guessed words", () => {
    expect(categoryForTemplate("daily:ajo-ring")).toBe("money");
    expect(categoryForTemplate("daily:brick-breaker")).toBe("games");
    expect(categoryForTemplate("daily:next-up")).toBe("tools");
    expect(categoryForTemplate("daily:boss-bash")).toBe("games");
    expect(categoryForTemplate("daily:future-unknown-id")).toBe("other");
    expect(categoryForTemplate(null)).toBe("other");
    expect(DAILY_BUILDS.every(b => categoryForTemplate(`daily:${b.id}`) !== "other")).toBe(true);
    expect(PAGE_TEMPLATES.every(b => categoryForTemplate(b.id) !== "other")).toBe(true);
  });

  it("keeps newest order, counts categories, and searches name or full slug", () => {
    const result = browseApps(rows, {});
    expect(result.apps.map(a => a.slug)).toEqual(rows.map(a => a.slug));
    expect(result.counts.money).toBe(2);
    expect(result.counts.other).toBe(1);
    expect(browseApps(rows, { category: "money", q: "jolly-esusu" }).apps.map(a => a.slug)).toEqual(["jolly-esusu-9f3e"]);
    expect(browseApps(rows, { q: "TINY" }).apps.map(a => a.slug)).toEqual(["tiny-arcades"]);
    expect(browseApps([...rows, app("Another", "treasury-extra")], { q: "https://treasury.goodbuildit.xyz/" }).apps.map(a => a.slug)).toEqual(["treasury"]);
    expect(browseApps(rows, { category: "other" }).apps.map(a => a.slug)).toEqual(["custom-money-game"]);
  });

  it("paginates thousands of apps without omission or duplication", () => {
    const big = Array.from({ length: 2796 }, (_, i) => app(`App ${String(i).padStart(4,"0")}`, `app-${i}`));
    const pages = Array.from({ length: Math.ceil(big.length / DIRECTORY_PAGE_SIZE) }, (_, i) => browseApps(big, { page: i + 1 }));
    expect(pages[0].apps).toHaveLength(DIRECTORY_PAGE_SIZE);
    expect(new Set(pages.flatMap(p => p.apps.map(a => a.slug))).size).toBe(big.length);
    expect(pages.flatMap(p => p.apps.map(a => a.slug))).toEqual(big.map(a => a.slug));
    expect(browseApps(big, { page: 99999 }).page).toBe(pages.length);
    expect(browseApps(rows, { sort: "name" }).apps.map(a => a.name)).toEqual([...rows.map(a => a.name)].sort());
    expect(browseApps(rows, { q: "unfindable" })).toMatchObject({ total: 0, page: 1, apps: [] });
  });

  it("ignores unsupported filters and bounds untrusted url query values", () => {
    expect(parseDirectoryParams({ category: "unknown", sort: "old", page: "-2", q: [" A ", "B"] })).toEqual({ category: "all", sort: "newest", page: 1, q: "A" });
    expect(parseDirectoryParams({ q: "x".repeat(2000) }).q).toHaveLength(100);
    expect(directoryHref({ category: "money", q: "A&B", sort: "name", page: 2 })).toBe("/apps?q=A%26B&category=money&sort=name&page=2");
    expect(directoryHref({category:"games",page:2},"/stats")).toBe("/stats?category=games&page=2#live-apps");
  });
});
