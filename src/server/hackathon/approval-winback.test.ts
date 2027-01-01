import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createTestDb, type Db } from "@/server/db/client";
import { flowstateVoters, hackathonApprovals, hackathonParticipants } from "@/server/db/hackathon-schema";
import { ledgerEntries, users } from "@/server/db/schema";

import { attachApprovalTap, thanksKey, untappedApprovals } from "./approval-winback";
import { approveEntry, saveEntry, saveParticipant } from "./community";

// D250: approvals saved without their on-chain tap get one tap each later, and the first earns a thank-you once.
let db: Db;
beforeEach(async () => {
  db = await createTestDb();
  // Exercise the advertised open phase, regardless of the actual day CI runs.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-20T12:00:00Z"));
});
afterEach(() => { vi.useRealTimers(); });
const wallet = () => `0x${randomUUID().replaceAll("-", "").padEnd(40, "0")}` as `0x${string}`;
const hash = () => `0x${randomUUID().replaceAll("-", "").padEnd(64, "0")}`;

async function user() {
  const u = (await db.insert(users).values({ wallet: wallet() }).returning())[0];
  await saveParticipant(db, u, { email: "builder@example.com" });
  await db.update(hackathonParticipants).set({ flowstate: "voted" }).where(eq(hackathonParticipants.userId, u.id));
  await db.insert(flowstateVoters).values({ userId: u.id, votedAt: new Date(), txHash: "0xabc" });
  return u;
}

async function setup() {
  const owner = await user();
  const voter = await user();
  const root = wallet().toLowerCase();
  const entry = await saveEntry(db, owner, { alias: "B", title: "App", pitch: "A useful app", liveUrl: "https://example.com", sourceUrl: "" });
  const readRoot = async (w: string) => (w === owner.wallet ? null : (root as `0x${string}`));
  return { voter, root, entry, readRoot };
}

it("saves an approval's tap with it, and refuses a tap used twice", async () => {
  const { voter, entry, readRoot, root } = await setup();
  const tap = hash();
  await approveEntry(db, voter, entry.id, readRoot, new Date("2026-12-20"), tap);
  const [row] = await db.select().from(hackathonApprovals);
  expect(row.txHash).toBe(tap.toLowerCase());
  await expect(approveEntry(db, voter, entry.id, readRoot, new Date("2026-12-20"), tap.toUpperCase().replace("0X", "0x"))).rejects.toThrow(/already used/);
  expect(await untappedApprovals(db, root)).toBe(0);
});

it("attaches later taps to the oldest untapped approvals and thanks the person once", async () => {
  const { voter, entry, readRoot, root } = await setup();
  await approveEntry(db, voter, entry.id, readRoot, new Date("2026-12-20"));
  await approveEntry(db, voter, entry.id, readRoot, new Date("2026-12-20"));
  expect(await untappedApprovals(db, root)).toBe(2);

  const first = await attachApprovalTap(db, { userId: voter.id, root, txHash: hash(), env: { APPROVAL_TAP_THANKS_CREDITS: "10" } });
  expect(first).toEqual({ attached: true, left: 1, thanksCredits: 10 });
  const tap = hash();
  const second = await attachApprovalTap(db, { userId: voter.id, root, txHash: tap, env: { APPROVAL_TAP_THANKS_CREDITS: "10" } });
  expect(second).toEqual({ attached: true, left: 0, thanksCredits: 0 });
  // The same tap again, or nothing left to confirm: no change.
  expect(await attachApprovalTap(db, { userId: voter.id, root, txHash: tap })).toMatchObject({ attached: false });
  expect(await attachApprovalTap(db, { userId: voter.id, root, txHash: hash() })).toEqual({ attached: false, left: 0, thanksCredits: 0 });

  const thanks = await db.select().from(ledgerEntries).where(eq(ledgerEntries.idempotencyKey, thanksKey(root)));
  expect(thanks).toHaveLength(1);
  expect(thanks[0].amountMicro).toBe(10 * 10_000);
});
