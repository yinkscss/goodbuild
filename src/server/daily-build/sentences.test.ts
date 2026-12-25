import { describe, expect, it } from "vitest";

import { DAILY_BUILDS } from "@/server/agent/daily-builds";

import { SENTENCES, sentenceFor } from "./sentences";

const slots = (...keys: string[]) => keys.map((key) => ({ key, label: key.toUpperCase(), default: "", prompt: "", files: [] }));

describe("day page sentences", () => {
  it("has a sentence for each of the first 28 products, and every quest app brings its own", () => {
    expect(Object.keys(SENTENCES)).toHaveLength(28);
    for (const b of DAILY_BUILDS) expect(Boolean(b.sentence ?? SENTENCES[b.id]), b.id).toBe(true);
  });

  it("uses a product's own sentence, then this file's, and only when every part is a real slot", () => {
    expect(sentenceFor({ id: "snake", slots: slots("name", "theme", "accent"), sentence: "Mine: {name}." })).toBe("Mine: {name}.");
    expect(sentenceFor({ id: "snake", slots: slots("name", "theme", "accent") })).toBe(SENTENCES.snake);
    expect(sentenceFor({ id: "snake", slots: slots("name", "accent") })).toBe("NAME: {name}. ACCENT: {accent}.");
    expect(sentenceFor({ id: "unknown", slots: slots("name") })).toBe("NAME: {name}.");
  });

  it("names only real slots for every product in the registry", () => {
    for (const b of DAILY_BUILDS) {
      const keys = [...sentenceFor(b).matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
      expect(keys.length).toBeGreaterThan(0);
      for (const k of keys) expect(b.slots.some((s) => s.key === k)).toBe(true);
    }
  });
});
