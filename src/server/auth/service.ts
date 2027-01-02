import "server-only";

import { and, eq, gt, isNull, or } from "drizzle-orm";

import { isPartner, type PartnerId } from "@/lib/auth/partners";
import type { PartnerReferral } from "@/lib/auth/partner-referrals";
import type { Db } from "@/server/db/client";
import { sessions, users, type User } from "@/server/db/schema";
import { SESSION_ROTATE_AFTER_SECONDS, SESSION_ROTATE_GRACE_SECONDS, SESSION_TTL_SECONDS } from "./config";
import { enqueueRegistryEvent } from "@/server/registry/outbox";
import { AuthError } from "./errors";
import { readSessionToken, signSessionToken } from "./tokens";

export interface Attestation {
  /** "I'm 18 or older." */
  ageOk: boolean;
  /** "I'm not a US person" (GoodDollar ToS §8, D10). */
  notUsPerson: boolean;
}

export type WalletKind = "embedded" | "external";
/**
 * What `users.wallet_kind` holds: a partner id is an email wallet from that partner's Magic app (D234). It comes from
 * the browser, so any wallet can claim one. Never use it for rewards or to count a partner's people.
 */
export type StoredWalletKind = WalletKind | PartnerId;

/**
 * Find or create the user for a verified wallet. A user who hasn't attested yet
 * must send both attestations as true; after that they're remembered (D10).
 */
export async function signInUser(
  db: Db,
  input: { wallet: string; walletKind: StoredWalletKind; email?: string; attestation?: Attestation; signupReferral?: PartnerReferral },
  now = new Date(),
): Promise<User> {
  const wallet = input.wallet.toLowerCase();
  const [existing] = await db.select().from(users).where(eq(users.wallet, wallet)).limit(1);
  const alreadyAttested = Boolean(existing?.ageOk && existing?.countryOk);
  const attestsNow = Boolean(input.attestation?.ageOk && input.attestation?.notUsPerson);
  if (!alreadyAttested && !attestsNow) throw new AuthError("attestation_required");

  if (existing) {
    const [updated] = await db
      .update(users)
      .set({
        lastSeenAt: now,
        ...(input.email ? { email: input.email } : {}),
        walletKind: input.walletKind,
        ...(alreadyAttested ? {} : { ageOk: true, countryOk: true, attestedAt: now }),
      })
      .where(eq(users.id, existing.id))
      .returning();
    return updated;
  }
  const [created] = await db
    .insert(users)
    .values({ wallet, email: input.email, walletKind: input.walletKind, ageOk: true, countryOk: true, attestedAt: now, lastSeenAt: now, signupReferral: input.signupReferral })
    .onConflictDoUpdate({ target: users.wallet, set: { lastSeenAt: now } })
    .returning();
  await enqueueRegistryEvent(db, { kind: "BuilderJoined", key: `builder:${created.id}`, userId: created.id });
  return created;
}

export interface IssuedSession {
  token: string;
  sessionId: string;
  expiresAt: Date;
}

export async function issueSession(
  db: Db,
  user: Pick<User, "id" | "wallet">,
  chainId: number,
  now = new Date(),
  rotatedFrom?: string,
): Promise<IssuedSession> {
  const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000);
  const [row] = await db
    .insert(sessions)
    .values({ userId: user.id, chainId, expiresAt, createdAt: now, rotatedFrom })
    .returning({ id: sessions.id });
  const token = await signSessionToken({ sid: row.id, sub: user.id, wallet: user.wallet, chainId }, now.getTime());
  return { token, sessionId: row.id, expiresAt };
}

export interface ResolvedSession {
  user: User;
  sessionId: string;
  chainId: number;
  /** The session is a day old and hasn't been rotated yet. */
  dueForRotation: boolean;
  /** Set when the cookie should be replaced (rotation). */
  rotated?: IssuedSession;
}

/**
 * Resolve a session cookie: valid signature, live (unexpired, and unrevoked or still inside its
 * rotation grace) DB row, and an existing user. With `rotate` (the default), a session that's a day
 * old is rotated: a fresh 7-day session is issued and the old one keeps working for
 * SESSION_ROTATE_GRACE_SECONDS, so requests already in flight with the old cookie aren't signed out.
 * Callers that can't write the new cookie (Server Components) pass `rotate: false`.
 */
export async function resolveSession(
  db: Db,
  token: string | undefined,
  now = new Date(),
  opts: { rotate?: boolean } = {},
): Promise<ResolvedSession | null> {
  const claims = await readSessionToken(token, now.getTime());
  if (!claims) return null;

  const [row] = await db
    .select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, claims.sid), or(isNull(sessions.revokedAt), gt(sessions.revokedAt, now)), gt(sessions.expiresAt, now)))
    .limit(1);
  if (!row || row.user.id !== claims.sub) return null;

  // A session already rotated (inside its grace) is never rotated again, or every parallel request would mint one.
  const dueForRotation = row.session.revokedAt === null && now.getTime() / 1000 - claims.iat > SESSION_ROTATE_AFTER_SECONDS;
  const resolved: ResolvedSession = { user: row.user, sessionId: row.session.id, chainId: row.session.chainId, dueForRotation };
  return dueForRotation && opts.rotate !== false ? rotateSession(db, resolved, now) : resolved;
}

/** Issue the replacement for a resolved session; the old one stops working after the grace period. */
export async function rotateSession(db: Db, resolved: ResolvedSession, now = new Date()): Promise<ResolvedSession> {
  const graceEnds = new Date(now.getTime() + SESSION_ROTATE_GRACE_SECONDS * 1000);
  const [claimed] = await db
    .update(sessions)
    .set({ revokedAt: graceEnds })
    .where(and(eq(sessions.id, resolved.sessionId), isNull(sessions.revokedAt)))
    .returning({ id: sessions.id });
  // Another request rotated it a moment ago: keep using the old session (it's in its grace) without minting a second one.
  if (!claimed) return { ...resolved, dueForRotation: false };
  const rotated = await issueSession(db, resolved.user, resolved.chainId, now, resolved.sessionId);
  return { ...resolved, sessionId: rotated.sessionId, dueForRotation: false, rotated };
}

export async function revokeSession(db: Db, token: string | undefined, now = new Date()): Promise<void> {
  const claims = await readSessionToken(token, now.getTime());
  if (!claims) return;
  await db.update(sessions).set({ revokedAt: now }).where(eq(sessions.id, claims.sid));
}

/** Shape returned to the browser. Never includes internal ids beyond what the UI needs. */
export function publicUser(user: User) {
  return {
    id: user.id,
    email: user.email,
    wallet: user.wallet,
    // The browser treats a partner's wallet as an email wallet that lives in the partner's Magic app (D234).
    walletKind: (isPartner(user.walletKind) ? "embedded" : user.walletKind) as WalletKind,
    ...(isPartner(user.walletKind) ? { magicApp: user.walletKind } : {}),
    verified: Boolean(user.verifiedAt),
    displayName: user.displayName,
    avatar: user.avatar,
  };
}
export type PublicUser = ReturnType<typeof publicUser>;
