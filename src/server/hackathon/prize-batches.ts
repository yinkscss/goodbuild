import "server-only";
import { type Address, formatEther } from "viem";
import type { Db } from "@/server/db/client";
import { bankFunding, type BankFunding } from "@/server/daily-build/bank";
import { ngnPerGd } from "@/server/daily-build/price";
import { rewardFeeWei, viemRewardChain } from "@/server/daily-build/payout";
import { FINAL_PRIZE_SNAPSHOT, verifiedPrizeRows } from "./prize-claims";

// The public address documented by D196. This preview never loads or uses the wallet's private key.
const REWARD_WALLET: Address = "0x01AC17dE44222dF5ea96a7843a5f1dc800C7aE47";
export const BATCH_SEND_BLOCKER = "Sending is disabled: the daily wallet's nonce and pending-transfer accounting do not yet include a dedicated prize ledger.";
export function batchForecast(funding: BankFunding | null, feeCelo: number | null, amount: number, recipients: number, pending: number | null) {
  if (!funding || feeCelo === null || !Number.isFinite(feeCelo) || feeCelo <= 0 || pending === null) return null;
  const reserveGd = funding.heldGd + funding.sharesGd + funding.bankGd + funding.potGd + funding.paybackGd;
  // Existing funding uses a typical fee for daily transfers; use their full gas limit and max fee here.
  // A conservative requirement preserves all currently held CELO if daily funding is short.
  // This preview is planning only, never an approval or an authorization to transact.
  const extraCelo = feeCelo * (recipients + pending);
  return {
    walletGd: funding.walletGd, reserveGd, freeGd: Math.max(0, funding.walletGd - reserveGd),
    topupGd: Math.max(0, reserveGd + amount - funding.walletGd),
    walletCelo: funding.walletCelo, existingDailyFeeShortfallCelo: funding.addCelo,
    additionalBatchFeeCelo: Math.ceil(extraCelo * 100) / 100,
    conservativeTopupCelo: Math.ceil((funding.addCelo + extraCelo) * 100) / 100,
    pendingNonceCount: pending,
    feeForecast: funding.addCelo > 0 ? "Daily fee reserve is short" : "Keep daily fee reserve intact",
  };
}

export async function previewPrizeBatches(db: Db, adminId: string, now = new Date(), expected = FINAL_PRIZE_SNAPSHOT) {
  // Revalidate every top-20 recipient to catch duplicates across batches and claims.
  const rows = await verifiedPrizeRows(db, 1, 20, adminId, now, expected);
  const top = rows.filter(a=>a.rank <= 10).map(a=>({
    rank:a.rank, title:a.title, alias:a.alias, wallet:a.wallet, rankGd:a.rankGd, approvalGd:a.approvalGd, totalGd:a.totalGd,
    identityVerified:true, receiptStatus:"not_reconciled" as const,
    hold: a.rank === 3 ? "Review 4,600 G$ received from unrelated wallets; no prior prize payment was proven. Do not deduct or release without owner confirmation." : null,
  }));
  const first = top.slice(0,5), second = top.slice(5);
  return [
    {batch:1, rows:first, grossGd:first.reduce((n,a)=>n+a.totalGd,0), heldGd:first.filter(a=>a.hold).reduce((n,a)=>n+a.totalGd,0), stage:"Review every receipt; rank 3 held."},
    {batch:2, rows:second, grossGd:second.reduce((n,a)=>n+a.totalGd,0), heldGd:0, stage:"Wait until batch 1 reconciles except rank 3."},
  ];
}

export async function readPrizeFunding(db:Db, now=new Date()) {
  try {
    const chain=viemRewardChain();
    // The funding reader only needs an address. Remove any possibility of signing.
    const signer={ address:REWARD_WALLET, signTransaction:async()=>{throw new Error("Read-only forecast");} };
    const [funding,fees,pending,mined]=await Promise.all([
      bankFunding(db,{signer,chain,price:ngnPerGd},now),chain.fees(),chain.pendingNonce(REWARD_WALLET),chain.minedNonce!(REWARD_WALLET),
    ]);
    return {funding,feeCelo:Number(formatEther(rewardFeeWei(fees))),pending:Math.max(0,pending-mined)};
  } catch { return {funding:null,feeCelo:null,pending:null}; }
}
