// @vitest-environment node
import { randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getAddress, keccak256, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

vi.mock("server-only", () => ({}));

import { scriptedModel } from "@/server/agent/fake-model";
import { createTestDb, type Db } from "@/server/db/client";
import { dailyCompletions, dailyFollowClaims, dailyRewards, dailyVotes } from "@/server/db/daily-build-schema";
import { flowstateVoters } from "@/server/db/hackathon-schema";
import { users } from "@/server/db/schema";
import { appSettings } from "@/server/db/settings-schema";

import { claimVoteBonus, type BonusDeps } from "./bonus";
import { claimFollowBonus, parseVerdict } from "./follow";
import type { RewardChain } from "./payout";
import { dailyStatus } from "./service";

const ENV = { DAILY_BUILD: "on" };
const signer = privateKeyToAccount(generatePrivateKey());
const rewardSigner = { address: signer.address, signTransaction: (tx: Parameters<typeof signer.signTransaction>[0]) => signer.signTransaction(tx) };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 1, 2, 3]);
const PNG2 = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 9, 9, 9]);

let db: Db;
beforeEach(async () => {
  db = await createTestDb();
});

const setSwitch = (value: string) => db.insert(appSettings).values({ key: "daily_rewards", value }).onConflictDoUpdate({ target: appSettings.key, set: { value } });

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

async function person(verified = true) {
  const wallet = privateKeyToAccount(generatePrivateKey()).address.toLowerCase();
  const root = getAddress(`0x${randomUUID().replaceAll("-", "").padEnd(40, "1").slice(0, 40)}`);
  const [u] = await db.insert(users).values({ wallet, displayName: "Tobi", goodidRoot: verified ? root.toLowerCase() : null }).returning({ id: users.id, wallet: users.wallet });
  return { ...u, root: verified ? root : null };
}
const deps = (root: Address | null, extra: Partial<BonusDeps> = {}): BonusDeps & { chain: ReturnType<typeof chain> } => {
  const c = chain();
  return { signer: rewardSigner, chain: c, price: async () => 0.153, env: ENV, readIdentity: async () => ({ root, expiresAt: null }), ...extra } as BonusDeps & { chain: ReturnType<typeof chain> };
};
const vote = (userId: string) => db.insert(flowstateVoters).values({ userId, votedAt: new Date(), txHash: "0xabc" });

describe("the vote bonus", () => {
  it("needs a recorded vote, pays 50 naira once, and a second claim is a no-op", async () => {
    await setSwitch("on");
    const u = await person();
    const d = deps(u.root);
    await expect(claimVoteBonus(db, u, d)).rejects.toMatchObject({ code: "not_voted" });
    await vote(u.id);
    const first = await claimVoteBonus(db, u, d);
    expect(first).toMatchObject({ status: "confirmed", naira: 50, amountGd: Math.round(50 / 0.153) });
    const again = await claimVoteBonus(db, u, d);
    expect(again.status).toBe("confirmed");
    expect(d.chain.sent).toHaveLength(1);
    const rows = await db.select().from(dailyRewards).where(eq(dailyRewards.userId, u.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "vote", completionId: null, idempotencyKey: `daily-bonus:vote:${u.root!.toLowerCase()}`, nonce: 3 });
    // It is part of what the person has earned.
    const status = await dailyStatus(db, u.id, new Date(), ENV);
    expect(status).toMatchObject({ earnedGd: first.amountGd, bonusesClaimed: ["vote"], hasVoted: true });
  });

  it("does not count the automatic FlowState vote of a daily build (D208) as a hackathon vote", async () => {
    await setSwitch("on");
    const u = await person();
    const [c] = await db.insert(dailyCompletions).values({ userId: u.id, root: u.root!.toLowerCase(), gdDay: "2026-12-05", day: 1, wallet: u.wallet, txHash: `0x${"a".repeat(64)}`, streak: 1 }).returning();
    await db.insert(dailyVotes).values({ completionId: c.id, userId: u.id, wallet: u.wallet, gdDay: "2026-12-05", status: "confirmed", txHash: `0x${"b".repeat(64)}` });
    await expect(claimVoteBonus(db, u, deps(u.root))).rejects.toMatchObject({ code: "not_voted" });
    expect((await dailyStatus(db, u.id, new Date(), ENV)).hasVoted).toBe(false);
  });

  it("pays nothing, and records nothing, while rewards are off; the person can claim after they come back", async () => {
    const u = await person();
    await vote(u.id);
    const d = deps(u.root);
    expect(await claimVoteBonus(db, u, d)).toMatchObject({ status: "skipped", reason: "rewards_off" });
    expect(await db.select().from(dailyRewards)).toHaveLength(0);
    await setSwitch("on");
    expect((await claimVoteBonus(db, u, d)).status).toBe("confirmed");
  });

  it("is for verified people only, and counts in the day cap", async () => {
    await setSwitch("on");
    const stranger = await person(false);
    await expect(claimVoteBonus(db, stranger, deps(null))).rejects.toMatchObject({ code: "not_verified" });
    const u = await person();
    await vote(u.id);
    expect(await claimVoteBonus(db, u, deps(u.root, { env: { ...ENV, DAILY_DAY_CAP_GD: "10" } }))).toMatchObject({ status: "skipped", reason: "day_cap" });
  });
});

describe("the rewards wallet's low-balance alert", () => {
  it("fires after a payout when G$ or CELO is under the line, once per 6 hours", async () => {
    await setSwitch("on");
    const alert = vi.fn(async (_text: string) => true);
    const low = { celoWei: BigInt(5e18), gdWei: BigInt(1000) * BigInt(1e18) };
    for (let i = 0; i < 2; i++) {
      const u = await person();
      await vote(u.id);
      const d = deps(u.root, { alert });
      d.chain.balances = async () => low;
      expect((await claimVoteBonus(db, u, d)).status).toBe("confirmed");
    }
    expect(alert).toHaveBeenCalledOnce();
    expect(alert.mock.calls[0][0]).toMatch(/^GoodBuild: rewards wallet low — 1,000 G\$ left\. Top up 0x[0-9a-fA-F]{40}\.$/);
  });
});

describe("the follow-on-X bonus", () => {
  const yes = () => scriptedModel([{ text: '{"follows": true, "handle_seen": "@GoodBuildit", "confidence": "high"}' }]).client;
  const no = () => scriptedModel([{ text: '{"follows": false, "handle_seen": "goodbuildit", "confidence": "high"}' }]).client;

  it("pays 200 naira once when the model says follows, high confidence, @goodbuildit; then never again", async () => {
    await setSwitch("on");
    const u = await person();
    const d = { ...deps(u.root), model: yes() };
    expect(await claimFollowBonus(db, u, PNG, d)).toMatchObject({ status: "confirmed", naira: 200 });
    expect(await claimFollowBonus(db, u, PNG2, d)).toMatchObject({ status: "confirmed" });
    expect(d.chain.sent).toHaveLength(1);
    expect(await db.select().from(dailyRewards).where(eq(dailyRewards.kind, "follow_x"))).toHaveLength(1);
    // The audit row keeps the verdict and a hash, not the picture.
    const [claim] = await db.select().from(dailyFollowClaims).where(eq(dailyFollowClaims.userId, u.id));
    expect(claim).toMatchObject({ status: "verified", verdict: JSON.stringify({ follows: true, handleSeen: "goodbuildit", confidence: "high" }) });
    expect(claim.imageHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("pays nothing when the model says no, the handle differs, or it isn't sure", async () => {
    await setSwitch("on");
    const u = await person();
    const wrong = scriptedModel([{ text: '{"follows": true, "handle_seen": "someoneelse", "confidence": "high"}' }]).client;
    const unsure = scriptedModel([{ text: '{"follows": true, "handle_seen": "goodbuildit", "confidence": "medium"}' }]).client;
    for (const model of [no(), wrong, unsure]) {
      const d = { ...deps(u.root), model };
      expect(await claimFollowBonus(db, u, PNG, d)).toEqual({ status: "rejected" });
      expect(d.chain.sent).toHaveLength(0);
    }
  });

  it("allows 3 tries a day, then asks to come back tomorrow", async () => {
    await setSwitch("on");
    const u = await person();
    for (let i = 0; i < 3; i++) expect((await claimFollowBonus(db, u, PNG, { ...deps(u.root), model: no() })).status).toBe("rejected");
    await expect(claimFollowBonus(db, u, PNG, { ...deps(u.root), model: yes() })).rejects.toMatchObject({ code: "too_many" });
    // A day later the tries are fresh.
    const tomorrow = new Date(Date.now() + 25 * 3_600_000);
    expect((await claimFollowBonus(db, u, PNG, { ...deps(u.root), model: yes(), now: tomorrow })).status).toBe("confirmed");
  });

  it("rejects a file that isn't a png, jpeg or webp, or is over 4 MB, and a non-verified person", async () => {
    await setSwitch("on");
    const u = await person();
    const d = { ...deps(u.root), model: yes() };
    await expect(claimFollowBonus(db, u, new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]), d)).rejects.toMatchObject({ code: "bad_image" });
    const big = new Uint8Array(4 * 1024 * 1024 + 1);
    big.set(PNG);
    await expect(claimFollowBonus(db, u, big, d)).rejects.toMatchObject({ code: "bad_image" });
    await expect(claimFollowBonus(db, u, null, d)).rejects.toMatchObject({ code: "bad_image" });
    const stranger = await person(false);
    await expect(claimFollowBonus(db, stranger, PNG, { ...deps(null), model: yes() })).rejects.toMatchObject({ code: "not_verified" });
  });

  it("with no AI key, keeps the claim for the owner and pays nothing", async () => {
    await setSwitch("on");
    const u = await person();
    const d = { ...deps(u.root), model: null };
    expect(await claimFollowBonus(db, u, PNG, d)).toEqual({ status: "pending" });
    expect(await claimFollowBonus(db, u, PNG, d)).toEqual({ status: "pending" });
    expect(await db.select().from(dailyFollowClaims).where(eq(dailyFollowClaims.status, "pending"))).toHaveLength(1);
    expect(d.chain.sent).toHaveLength(0);
    expect((await dailyStatus(db, u.id, new Date(), ENV)).followPending).toBe(true);
  });

  it("does not count a failed check as a try, and refuses a screenshot someone else already used", async () => {
    await setSwitch("on");
    const a = await person();
    const b = await person();
    const broken = scriptedModel([{ text: "I cannot tell." }]).client;
    expect(await claimFollowBonus(db, a, PNG, { ...deps(a.root), model: broken })).toEqual({ status: "error" });
    expect((await claimFollowBonus(db, a, PNG, { ...deps(a.root), model: yes() })).status).toBe("confirmed");
    expect(await claimFollowBonus(db, b, PNG, { ...deps(b.root), model: yes() })).toEqual({ status: "rejected" });
  });

  it("reads the model's answer strictly", () => {
    expect(parseVerdict('{"follows": true, "handle_seen": "goodbuildit", "confidence": 0.9}')).toMatchObject({ confidence: "high" });
    expect(parseVerdict('{"follows": "yes", "handle_seen": "goodbuildit", "confidence": "high"}')).toBeNull();
    expect(parseVerdict("nope")).toBeNull();
  });
});
