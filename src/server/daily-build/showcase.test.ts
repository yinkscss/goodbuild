// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";

vi.mock("server-only", () => ({}));

import { signInUser } from "@/server/auth/service";
import { createTestDb } from "@/server/db/client";
import { dailyCompletions } from "@/server/db/daily-build-schema";
import { publications } from "@/server/db/publish-schema";
import { projects } from "@/server/db/schema";

import { addToShowcase, latestShowcase } from "./showcase";

describe("the public showcase", () => {
  it("shows the builder's own day, not the product's number, whatever the clock's precision", async () => {
    const db = await createTestDb();
    const user = await signInUser(db, { wallet: "0xabc", walletKind: "external", attestation: { ageOk: true, notUsPerson: true } });
    const add = async (day: number, templateId: string, gdDay: string) => {
      const [p] = await db.insert(projects).values({ ownerId: user.id, name: templateId, chainId: 42220, templateId }).returning();
      await db.insert(dailyCompletions).values({ userId: user.id, root: "0xroot", gdDay, day, projectId: p.id, wallet: "0xabc", txHash: "0x" + day, streak: 1 });
      await db.insert(publications).values({ projectId: p.id, slug: templateId.replace(":", "-"), versionNumber: 1 });
      return p.id;
    };
    const first = await add(43, "daily:four-up", "2026-12-24");
    const second = await add(31, "daily:fan-club", "2026-12-25");
    // Postgres keeps microseconds that a JavaScript date loses.
    await db.execute(sql`update daily_completions set created_at = '2026-12-24 10:00:00.123456+00' where day = 43`);
    expect((await addToShowcase(db, user, first)).description).toMatch(/^Day 1 of my/);
    expect((await addToShowcase(db, user, second)).description).toMatch(/^Day 2 of my/);
    expect(Object.fromEntries((await latestShowcase(db)).map((e) => [e.name, e.day]))).toEqual({ "daily:four-up": 1, "daily:fan-club": 2 });
  });
});
