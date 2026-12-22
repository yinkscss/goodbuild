// @vitest-environment node
import { randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getAddress, keccak256, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

vi.mock("server-only", () => ({}));

import { scriptedModel } from "@/server/agent/fake-model";
import { gdDayKey, gdDayStart } from "@/server/credits/free-grants";
import { createTestDb, type Db } from "@/server/db/client";
import { dailyFollowClaims, dailyRewards } from "@/server/db/daily-build-schema";
import { hackathonEntries } from "@/server/db/hackathon-schema";
import { publications } from "@/server/db/publish-schema";
import { projects, users } from "@/server/db/schema";
import { HACKATHON_ID } from "@/server/hackathon/ids";
import { appSettings } from "@/server/db/settings-schema";

import type { BonusDeps } from "./bonus";
import { claimHackathonPostBonus } from "./hackathon-bonus";
import { claimFollowBonus, decideFollowClaim, followClaimImage, listFollowClaims, parseVerdict, purgeOldImages } from "./follow";
import type { RewardChain } from "./payout";
import { dailyStatus } from "./service";
import { claimShareBonus, parseShareVerdict, shareSystem } from "./share";

const ENV = { DAILY_BUILD: "on", DAILY_BONUS_SHARE: "on", DAILY_BONUS_HACKATHON: "on", DAILY_BONUS_FOLLOW: "on" };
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
/** A person with a published 28-day product and a hackathon entry whose live link is its address. */
async function enteredWith(u: { id: string }, opts: { daily?: boolean; slug?: string; link?: string } = {}) {
  const slug = opts.slug ?? `app-${randomUUID().slice(0, 8)}`;
  const [p] = await db.insert(projects).values({ ownerId: u.id, name: "x", templateId: opts.daily === false ? null : "daily:brick-breaker", chainId: 42220 }).returning();
  await db.insert(publications).values({ projectId: p.id, slug, versionNumber: 1 });
  await db.insert(hackathonEntries).values({ hackathon: HACKATHON_ID, userId: u.id, alias: "A", title: "T", pitch: "P", liveUrl: opts.link ?? `https://${slug}.localhost` });
  return slug;
}

describe("the hackathon bonus", () => {
  it("pays 15 naira for entering a daily build, once per GoodDollar day, and a second claim is a no-op", async () => {
    await setSwitch("on");
    const u = await person();
    const d = deps(u.root);
    await expect(claimHackathonPostBonus(db, u, d)).rejects.toMatchObject({ code: "not_entered" });
    await enteredWith(u);
    const first = await claimHackathonPostBonus(db, u, d);
    expect(first).toMatchObject({ status: "confirmed", naira: 15, amountGd: Math.round(15 / 0.153) });
    expect((await claimHackathonPostBonus(db, u, d)).status).toBe("confirmed");
    expect(d.chain.sent).toHaveLength(1);
    const rows = await db.select().from(dailyRewards).where(eq(dailyRewards.userId, u.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "hackathon_post", completionId: null, nonce: 3 });
    expect(rows[0].idempotencyKey).toMatch(new RegExp(`^daily-bonus:hackathon_post:${u.root!.toLowerCase()}:\\d{4}-\\d{2}-\\d{2}$`));
    const status = await dailyStatus(db, u.id, new Date(), ENV);
    expect(status).toMatchObject({ earnedGd: first.amountGd, hackathonPaidToday: true });
    // The next GoodDollar day pays again.
    const tomorrow = new Date(Date.now() + 25 * 3_600_000);
    expect((await claimHackathonPostBonus(db, u, { ...d, now: tomorrow })).status).toBe("confirmed");
    expect(d.chain.sent).toHaveLength(2);
  });

  it("pays only for a published daily-build product of the person's own", async () => {
    await setSwitch("on");
    const notDaily = await person();
    await enteredWith(notDaily, { daily: false });
    await expect(claimHackathonPostBonus(db, notDaily, deps(notDaily.root))).rejects.toMatchObject({ code: "not_entered" });
    const elsewhere = await person();
    await enteredWith(elsewhere, { link: "https://example.com/mine" });
    await expect(claimHackathonPostBonus(db, elsewhere, deps(elsewhere.root))).rejects.toMatchObject({ code: "not_entered" });
    // Someone else's daily product, entered under my name, doesn't count.
    const owner = await person();
    const slug = await enteredWith(owner);
    const thief = await person();
    await db.insert(hackathonEntries).values({ hackathon: HACKATHON_ID, userId: thief.id, alias: "T", title: "T", pitch: "P", liveUrl: `https://${slug}.localhost` });
    await expect(claimHackathonPostBonus(db, thief, deps(thief.root))).rejects.toMatchObject({ code: "not_entered" });
  });

  it("pays nothing, and records nothing, while rewards are off; the person can claim after they come back", async () => {
    const u = await person();
    await enteredWith(u);
    const d = deps(u.root);
    expect(await claimHackathonPostBonus(db, u, d)).toMatchObject({ status: "skipped", reason: "rewards_off" });
    expect(await db.select().from(dailyRewards)).toHaveLength(0);
    await setSwitch("on");
    expect((await claimHackathonPostBonus(db, u, d)).status).toBe("confirmed");
  });

  it("is for verified people only, with no day limit over everyone (D220)", async () => {
    await setSwitch("on");
    const stranger = await person(false);
    await expect(claimHackathonPostBonus(db, stranger, deps(null))).rejects.toMatchObject({ code: "not_verified" });
    const u = await person();
    await enteredWith(u);
    expect(await claimHackathonPostBonus(db, u, deps(u.root, { env: { ...ENV, DAILY_DAY_CAP_GD: "10" } }))).not.toMatchObject({ status: "skipped" });
  });
});

describe("the rewards wallet's low-balance alert", () => {
  it("fires after a payout when G$ or CELO is under the line, once per 6 hours", async () => {
    await setSwitch("on");
    const alert = vi.fn(async (_text: string) => true);
    const low = { celoWei: BigInt(5e18), gdWei: BigInt(1000) * BigInt(1e18) };
    for (let i = 0; i < 2; i++) {
      const u = await person();
      await enteredWith(u);
      const d = deps(u.root, { alert });
      d.chain.balances = async () => low;
      expect((await claimHackathonPostBonus(db, u, d)).status).toBe("confirmed");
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

  it("rejects when the model is sure it is no, and sends an unsure answer to the owner instead", async () => {
    await setSwitch("on");
    const u = await person();
    const wrong = scriptedModel([{ text: '{"follows": true, "handle_seen": "someoneelse", "confidence": "high"}' }]).client;
    for (const model of [no(), wrong]) {
      const d = { ...deps(u.root), model };
      expect(await claimFollowBonus(db, u, PNG, d)).toEqual({ status: "rejected" });
      expect(d.chain.sent).toHaveLength(0);
    }
    const unsure = scriptedModel([{ text: '{"follows": true, "handle_seen": "goodbuildit", "confidence": "medium"}' }]).client;
    const d = { ...deps(u.root), model: unsure };
    expect(await claimFollowBonus(db, u, PNG, d)).toEqual({ status: "pending" });
    expect(d.chain.sent).toHaveLength(0);
    const [row] = await db.select().from(dailyFollowClaims).where(eq(dailyFollowClaims.status, "pending"));
    expect(row.image).not.toBeNull();
  });

  describe("the owner's review", () => {
    async function pendingClaim() {
      const u = await person();
      const d = { ...deps(u.root), model: null };
      await claimFollowBonus(db, u, PNG, d);
      const [row] = await db.select().from(dailyFollowClaims).where(eq(dailyFollowClaims.userId, u.id));
      return { u, d, row };
    }

    it("lists pending and rejected claims with the verdict and the tries so far", async () => {
      const { u } = await pendingClaim();
      const rows = await listFollowClaims(db);
      expect(rows.find((r) => r.name === "Tobi" && r.wallet === u.wallet)).toMatchObject({ status: "pending", hasImage: true, attemptsToday: 1 });
    });

    it("approve pays 200 naira once, marks followed, and deletes the picture", async () => {
      await setSwitch("on");
      const { u, d, row } = await pendingClaim();
      expect(await followClaimImage(db, row.id)).not.toBeNull();
      expect(await decideFollowClaim(db, row.id, "approve", "0xAdmin", d)).toMatchObject({ status: "confirmed", naira: 200 });
      expect(d.chain.sent).toHaveLength(1);
      const [after] = await db.select().from(dailyFollowClaims).where(eq(dailyFollowClaims.id, row.id));
      expect(after).toMatchObject({ status: "verified", image: null, decidedBy: "0xadmin" });
      expect(await followClaimImage(db, row.id)).toBeNull();
      // Deciding twice, or claiming again, never pays twice.
      await expect(decideFollowClaim(db, row.id, "approve", "0xAdmin", d)).rejects.toBeTruthy();
      expect((await claimFollowBonus(db, u, PNG2, d)).status).toBe("confirmed");
      expect(d.chain.sent).toHaveLength(1);
    });

    it("reject pays nothing, deletes the picture, and lets them try again", async () => {
      await setSwitch("on");
      const { u, d, row } = await pendingClaim();
      expect(await decideFollowClaim(db, row.id, "reject", "0xAdmin", d)).toEqual({ status: "rejected" });
      expect(d.chain.sent).toHaveLength(0);
      const [after] = await db.select().from(dailyFollowClaims).where(eq(dailyFollowClaims.id, row.id));
      expect(after).toMatchObject({ status: "rejected", image: null });
      expect(await db.select().from(dailyRewards).where(eq(dailyRewards.userId, u.id))).toHaveLength(0);
      expect(await claimFollowBonus(db, u, PNG2, { ...d, model: null })).toEqual({ status: "pending" });
    });

    it("deletes a pending picture after 14 days", async () => {
      const { row } = await pendingClaim();
      await purgeOldImages(db, new Date(Date.now() + 13 * 24 * 3_600_000));
      expect(await followClaimImage(db, row.id)).not.toBeNull();
      await purgeOldImages(db, new Date(Date.now() + 15 * 24 * 3_600_000));
      expect(await followClaimImage(db, row.id)).toBeNull();
    });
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
    expect(await claimFollowBonus(db, u, PNG2, d)).toEqual({ status: "pending" });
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

describe("the share-on-X bonus (D216)", () => {
  const posted = () => scriptedModel([{ text: '{"posted": true, "tags_goodbuildit": true, "names_app": true, "recent": true, "author": "tobi", "confidence": "high"}' }]).client;
  const PNG3 = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 7, 7, 7]);
  /** A verified person with one live 28-day app. */
  async function sharer() {
    const u = await person();
    const slug = `app-${randomUUID().slice(0, 8)}`;
    const [p] = await db.insert(projects).values({ ownerId: u.id, name: "Brick Blitz", templateId: "daily:brick-breaker", chainId: 42220 }).returning();
    await db.insert(publications).values({ projectId: p.id, slug, versionNumber: 1 });
    return { u, slug };
  }

  it("pays 75 naira once per GoodDollar day, again the next day, and the status shows it", async () => {
    await setSwitch("on");
    const { u, slug } = await sharer();
    const before = await dailyStatus(db, u.id, new Date(), ENV);
    expect(before).toMatchObject({ sharePaidToday: false, sharePending: false, shareApp: { name: "Brick Blitz", url: `https://${slug}.localhost` } });
    const d = { ...deps(u.root), model: posted() };
    expect(await claimShareBonus(db, u, PNG, d)).toMatchObject({ status: "confirmed", naira: 75, amountGd: Math.round(75 / 0.153) });
    // A second claim the same day pays nothing more and doesn't need a new check.
    expect(await claimShareBonus(db, u, PNG2, { ...d, model: null })).toMatchObject({ status: "confirmed" });
    expect(d.chain.sent).toHaveLength(1);
    const after = await dailyStatus(db, u.id, new Date(), ENV);
    expect(after.sharePaidToday).toBe(true);
    // A daily bonus never shows as "claimed forever".
    expect(after.bonusesClaimed).not.toContain("share_x");
    const tomorrow = new Date(Date.now() + 25 * 3_600_000);
    expect(await claimShareBonus(db, u, PNG2, { ...d, model: posted(), now: tomorrow })).toMatchObject({ status: "confirmed" });
    expect(d.chain.sent).toHaveLength(2);
    expect(await db.select().from(dailyRewards).where(eq(dailyRewards.kind, "share_x"))).toHaveLength(2);
  });

  it("is paused by default (D260): new posts and hackathon entries pay nothing, but a post already checked yes is paid", async () => {
    await setSwitch("on");
    const PAUSED = { DAILY_BUILD: "on" };
    const { u } = await sharer();
    const d = { ...deps(u.root, { env: PAUSED }), model: posted() };
    await expect(claimShareBonus(db, u, PNG, d)).rejects.toMatchObject({ code: "off" });
    expect(await db.select().from(dailyFollowClaims)).toHaveLength(0);
    const e = await person();
    await enteredWith(e);
    await expect(claimHackathonPostBonus(db, e, deps(e.root, { env: PAUSED }))).rejects.toMatchObject({ code: "off" });
    expect(await db.select().from(dailyRewards)).toHaveLength(0);
    expect(await dailyStatus(db, u.id, new Date(), PAUSED)).toMatchObject({ shareBonusOn: false, hackathonBonusOn: false });
    expect(await dailyStatus(db, u.id, new Date(), ENV)).toMatchObject({ shareBonusOn: true, hackathonBonusOn: true });
    await db.insert(dailyFollowClaims).values({ userId: u.id, root: u.root!.toLowerCase(), kind: "share_x", status: "verified", imageHash: "x", createdAt: new Date() });
    expect(await claimShareBonus(db, u, null, d)).toMatchObject({ status: "confirmed", naira: 75 });
  });

  it("refuses a person with no live 28-day app, and yesterday's screenshot again", async () => {
    await setSwitch("on");
    const lone = await person();
    await expect(claimShareBonus(db, lone, PNG, { ...deps(lone.root), model: posted() })).rejects.toMatchObject({ code: "not_live" });
    const { u } = await sharer();
    const d = { ...deps(u.root), model: posted() };
    await claimShareBonus(db, u, PNG3, d);
    const tomorrow = new Date(Date.now() + 25 * 3_600_000);
    expect(await claimShareBonus(db, u, PNG3, { ...d, model: posted(), now: tomorrow })).toEqual({ status: "rejected" });
    expect(d.chain.sent).toHaveLength(1);
  });

  it("rejects a draft, sends an unsure answer to the owner, and the owner's late approval pays the day it was posted", async () => {
    await setSwitch("on");
    const { u } = await sharer();
    const draft = scriptedModel([{ text: '{"posted": false, "tags_goodbuildit": true, "names_app": true, "recent": true, "author": "tobi", "confidence": "high"}' }]).client;
    expect(await claimShareBonus(db, u, PNG, { ...deps(u.root), model: draft })).toEqual({ status: "rejected" });
    const unsure = scriptedModel([{ text: '{"posted": true, "tags_goodbuildit": true, "names_app": true, "recent": true, "author": "tobi", "confidence": "medium"}' }]).client;
    expect(await claimShareBonus(db, u, PNG2, { ...deps(u.root), model: unsure })).toEqual({ status: "pending" });
    expect((await dailyStatus(db, u.id, new Date(), ENV)).sharePending).toBe(true);
    // The follow row is untouched by share claims.
    expect((await dailyStatus(db, u.id, new Date(), ENV)).followPending).toBe(false);
    const [row] = await db.select().from(dailyFollowClaims).where(eq(dailyFollowClaims.status, "pending"));
    expect(row.kind).toBe("share_x");
    expect((await listFollowClaims(db)).find((c) => c.id === row.id)).toMatchObject({ kind: "share_x", attemptsToday: 2 });
    const later = new Date(Date.now() + 30 * 3_600_000);
    const d = { ...deps(u.root), now: later };
    expect(await decideFollowClaim(db, row.id, "approve", "0xAdmin", d)).toMatchObject({ status: "confirmed", naira: 75 });
    const [paid] = await db.select().from(dailyRewards).where(eq(dailyRewards.kind, "share_x"));
    expect(paid.gdDay).toBe(gdDayKey(row.createdAt));
    expect(paid.gdDay).not.toBe(gdDayKey(later));
    expect(paid.idempotencyKey.endsWith(`:${gdDayKey(row.createdAt)}`)).toBe(true);
    // The late approval didn't use up the day it was approved on.
    expect(await claimShareBonus(db, u, PNG3, { ...deps(u.root), model: posted(), now: later })).toMatchObject({ status: "confirmed" });
  });

  it("rejects an old post, and sends a post whose app name it can't find to the owner", async () => {
    await setSwitch("on");
    const { u } = await sharer();
    const old = scriptedModel([{ text: '{"posted": true, "tags_goodbuildit": true, "names_app": true, "recent": false, "author": "tobi", "confidence": "high"}' }]);
    expect(await claimShareBonus(db, u, PNG, { ...deps(u.root), model: old.client })).toEqual({ status: "rejected" });
    // The check is told this person's app name and today's date.
    const sent = JSON.stringify(old.requests[0].messages[0]);
    expect(sent).toContain("Brick Blitz");
    const noName = scriptedModel([{ text: '{"posted": true, "tags_goodbuildit": true, "names_app": false, "recent": true, "author": "tobi", "confidence": "high"}' }]).client;
    expect(await claimShareBonus(db, u, PNG2, { ...deps(u.root), model: noName })).toEqual({ status: "pending" });
    const [row] = await db.select().from(dailyFollowClaims).where(eq(dailyFollowClaims.status, "pending"));
    expect(row.verdict).toContain('"author":"tobi"');
  });

  it("a claim from yesterday still waiting for the owner doesn't block today's", async () => {
    await setSwitch("on");
    const { u } = await sharer();
    const yesterday = new Date(Date.now() - 25 * 3_600_000);
    expect(await claimShareBonus(db, u, PNG, { ...deps(u.root), model: null, now: yesterday })).toEqual({ status: "pending" });
    const d = { ...deps(u.root), model: posted() };
    expect(await claimShareBonus(db, u, PNG2, d)).toMatchObject({ status: "confirmed", naira: 75 });
    expect(d.chain.sent).toHaveLength(1);
    // Today's own pending claim still waits as one.
    const { u: v } = await sharer();
    const fresh = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, ...Array.from(randomUUID(), (c) => c.charCodeAt(0))]);
    expect(await claimShareBonus(db, v, fresh(), { ...deps(v.root), model: null })).toEqual({ status: "pending" });
    expect(await claimShareBonus(db, v, fresh(), { ...deps(v.root), model: null })).toEqual({ status: "pending" });
    expect(await db.select().from(dailyFollowClaims).where(eq(dailyFollowClaims.userId, v.id))).toHaveLength(1);
  });

  it("asks for a post made since today's GoodDollar day began, so one post isn't paid twice", () => {
    expect(shareSystem("Brick Blitz", "7 Dec 2026", 3.6)).toContain("within the last 3 hours");
    expect(shareSystem("Brick Blitz", "7 Dec 2026", 0.2)).toContain("within the last 1 hour:");
  });

  it("counts only today's tries, so yesterday's misses don't block today", async () => {
    await setSwitch("on");
    const { u } = await sharer();
    const no = () => scriptedModel([{ text: '{"posted": false, "tags_goodbuildit": true, "names_app": true, "recent": true, "author": "tobi", "confidence": "high"}' }]).client;
    const img = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, ...Array.from(randomUUID(), (c) => c.charCodeAt(0))]);
    // Three misses just before today's day began (within the last 24 hours).
    const lateYesterday = new Date(gdDayStart(new Date()).getTime() - 60_000);
    for (let i = 0; i < 3; i++) expect(await claimShareBonus(db, u, img(), { ...deps(u.root), model: no(), now: lateYesterday })).toEqual({ status: "rejected" });
    await expect(claimShareBonus(db, u, img(), { ...deps(u.root), model: no(), now: lateYesterday })).rejects.toMatchObject({ code: "too_many" });
    expect(await claimShareBonus(db, u, img(), { ...deps(u.root), model: posted() })).toMatchObject({ status: "confirmed" });
  });

  it("reads the model's answer strictly", () => {
    expect(parseShareVerdict('{"posted": true, "tags_goodbuildit": true, "names_app": true, "recent": true, "author": "@Tobi", "confidence": "high"}')).toEqual({ posted: true, tags: true, namesApp: true, recent: true, author: "tobi", confidence: "high" });
    expect(parseShareVerdict('{"posted": true, "tags_goodbuildit": true, "confidence": "high"}')).toBeNull();
    expect(parseShareVerdict('{"posted": "yes", "tags_goodbuildit": true, "names_app": true, "recent": true, "confidence": "high"}')).toBeNull();
    expect(parseShareVerdict('{"posted": true, "tags_goodbuildit": true, "names_app": true, "recent": true, "confidence": 0.9}')).toBeNull();
    expect(parseShareVerdict("sure")).toBeNull();
  });
});
