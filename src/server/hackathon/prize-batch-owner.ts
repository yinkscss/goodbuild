import "server-only";
import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { isAddress, parseEther, type Address } from "viem";
import type { Db } from "@/server/db/client";
import { rewardWalletOutbox } from "@/server/db/daily-build-schema";
import { HACKATHON } from "@/lib/hackathon-events";
import { FINAL_PRIZE_SNAPSHOT, verifiedPrizeRows } from "./prize-claims";
import { prepareWalletIntent, walletOutboxEnabled, type OutboxAdapter } from "@/server/daily-build/reward-wallet-outbox";
import { walletCutoverReadiness } from "@/server/daily-build/reward-wallet-cutover";

export type BatchChoice=1|2|3; // batch 3 is rank 3 alone, after explicit review.
type Recipient={rank:number;wallet:string;totalGd:number;title:string};
type Owner={id:string;wallet:string};
type BatchDeps={sender:Address;maxFeeWei:bigint;adapter:OutboxAdapter};
const key=(rank:number)=>`hackathon-prize:${HACKATHON.id}:rank:${rank}`;
function requireOwner(actor:Owner){
  const owner=process.env.HACKATHON_PRIZE_OWNER_WALLET;
  if(!owner||!isAddress(owner,{strict:false})||owner.toLowerCase()!==actor.wallet.toLowerCase())throw Error("Prize payout owner authorization required");
}
function digest(rows:Recipient[],choice:BatchChoice,snapshotHash:string){
  return createHash("sha256").update(JSON.stringify([HACKATHON.id,snapshotHash,choice,rows.map(r=>[r.rank,r.wallet,r.totalGd])])).digest("hex");
}
/** Staging-only batch preparation. Production activation is deliberately unavailable. */
export async function prepareOwnerPrizeBatch(db:Db,actor:Owner,input:{choice:BatchChoice;digest:string;confirm:true;rank3Reviewed?:true},deps:BatchDeps,now=new Date(),expected=FINAL_PRIZE_SNAPSHOT){
  requireOwner(actor);
  if(process.env.NODE_ENV==="production"||process.env.HACKATHON_PRIZE_STAGING_ENABLED!=="true"||!walletOutboxEnabled())throw Error("Prize batch execution unavailable pending cutover");
  if(input.confirm!==true||![1,2,3].includes(input.choice))throw Error("Confirm the exact payout batch");
  if(input.choice===3&&input.rank3Reviewed!==true)throw Error("Rank 3 prior-transfer review required");
  // Protect the scheduled Nigeria daily bank opening and settlement window, even in staging canaries.
  const h=now.getUTCHours()*60+now.getUTCMinutes();
  if(h>=12*60&&h<=14*60)throw Error("Daily bank opening/settlement window is protected");
  return db.transaction(async raw=>{
    const tx=raw as unknown as Db;
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('daily-rewards'))`);
    if(!(await walletCutoverReadiness(tx,deps.sender)).ready)throw Error("Reward wallet cutover is incomplete");
    const ranked=await verifiedPrizeRows(tx,1,20,actor.id,now,expected);
    const rows=ranked.filter(a=>input.choice===1?a.rank<=5&&a.rank!==3:input.choice===2?a.rank>=6&&a.rank<=10:a.rank===3);
    if(digest(rows,input.choice,expected.hash)!==input.digest)throw Error("Batch preview changed; review again");
    if(input.choice===2){
      for(const rank of [1,2,4,5]){
        const [a]=await tx.select().from(rewardWalletOutbox).where(eq(rewardWalletOutbox.intentKey,key(rank)));
        if(a?.status!=="confirmed")throw Error("Batch 1 must be reconciled first");
      }
    }
    const results=[];
    for(const row of rows){
      results.push(await prepareWalletIntent(tx,{intentKey:key(row.rank),source:"prize",sender:deps.sender,recipient:row.wallet as Address,amountWei:parseEther(String(row.totalGd)),maxFeeWei:deps.maxFeeWei,authorization:{owner:actor.wallet as Address,digest:input.digest}},deps.adapter,now));
    }
    // Atomic: all intents saved together or rolled back. No send occurs here.
    return results;
  });
}
export async function ownerBatchReview(db:Db,actor:Owner,choice:BatchChoice,now=new Date(),expected=FINAL_PRIZE_SNAPSHOT){
  requireOwner(actor);
  const rows=(await verifiedPrizeRows(db,1,20,actor.id,now,expected)).filter(a=>choice===1?a.rank<=5&&a.rank!==3:choice===2?a.rank>=6&&a.rank<=10:a.rank===3).map(a=>({rank:a.rank,wallet:a.wallet,totalGd:a.totalGd,title:a.title}));
  return {choice,digest:digest(rows,choice,expected.hash),rows,grossGd:rows.reduce((n,a)=>n+a.totalGd,0),stagingOnly:true};
}
