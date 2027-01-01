import "server-only";

import { and, asc, eq, inArray, lt, sql } from "drizzle-orm";
import { decodeEventLog, decodeFunctionData, isAddress, keccak256, parseAbi, parseAbiItem, parseTransaction, recoverTransactionAddress, zeroAddress, type Address, type Hex, type PublicClient } from "viem";
import { CELO_MAINNET_ID, GOODDOLLAR_MAINNET } from "@/config/gooddollar";
import type { Db } from "@/server/db/client";
import { dailyRewards, rewardWalletOutbox } from "@/server/db/daily-build-schema";

// This module is dormant: no route, signer, worker, or existing payout path calls it yet.
// Do not set the enable flag until all daily writers, bank growth, and reconciliation use the same outbox.
const LOCK = sql`select pg_advisory_xact_lock(hashtext('daily-rewards'))`;
const ABI = parseAbi(["function transfer(address to,uint256 amount) returns (bool)"]);
const TRANSFER=parseAbiItem("event Transfer(address indexed from,address indexed to,uint256 value)");
const LAG_MS=20_000;
type Source="day"|"bonus"|"payback"|"prize";
type Row=typeof rewardWalletOutbox.$inferSelect;
export type WalletIntent={intentKey:string;source:Source;sender:Address;recipient:Address;amountWei:bigint;maxFeeWei:bigint;authorization?:{owner:Address;digest:string}};
type Scope={sender:Address;chainId:number;nonce:number;recipient:Address;token:Address;amountWei:bigint;maxFeeWei:bigint};
export type FundingSnapshot={chainId:number;pendingNonce:number;minedNonce:number;gdWei:bigint;celoWei:bigint;protectedGdWei:bigint;protectedCeloWei:bigint;readAt:Date};
export type OutboxAdapter={
  /** Must read balances and existing daily obligations afresh under the database lock. */
  funding:(tx:Db,sender:Address)=>Promise<FundingSnapshot>;
  /** Returns a signed transaction but MUST NOT broadcast. No production adapter is installed. */
  prepareSigned:(scope:Scope)=>Promise<Hex>;
  /** Test seam; real production adapter must use inspectSignedTransfer. */
  inspectSigned?:(raw:Hex,scope:Scope)=>Promise<void>;
};
export type ReceiptProof={canonical:boolean;chainId:number;hash:Hex;sender:Address;recipient:Address;token:Address;amountWei:bigint;logIndex:number;confirmations:number;success:boolean;blockTime:Date};
const lower=(a:string)=>a.toLowerCase();
const valid=(a:string)=>isAddress(a,{strict:false})&&lower(a)!==zeroAddress;
const safeAmount=(n:bigint)=>n>BigInt(0)&&n.toString().length<=78;
export const walletOutboxEnabled=()=>process.env.REWARD_WALLET_OUTBOX_ENABLED==="true";
const getRow=async(db:Db,key:string)=>(await db.select().from(rewardWalletOutbox).where(eq(rewardWalletOutbox.intentKey,key)))[0];
const publicRow=(r:Row)=>({id:r.id,intentKey:r.intentKey,source:r.source,nonce:r.nonce,hash:r.expectedHash,status:r.status});
function matches(r:Row,i:WalletIntent){
  return r.source===i.source&&r.sender===lower(i.sender)&&r.recipient===lower(i.recipient)&&r.token===lower(GOODDOLLAR_MAINNET)&&r.amountWei===i.amountWei.toString()&&r.maxFeeWei===i.maxFeeWei.toString()&&r.authorizedBy===(i.authorization?lower(i.authorization.owner):null)&&r.authorizationDigest===(i.authorization?.digest??null);
}
export async function inspectSignedTransfer(raw:Hex,s:Scope) {
  const tx=parseTransaction(raw);
  const sender=await recoverTransactionAddress({serializedTransaction:raw as Parameters<typeof recoverTransactionAddress>[0]["serializedTransaction"]});
  if(tx.chainId!==s.chainId||tx.nonce!==s.nonce||lower(tx.to??"")!==lower(s.token)||lower(sender)!==lower(s.sender)||tx.value!==undefined&&tx.value!==BigInt(0)||!tx.data||tx.gas===undefined||tx.maxFeePerGas===undefined||tx.gas*tx.maxFeePerGas>s.maxFeeWei)throw Error("Signed transfer does not match wallet intent");
  const decoded=decodeFunctionData({abi:ABI,data:tx.data});
  if(decoded.functionName!=="transfer"||lower(decoded.args[0])!==lower(s.recipient)||decoded.args[1]!==s.amountWei)throw Error("Signed transfer has a different recipient or amount");
}
export async function walletReservations(db:Db,sender:Address,now=new Date()){
  const rows=await db.select().from(rewardWalletOutbox).where(and(eq(rewardWalletOutbox.chainId,CELO_MAINNET_ID),eq(rewardWalletOutbox.sender,lower(sender))));
  const pending=rows.filter(r=>r.status!=="confirmed"||!r.confirmedAt||r.confirmedAt.getTime()>=now.getTime()-LAG_MS);
  return {
    gdWei:pending.reduce((n,r)=>n+BigInt(r.amountWei),BigInt(0)),
    celoWei:pending.reduce((n,r)=>n+BigInt(r.maxFeeWei),BigInt(0)),
    highestNonce:rows.reduce((n,r)=>Math.max(n,r.nonce),-1),
    unresolved:rows.filter(r=>r.status!=="confirmed"),
    recentGdWei:pending.filter(r=>r.status==="confirmed").reduce((n,r)=>n+BigInt(r.amountWei),BigInt(0)),
    recentCeloWei:pending.filter(r=>r.status==="confirmed").reduce((n,r)=>n+BigInt(r.maxFeeWei),BigInt(0)),
  };
}
/**
 * Durable common allocator. Returns only public metadata after commit. This never broadcasts.
 * Caller supplies verified entitlement, owner confirmation and daily obligations only through
 * audited server code. Feature flag alone is NOT a migration or authorization mechanism.
 */
export async function prepareWalletIntent(db:Db,i:WalletIntent,adapter:OutboxAdapter,now=new Date()){
  if(!walletOutboxEnabled())throw Error("Reward wallet outbox is disabled");
  if(!i.intentKey||i.intentKey.length>240||!valid(i.sender)||!valid(i.recipient)||!safeAmount(i.amountWei)||!safeAmount(i.maxFeeWei))throw Error("Invalid wallet intent");
  if(i.source==="prize"&&(!i.authorization||!valid(i.authorization.owner)||!/^([0-9a-f]{64})$/.test(i.authorization.digest)))throw Error("Explicit owner authorization required");
  if(i.source!=="prize"&&i.authorization)throw Error("Unexpected authorization");
  return db.transaction(async raw=>{
    const tx=raw as unknown as Db;
    await tx.execute(LOCK);
    const old=await getRow(tx,i.intentKey);
    if(old){if(!matches(old,i))throw Error("Immutable payout intent");return publicRow(old)}
    // Never authorize a new nonce while legacy signed records are invisible to the outbox.
    // Historical rows must be reconciled/backfilled under a coordinated cutover before activation.
    const [legacy]=await tx.select({n:sql<number>`count(*)::int`}).from(dailyRewards).where(sql`
      (${dailyRewards.nonce} is not null or ${dailyRewards.rawTx} is not null) and not exists (
        select 1 from reward_wallet_outbox o where o.intent_key=${dailyRewards.idempotencyKey}
          and o.chain_id=${CELO_MAINNET_ID} and o.sender=${lower(i.sender)} and o.nonce=${dailyRewards.nonce}
          and o.raw_tx=lower(${dailyRewards.rawTx}) and o.amount_wei=${dailyRewards.amountWei}
      )`);
    if(legacy.n)throw Error("Legacy reward ledger has not completed outbox cutover");
    const reservations=await walletReservations(tx,i.sender,now);
    const funding=await adapter.funding(tx,i.sender);
    if(funding.chainId!==CELO_MAINNET_ID||!Number.isSafeInteger(funding.pendingNonce)||!Number.isSafeInteger(funding.minedNonce)||funding.pendingNonce<funding.minedNonce||funding.minedNonce<0||funding.readAt.getTime()<now.getTime()-5000||funding.readAt.getTime()>now.getTime()+5000||[funding.gdWei,funding.celoWei,funding.protectedGdWei,funding.protectedCeloWei].some(x=>x<BigInt(0)))throw Error("Unverified or stale wallet funding");
    // A replacement or disappeared old nonce is review-only. Never silently allocate past it.
    if(reservations.unresolved.some(r=>r.status==="review"||r.nonce<funding.minedNonce))throw Error("Unresolved wallet transaction requires review");
    if(funding.gdWei<reservations.gdWei+funding.protectedGdWei+i.amountWei||funding.celoWei<reservations.celoWei+funding.protectedCeloWei+i.maxFeeWei)throw Error("Insufficient uncommitted reward wallet funding");
    const nonce=Math.max(funding.pendingNonce,reservations.highestNonce+1);
    const scope={sender:i.sender,chainId:CELO_MAINNET_ID,nonce,recipient:i.recipient,token:GOODDOLLAR_MAINNET,amountWei:i.amountWei,maxFeeWei:i.maxFeeWei};
    const signed=await adapter.prepareSigned(scope);
    await (adapter.inspectSigned??inspectSignedTransfer)(signed,scope);
    const hash=keccak256(signed);
    const [row]=await tx.insert(rewardWalletOutbox).values({intentKey:i.intentKey,source:i.source,chainId:CELO_MAINNET_ID,sender:lower(i.sender),recipient:lower(i.recipient),token:lower(GOODDOLLAR_MAINNET),amountWei:i.amountWei.toString(),maxFeeWei:i.maxFeeWei.toString(),nonce,rawTx:lower(signed),expectedHash:lower(hash),authorizedBy:i.authorization?lower(i.authorization.owner):null,authorizationDigest:i.authorization?.digest??null,createdAt:now,updatedAt:now}).returning();
    return publicRow(row);
  });
}
/** Read-only queue. Raw signed bytes are strictly internal; do not expose in admin API. */
export async function inspectWalletQueue(db:Db,sender:Address,now=new Date()){
  const {unresolved}=await walletReservations(db,sender,now);
  return unresolved.sort((a,b)=>a.nonce-b.nonce).map(publicRow);
}
/** Records unknown/observed/review only, without creating a new spend or claiming success. */
export async function noteWalletResult(db:Db,key:string,hash:Hex,status:"unknown"|"observed"|"review",reason?:string,now=new Date()){
  if(!walletOutboxEnabled())throw Error("Reward wallet outbox is disabled");
  return db.transaction(async raw=>{
    const tx=raw as unknown as Db;await tx.execute(LOCK);
    const row=await getRow(tx,key);
    if(!row||row.expectedHash!==lower(hash))throw Error("Unknown or different wallet transaction");
    if(row.status==="confirmed"||row.status==="review")return publicRow(row);
    const [next]=await tx.update(rewardWalletOutbox).set({status,updatedAt:now,reviewReason:status==="review"?(reason??"Review required").slice(0,200):null}).where(eq(rewardWalletOutbox.id,row.id)).returning();
    return publicRow(next);
  });
}
/** Accept a proof only from the future canonical receipt adapter. Never marks a mismatched transfer paid. */
export async function confirmWalletReceipt(db:Db,key:string,proof:ReceiptProof,now=new Date()){
  if(!walletOutboxEnabled())throw Error("Reward wallet outbox is disabled");
  return db.transaction(async raw=>{
    const tx=raw as unknown as Db;await tx.execute(LOCK);
    const row=await getRow(tx,key);
    if(!row||row.expectedHash!==lower(proof.hash)||!proof.success||!proof.canonical||proof.chainId!==row.chainId||lower(proof.sender)!==row.sender||lower(proof.recipient)!==row.recipient||lower(proof.token)!==row.token||proof.amountWei!==BigInt(row.amountWei)||!Number.isInteger(proof.logIndex)||proof.logIndex<0||proof.confirmations<30||Math.floor(proof.blockTime.getTime()/1000)<Math.floor(row.createdAt.getTime()/1000))throw Error("Receipt does not prove the exact transfer");
    if(row.status==="review")throw Error("Owner review is required");
    if(row.status==="confirmed"){
      if(row.receiptLogIndex!==proof.logIndex)throw Error("Receipt cannot be replaced");
      return publicRow(row);
    }
    const [next]=await tx.update(rewardWalletOutbox).set({status:"confirmed",confirmedAt:now,receiptLogIndex:proof.logIndex,updatedAt:now,reviewReason:null}).where(eq(rewardWalletOutbox.id,row.id)).returning();
    return publicRow(next);
  });
}

/** Canonical chain receipt adapter; read-only and fail-closed. No private key or RPC send call. */
export async function verifyOutboxReceipt(db:Db,key:string,reader:Pick<PublicClient,"getChainId"|"getTransactionReceipt"|"getBlockNumber"|"getBlock">):Promise<ReceiptProof>{
  const row=await getRow(db,key);
  if(!row)throw Error("Unknown wallet intent");
  if(await reader.getChainId()!==CELO_MAINNET_ID)throw Error("Wrong Celo network");
  const hash=row.expectedHash as Hex;
  const receipt=await reader.getTransactionReceipt({hash});
  if(receipt.status!=="success"||lower(receipt.transactionHash)!==lower(hash))throw Error("Wallet transaction not successful");
  const [head,block]=await Promise.all([reader.getBlockNumber(),reader.getBlock({blockNumber:receipt.blockNumber})]);
  const confirmations=head-receipt.blockNumber+BigInt(1);
  if(confirmations<BigInt(30)||block.hash!==receipt.blockHash)throw Error("Wallet receipt not final or canonical");
  const matches=receipt.logs.flatMap(log=>{
    if(lower(log.address)!==row.token||log.removed||log.logIndex===null)return [];
    try{
      const d=decodeEventLog({abi:[TRANSFER],data:log.data,topics:log.topics});
      return lower(d.args.from)===row.sender&&lower(d.args.to)===row.recipient&&d.args.value===BigInt(row.amountWei)?[log.logIndex]:[];
    }catch{return []}
  });
  if(matches.length!==1||!Number.isInteger(matches[0])||matches[0]<0)throw Error("Receipt does not contain one exact transfer");
  return {canonical:true,chainId:CELO_MAINNET_ID,hash,sender:row.sender as Address,recipient:row.recipient as Address,token:row.token as Address,amountWei:BigInt(row.amountWei),logIndex:matches[0],confirmations:Number(confirmations),success:true,blockTime:new Date(Number(block.timestamp)*1000)};
}

/** Internal-only record retrieval for the caller's same database transaction. Never expose rawTx through a route. */
export async function savedWalletTransfer(db:Db,key:string) {
  const row=await getRow(db,key);
  if(!row)throw Error("Missing durable wallet outbox row");
  return {nonce:row.nonce,rawTx:row.rawTx as Hex,hash:row.expectedHash as Hex};
}

/** Reconcile the legacy entitlement mirror. Idempotent recovery after a crash between ledger and mirror commits.
 * Only daily sources have a legacy reward row. Prize status remains in its own entitlement ledger.
 */
export async function syncLegacyRewardMirror(db:Db,key:string){
  if(!walletOutboxEnabled())throw Error("Reward wallet outbox is disabled");
  return db.transaction(async raw=>{
    const tx=raw as unknown as Db;await tx.execute(LOCK);
    const row=await getRow(tx,key);
    if(!row||row.source==="prize")return;
    const [legacy]=await tx.select().from(dailyRewards).where(eq(dailyRewards.idempotencyKey,key));
    if(!legacy||legacy.nonce!==row.nonce||legacy.rawTx?.toLowerCase()!==row.rawTx||legacy.amountWei!==row.amountWei||legacy.wallet.toLowerCase()!==row.recipient)throw Error("Daily reward mirror missing or changed");
    if(row.status==="confirmed")await tx.update(dailyRewards).set({status:"confirmed",confirmedAt:row.confirmedAt,txHash:row.expectedHash}).where(eq(dailyRewards.idempotencyKey,key));
    else if(row.status==="review")await tx.update(dailyRewards).set({status:"needs_review",error:row.reviewReason??"outbox_review",txHash:row.expectedHash}).where(eq(dailyRewards.idempotencyKey,key));
    else await tx.update(dailyRewards).set({txHash:row.expectedHash}).where(eq(dailyRewards.idempotencyKey,key));
  });
}
type SendReader={receiptReader?:Pick<PublicClient,"getChainId"|"getTransactionReceipt"|"getBlockNumber"|"getBlock">;status:(hash:Hex)=>Promise<"success"|"reverted"|null>;broadcast:(raw:Hex)=>Promise<Hex>};
/** Dispatch only an already durable intent. No new signing or business transfer creation. */
export async function dispatchWalletIntent(db:Db,key:string,chain:SendReader,now=new Date()){
  if(!walletOutboxEnabled()||!chain.receiptReader)throw Error("Wallet outbox dispatch is disabled or receipt reader unavailable");
  const row=await getRow(db,key);
  if(!row)throw Error("Unknown wallet intent");
  const hash=row.expectedHash as Hex;
  if(row.status==="confirmed"||row.status==="review"){await syncLegacyRewardMirror(db,key);return publicRow(row)}
  const settle=async()=>{
    const status=await chain.status(hash);
    if(status==="reverted")return noteWalletResult(db,key,hash,"review","reverted",now);
    if(status==="success"){
      try{
        const proof=await verifyOutboxReceipt(db,key,chain.receiptReader!);
        return await confirmWalletReceipt(db,key,proof,now);
      }catch(error){
        const message=(error as Error).message;
        if(/wrong celo network|one exact transfer|exact transfer|owner review/i.test(message))return noteWalletResult(db,key,hash,"review","canonical receipt mismatch",now);
        return noteWalletResult(db,key,hash,"observed",undefined,now);
      }
    }
    return null;
  };
  let result=await settle();
  if(!result&&row.status!=="observed"){
    try{
      const actual=await chain.broadcast(row.rawTx as Hex);
      if(lower(actual)!==lower(hash))result=await noteWalletResult(db,key,hash,"review","unexpected broadcast hash",now);
    }catch(error){
      if(/nonce too low/i.test(String(error)))result=await settle()??await noteWalletResult(db,key,hash,"review","nonce used by a different transaction",now);
    }
    result??=await settle()??await noteWalletResult(db,key,hash,"unknown",undefined,now);
  }
  result??=publicRow(row);
  await syncLegacyRewardMirror(db,key);
  return result;
}
/** Service sweep processes only previously prepared/authorized intents in nonce order. */
export async function resendWalletOutbox(db:Db,chain:SendReader,opts:{now?:Date;limit?:number}={}){
  if(!walletOutboxEnabled()||!chain.receiptReader)throw Error("Wallet outbox dispatch is disabled or receipt reader unavailable");
  const now=opts.now??new Date();
  const rows=await db.select({key:rewardWalletOutbox.intentKey,nonce:rewardWalletOutbox.nonce}).from(rewardWalletOutbox)
    .where(and(inArray(rewardWalletOutbox.status,["signed","unknown","observed"]),lt(rewardWalletOutbox.updatedAt,new Date(+now-120000))))
    .orderBy(asc(rewardWalletOutbox.nonce)).limit(opts.limit??100);
  // Repair a legacy mirror if a previous worker disappeared after durable state commit.
  const repairs=await db.select({key:rewardWalletOutbox.intentKey}).from(rewardWalletOutbox).innerJoin(dailyRewards,eq(dailyRewards.idempotencyKey,rewardWalletOutbox.intentKey)).where(sql`
    (${rewardWalletOutbox.status}='confirmed' and ${dailyRewards.status}<>'confirmed') or
    (${rewardWalletOutbox.status}='review' and ${dailyRewards.status}<>'needs_review')`).limit(opts.limit??100);
  for(const repair of repairs)await syncLegacyRewardMirror(db,repair.key);
  const result={checked:rows.length,settled:0,resent:0,failed:[] as {nonce:number;error:string}[]};
  for(const row of rows){
    try{
      const next=await dispatchWalletIntent(db,row.key,chain,now);
      if(next.status==="confirmed")result.settled++;
      else if(next.status==="review")result.failed.push({nonce:row.nonce,error:"Owner review required"});
      else if(next.status==="unknown")result.resent++;
    }catch(error){result.failed.push({nonce:row.nonce,error:(error as Error).message.slice(0,200)})}
  }
  return result;
}
