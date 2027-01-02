// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";

import { createTestDb, type Db } from "@/server/db/client";
import { sessions, users } from "@/server/db/schema";
import { SESSION_ROTATE_AFTER_SECONDS, SESSION_ROTATE_GRACE_SECONDS, SESSION_TTL_SECONDS } from "./config";
import { issueSession, publicUser, resolveSession, revokeSession, signInUser } from "./service";
import { readNonceToken, signNonceToken } from "./tokens";
import { goodDropsReferralSummary } from "./partner-referral-summary";

const WALLET = "0xAbCdEf0000000000000000000000000000000001";
const yes = { ageOk: true, notUsPerson: true };

let db: Db;
beforeEach(async () => {
  db = await createTestDb();
});

describe("signInUser", () => {
  it("requires both attestations on first sign-in", async () => {
    await expect(signInUser(db, { wallet: WALLET, walletKind: "external" })).rejects.toMatchObject({
      code: "attestation_required",
    });
    await expect(
      signInUser(db, { wallet: WALLET, walletKind: "external", attestation: { ageOk: true, notUsPerson: false } }),
    ).rejects.toMatchObject({ code: "attestation_required" });
  });

  it("creates the user keyed by lowercased wallet and remembers the attestation", async () => {
    const first = await signInUser(db, { wallet: WALLET, walletKind: "embedded", attestation: yes });
    expect(first.wallet).toBe(WALLET.toLowerCase());
    expect(first.ageOk && first.countryOk).toBe(true);
    const again = await signInUser(db, { wallet: WALLET.toLowerCase(), walletKind: "embedded" });
    expect(again.id).toBe(first.id);
  });

  it("stores a GoodDrops wallet as its own kind and shows it to the browser as a GoodDrops email wallet (D234)", async () => {
    const user = await signInUser(db, { wallet: WALLET, walletKind: "gooddrops", attestation: yes });
    expect(user.walletKind).toBe("gooddrops");
    expect(publicUser(user)).toMatchObject({ walletKind: "embedded", magicApp: "gooddrops" });
    const own = await signInUser(db, { wallet: WALLET, walletKind: "embedded" });
    expect(publicUser(own).walletKind).toBe("embedded");
    expect(publicUser(own)).not.toHaveProperty("magicApp");
  });

  it("only attributes new accounts created with the tagged referral; repeated or later sign-ins cannot change it", async () => {
    const untagged = await signInUser(db, { wallet: WALLET, walletKind: "gooddrops", attestation: yes });
    expect(untagged.signupReferral).toBeNull();
    const returning = await signInUser(db, { wallet: WALLET, walletKind: "gooddrops", signupReferral: "gooddrops" });
    expect(returning.signupReferral).toBeNull();
    const taggedWallet = "0xabcdef0000000000000000000000000000000002";
    const tagged = await signInUser(db, { wallet: taggedWallet, walletKind: "external", attestation: yes, signupReferral: "gooddrops" });
    expect(tagged.signupReferral).toBe("gooddrops");
    const again = await signInUser(db, { wallet: taggedWallet, walletKind: "embedded" });
    expect(again.signupReferral).toBe("gooddrops");
    expect(publicUser(again)).not.toHaveProperty("signupReferral");
    expect(await goodDropsReferralSummary(db)).toEqual({ signups: 1, verifiedIdentities: 0 });
  });

  it("counts distinct verified identities only among link-tagged signups, not all claimed GoodDrops wallets", async () => {
    const tagged = await signInUser(db, { wallet: WALLET, walletKind: "gooddrops", attestation: yes, signupReferral: "gooddrops" });
    const duplicate = await signInUser(db, { wallet: "0xabcdef0000000000000000000000000000000002", walletKind: "external", attestation: yes, signupReferral: "gooddrops" });
    const untagged = await signInUser(db, { wallet: "0xabcdef0000000000000000000000000000000003", walletKind: "gooddrops", attestation: yes });
    for (const id of [tagged.id, duplicate.id, untagged.id]) await db.update(users).set({goodidRoot: "0xverified", verifiedAt: new Date()}).where(eq(users.id, id));
    expect(await goodDropsReferralSummary(db)).toEqual({ signups: 2, verifiedIdentities: 1 });
  });

  it("stores a GoodCash wallet as its own kind too, with no migration (D279)", async () => {
    const user = await signInUser(db, { wallet: WALLET, walletKind: "goodcash", attestation: yes });
    expect(user.walletKind).toBe("goodcash");
    expect(publicUser(user)).toMatchObject({ walletKind: "embedded", magicApp: "goodcash" });
  });
});

describe("sessions", () => {
  it("issues a session that resolves to the user", async () => {
    const user = await signInUser(db, { wallet: WALLET, walletKind: "external", attestation: yes });
    const now = new Date("2026-11-04T09:00:00Z");
    const s = await issueSession(db, user, 11142220, now);
    const resolved = await resolveSession(db, s.token, new Date(now.getTime() + 60_000));
    expect(resolved?.user.id).toBe(user.id);
    expect(resolved?.chainId).toBe(11142220);
    expect(resolved?.rotated).toBeUndefined();
  });

  it("rejects tampered and unknown tokens", async () => {
    expect(await resolveSession(db, "not.a.token")).toBeNull();
    expect(await resolveSession(db, undefined)).toBeNull();
  });

  it("revoked sessions stop working (sign-out)", async () => {
    const user = await signInUser(db, { wallet: WALLET, walletKind: "external", attestation: yes });
    const s = await issueSession(db, user, 11142220);
    await revokeSession(db, s.token);
    expect(await resolveSession(db, s.token)).toBeNull();
  });

  it("rotates after a day: new one valid, old one works only through the grace period", async () => {
    const user = await signInUser(db, { wallet: WALLET, walletKind: "external", attestation: yes });
    const t0 = new Date("2026-11-04T09:00:00Z");
    const s = await issueSession(db, user, 11142220, t0);
    const later = new Date(t0.getTime() + (SESSION_ROTATE_AFTER_SECONDS + 60) * 1000);
    const resolved = await resolveSession(db, s.token, later);
    expect(resolved?.rotated).toBeDefined();
    const [old] = await db.select().from(sessions).where(eq(sessions.id, s.sessionId));
    expect(old.revokedAt?.getTime()).toBe(later.getTime() + SESSION_ROTATE_GRACE_SECONDS * 1000);
    // A parallel request with the old cookie still resolves, and doesn't mint another session.
    const parallel = await resolveSession(db, s.token, new Date(later.getTime() + 1000));
    expect(parallel?.user.id).toBe(user.id);
    expect(parallel?.rotated).toBeUndefined();
    expect(await resolveSession(db, s.token, new Date(later.getTime() + (SESSION_ROTATE_GRACE_SECONDS + 1) * 1000))).toBeNull();
    expect((await resolveSession(db, resolved!.rotated!.token, later))?.user.id).toBe(user.id);
  });

  it("doesn't rotate when asked not to (Server Components can't write the cookie)", async () => {
    const user = await signInUser(db, { wallet: WALLET, walletKind: "external", attestation: yes });
    const t0 = new Date("2026-11-04T09:00:00Z");
    const s = await issueSession(db, user, 11142220, t0);
    const later = new Date(t0.getTime() + (SESSION_ROTATE_AFTER_SECONDS + 60) * 1000);
    const peek = await resolveSession(db, s.token, later, { rotate: false });
    expect(peek?.dueForRotation).toBe(true);
    expect(peek?.rotated).toBeUndefined();
    const [row] = await db.select().from(sessions).where(eq(sessions.id, s.sessionId));
    expect(row.revokedAt).toBeNull();
    expect((await resolveSession(db, s.token, later, { rotate: false }))?.user.id).toBe(user.id);
  });

  it("sign-out right after a rotation still ends the old session at once", async () => {
    const user = await signInUser(db, { wallet: WALLET, walletKind: "external", attestation: yes });
    const t0 = new Date("2026-11-04T09:00:00Z");
    const s = await issueSession(db, user, 11142220, t0);
    const later = new Date(t0.getTime() + (SESSION_ROTATE_AFTER_SECONDS + 60) * 1000);
    await resolveSession(db, s.token, later);
    await revokeSession(db, s.token, later);
    expect(await resolveSession(db, s.token, later)).toBeNull();
  });

  it("expires after 7 days", async () => {
    const user = await signInUser(db, { wallet: WALLET, walletKind: "external", attestation: yes });
    const t0 = new Date("2026-11-04T09:00:00Z");
    const s = await issueSession(db, user, 11142220, t0);
    expect(await resolveSession(db, s.token, new Date(t0.getTime() + (SESSION_TTL_SECONDS + 1) * 1000))).toBeNull();
  });
});

describe("nonce tokens", () => {
  it("round-trip and expire after 5 minutes", async () => {
    const t0 = Date.parse("2026-11-04T09:00:00Z");
    const token = await signNonceToken("nonce123", t0);
    expect(await readNonceToken(token, t0 + 60_000)).toBe("nonce123");
    expect(await readNonceToken(token, t0 + 6 * 60_000)).toBeNull();
    expect(await readNonceToken(undefined)).toBeNull();
  });
});

it("persists provider-confirmed email across sign-ins and returns it only to its session", async () => {
 const u = await signInUser(db, { wallet: WALLET, walletKind: "embedded", email: "builder@example.com", attestation: yes });
 const again = await signInUser(db, { wallet: WALLET, walletKind: "embedded" });
 expect(again.email).toBe("builder@example.com");
 expect(u.email).toBe(again.email);
});
