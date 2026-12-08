// @vitest-environment node
// D225: payouts signed but never mined are re-sent, lowest nonce first, so one dropped payout can't hold up the rest.
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { keccak256, type Hex } from "viem";

vi.mock("server-only", () => ({}));

import { signInUser } from "@/server/auth/service";
import { createTestDb, type Db } from "@/server/db/client";
import { dailyRewards } from "@/server/db/daily-build-schema";

import { resendStuckPayouts } from "./resend";

let db: Db;
let userId: string;
const NOW = new Date(Date.UTC(2026, 11, 8, 19, 0, 0));
const OLD = new Date(NOW.getTime() - 10 * 60 * 1000);
let nonce = 1000;

beforeAll(async () => {
  db = await createTestDb();
  const u = await signInUser(db, { wallet: `0x7d${(randomUUID() + randomUUID()).replaceAll("-", "").slice(0, 38)}`, walletKind: "external", attestation: { ageOk: true, notUsPerson: true } });
  userId = u.id;
}, 120_000);

async function signed(createdAt = OLD, withHash = true) {
  const raw = `0x02${randomUUID().replaceAll("-", "")}` as Hex;
  const n = nonce++;
  const [row] = await db
    .insert(dailyRewards)
    .values({ idempotencyKey: `test:${randomUUID()}`, kind: "vote", userId, root: "0xroot", gdDay: "2026-12-08", wallet: "0xw", naira: 50, amountWei: "1", ngnPerGd: "0.15", status: "signed", nonce: n, rawTx: raw, txHash: withHash ? keccak256(raw) : null, createdAt })
    .returning();
  return row;
}

function chain(opts: { mined?: Set<string>; reverted?: Set<string>; refuse?: (raw: Hex) => string | null } = {}) {
  const sent: Hex[] = [];
  return {
    sent,
    broadcast: async (raw: Hex) => {
      const why = opts.refuse?.(raw);
      if (why) throw new Error(why);
      sent.push(raw);
      return keccak256(raw);
    },
    status: async (h: Hex) => (opts.mined?.has(h) ? ("success" as const) : opts.reverted?.has(h) ? ("reverted" as const) : null),
  };
}

const statusOf = async (id: string) => (await db.select().from(dailyRewards).where(eq(dailyRewards.id, id)))[0];

describe("resendStuckPayouts (D225)", () => {
  it("re-sends stuck payouts lowest nonce first and leaves fresh ones to the request sending them", async () => {
    const a = await signed();
    const b = await signed();
    const fresh = await signed(new Date(NOW.getTime() - 30 * 1000));
    const c = chain();
    const r = await resendStuckPayouts(db, c, { now: NOW });
    const ours = c.sent.filter((raw) => [a.rawTx, b.rawTx, fresh.rawTx].includes(raw));
    expect(ours).toEqual([a.rawTx, b.rawTx]);
    expect(r.resent).toBeGreaterThanOrEqual(2);
    await db.update(dailyRewards).set({ status: "confirmed" }).where(inArray(dailyRewards.id, [a.id, b.id, fresh.id]));
  });

  it("records payouts that already landed without sending them again", async () => {
    const a = await signed();
    const b = await signed();
    const c = chain({ mined: new Set([a.txHash!]), reverted: new Set([b.txHash!]) });
    await resendStuckPayouts(db, c, { now: NOW });
    expect(c.sent).not.toContain(a.rawTx);
    expect((await statusOf(a.id)).status).toBe("confirmed");
    expect((await statusOf(b.id)).status).toBe("needs_review");
  });

  it("treats 'already known' as sent, and fills in a missing hash", async () => {
    const a = await signed(OLD, false);
    const r = await resendStuckPayouts(db, chain({ refuse: (raw) => (raw === a.rawTx ? "already known" : null) }), { now: NOW });
    expect(r.failed.find((f) => f.nonce === a.nonce)).toBeUndefined();
    const row = await statusOf(a.id);
    expect(row.status).toBe("signed");
    expect(row.txHash).toBe(keccak256(a.rawTx as Hex));
    await db.update(dailyRewards).set({ status: "confirmed" }).where(eq(dailyRewards.id, a.id));
  });

  it("holds a payout for review when another transaction took its nonce", async () => {
    const a = await signed();
    const r = await resendStuckPayouts(db, chain({ refuse: (raw) => (raw === a.rawTx ? "nonce too low" : null) }), { now: NOW });
    expect(r.failed).toContainEqual({ nonce: a.nonce, error: "nonce used by another transaction" });
    expect(await statusOf(a.id)).toMatchObject({ status: "needs_review", error: "nonce_used" });
  });

  it("reports other refusals and keeps the payout to try again", async () => {
    const a = await signed();
    const r = await resendStuckPayouts(db, chain({ refuse: (raw) => (raw === a.rawTx ? "max fee per gas less than block base fee" : null) }), { now: NOW });
    expect(r.failed.find((f) => f.nonce === a.nonce)?.error).toMatch(/base fee/);
    expect((await statusOf(a.id)).status).toBe("signed");
  });
});
