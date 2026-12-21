import { describe, expect, it } from "vitest";

import { DAILY_BUILDS } from "@/server/agent/daily-builds";

import { drawProduct, fallbackLine, questTarget, questTypeFor } from "./quests";

describe("quest types (D253)", () => {
  it("follows the 7-day cycle and ends on launch day", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 14, 15, 27].map(questTypeFor)).toEqual(["ship", "own", "play", "move", "connect", "grow", "show", "ship", "show", "ship", "grow"]);
    expect(questTypeFor(28)).toBe("launch");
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
  it("Ship draws an app, Play a game, Own an NFT app", () => {
    expect(drawProduct(DAILY_BUILDS, { ...base, position: 1, doneDays: new Set() })?.product.kind).toBe("app");
    expect(drawProduct(DAILY_BUILDS, { ...base, position: 3, doneDays: new Set() })?.product.kind).toBe("game");
    expect(drawProduct(DAILY_BUILDS, { ...base, position: 2, doneDays: new Set() })?.product.contract).toBe("nft");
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
      expect(drawProduct(DAILY_BUILDS, { root, gdDay: "x", position: 29, doneDays: done })).toBeNull();
    }
  });
  it("falls back to any unused product when the type's own kind is used up", () => {
    const apps = new Set(DAILY_BUILDS.filter((b) => b.kind === "app").map((b) => b.day));
    const d = drawProduct(DAILY_BUILDS, { ...base, position: 8, doneDays: apps });
    expect(d?.product.kind).toBe("game");
  });
});

describe("fallbackLine", () => {
  it("promises only what the drawn product is", () => {
    expect(fallbackLine("own", { kind: "app", contract: "nft" })).toMatch(/NFT/);
    expect(fallbackLine("own", { kind: "game", contract: undefined })).toBe("Own quests open soon. Today, build this one to keep your streak.");
    expect(fallbackLine("grow")).toBe("Grow quests open soon. Today, build this one to keep your streak.");
  });
});
