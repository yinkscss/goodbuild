// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ShareCard } from "@/server/share";

const card = vi.hoisted(() => ({ current: null as ShareCard | null }));
vi.mock("@/server/share-card", () => ({ cachedShareCard: vi.fn(async () => card.current) }));
// The page's body reads the session and database; only its metadata and image are tested here.
vi.mock("@/server/auth/http", () => ({ currentSession: vi.fn() }));
vi.mock("@/server/db/client", () => ({ getDb: vi.fn() }));

const { generateMetadata } = await import("./page");
const { default: Image, size, contentType } = await import("./opengraph-image");

const params = Promise.resolve({ code: "AAAAAAAAAAAA" });

beforeEach(() => {
  card.current = null;
});

describe("a share link's preview (D243)", () => {
  it("names the app and its creator in og:title and the X card", async () => {
    card.current = { name: "Club tip jar", creator: "Ada", isGame: false };
    const meta = await generateMetadata({ params });
    expect(meta.title).toBe("Club tip jar by Ada");
    expect(meta.openGraph).toMatchObject({ title: "Club tip jar by Ada", url: "/s/AAAAAAAAAAAA" });
    expect(meta.twitter).toMatchObject({ card: "summary_large_image", title: "Club tip jar by Ada" });
    expect(meta.robots).toEqual({ index: false });
  });

  it("falls back to the generic title once the link stops", async () => {
    const meta = await generateMetadata({ params });
    expect(meta.title).toBe("Shared app · GoodBuild");
    expect(meta.openGraph).toMatchObject({ title: "Shared app · GoodBuild" });
    expect(JSON.stringify(meta)).not.toContain("Club tip jar");
  });

  it("draws a 1200×630 PNG for a live link and a stopped one", async () => {
    expect(size).toEqual({ width: 1200, height: 630 });
    expect(contentType).toBe("image/png");
    for (const current of [{ name: "Ọja Àgbẹ̀ market", creator: "Tunde", isGame: false }, null]) {
      card.current = current;
      const res = await Image({ params });
      const bytes = new Uint8Array(await res.arrayBuffer());
      expect([...bytes.slice(1, 4)].map((b) => String.fromCharCode(b)).join("")).toBe("PNG");
      expect(bytes.length).toBeGreaterThan(10_000);
    }
  });
});
