import "server-only";
import { eq, sql } from "drizzle-orm";
import { keccak256, parseTransaction, type Address, type Hex, type PublicClient } from "viem";
import type { Db } from "@/server/db/client";
import { dailyRewards, rewardWalletOutbox } from "@/server/db/daily-build-schema";
import { CELO_MAINNET_ID, GOODDOLLAR_MAINNET } from "@/config/gooddollar";
import { inspectSignedTransfer, verifyOutboxReceipt, walletOutboxEnabled } from "./reward-wallet-outbox";

/** Read-only readiness. Does not fetch keys, sign, broadcast, or expose signed bytes. */
export async function walletCutoverReadiness(db:Db,sender:Address){
  const rows=await db.select().from(dailyRewards).where(sql`${dailyRewards.nonce} is not null or ${dailyRewards.rawTx} is not null`);
  const mirror=await db.select().from(rewardWalletOutbox).where(eq(rewardWalletOutbox.sender,sender.toLowerCase()));
  const keys=new Map(mirror.map(r=>[r.intentKey,r]));
  const nonceSet=new Set<number>();
  let pending=0,missing=0,invalid=0,duplicateNonce=0,confirmed=0,unmatched=0;
  for(const row of rows){
    if(row.status!=="confirmed")pending++;else confirmed++;
    if(row.nonce===null||!row.rawTx||!row.txHash){invalid++;continue}
    if(nonceSet.has(row.nonce))duplicateNonce++;nonceSet.add(row.nonce);
    const m=keys.get(row.idempotencyKey);
    if(!m){missing++;continue}
    if(m.nonce!==row.nonce||m.amountWei!==row.amountWei||m.rawTx!==row.rawTx.toLowerCase()||m.expectedHash!==row.txHash.toLowerCase()||m.status!=="confirmed")unmatched++;
  }
  const ready=pending===0&&invalid===0&&duplicateNonce===0&&missing===0&&unmatched===0;
  return {legacyRows:rows.length,confirmed,pending,missing,invalid,duplicateNonce,unmatched,ready};
}

/**
 * Test/staging backfill prototype. Deliberately rejects production and defaults to preview only.
 * Requires a canonical reader and the public reward address, never accesses the signer.
 * Every historical receipt must prove the exact original transfer; if one fails, the transaction rolls back.
 */
export async function backfillConfirmedWalletRows(db:Db,sender:Address,reader:Pick<PublicClient,"getChainId"|"getTransactionReceipt"|"getBlockNumber"|"getBlock">,opts:{apply?:boolean}={}){
  const report=await walletCutoverReadiness(db,sender);
  if(!opts.apply)return report;
  if(process.env.NODE_ENV==="production"||process.env.REWARD_WALLET_OUTBOX_BACKFILL!=="true"||walletOutboxEnabled())throw Error("Backfill writes allowed only in explicit disabled staging/test environment");
  if(report.pending||report.invalid||report.duplicateNonce||report.unmatched)throw Error("Legacy ledger has pending, ambiguous or incompatible payout records");
  return db.transaction(async raw=>{
    const tx=raw as unknown as Db;await tx.execute(sql`select pg_advisory_xact_lock(hashtext('daily-rewards'))`);
    const latest=await walletCutoverReadiness(tx,sender);
    if(latest.pending||latest.invalid||latest.duplicateNonce||latest.unmatched)throw Error("Legacy ledger changed; backfill closed");
    const rows=await tx.select().from(dailyRewards).where(sql`${dailyRewards.nonce} is not null or ${dailyRewards.rawTx} is not null`);
    for(const row of rows){
      const [existing]=await tx.select({id:rewardWalletOutbox.id}).from(rewardWalletOutbox).where(eq(rewardWalletOutbox.intentKey,row.idempotencyKey));
      if(existing)continue;
      const bytes=row.rawTx as Hex;
      const decoded=parseTransaction(bytes);
      if(decoded.gas===undefined||decoded.maxFeePerGas===undefined||row.nonce===null||!row.confirmedAt||keccak256(bytes).toLowerCase()!==row.txHash?.toLowerCase())throw Error("Legacy transfer could not be verified");
      const maxFeeWei=decoded.gas*decoded.maxFeePerGas;
      await inspectSignedTransfer(bytes,{sender,chainId:CELO_MAINNET_ID,nonce:row.nonce,recipient:row.wallet as Address,token:GOODDOLLAR_MAINNET,amountWei:BigInt(row.amountWei),maxFeeWei});
      const [inserted]=await tx.insert(rewardWalletOutbox).values({intentKey:row.idempotencyKey,source:row.kind==="day"?"day":row.kind==="payback"?"payback":"bonus",chainId:CELO_MAINNET_ID,sender:sender.toLowerCase(),recipient:row.wallet.toLowerCase(),token:GOODDOLLAR_MAINNET.toLowerCase(),amountWei:row.amountWei,maxFeeWei:maxFeeWei.toString(),nonce:row.nonce,rawTx:bytes.toLowerCase(),expectedHash:row.txHash!.toLowerCase(),createdAt:row.createdAt,updatedAt:row.confirmedAt}).returning();
      const proof=await verifyOutboxReceipt(tx,row.idempotencyKey,reader);
      if(proof.blockTime<new Date(Math.floor(+row.createdAt/1000)*1000))throw Error("Legacy receipt predates saved intent");
      await tx.update(rewardWalletOutbox).set({status:"confirmed",confirmedAt:row.confirmedAt,receiptLogIndex:proof.logIndex}).where(eq(rewardWalletOutbox.id,inserted.id));
    }
    return walletCutoverReadiness(tx,sender);
  });
}
