// @vitest-environment node
import { randomUUID } from "node:crypto";
import { beforeEach, expect, it } from "vitest";

import { createTestDb, type Db } from "@/server/db/client";
import { checkinEvents } from "@/server/db/gas-grant-schema";
import { users } from "@/server/db/schema";
import { CHECKIN_EVENTS_PER_DAY, checkInEventInput, pagePath, recordCheckInEvent } from "./checkin-events";

// D244: D240's check-ins failed silently for two days; every attempt now leaves a row saying where it stopped.
let db: Db;
beforeEach(async () => {
  db = await createTestDb();
});

async function newUser() {
  const [u] = await db.insert(users).values({ wallet: `0x${randomUUID().replaceAll("-", "").padEnd(40, "0")}` }).returning();
  return u!;
}

it("records a skipped check-in with the step it stopped at and the page path", async () => {
  const u = await newUser();
  expect(await recordCheckInEvent(db, u.id, { kind: "approve", outcome: "skipped", step: "fee_cover", page: "/hackathon/projects?p=abc" })).toBe(true);
  const rows = await db.select().from(checkinEvents);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ userId: u.id, kind: "approve", outcome: "skipped", step: "fee_cover", page: "/hackathon/projects" });
});

it("drops reports past the daily cap without failing", async () => {
  const u = await newUser();
  for (let i = 0; i < CHECKIN_EVENTS_PER_DAY; i++) await recordCheckInEvent(db, u.id, { kind: "hello", outcome: "shown" });
  expect(await recordCheckInEvent(db, u.id, { kind: "hello", outcome: "shown" })).toBe(false);
  expect(await db.select().from(checkinEvents)).toHaveLength(CHECKIN_EVENTS_PER_DAY);
  // Another person is not affected.
  expect(await recordCheckInEvent(db, (await newUser()).id, { kind: "hello", outcome: "shown" })).toBe(true);
});

it("accepts only known kinds, outcomes and steps", () => {
  expect(checkInEventInput.safeParse({ kind: "approve", outcome: "confirmed" }).success).toBe(true);
  expect(checkInEventInput.safeParse({ kind: "airdrop", outcome: "confirmed" }).success).toBe(false);
  expect(checkInEventInput.safeParse({ kind: "hello", outcome: "won" }).success).toBe(false);
  expect(checkInEventInput.safeParse({ kind: "hello", outcome: "skipped", step: "elsewhere" }).success).toBe(false);
  expect(checkInEventInput.safeParse({ kind: "hello", outcome: "shown", extra: 1 }).success).toBe(false);
});

it("keeps only a plain path", () => {
  expect(pagePath("/home")).toBe("/home");
  expect(pagePath("/s/abc123#x")).toBe("/s/abc123");
  expect(pagePath("https://evil.example/x")).toBeNull();
  expect(pagePath("/a b")).toBeNull();
  expect(pagePath(null)).toBeNull();
});
