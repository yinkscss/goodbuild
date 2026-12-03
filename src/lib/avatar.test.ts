import { describe, expect, it } from "vitest";

import { AVATAR_COUNT, avatarFor } from "./avatar";

describe("avatarFor", () => {
  it("gives the same picture for the same wallet, whatever the letter case", () => {
    const a = "0x7a3f9b21e44d0c6a58f2e9d17b3a0c8e5f21c91e";
    expect(avatarFor(a)).toBe(avatarFor(a.toUpperCase().replace("0X", "0x")));
  });
  it("always points at one of the pictures", () => {
    for (let i = 0; i < 50; i++) {
      const m = avatarFor(`0x${i.toString(16).padStart(40, "0")}`).match(/avatar-(\d)\.jpg$/);
      expect(Number(m?.[1])).toBeGreaterThanOrEqual(1);
      expect(Number(m?.[1])).toBeLessThanOrEqual(AVATAR_COUNT);
    }
  });
  it("falls back to the first picture with no wallet", () => {
    expect(avatarFor(null)).toBe("/avatars/avatar-1.jpg");
  });
});
