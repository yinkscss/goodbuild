// Re-send rewards-wallet payouts that were signed but never landed on Celo (D225).
//
// Every payout from the rewards wallet takes the next nonce. If one signed transaction is dropped before it is mined
// (8 Dec 2026: nonce 161), every later one waits behind it, and before this nothing sent it again. This sweep pushes
// the already-signed transactions again, lowest nonce first. It needs no key: a signed transaction can only ever pay
// what it was signed for, once, so re-sending it can't pay twice. That is why the worker can run it without the
// rewards key, which stays on the web server.
import { and, asc, eq, isNotNull, lt } from "drizzle-orm";
import { formatEther, keccak256, parseTransaction, recoverTransactionAddress, type Hex } from "viem";

import type { Db } from "@/server/db/client";
import { dailyRewards } from "@/server/db/daily-build-schema";

import type { RewardChain } from "./payout";
import { resendWalletOutbox, walletOutboxEnabled } from "./reward-wallet-outbox";

/** A payout younger than this is still being sent by the request that signed it. */
export const RESEND_AFTER_MS = 2 * 60 * 1000;

/** Broadcast errors that mean the node already has (or had) this exact transaction. */
const ALREADY = /already known|known transaction|nonce too low|already imported/i;

export type ResendFailure = { nonce: number | null; error: string; rawTx?: Hex };
export type ResendResult = { checked: number; settled: number; resent: number; failed: ResendFailure[] };

export async function resendStuckPayouts(db: Db, chain: Pick<RewardChain, "broadcast" | "status" | "receiptReader">, opts: { now?: Date; limit?: number } = {}): Promise<ResendResult> {
  if(walletOutboxEnabled())return resendWalletOutbox(db,chain,opts);
  const cutoff = new Date((opts.now ?? new Date()).getTime() - RESEND_AFTER_MS);
  const rows = await db
    .select()
    .from(dailyRewards)
    .where(and(eq(dailyRewards.status, "signed"), isNotNull(dailyRewards.rawTx), lt(dailyRewards.createdAt, cutoff)))
    .orderBy(asc(dailyRewards.nonce))
    .limit(opts.limit ?? 100);

  const result: ResendResult = { checked: rows.length, settled: 0, resent: 0, failed: [] };
  for (const row of rows) {
    const raw = row.rawTx as Hex;
    const hash = (row.txHash as Hex | null) ?? keccak256(raw);
    if (await settle(db, row.id, hash, chain)) {
      result.settled++;
      continue;
    }
    try {
      await chain.broadcast(raw);
      result.resent++;
    } catch (error) {
      const message = (error as Error).message ?? String(error);
      if (!ALREADY.test(message)) {
        result.failed.push({ nonce: row.nonce, error: message.slice(0, 200), rawTx: raw });
        continue;
      }
      // "nonce too low" can also mean it was mined just now. Look once more; if it still isn't ours, another
      // transaction took this nonce and this payout can never land: hold it for the owner instead of retrying forever.
      if (await settle(db, row.id, hash, chain)) result.settled++;
      else if (/nonce too low/i.test(message)) {
        await db.update(dailyRewards).set({ status: "needs_review", error: "nonce_used" }).where(and(eq(dailyRewards.id, row.id), eq(dailyRewards.status, "signed")));
        result.failed.push({ nonce: row.nonce, error: "nonce used by another transaction" });
      }
    }
    if (!row.txHash) await db.update(dailyRewards).set({ txHash: hash }).where(eq(dailyRewards.id, row.id));
  }
  return result;
}

/** Records a mined payout. True once the chain has a receipt for it. */
async function settle(db: Db, id: string, hash: Hex, chain: Pick<RewardChain, "status">): Promise<boolean> {
  const status = await chain.status(hash);
  if (status === "success") {
    await db.update(dailyRewards).set({ status: "confirmed", confirmedAt: new Date(), txHash: hash }).where(and(eq(dailyRewards.id, id), eq(dailyRewards.status, "signed")));
    return true;
  }
  if (status === "reverted") {
    await db.update(dailyRewards).set({ status: "needs_review", error: "reverted", txHash: hash }).where(and(eq(dailyRewards.id, id), eq(dailyRewards.status, "signed")));
    return true;
  }
  return false;
}

/**
 * The owner's Telegram line for a payout the chain keeps refusing (D241). When the rewards wallet holds less CELO than
 * the stuck transaction's own most fee (its gas × max fee, plus value), that is the cause, whatever words the node
 * used ("Missing or invalid parameters" on forno, 15 Dec 2026): say so, with what to send. Anything else, or a
 * balance that can't be read, keeps the node's words.
 */
export async function payoutFailureAlert(failure: ResendFailure, chain: Pick<RewardChain, "balances">): Promise<string> {
  const plain = `Rewards payout ${failure.nonce} keeps failing to send (${failure.error}). Every later payout waits behind it.`;
  if (!failure.rawTx || !chain.balances) return plain;
  try {
    const tx = parseTransaction(failure.rawTx);
    const price = tx.maxFeePerGas ?? tx.gasPrice;
    if (tx.gas === undefined || price === undefined) return plain;
    const need = tx.gas * price + (tx.value ?? BigInt(0));
    const wallet = await recoverTransactionAddress({ serializedTransaction: failure.rawTx as Parameters<typeof recoverTransactionAddress>[0]["serializedTransaction"] });
    const { celoWei } = await chain.balances(wallet);
    if (celoWei >= need) return plain;
    const short = need - celoWei;
    return `Rewards wallet ${wallet} is out of CELO for network fees: it has ${formatEther(celoWei)} CELO, and payout ${failure.nonce} needs ${formatEther(need)} CELO on hand. Send it at least ${formatEther(short)} CELO (1–2 CELO covers a busy day). Payout ${failure.nonce} goes out by itself within 2 minutes after, then the ones waiting behind it.`;
  } catch {
    return plain;
  }
}
