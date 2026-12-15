import { describe, expect, it } from "vitest";

import { GENERIC_SHARE_DESCRIPTION, GENERIC_SHARE_TITLE, shareCardTag, shareCardText, shareNameSize, sharePath, shortName } from "./share";

describe("share link previews (D243)", () => {
  it("names the app and its creator", () => {
    expect(shareCardText({ name: "Club tip jar", creator: "Ada", isGame: false })).toEqual({
      title: "Club tip jar by Ada",
      description: "Ada built this app on GoodBuild. Try it, then remix your own copy and put it live on Celo.",
    });
  });

  it("says game for a game, and leaves the creator out when they have no display name", () => {
    expect(shareCardText({ name: "Lane racer", creator: null, isGame: true })).toEqual({
      title: "Lane racer",
      description: "A game built on GoodBuild. Try it, then remix your own copy and put it live on Celo.",
    });
  });

  it("falls back to the generic card for a stopped or unknown link", () => {
    expect(shareCardText(null)).toEqual({ title: GENERIC_SHARE_TITLE, description: GENERIC_SHARE_DESCRIPTION });
    expect(GENERIC_SHARE_TITLE).toBe("Shared app · GoodBuild");
  });

  it("keeps long or blank names short and readable", () => {
    const long = shortName(`  My ${"very ".repeat(30)}long\napp  `);
    expect(long.length).toBe(80);
    expect(long.endsWith("…")).toBe(true);
    expect(shareCardText({ name: "   ", creator: null, isGame: false }).title).toBe("An app");
  });

  it("shrinks the image's type for longer names", () => {
    expect(shareNameSize("Tip jar")).toBeGreaterThan(shareNameSize("A much longer app name here"));
    expect(shareNameSize("x".repeat(80))).toBe(44);
  });

  it("tags each link's cached card on its own", () => {
    expect(shareCardTag("AAAAAAAAAAAA")).toBe("share-card:AAAAAAAAAAAA");
    expect(sharePath("AAAAAAAAAAAA")).toBe("/s/AAAAAAAAAAAA");
  });
});
