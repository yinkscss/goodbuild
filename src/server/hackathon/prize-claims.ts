import "server-only";

import { createHash } from "node:crypto";
import { and, asc, eq, gte, isNull, sql } from "drizzle-orm";
import { decodeEventLog, isAddress, parseAbiItem, parseEther, zeroAddress, type Hex, type PublicClient } from "viem";
import { CELO_MAINNET_ID, GOODDOLLAR_MAINNET } from "@/config/gooddollar";
import { HACKATHON, HACKATHON_CLOSE } from "@/lib/hackathon-events";
import { allocateHackathonRewards, approvalRateGd } from "@/lib/hackathon-rewards";
import type { Db } from "@/server/db/client";
import { flowstateVoters, hackathonApprovals, hackathonEntries, hackathonParticipants, hackathonPrizeAwards } from "@/server/db/hackathon-schema";
import { users } from "@/server/db/schema";
import { listEntries } from "./community";

export class PrizeError extends Error {
  constructor(message: string, public status = 409) { super(message); }
}
type Award = typeof hackathonPrizeAwards.$inferSelect;
export type PrizeActor = { id: string; wallet: string; goodidRoot: string | null; verifiedAt: Date | null };
type Entry = { id: string; title: string; alias: string; liveUrl: string; approvals: number };
type Snapshot = { totalEntries: number; published: number; approvals: number; rate: number; trancheGd: number; hash: string };
const EVENT = HACKATHON.id;
export const FINAL_PRIZE_SNAPSHOT: Snapshot = {
  totalEntries: 162, published: 158, approvals: 915, rate: 327, trancheGd: 214_955,
  // Public snapshot independently confirmed in production DB after the official midnight WAT cutoff.
  hash: "52c4799eddf51cc698d523fc06b60775fc4a484b0c63ee08b7141d1d3b0f46eb",
};
export function prizeSnapshot(entries: Entry[]): Snapshot {
  const ranked = allocateHackathonRewards(entries).filter(e => e.rank !== null);
  const approvals = ranked.reduce((sum, e) => sum + e.approvals, 0);
  return {
    totalEntries: entries.length, published: ranked.length, approvals, rate: approvalRateGd(approvals),
    trancheGd: ranked.filter(e => e.rank! >= 11 && e.rank! <= 20).reduce((sum, e) => sum + e.totalGd, 0),
    hash: createHash("sha256").update(JSON.stringify(ranked.map(e => [e.id, e.title, e.alias, e.liveUrl, e.approvals]))).digest("hex"),
  };
}
const sameSnapshot = (a: Snapshot, b: Snapshot) => a.totalEntries === b.totalEntries && a.published === b.published && a.approvals === b.approvals && a.rate === b.rate && a.trancheGd === b.trancheGd && a.hash === b.hash;
const validWallet = (s: string | null) => Boolean(s && isAddress(s,{strict:false}) && s.toLowerCase() !== zeroAddress);
const allAwards = (db: Db) => db.select().from(hackathonPrizeAwards).where(eq(hackathonPrizeAwards.hackathon, EVENT)).orderBy(asc(hackathonPrizeAwards.rank));

/** Read-only verification shared by claims and the admin batch preview. No payout or snapshot is saved here. */
export async function verifiedPrizeRows(tx: Db, first: number, last: number, adminId: string, now: Date, expected = FINAL_PRIZE_SNAPSHOT) {
  if (now < HACKATHON_CLOSE) throw new PrizeError("Voting is still open. Wait for the final results.");
  const [lateEntries] = await tx.select({ n: sql<number>`count(*)::int` }).from(hackathonEntries).where(and(eq(hackathonEntries.hackathon, EVENT), gte(hackathonEntries.createdAt, HACKATHON_CLOSE)));
  const [lateApprovals] = await tx.select({ n: sql<number>`count(*)::int` }).from(hackathonApprovals).innerJoin(hackathonEntries, eq(hackathonEntries.id, hackathonApprovals.entryId)).where(and(eq(hackathonEntries.hackathon, EVENT), gte(hackathonApprovals.createdAt, HACKATHON_CLOSE)));
  if (lateEntries.n || lateApprovals.n) throw new PrizeError("There are records after the deadline. Review the final results before opening claims.");
  const entries = await listEntries(tx);
  if (!sameSnapshot(prizeSnapshot(entries), expected)) throw new PrizeError("The final results no longer match the verified snapshot. Claims stay closed.");
  const ranked = allocateHackathonRewards(entries).filter(e => e.rank !== null && e.rank >= first && e.rank <= last);
  if (ranked.length !== last-first+1) throw new PrizeError("The award list does not contain every expected winner.");
  const rows = [];
  const wallets = new Set<string>(), roots = new Set<string>();
  for (const e of ranked) {
    const [owner] = await tx.select({ id: users.id, wallet: users.wallet, root: users.goodidRoot, verified: users.verifiedAt, ageOk: users.ageOk, countryOk: users.countryOk, participant: hackathonParticipants.id, flowstate: hackathonParticipants.flowstate, votedAt: flowstateVoters.votedAt })
      .from(hackathonEntries).innerJoin(users, eq(users.id, hackathonEntries.userId))
      .leftJoin(hackathonParticipants, and(eq(hackathonParticipants.userId, users.id), eq(hackathonParticipants.hackathon, EVENT)))
      .leftJoin(flowstateVoters, eq(flowstateVoters.userId, users.id)).where(eq(hackathonEntries.id, e.id));
    if (!owner || !validWallet(owner.wallet) || !validWallet(owner.root) || !owner.verified || !owner.ageOk || !owner.countryOk || !owner.participant || (owner.flowstate !== "voted" && !owner.votedAt)) throw new PrizeError(`Rank ${e.rank} needs an identity or registration review.`);
    const wallet = owner.wallet.toLowerCase(), root = owner.root!.toLowerCase();
    if (wallets.has(wallet) || roots.has(root)) throw new PrizeError("A wallet or identity appears more than once. Claims stay closed.");
    wallets.add(wallet); roots.add(root);
    rows.push({ hackathon: EVENT, entryId: e.id, userId: owner.id, wallet, goodidRoot: root, rank: e.rank!, title: e.title, alias: e.alias, approvals: e.approvals, rankGd: e.baseGd, approvalRateGd: expected.rate, approvalGd: e.topupGd, totalGd: e.totalGd, snapshotHash: expected.hash, frozenAt: now, frozenBy: adminId });
  }
  return rows;
}
/** Explicit admin action. Never opens claims from a GET or from a timer. No money movement. */
export async function freezePrizeAwards(db: Db, adminId: string, now = new Date(), expected = FINAL_PRIZE_SNAPSHOT) {
  if (now < HACKATHON_CLOSE) throw new PrizeError("Voting is still open. Wait for the final results.");
  return db.transaction(async raw => {
    const tx = raw as unknown as Db;
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`hackathon-prizes:${EVENT}`}))`);
    const existing = await allAwards(tx);
    if (existing.length) {
      if (existing.length !== 10 || existing.some(a => a.snapshotHash !== expected.hash)) throw new PrizeError("The saved award list needs review.");
      return existing.map(adminView);
    }
    const rows = await verifiedPrizeRows(tx, 11, 20, adminId, now, expected);
    return (await tx.insert(hackathonPrizeAwards).values(rows).returning()).sort((a,b)=>a.rank-b.rank).map(adminView);
  });
}
function status(a: Award) { return a.paidAt ? "paid" as const : a.requestedAt ? "requested" as const : "available" as const; }
function awardView(a: Award) {
  return { rank: a.rank, title: a.title, alias: a.alias, approvals: a.approvals, rankGd: a.rankGd, approvalGd: a.approvalGd, totalGd: a.totalGd, wallet: a.wallet, status: status(a), requestedAt: a.requestedAt?.toISOString() ?? null, paidAt: a.paidAt?.toISOString() ?? null, txHash: a.paidTxHash };
}
function adminView(a: Award) { return { id: a.id, ...awardView(a), paidLogIndex: a.paidLogIndex }; }
function actorMatches(a: Award, actor: PrizeActor) {
  return actor.id === a.userId && actor.wallet.toLowerCase() === a.wallet && actor.goodidRoot?.toLowerCase() === a.goodidRoot && Boolean(actor.verifiedAt);
}
async function ownAward(db: Db, actor: PrizeActor) {
  const [a] = await db.select().from(hackathonPrizeAwards).where(and(eq(hackathonPrizeAwards.hackathon, EVENT), eq(hackathonPrizeAwards.userId, actor.id)));
  return a;
}
export async function getOwnPrize(db: Db, actor: PrizeActor) {
  const a = await ownAward(db,actor);
  if (!a) return null;
  if (!actorMatches(a,actor)) throw new PrizeError("Your registered wallet or verification needs review. Contact support.",403);
  return awardView(a);
}
export async function requestPrize(db: Db, actor: PrizeActor, confirmedWallet: string, now = new Date()) {
  if (now < HACKATHON_CLOSE) throw new PrizeError("Voting is still open.");
  const a = await ownAward(db,actor);
  if (!a || !actorMatches(a,actor)) throw new PrizeError("This account is not eligible to claim this award.",403);
  if (!validWallet(confirmedWallet) || confirmedWallet.toLowerCase() !== a.wallet) throw new PrizeError("Confirm the wallet registered to this award.",400);
  if (a.requestedAt) return awardView(a);
  const [updated] = await db.update(hackathonPrizeAwards).set({requestedAt:now}).where(and(eq(hackathonPrizeAwards.id,a.id),isNull(hackathonPrizeAwards.requestedAt))).returning();
  return awardView(updated ?? (await ownAward(db,actor))!);
}
export async function prizeAdminList(db: Db) { return (await allAwards(db)).map(adminView); }
export function configuredPrizeSender(raw = process.env.HACKATHON_PRIZE_PAYOUT_SENDER): string | null {
  return raw && validWallet(raw) ? raw.toLowerCase() : null;
}
type ReceiptReader = Pick<PublicClient,"getChainId"|"getTransactionReceipt"|"getBlockNumber"|"getBlock">;
const transferEvent = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
const CONFIRMATIONS = 30;
export async function verifyPrizeReceipt(reader: ReceiptReader, hash: Hex, sender: string, a: Pick<Award,"wallet"|"totalGd"|"requestedAt">) {
  if (!validWallet(sender) || !a.requestedAt || !/^0x[0-9a-fA-F]{64}$/.test(hash)) throw new PrizeError("A valid approved sender, claim and transaction hash are required.",400);
  try {
    if (await reader.getChainId() !== CELO_MAINNET_ID) throw new PrizeError("This receipt is not on Celo mainnet.");
    const receipt = await reader.getTransactionReceipt({hash});
    if (receipt.status !== "success" || receipt.transactionHash.toLowerCase() !== hash.toLowerCase()) throw new PrizeError("This Celo transaction has not succeeded.");
    const [head,block] = await Promise.all([reader.getBlockNumber(),reader.getBlock({blockNumber:receipt.blockNumber})]);
    if (head < receipt.blockNumber + BigInt(CONFIRMATIONS - 1) || block.hash !== receipt.blockHash) throw new PrizeError("Wait for 30 confirmations on Celo.");
    // Block timestamps have whole-second precision. Never accept a block timestamp earlier than the exact request.
    const after = Math.ceil(Math.max(a.requestedAt.getTime(),HACKATHON_CLOSE.getTime())/1000);
    if (block.timestamp < BigInt(after)) throw new PrizeError("This transfer predates the claim request.");
    const matches = receipt.logs.flatMap(log => {
      if (log.address.toLowerCase() !== GOODDOLLAR_MAINNET.toLowerCase() || log.logIndex === null || log.removed) return [];
      try {
        const decoded = decodeEventLog({abi:[transferEvent],data:log.data,topics:log.topics});
        const {from,to,value} = decoded.args;
        return from.toLowerCase() === sender.toLowerCase() && to.toLowerCase() === a.wallet && value === parseEther(String(a.totalGd)) ? [log.logIndex] : [];
      } catch { return []; }
    });
    if (matches.length !== 1 || !Number.isInteger(matches[0]) || matches[0] < 0) throw new PrizeError("The transaction must contain one exact G$ transfer from the approved sender to this registered wallet.");
    return {txHash:hash.toLowerCase(),logIndex:matches[0],paidAt:new Date(Number(block.timestamp)*1000)};
  } catch (error) {
    if (error instanceof PrizeError) throw error;
    throw new PrizeError("Celo could not verify this receipt. Nothing was recorded.",503);
  }
}
/** Reconciliation only. Does not call a wallet, sign, send, or retry any payment. */
export async function recordPrizeReceipt(db: Db, adminId: string, awardId: string, hash: Hex, reader: ReceiptReader, sender = configuredPrizeSender()) {
  if (!sender) throw new PrizeError("The payout sender has not been approved and configured.");
  const [a] = await db.select().from(hackathonPrizeAwards).where(and(eq(hackathonPrizeAwards.id,awardId),eq(hackathonPrizeAwards.hackathon,EVENT)));
  if (!a?.requestedAt) throw new PrizeError("This winner has not requested a payout.",404);
  if (a.paidAt) {
    if (a.paidTxHash === hash.toLowerCase()) return adminView(a);
    throw new PrizeError("This award already has a confirmed receipt.");
  }
  const checked = await verifyPrizeReceipt(reader,hash,sender,a);
  return db.transaction(async raw => {
    const tx = raw as unknown as Db;
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`hackathon-prizes:${EVENT}`}))`);
    const [current] = await tx.select().from(hackathonPrizeAwards).where(eq(hackathonPrizeAwards.id,a.id));
    if (current.paidAt) {
      if (current.paidTxHash === checked.txHash && current.paidLogIndex === checked.logIndex) return adminView(current);
      throw new PrizeError("This award already has a confirmed receipt.");
    }
    const [used] = await tx.select({id:hackathonPrizeAwards.id}).from(hackathonPrizeAwards).where(and(eq(hackathonPrizeAwards.paidTxHash,checked.txHash),eq(hackathonPrizeAwards.paidLogIndex,checked.logIndex)));
    if (used) throw new PrizeError("This transfer has already been recorded for an award.");
    const [updated] = await tx.update(hackathonPrizeAwards).set({paidTxHash:checked.txHash,paidLogIndex:checked.logIndex,paidAt:checked.paidAt,paidBy:adminId}).where(and(eq(hackathonPrizeAwards.id,a.id),isNull(hackathonPrizeAwards.paidAt))).returning();
    if (!updated) throw new PrizeError("Another admin recorded a receipt. Refresh the list.");
    return adminView(updated);
  });
}
export async function prizeClaimsCsv(db: Db) {
  const escape = (v: unknown) => '"' + String(v ?? "").replace(/^[\s]*[=+\-@]/,"'$&").replaceAll('"','""') + '"';
  const rows = (await prizeAdminList(db)).filter(a => a.status !== "available");
  return [["Rank","Project","Alias","Registered wallet","Approvals","Rank G$","Approval G$","Total G$","Status","Requested at","Paid at","Transaction","Log index"], ...rows.map(a=>[a.rank,a.title,a.alias,a.wallet,a.approvals,a.rankGd,a.approvalGd,a.totalGd,a.status,a.requestedAt,a.paidAt,a.txHash,a.paidLogIndex])].map(row=>row.map(escape).join(",")).join("\r\n");
}
