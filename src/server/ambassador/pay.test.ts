// @vitest-environment node
import { randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { keccak256, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

vi.mock("server-only", () => ({}));

import { createTestDb, type Db } from "@/server/db/client";
import { ambassadorEarnings, ambassadorPayouts } from "@/server/db/ambassador-schema";
import { dailyRewards } from "@/server/db/daily-build-schema";
import { referrals } from "@/server/db/referral-schema";
import { users } from "@/server/db/schema";
import { appSettings } from "@/server/db/settings-schema";
import type { RewardChain } from "@/server/daily-build/payout";
import type { PayDeps } from "@/server/daily-build/service";

import { payReferral, referralPayKey, referralPaySummary, sweepReferralPay } from "./pay";

const signer = privateKeyToAccount(generatePrivateKey());
const rewardSigner = { address: signer.address, signTransaction: (tx: Parameters<typeof signer.signTransaction>[0]) => signer.signTransaction(tx) };

let db: Db;
beforeEach(async () => {
  db = await createTestDb();
  await db.insert(appSettings).values({ key: "daily_rewards", value: "on" }).onConflictDoUpdate({ target: appSettings.key, set: { value: "on" } });
});

function chain(): RewardChain & { sent: Hex[] } {
  const sent: Hex[] = [];
  return {
    sent,
    pendingNonce: async () => 3,
    fees: async () => ({ maxFeePerGas: BigInt(25e9), maxPriorityFeePerGas: BigInt(1e9) }),
    broadcast: async (raw) => (sent.push(raw), keccak256(raw)),
    status: async () => "success",
  };
}
const deps = (env: Record<string, string> = {}) => ({ signer: rewardSigner, chain: chain(), price: async () => 0.15, env: { DAILY_BUILD: "on", ...env } }) as PayDeps & { chain: ReturnType<typeof chain> };

const addr = () => `0x${randomUUID().replaceAll("-", "").padEnd(40, "1").slice(0, 40)}`;
async function person() {
  const wallet = privateKeyToAccount(generatePrivateKey()).address.toLowerCase();
  const [u] = await db.insert(users).values({ wallet, goodidRoot: addr() }).returning();
  return u;
}
/** An inviter with `n` friends who already qualified. */
async function inviterWith(n: number) {
  const a = await person();
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const b = await person();
    const [r] = await db.insert(referrals).values({ referrerUserId: a.id, refereeUserId: b.id }).returning();
    const [e] = await db.insert(ambassadorEarnings).values({ referralId: r.id, userId: a.id, root: b.goodidRoot! }).returning();
    ids.push(e.id);
  }
  return { a, ids };
}

describe("automatic referral pay (D217)", () => {
  it("pays ₦300 of G$ to the inviter's wallet, once per friend", async () => {
    const { a, ids } = await inviterWith(1);
    const d = deps();
    const first = await payReferral(db, ids[0], d);
    expect(first.status).toBe("confirmed");
    expect(first.naira).toBe(300);
    expect(first.amountGd).toBe(2000); // ₦300 at ₦0.15 per G$
    const again = await payReferral(db, ids[0], d);
    expect(again.status).toBe("confirmed");
    expect(d.chain.sent).toHaveLength(1);
    const [row] = await db.select().from(dailyRewards).where(eq(dailyRewards.idempotencyKey, referralPayKey(ids[0])));
    expect(row.kind).toBe("referral");
    expect(row.wallet).toBe(a.wallet);
    expect(row.userId).toBe(a.id);
    expect(await referralPaySummary(db, a.id)).toMatchObject({ payNaira: 300, sentNaira: 300, sentGd: 2000, sentCount: 1, waitingCount: 0 });
  });

  it("waits while G$ rewards are paused, then the sweep pays it", async () => {
    const { a, ids } = await inviterWith(1);
    await db.update(appSettings).set({ value: "off" }).where(eq(appSettings.key, "daily_rewards"));
    expect((await payReferral(db, ids[0], deps())).reason).toBe("rewards_off");
    expect((await referralPaySummary(db, a.id)).waitingCount).toBe(1);
    await db.update(appSettings).set({ value: "on" }).where(eq(appSettings.key, "daily_rewards"));
    expect(await sweepReferralPay(db, deps(), { userId: a.id })).toMatchObject({ paid: 1 });
    expect((await referralPaySummary(db, a.id)).waitingCount).toBe(0);
  });

  it("pays one inviter for at most REFERRAL_PAY_DAILY_MAX friends a day, and holds to the day total and budget", async () => {
    const { ids } = await inviterWith(3);
    const capped = deps({ REFERRAL_PAY_DAILY_MAX: "2" });
    expect((await payReferral(db, ids[0], capped)).status).toBe("confirmed");
    expect((await payReferral(db, ids[1], capped)).status).toBe("confirmed");
    expect((await payReferral(db, ids[2], capped)).reason).toBe("referral_daily_max");

    const other = await inviterWith(1);
    expect((await payReferral(db, other.ids[0], deps({ REFERRAL_PAY_DAY_FRIENDS: "2" }))).reason).toBe("referral_day_total");
    expect((await payReferral(db, other.ids[0], deps({ REFERRAL_PAY_BUDGET_NAIRA: "700" }))).reason).toBe("referral_budget");
  });

  it("closes requests not yet accepted and pays them at the new rate, but leaves accepted ones for the owner", async () => {
    const { a, ids } = await inviterWith(1);
    const [open] = await db.insert(ambassadorPayouts).values({ userId: a.id, wallet: a.wallet, amountG: 25000 }).returning();
    await db.update(ambassadorEarnings).set({ payoutId: open.id }).where(eq(ambassadorEarnings.id, ids[0]));
    const b = await inviterWith(1);
    const [accepted] = await db.insert(ambassadorPayouts).values({ userId: b.a.id, wallet: b.a.wallet, amountG: 25000, status: "processing" }).returning();
    await db.update(ambassadorEarnings).set({ payoutId: accepted.id }).where(eq(ambassadorEarnings.id, b.ids[0]));

    expect((await payReferral(db, b.ids[0], deps())).reason).toBe("in_payout");
    expect(await sweepReferralPay(db, deps())).toMatchObject({ paid: 1 });
    const [closed] = await db.select().from(ambassadorPayouts).where(eq(ambassadorPayouts.id, open.id));
    expect(closed.status).toBe("rejected");
    const [still] = await db.select().from(ambassadorPayouts).where(eq(ambassadorPayouts.id, accepted.id));
    expect(still.status).toBe("processing");
    expect(await db.select().from(dailyRewards).where(eq(dailyRewards.idempotencyKey, referralPayKey(b.ids[0])))).toHaveLength(0);
  });

  it("pays what is already owed while friend pay is paused, only from the owner's button, and never twice (D263)", async () => {
    const { a } = await inviterWith(3);
    const paused = deps({ REFERRAL_PAY_DAY_FRIENDS: "0" });
    expect(await sweepReferralPay(db, paused, { userId: a.id })).toMatchObject({ paid: 0, reason: "referral_day_total" });
    expect(await sweepReferralPay(db, paused, { limit: 200, alreadyOwed: true })).toMatchObject({ paid: 3, waiting: 0 });
    expect(await sweepReferralPay(db, paused, { limit: 200, alreadyOwed: true })).toMatchObject({ paid: 0, waiting: 0 });
    expect(await db.select().from(dailyRewards).where(eq(dailyRewards.kind, "referral"))).toHaveLength(3);
  });

  it("the owner's button stops at a short wallet and leaves the rest owed (D263)", async () => {
    await inviterWith(3);
    const paused = deps({ REFERRAL_PAY_DAY_FRIENDS: "0" });
    paused.chain.balances = async () => ({ gdWei: BigInt(1), celoWei: BigInt(10) ** BigInt(19) });
    expect(await sweepReferralPay(db, paused, { limit: 200, alreadyOwed: true })).toMatchObject({ paid: 0, waiting: 3, reason: "wallet_low" });
    expect(paused.chain.sent).toHaveLength(0);
  });
});
