// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { encodeAbiParameters, encodeEventTopics, parseAbiItem, parseEther, type Hex } from "viem";
import { GOODDOLLAR_MAINNET } from "@/config/gooddollar";
import { HACKATHON } from "@/lib/hackathon-events";
import { getDb, createTestDb, type Db } from "@/server/db/client";
import { hackathonApprovals, hackathonEntries, hackathonParticipants, hackathonPrizeAwards } from "@/server/db/hackathon-schema";
import { sessions, users } from "@/server/db/schema";
import { listEntries } from "./community";
import { batchForecast, previewPrizeBatches } from "./prize-batches";
import { ownerBatchReview, prepareOwnerPrizeBatch } from "./prize-batch-owner";
import { makePrizeOwnerHandlers } from "./prize-owner-http";
import { rewardWalletOutbox } from "@/server/db/daily-build-schema";
import { POST as ownerBatchPost } from "@/app/api/hackathon/prize-batch-owner/route";
import { freezePrizeAwards, getOwnPrize, prizeAdminList, prizeClaimsCsv, prizeSnapshot, recordPrizeReceipt, requestPrize, verifyPrizeReceipt } from "./prize-claims";

const now=new Date("2027-01-01T09:00:00Z"), before=new Date("2026-12-31T12:00:00Z");
const address=(n:number)=>("0x"+n.toString(16).padStart(40,"0")) as Hex;
const hash=("0x"+"ab".repeat(32)) as Hex;
const blockHash=("0x"+"cd".repeat(32)) as Hex;
const sender=address(999);
let db:Db;
let actors: (typeof users.$inferSelect)[];
let admin: typeof users.$inferSelect;
const auth = vi.hoisted(()=>({user:null as unknown,reader:null as unknown,db:null as unknown}));
vi.mock("@/server/auth/http",()=>({requireSession:async()=>{if(!auth.user) throw Error("Unauthorized");return {user:auth.user}},errorResponse:()=>new Response(null,{status:401})}));
vi.mock("@/server/db/client",async orig=>({...await orig<typeof import("@/server/db/client")>(),getDb:async()=>auth.db}));
vi.mock("@/server/deploy/service",()=>({publicClientFor:()=>auth.reader}));
import { GET as ownGet, POST as ownPost } from "@/app/api/hackathon/prize-claim/route";
import { GET as adminGet, POST as adminPost } from "@/app/api/hackathon/prize-admin/route";
import { GET as exportGet } from "@/app/api/hackathon/prize-admin/export/route";

async function fixture(){
  const ids = [...Array(22)].map((_,i)=>i+1);
  const entries=await db.insert(hackathonEntries).values(ids.map((n,i)=>({hackathon:HACKATHON.id,userId:actors[i].id,alias:n===11?"=formula":"Builder "+n,title:"App "+n,pitch:"A useful app",liveUrl:n<=21?`https://app-${n}.goodbuildit.xyz`:"",createdAt:new Date(+before+i*1000)}))).returning();
  const approvals=entries.flatMap((e,i)=>Array.from({length:i<21?21-i:0},(_,j)=>({entryId:e.id,goodidRoot:address(1000+i*100+j),createdAt:before})));
  await db.insert(hackathonApprovals).values(approvals);
  return entries;
}
async function opened(){
  await fixture();
  const expected=prizeSnapshot(await listEntries(db));
  const awards=await freezePrizeAwards(db,admin.id,now,expected);
  return {expected,awards};
}
function readerFor(a: {wallet:string;totalGd:number}, opts:{from?:Hex;to?:Hex;amount?:bigint;contract?:Hex;chain?:number;head?:bigint;timestamp?:bigint;success?:boolean;index?:number;duplicate?:boolean}={}){
  const {from=sender,to=a.wallet as Hex,amount=parseEther(String(a.totalGd)),contract=GOODDOLLAR_MAINNET,chain=42220,head=BigInt(140),timestamp=BigInt(Math.floor(+now/1000)+60),success=true,index=1,duplicate=false}=opts;
  const log={address:contract,topics:encodeEventTopics({abi:[parseAbiItem("event Transfer(address indexed from,address indexed to,uint256 value)")],eventName:"Transfer",args:{from,to}}),data:encodeAbiParameters([{type:"uint256"}],[amount]),logIndex:index,removed:false};
  return {getChainId:async()=>chain,getTransactionReceipt:async()=>({status:success?"success":"reverted",transactionHash:hash,blockNumber:BigInt(100),blockHash,logs:duplicate?[log,{...log,logIndex:index+1}]:[log]}),getBlockNumber:async()=>head,getBlock:async()=>({hash:blockHash,timestamp})} as never;
}
beforeEach(async()=>{
  db=await createTestDb();auth.db=db;auth.user=null;auth.reader=null;
  actors=await db.insert(users).values(Array.from({length:22},(_,i)=>({wallet:address(i+1),goodidRoot:address(i+101),verifiedAt:before,ageOk:true,countryOk:true}))).returning();
  [admin]=await db.insert(users).values({wallet:address(500)}).returning();
  await db.insert(hackathonParticipants).values(actors.map(a=>({hackathon:HACKATHON.id,userId:a.id,email:"private@example.test",flowstate:"voted",createdAt:before})));
  vi.stubEnv("ADMIN_WALLETS",admin.wallet);
  vi.stubEnv("HACKATHON_PRIZE_PAYOUT_SENDER",sender);
});
describe("frozen rank prize claim requests",()=>{
  it("stays closed by default, rejects pre-close and changed results, opens only ranks 11–20",async()=>{
    await fixture();
    expect(await getOwnPrize(db,actors[10])).toBeNull();
    const expected=prizeSnapshot(await listEntries(db));
    await expect(freezePrizeAwards(db,admin.id,before,expected)).rejects.toThrow("Voting is still open");
    await expect(freezePrizeAwards(db,admin.id,now)).rejects.toThrow("verified snapshot");
    expect(await prizeAdminList(db)).toHaveLength(0);
    const list=await freezePrizeAwards(db,admin.id,now,expected);
    expect(list.map(a=>a.rank)).toEqual([11,12,13,14,15,16,17,18,19,20]);
    expect(list.reduce((n,a)=>n+a.totalGd,0)).toBe(expected.trancheGd);
    expect(await getOwnPrize(db,actors[9])).toBeNull();
    expect(await getOwnPrize(db,actors[20])).toBeNull();
    expect(JSON.stringify(list)).not.toContain("private@example");
    expect(JSON.stringify(list)).not.toContain("goodidRoot");
    const old=list[0];
    await db.update(hackathonEntries).set({title:"changed"}).where(eq(hackathonEntries.userId,actors[10].id));
    expect((await freezePrizeAwards(db,admin.id,now,expected))[0]).toEqual(old);
  });
  it("fails closed with duplicate identities, or after-cutoff votes",async()=>{
    await fixture();
    const expected=prizeSnapshot(await listEntries(db));
    await db.update(users).set({goodidRoot:actors[10].goodidRoot}).where(eq(users.id,actors[11].id));
    await expect(freezePrizeAwards(db,admin.id,now,expected)).rejects.toThrow("appears more than once");
    expect(await prizeAdminList(db)).toHaveLength(0);
    const entry=(await db.select().from(hackathonEntries).where(eq(hackathonEntries.userId,actors[10].id)))[0];
    await db.insert(hackathonApprovals).values({entryId:entry.id,goodidRoot:address(8888),createdAt:now});
    await expect(freezePrizeAwards(db,admin.id,now,expected)).rejects.toThrow("records after the deadline");
  });
  it("authorizes only registered winning account and exact wallet; request retries return same durable record",async()=>{
    await opened();
    await expect(requestPrize(db,actors[0],actors[0].wallet,now)).rejects.toThrow("not eligible");
    await expect(requestPrize(db,actors[10],actors[11].wallet,now)).rejects.toThrow("Confirm the wallet");
    await expect(requestPrize(db,{...actors[10],goodidRoot:actors[11].goodidRoot},actors[10].wallet,now)).rejects.toThrow("not eligible");
    const requested=await requestPrize(db,actors[10],actors[10].wallet,now);
    expect(requested).toMatchObject({status:"requested",requestedAt:now.toISOString(),paidAt:null});
    expect(await requestPrize(db,actors[10],actors[10].wallet,new Date(+now+9999))).toEqual(requested);
    expect((await prizeAdminList(db)).filter(a=>a.status==="requested")).toHaveLength(1);
    const [saved]=await db.select().from(hackathonPrizeAwards).where(eq(hackathonPrizeAwards.userId,actors[10].id));
    await expect(db.update(hackathonPrizeAwards).set({wallet:actors[11].wallet}).where(eq(hackathonPrizeAwards.id,saved.id))).rejects.toThrow();
    await expect(db.update(hackathonPrizeAwards).set({requestedAt:new Date(+now+1000)}).where(eq(hackathonPrizeAwards.id,saved.id))).rejects.toThrow();
    await expect(db.delete(hackathonPrizeAwards).where(eq(hackathonPrizeAwards.id,saved.id))).rejects.toThrow();
  });
  it("specifically verifies Celo token, sender, recipient, amount, post-request timestamp, confirmations, success and unique log",async()=>{
    const {awards}=await opened();const a=awards[0];
    await requestPrize(db,actors[10],actors[10].wallet,now);
    const request={wallet:a.wallet,totalGd:a.totalGd,requestedAt:now};
    for(const opts of [{from:address(777)},{to:address(888)},{amount:BigInt(1)},{contract:address(4)},{chain:11142220},{head:BigInt(101)},{timestamp:BigInt(Math.floor(+now/1000)-1)},{success:false},{duplicate:true}]) {
      await expect(verifyPrizeReceipt(readerFor(a,opts),hash,sender,request)).rejects.toThrow();
    }
    expect((await getOwnPrize(db,actors[10]))?.status).toBe("requested");
    await expect(recordPrizeReceipt(db,admin.id,a.id,hash,readerFor(a),null)).rejects.toThrow("sender");
    const paid=await recordPrizeReceipt(db,admin.id,a.id,hash,readerFor(a),sender);
    expect(paid).toMatchObject({status:"paid",txHash:hash,paidLogIndex:1});
    expect(await recordPrizeReceipt(db,admin.id,a.id,hash,readerFor(a),sender)).toEqual(paid);
    await expect(recordPrizeReceipt(db,admin.id,a.id,("0x"+"ee".repeat(32)) as Hex,readerFor(a),sender)).rejects.toThrow("already");
    // One batch may contain distinct logs; no reuse of the prior transfer's index.
    const b=awards[1];await requestPrize(db,actors[11],actors[11].wallet,now);
    await expect(recordPrizeReceipt(db,admin.id,b.id,hash,readerFor(b),sender)).rejects.toThrow("already been recorded");
    await expect(recordPrizeReceipt(db,admin.id,b.id,hash,readerFor(b,{index:2}),sender)).resolves.toMatchObject({status:"paid",paidLogIndex:2});
    expect(await prizeClaimsCsv(db)).toContain("'=formula");
    expect(await prizeClaimsCsv(db)).not.toContain("App 13");
  });
  it("actual API handlers require auth, refuse admin operations from users, reject extra recipient/amount, and save one request",async()=>{
    const {awards}=await opened();const a=awards[0];
    const post=(url:string,body:unknown)=>new Request("http://local"+url,{method:"POST",body:JSON.stringify(body)});
    expect((await ownGet()).status).toBe(401);
    auth.user=actors[10];expect((await adminGet()).status).toBe(403);expect((await exportGet()).status).toBe(403);
    expect((await ownGet()).status).toBe(200);
    expect((await ownPost(post("/api/hackathon/prize-claim",{confirmWallet:a.wallet,amount:1}))).status).toBe(400);
    expect((await ownPost(post("/api/hackathon/prize-claim",{confirmWallet:a.wallet}))).status).toBe(200);
    expect((await adminPost(post("/api/hackathon/prize-admin",{action:"receipt",awardId:a.id,txHash:hash}))).status).toBe(403);
    auth.user=admin;
    expect((await adminPost(post("/api/hackathon/prize-admin",{action:"open",confirm:false}))).status).toBe(400);
    expect((await adminGet()).status).toBe(200);
    expect((await exportGet()).status).toBe(200);
    expect((await prizeAdminList(await getDb())).filter(a=>a.status==="requested")).toHaveLength(1);
  });
});

describe("read-only batch preparation",()=>{
  it("checks snapshot, all 20 identities and stages 1–5 and 6–10, holding rank 3 without writing claim rows",async()=>{
    await fixture();
    const expected=prizeSnapshot(await listEntries(db));
    await expect(previewPrizeBatches(db,admin.id,now)).rejects.toThrow("verified snapshot");
    const batches=await previewPrizeBatches(db,admin.id,now,expected);
    expect(batches.map(b=>b.rows.map(a=>a.rank))).toEqual([[1,2,3,4,5],[6,7,8,9,10]]);
    expect(batches[0].heldGd).toBe(batches[0].rows[2].totalGd);
    expect(batches[0].rows[2].hold).toContain("4,600 G$");
    expect(batches.flatMap(b=>b.rows).every(a=>a.identityVerified&&a.receiptStatus==="not_reconciled")).toBe(true);
    expect(await prizeAdminList(db)).toEqual([]);
    await db.update(users).set({goodidRoot:actors[0].goodidRoot}).where(eq(users.id,actors[20-1].id));
    await expect(previewPrizeBatches(db,admin.id,now,expected)).rejects.toThrow("appears more than once");
  });
  it("protects daily obligations, charges full fee for each transfer, and rejects unavailable funding",()=>{
    const funding={heldGd:1000,sharesGd:5000,bankGd:150000,potGd:4000,paybackGd:20000,walletGd:200000,walletCelo:5,addCelo:1} as import("@/server/daily-build/bank").BankFunding;
    expect(batchForecast(funding,.1,400000,4,2)).toMatchObject({reserveGd:180000,freeGd:20000,topupGd:380000,conservativeTopupCelo:1.6,pendingNonceCount:2});
    expect(batchForecast(null,.1,400000,4,2)).toBeNull();
    expect(batchForecast(funding,null,400000,4,2)).toBeNull();
    expect(batchForecast(funding,.1,400000,4,null)).toBeNull();
  });
});

describe("staging-only owner batch preparation",()=>{
  it("requires exact owner preview, preserves rank 3 hold, prepares only durable exact award values and does not dispatch",async()=>{
    await fixture();const expected=prizeSnapshot(await listEntries(db));
    vi.stubEnv("HACKATHON_PRIZE_OWNER_WALLET",admin.wallet);
    vi.stubEnv("HACKATHON_PRIZE_STAGING_ENABLED","true");
    vi.stubEnv("REWARD_WALLET_OUTBOX_ENABLED","true");
    try{
      const preview=await ownerBatchReview(db,admin,1,now,expected);
      expect(preview.rows.map(r=>r.rank)).toEqual([1,2,4,5]);
      const deps={sender,maxFeeWei:BigInt(100),adapter:{funding:async()=>({chainId:42220,pendingNonce:0,minedNonce:0,gdWei:parseEther("1000000"),celoWei:BigInt(10000),protectedGdWei:parseEther("50000"),protectedCeloWei:BigInt(1000),readAt:now}),prepareSigned:vi.fn(async(s:{nonce:number})=>("0x"+s.nonce.toString(16).padStart(2,"0")+"abcd") as Hex),inspectSigned:async()=>undefined}};
      await expect(prepareOwnerPrizeBatch(db,actors[0],{choice:1,digest:preview.digest,confirm:true},deps,now,expected)).rejects.toThrow("owner authorization");
      await expect(prepareOwnerPrizeBatch(db,admin,{choice:1,digest:"0".repeat(64),confirm:true},deps,now,expected)).rejects.toThrow("preview changed");
      const second=await ownerBatchReview(db,admin,2,now,expected);
      await expect(prepareOwnerPrizeBatch(db,admin,{choice:2,digest:second.digest,confirm:true},deps,now,expected)).rejects.toThrow("Batch 1");
      const held=await ownerBatchReview(db,admin,3,now,expected);
      await expect(prepareOwnerPrizeBatch(db,admin,{choice:3,digest:held.digest,confirm:true},deps,now,expected)).rejects.toThrow("Rank 3");
        const saved=await prepareOwnerPrizeBatch(db,admin,{choice:1,digest:preview.digest,confirm:true},deps,now,expected);
        expect(saved).toHaveLength(4);
        const rows=await db.select().from(rewardWalletOutbox);
        expect(rows.map(r=>r.intentKey).sort()).toEqual(preview.rows.map(r=>`hackathon-prize:${HACKATHON.id}:rank:${r.rank}`).sort());
        expect(rows.reduce((n,r)=>n+BigInt(r.amountWei),BigInt(0))).toBe(parseEther(String(preview.grossGd)));
        expect(rows.every(r=>r.authorizationDigest===preview.digest&&r.authorizedBy===admin.wallet.toLowerCase())).toBe(true);
      auth.user=admin;
      const request=new Request("http://test/api/hackathon/prize-batch-owner",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({choice:1,digest:preview.digest,confirm:true})});
      expect((await ownerBatchPost(request)).status).toBe(403);
    }finally{vi.stubEnv("REWARD_WALLET_OUTBOX_ENABLED","false");vi.stubEnv("HACKATHON_PRIZE_STAGING_ENABLED","false")}
  });
  it("rolls back every prepared intent when the full owner batch cannot preserve the daily reserve",async()=>{
    await fixture();const expected=prizeSnapshot(await listEntries(db));
    vi.stubEnv("HACKATHON_PRIZE_OWNER_WALLET",admin.wallet);
    vi.stubEnv("HACKATHON_PRIZE_STAGING_ENABLED","true");
    vi.stubEnv("REWARD_WALLET_OUTBOX_ENABLED","true");
    try{
      const preview=await ownerBatchReview(db,admin,1,now,expected);
      const fake=vi.fn(async(s:{nonce:number})=>("0x"+s.nonce.toString(16).padStart(2,"0")+"abcd") as Hex);
      const deps={sender,maxFeeWei:BigInt(100),adapter:{funding:async()=>({chainId:42220,pendingNonce:0,minedNonce:0,gdWei:parseEther(String(preview.rows[0].totalGd+50000)),celoWei:BigInt(10000),protectedGdWei:parseEther("50000"),protectedCeloWei:BigInt(1000),readAt:now}),prepareSigned:fake,inspectSigned:async()=>undefined}};
      await expect(prepareOwnerPrizeBatch(db,admin,{choice:1,digest:preview.digest,confirm:true},deps,now,expected)).rejects.toThrow("Insufficient");
      expect(fake).toHaveBeenCalledTimes(1);
      expect(await db.select().from(rewardWalletOutbox)).toHaveLength(0);
    }finally{vi.stubEnv("REWARD_WALLET_OUTBOX_ENABLED","false");vi.stubEnv("HACKATHON_PRIZE_STAGING_ENABLED","false")}
  });

});

describe("owner HTTP action with fresh sign-in and expiring exact review ticket",()=>{
  it("blocks stale/rotated sessions, CSRF, replay with changed digest, and expiry; prepares only synthetic intents after valid review",async()=>{
    await fixture();const expected=prizeSnapshot(await listEntries(db));
    vi.stubEnv("HACKATHON_PRIZE_OWNER_WALLET",admin.wallet);
    vi.stubEnv("HACKATHON_PRIZE_OWNER_ORIGIN","http://test");
    vi.stubEnv("HACKATHON_PRIZE_STAGING_ENABLED","true");
    vi.stubEnv("REWARD_WALLET_OUTBOX_ENABLED","true");
    const [signedIn]=await db.insert(sessions).values({userId:admin.id,chainId:42220,createdAt:new Date(+now-60000),expiresAt:new Date(+now+3600000)}).returning();
    const [old]=await db.insert(sessions).values({userId:admin.id,chainId:42220,createdAt:new Date(+now-360000),expiresAt:new Date(+now+3600000)}).returning();
    const [rotated]=await db.insert(sessions).values({userId:admin.id,chainId:42220,createdAt:new Date(+now-1000),expiresAt:new Date(+now+3600000),rotatedFrom:old.id}).returning();
    let sessionId=signedIn.id, clock=now;
    const sign=vi.fn(async(s:{nonce:number})=>("0x"+s.nonce.toString(16).padStart(2,"0")+"abcd") as Hex);
    const deps={session:async()=>({user:admin,sessionId,chainId:42220}),db:async()=>db,now:()=>clock,expected,staging:{sender,maxFeeWei:BigInt(100),adapter:{funding:async()=>({chainId:42220,pendingNonce:0,minedNonce:0,gdWei:parseEther("1000000"),celoWei:BigInt(10000),protectedGdWei:parseEther("50000"),protectedCeloWei:BigInt(1000),readAt:clock}),prepareSigned:sign,inspectSigned:async()=>undefined}}};
    const handlers=makePrizeOwnerHandlers(deps);
    const url="http://test/api/hackathon/prize-batch-owner";
    const review=()=>handlers.GET(new Request(url+"?choice=1",{headers:{"sec-fetch-site":"same-origin"}}));
    try{
      sessionId=old.id;expect((await review()).status).toBe(403);
      sessionId=rotated.id;expect((await review()).status).toBe(403);
      sessionId=signedIn.id;
      const res=await review();expect(res.status).toBe(200);const preview=await res.json();
      expect(preview.rows.map((r:{rank:number})=>r.rank)).toEqual([1,2,4,5]);
      expect(Date.parse(preview.reviewTicket.expiresAt)-+now).toBe(120000);
      const submit=(token:string|undefined,origin="http://test",digest=preview.digest)=>new Request(url,{method:"POST",headers:{"content-type":"application/json",origin,"sec-fetch-site":"same-origin",...(token?{"x-goodbuild-prize-review":token}:{})},body:JSON.stringify({choice:1,digest,confirm:true})});
      expect((await handlers.POST(submit(undefined))).status).toBe(403);
      expect((await handlers.POST(submit(preview.reviewTicket.token,"https://evil.invalid"))).status).toBe(403);
      expect((await handlers.POST(submit(preview.reviewTicket.token,"http://test","a".repeat(64)))).status).toBe(403);
      sessionId=rotated.id;expect((await handlers.POST(submit(preview.reviewTicket.token))).status).toBe(403);sessionId=signedIn.id;
      clock=new Date(+now+120001);expect((await handlers.POST(submit(preview.reviewTicket.token))).status).toBe(403);clock=now;
      expect(sign).not.toHaveBeenCalled();
      const blocked=makePrizeOwnerHandlers({...deps,staging:undefined});
      expect((await blocked.POST(submit(preview.reviewTicket.token))).status).toBe(503);
      const sent=await handlers.POST(submit(preview.reviewTicket.token));expect(sent.status).toBe(200);
      expect(await sent.json()).toMatchObject({stagingOnly:true,transferred:false});
      expect(sign).toHaveBeenCalledTimes(4);
      expect((await handlers.POST(submit(preview.reviewTicket.token))).status).toBe(200);
      expect(sign).toHaveBeenCalledTimes(4);
    }finally{vi.stubEnv("REWARD_WALLET_OUTBOX_ENABLED","false");vi.stubEnv("HACKATHON_PRIZE_STAGING_ENABLED","false")}
  });
});
