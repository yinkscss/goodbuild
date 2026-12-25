import { describe, expect, it } from "vitest";

import { DAILY_BUILDS } from "@/server/agent/daily-builds";

import { roundEnd, roundOf } from "@/lib/daily/quest-types";

import { drawProduct, fallbackLine, questTarget, questTypeFor } from "./quests";

describe("quest types (D253)", () => {
  it("follows the 7-day cycle and ends on launch day", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 14, 15, 27].map(questTypeFor)).toEqual(["ship", "own", "play", "move", "connect", "grow", "show", "ship", "show", "ship", "grow"]);
    expect(questTypeFor(28)).toBe("launch");
    // The second 28 days go the same way (D267).
    expect([29, 30, 35, 36, 55, 56, 57].map(questTypeFor)).toEqual(["ship", "own", "show", "ship", "grow", "launch", "ship"]);
    expect([1, 28, 29, 56, 57].map(roundOf)).toEqual([1, 1, 2, 2, 3]);
    expect([28, 29, 57].map((d) => roundEnd(d, 78))).toEqual([28, 56, 78]);
  });
  it("Grow and Show targets rise with the week; launch is 20", () => {
    expect([6, 13, 20, 27].map((d) => questTarget(questTypeFor(d), d))).toEqual([3, 5, 8, 10]);
    expect([7, 14, 21].map((d) => questTarget("show", d))).toEqual([3, 5, 8]);
    expect(questTarget("launch", 28)).toBe(20);
    expect(questTarget("ship", 1)).toBeNull();
  });
});

describe("drawProduct", () => {
  const base = { root: "0xabc", gdDay: "2026-12-21" };
  it("is the same for the same person and day", () => {
    const a = drawProduct(DAILY_BUILDS, { ...base, position: 1, doneDays: new Set() });
    const b = drawProduct(DAILY_BUILDS, { ...base, position: 1, doneDays: new Set() });
    expect(a?.product.id).toBe(b?.product.id);
  });
  it("draws one of the 50 quest apps made for the day's type", () => {
    expect(DAILY_BUILDS.filter((b) => b.quest)).toHaveLength(50);
    for (let position = 1; position <= 28; position++) {
      const d = drawProduct(DAILY_BUILDS, { ...base, position, doneDays: new Set() })!;
      if (d.type === "play") expect(d.product.quest === "play" || d.product.kind === "game").toBe(true);
      else expect(d.product.quest).toBe(d.type);
    }
  });
  it("with the quest apps off, Ship draws an app, Play a game, Own an NFT app from the first 28", () => {
    const old = { ...base, doneDays: new Set<number>(), questApps: false };
    expect(drawProduct(DAILY_BUILDS, { ...old, position: 1 })?.product.kind).toBe("app");
    expect(drawProduct(DAILY_BUILDS, { ...old, position: 3 })?.product.kind).toBe("game");
    expect(drawProduct(DAILY_BUILDS, { ...old, position: 2 })?.product.contract).toBe("nft");
    for (let position = 1; position <= 28; position++) expect(drawProduct(DAILY_BUILDS, { ...old, position })!.product.day).toBeLessThanOrEqual(28);
  });
  it("never repeats a product across a whole 28 days, and every day has one", () => {
    for (const root of ["0x1", "0x2", "0x3", "0xdead"]) {
      const done = new Set<number>();
      for (let position = 1; position <= 28; position++) {
        const d = drawProduct(DAILY_BUILDS, { root, gdDay: `day-${position}`, position, doneDays: done });
        expect(d).not.toBeNull();
        expect(done.has(d!.product.day)).toBe(false);
        done.add(d!.product.day);
      }
      expect(done.size).toBe(28);
      expect(drawProduct(DAILY_BUILDS, { root, gdDay: "x", position: 29, doneDays: new Set(DAILY_BUILDS.map((b) => b.day)) })).toBeNull();
    }
  });
  it("never repeats a product across 56 days, with the quest apps on or off (D267)", () => {
    for (const questApps of [true, false])
      for (const root of ["0x1", "0x2", "0x3"]) {
        const done = new Set<number>();
        for (let position = 1; position <= 56; position++) {
          const d = drawProduct(DAILY_BUILDS, { root, gdDay: `day-${position}`, position, doneDays: done, questApps })!;
          expect(done.has(d.product.day)).toBe(false);
          done.add(d.product.day);
        }
        expect(done.size).toBe(56);
      }
  });
  it("falls back to any unused product when the type's own kind is used up", () => {
    const apps = new Set(DAILY_BUILDS.filter((b) => b.kind === "app").map((b) => b.day));
    expect(drawProduct(DAILY_BUILDS, { ...base, position: 8, doneDays: apps })?.product.kind).toBe("game");
    // Launch day's own app stays out of every other day until nothing else is left.
    const all = new Set(DAILY_BUILDS.filter((b) => b.quest !== "launch").map((b) => b.day));
    expect(drawProduct(DAILY_BUILDS, { ...base, position: 8, doneDays: all })?.product.quest).toBe("launch");
  });
});

describe("fallbackLine", () => {
  it("promises only what the drawn product is", () => {
    expect(fallbackLine("own", { kind: "app", contract: "nft" })).toMatch(/NFT/);
    expect(fallbackLine("own", { kind: "game", contract: undefined })).toBe("Own quests open soon. Today, build this one to keep your streak.");
    expect(fallbackLine("grow")).toBe("Grow quests open soon. Today, build this one to keep your streak.");
  });
});
