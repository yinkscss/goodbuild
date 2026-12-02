import "server-only";

import { desc, eq, sql } from "drizzle-orm";
import { keccak256, parseEventLogs, toBytes, type Address, type Hex } from "viem";

import type { Db } from "@/server/db/client";
import { dailyClaims } from "@/server/db/daily-claim-schema";
import { users } from "@/server/db/schema";
import { DAILY_REF, NOT_VERIFIED_MESSAGE, EXPIRED_MESSAGE, freeBudget, freePolicy, gdDayKey, gdDayStart, type GoodIdentity } from "@/server/credits/free-grants";
import { postLedgerEntry } from "@/server/credits/ledger";
import { CREDIT_MICRO, LEVELS, levelFor, liveStreak, progressFor, type PreviousClaim } from "./rules";

/**
 * "Claim today" (D194, docs/DAILY_CLAIM_MODEL.md). The person's own wallet sends `claim(keccak256("daily"))` to
 * GoodBuildClaims (D192). This reads that transaction from the chain, and only then writes the day's row and posts the
 * day's credits. One claim per GoodDollar identity per GoodDollar day, whatever wallets they use.
 * Off unless DAILY_CLAIM=on.
 */

type Env = NodeJS.ProcessEnv;
export const DAILY_KIND = keccak256(toBytes("daily"));
const CLAIMED_ABI = [{ type: "event", name: "Claimed", inputs: [{ name: "account", type: "address", indexed: true }, { name: "kind", type: "bytes32", indexed: true }, { name: "day", type: "uint64", indexed: false }] }] as const;
/** A check-in must be this many blocks deep, like a payment (GB-13), so a reorg can't undo a paid claim. */
export const CHECKIN_CONFIRMATIONS = 3;

export const dailyEnabled = (env: Env = process.env) => env.DAILY_CLAIM?.trim() === "on";

export type DailyErrorCode = "off" | "not_verified" | "expired" | "no_checkin" | "pending" | "wrong_day" | "already_claimed" | "tx_used";
export class DailyClaimError extends Error {
  constructor(public code: DailyErrorCode, message: string) {
    super(message);
  }
}

/** What the chain says a check-in transaction did, or null when it is not a successful `daily` check-in to our contract. */
export interface CheckIn {
  account: string;
  at: Date;
  pending?: boolean;
}

export interface DailyDeps {
  readIdentity: (wallet: Address) => Promise<GoodIdentity>;
  readCheckIn: (txHash: Hex) => Promise<CheckIn | null>;
  now?: Date;
  env?: Env;
}

/** Reads a check-in from a receipt and its block. Pure given the client, so it is tested with a fake one. */
export async function readCheckInFrom(
  client: {
    getTransactionReceipt(a: { hash: Hex }): Promise<{ status: string; blockNumber: bigint; logs: { address: string; topics: readonly Hex[]; data: Hex; blockNumber: bigint; logIndex: number }[] }>;
    getBlockNumber(): Promise<bigint>;
    getBlock(a: { blockNumber: bigint }): Promise<{ timestamp: bigint }>;
  },
  claims: Address,
  txHash: Hex,
): Promise<CheckIn | null> {
  let receipt;
  try {
    receipt = await client.getTransactionReceipt({ hash: txHash });
  } catch (error) {
    // A node that hasn't seen the transaction yet is "still confirming", not a failure: the person must not be asked to check in again.
    if (["not be found", "not found", "unknown transaction"].some((m) => String((error as Error).message ?? "").toLowerCase().includes(m))) return { account: "", at: new Date(0), pending: true };
    throw error;
  }
  if (receipt.status !== "success") return null;
  const logs = parseEventLogs({ abi: CLAIMED_ABI, eventName: "Claimed", logs: receipt.logs.filter((l) => l.address.toLowerCase() === claims.toLowerCase()) as never });
  const log = logs.find((l) => l.args.kind === DAILY_KIND);
  if (!log) return null;
  const block = await client.getBlock({ blockNumber: receipt.blockNumber });
  const deep = (await client.getBlockNumber()) - receipt.blockNumber >= BigInt(CHECKIN_CONFIRMATIONS);
  return { account: String(log.args.account), at: new Date(Number(block.timestamp) * 1000), pending: !deep };
}

export interface DailyResult {
  creditsMicro: number;
  streak: number;
  lifetimeDays: number;
  freezes: number;
  level: string;
  chestCredits: number;
  usedFreeze: boolean;
  earnedFreeze: boolean;
  /** The pool for the month was empty: the check-in and streak count, the credits didn't drop. */
  poolEmpty: boolean;
}

async function previousClaim(db: Db, root: string): Promise<(PreviousClaim & { id: string }) | null> {
  const [row] = await db.select().from(dailyClaims).where(eq(dailyClaims.root, root)).orderBy(desc(dailyClaims.gdDay)).limit(1);
  return row ? { id: row.id, gdDay: row.gdDay, streak: row.streak, lifetimeDays: row.lifetimeDays, freezes: row.freezes } : null;
}

export async function claimToday(db: Db, user: { id: string; wallet: string }, txHash: Hex, deps: DailyDeps): Promise<DailyResult> {
  const env = deps.env ?? process.env;
  const now = deps.now ?? new Date();
  if (!dailyEnabled(env) || freePolicy(env) === "legacy") throw new DailyClaimError("off", "Claim today isn't open yet.");
  const identity = await deps.readIdentity(user.wallet as Address);
  if (!identity.root) {
    const [row] = await db.select({ verifiedAt: users.verifiedAt }).from(users).where(eq(users.id, user.id)).limit(1);
    throw new DailyClaimError(row?.verifiedAt ? "expired" : "not_verified", row?.verifiedAt ? EXPIRED_MESSAGE : NOT_VERIFIED_MESSAGE);
  }
  if (identity.expiresAt && identity.expiresAt <= now) throw new DailyClaimError("expired", EXPIRED_MESSAGE);
  const root = identity.root.toLowerCase();
  const day = gdDayKey(now);

  // The chain decides: a made-up hash, another wallet's check-in or an old one gets nothing.
  const checkIn = await deps.readCheckIn(txHash);
  if (checkIn?.pending) throw new DailyClaimError("pending", "Your check-in is still confirming. One moment.");
  if (!checkIn || checkIn.account.toLowerCase() !== user.wallet.toLowerCase()) throw new DailyClaimError("no_checkin", "We couldn't find your check-in. Try again.");
  if (gdDayKey(checkIn.at) !== day || checkIn.at < gdDayStart(now)) throw new DailyClaimError("wrong_day", "That check-in was for another day. Check in again today.");

  return db.transaction(async (raw) => {
    const tx = raw as unknown as Db;
    // The same lock every free grant takes: the monthly pool is shared.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('free-grants'))`);
    // Keep the stored verification in step with what the chain just said, so the card shows from now on.
    await tx.update(users).set({ goodidRoot: root, verifiedAt: sql`coalesce(${users.verifiedAt}, now())` }).where(eq(users.id, user.id));
    const used = await tx.select({ id: dailyClaims.id }).from(dailyClaims).where(eq(dailyClaims.txHash, txHash.toLowerCase())).limit(1);
    if (used.length) throw new DailyClaimError("tx_used", "That check-in was already used.");
    const previous = await previousClaim(tx, root);
    if (previous?.gdDay === day) throw new DailyClaimError("already_claimed", "You've already claimed today. Come back tomorrow.");
    const p = progressFor(previous, day);
    const budget = await freeBudget(tx, now, env);
    const wanted = p.credits * CREDIT_MICRO;
    const poolEmpty = budget.leftMicro < wanted;
    const creditsMicro = poolEmpty ? 0 : wanted;
    await tx.insert(dailyClaims).values({ userId: user.id, root, gdDay: day, wallet: user.wallet.toLowerCase(), txHash: txHash.toLowerCase(), streak: p.streak, lifetimeDays: p.lifetimeDays, freezes: p.freezes, usedFreeze: p.usedFreeze ? 1 : 0, creditsMicro });
    if (creditsMicro > 0) await postLedgerEntry(tx, { userId: user.id, kind: "adjust", amountMicro: creditsMicro, idempotencyKey: `daily:${root}:${day}`, refType: DAILY_REF, refId: root });
    return { creditsMicro, streak: p.streak, lifetimeDays: p.lifetimeDays, freezes: p.freezes, level: p.level.name, chestCredits: p.chestCredits, usedFreeze: p.usedFreeze, earnedFreeze: p.earnedFreeze, poolEmpty };
  });
}

export interface DailyStatus {
  enabled: boolean;
  verified: boolean;
  claimedToday: boolean;
  streak: number;
  freezes: number;
  lifetimeDays: number;
  level: string;
  nextLevel: { name: string; daysLeft: number } | null;
  /** Credits today's claim would give, so the button can say them. */
  todayCredits: number;
}

export async function dailyStatus(db: Db, userId: string, now = new Date(), env: Env = process.env): Promise<DailyStatus> {
  const enabled = dailyEnabled(env) && freePolicy(env) === "verified";
  const [u] = await db.select({ root: users.goodidRoot }).from(users).where(eq(users.id, userId)).limit(1);
  const root = u?.root?.toLowerCase() ?? null;
  const empty: DailyStatus = { enabled, verified: Boolean(root), claimedToday: false, streak: 0, freezes: 0, lifetimeDays: 0, level: LEVELS[0].name, nextLevel: { name: LEVELS[1].name, daysLeft: LEVELS[1].fromDays }, todayCredits: progressFor(null, gdDayKey(now)).credits };
  if (!enabled || !root) return empty;
  const day = gdDayKey(now);
  const previous = await previousClaim(db, root);
  const level = levelFor(Math.max(1, previous?.lifetimeDays ?? 0));
  const next = LEVELS.find((l) => l.fromDays > (previous?.lifetimeDays ?? 0)) ?? null;
  return {
    enabled,
    verified: true,
    claimedToday: previous?.gdDay === day,
    streak: liveStreak(previous, day),
    freezes: previous?.freezes ?? 0,
    lifetimeDays: previous?.lifetimeDays ?? 0,
    level: level.name,
    nextLevel: next ? { name: next.name, daysLeft: next.fromDays - (previous?.lifetimeDays ?? 0) } : null,
    todayCredits: previous?.gdDay === day ? 0 : progressFor(previous, day).credits,
  };
}
