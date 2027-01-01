// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { eq } from "drizzle-orm";
import { encodeAbiParameters, encodeEventTopics, parseAbiItem, type Address, type Hex } from "viem";
import { backfillConfirmedWalletRows, walletCutoverReadiness } from "./reward-wallet-cutover";
import { users } from "@/server/db/schema";
import { GOODDOLLAR_MAINNET } from "@/config/gooddollar";
import { createTestDb, type Db } from "@/server/db/client";
import { dailyRewards, rewardWalletOutbox } from "@/server/db/daily-build-schema";
import { confirmWalletReceipt, dispatchWalletIntent, inspectWalletQueue, noteWalletResult, prepareWalletIntent, walletReservations, verifyOutboxReceipt, type FundingSnapshot, type OutboxAdapter, type WalletIntent } from "./reward-wallet-outbox";

const sender="0x0000000000000000000000000000000000000001" as Address;
const recipient="0x0000000000000000000000000000000000000002" as Address;
const now=new Date("2027-01-01T10:30:00Z");
const big=BigInt;
let db:Db;
let client:ReturnType<typeof postgres>|undefined;
const fixture=(key:string,source:WalletIntent["source"]="prize",amount=big(100)):WalletIntent=>({intentKey:key,source,sender,recipient,amountWei:amount,maxFeeWei:big(5),...(source==="prize"?{authorization:{owner:sender,digest:"a".repeat(64)}}:{})});
const fresh=(opts:Partial<FundingSnapshot>={}):FundingSnapshot=>({chainId:42220,pendingNonce:10,minedNonce:10,gdWei:big(1000),celoWei:big(60),protectedGdWei:big(250),protectedCeloWei:big(10),readAt:now,...opts});
const adapter=(opts:Partial<FundingSnapshot>={}):OutboxAdapter=>{
  return {funding:async()=>fresh(opts),prepareSigned:vi.fn(async(s)=>("0x"+s.nonce.toString(16).padStart(2,"0")+"abcd") as Hex),inspectSigned:async()=>undefined};
};
beforeAll(async()=>{
  // Optional real Postgres fixture is a newly created Unix socket dir in /tmp, never the service database.
  const socket=process.env.OUTBOX_TEST_SOCKET;
  if(socket){
    if(!/^\/tmp\/gb-outbox-pg-[a-zA-Z0-9]+$/.test(socket))throw Error("Only isolated local test socket allowed");
    client=postgres({host:socket,port:55491,database:"outbox_fixture",username:process.env.USER,max:8,prepare:false});
    const pg=drizzle(client);
    await migrate(pg,{migrationsFolder:"drizzle"});
    db=pg as unknown as Db;
  }else db=await createTestDb();
  vi.stubEnv("REWARD_WALLET_OUTBOX_ENABLED","false");
},30000);
afterAll(async()=>{vi.unstubAllEnvs();await client?.end()});
describe("dormant durable wallet outbox primitive",()=>{
  it("disabled by default; serializes common wallet payouts and replays only exact intent",async()=>{
    await expect(prepareWalletIntent(db,fixture("day:a","day"),adapter(),now)).rejects.toThrow("disabled");
    vi.stubEnv("REWARD_WALLET_OUTBOX_ENABLED","true");
    const a=adapter();
    const [one,two,three,replay]=await Promise.all([
      prepareWalletIntent(db,fixture("day:a","day"),a,now),
      prepareWalletIntent(db,fixture("prize:1"),a,now),
      prepareWalletIntent(db,fixture("payback:a","payback"),a,now),
      prepareWalletIntent(db,fixture("prize:1"),a,now),
    ]);
    expect(new Set([one.nonce,two.nonce,three.nonce])).toEqual(new Set([10,11,12]));
    expect(replay).toEqual(two);
    expect(a.prepareSigned).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(replay)).not.toContain("rawTx");
    expect(await inspectWalletQueue(db,sender,now)).toHaveLength(3);
    await expect(prepareWalletIntent(db,fixture("prize:1","prize",big(101)),a,now)).rejects.toThrow("Immutable");
    expect(await walletReservations(db,sender,now)).toMatchObject({gdWei:big(300),celoWei:big(15),highestNonce:12});
    await expect(prepareWalletIntent(db,fixture("prize:2","prize",big(451)),a,now)).rejects.toThrow("Insufficient");
    await expect(prepareWalletIntent(db,fixture("bonus:new","bonus"),adapter({celoWei:big(29)}),now)).rejects.toThrow("Insufficient");
    await expect(prepareWalletIntent(db,fixture("bad"),adapter({readAt:new Date(+now-6000)}),now)).rejects.toThrow("stale");
    expect(a.prepareSigned).toHaveBeenCalledTimes(3);
  });
  it("persists ambiguous record, reserves unknown spending, checks canonical exact proof and immutable DB fields",async()=>{
    const a=adapter();
    const row=(await db.select().from(rewardWalletOutbox).where(eq(rewardWalletOutbox.intentKey,"prize:1")))[0];
    const hash=row.expectedHash as Hex;
    await noteWalletResult(db,row.intentKey,hash,"unknown",undefined,now);
    const replay=await prepareWalletIntent(db,fixture("prize:1"),a,now);
    expect(replay).toMatchObject({nonce:row.nonce,hash,status:"unknown"});
    expect(a.prepareSigned).not.toHaveBeenCalled();
    const proof={canonical:true,chainId:42220,hash,sender,recipient,token:GOODDOLLAR_MAINNET,amountWei:big(100),logIndex:3,confirmations:30,success:true,blockTime:new Date(+now+1000)};
    for(const wrong of [{...proof,canonical:false},{...proof,confirmations:29},{...proof,recipient:sender},{...proof,amountWei:big(99)}]){
      await expect(confirmWalletReceipt(db,row.intentKey,wrong,now)).rejects.toThrow("exact transfer");
    }
    await expect(db.update(rewardWalletOutbox).set({nonce:50}).where(eq(rewardWalletOutbox.id,row.id))).rejects.toThrow();
    expect((await db.select().from(rewardWalletOutbox).where(eq(rewardWalletOutbox.id,row.id)))[0].nonce).toBe(row.nonce);
    const transfer=parseAbiItem("event Transfer(address indexed from,address indexed to,uint256 value)");
    const blockHash=("0x"+"ee".repeat(32)) as Hex;
    const log={address:GOODDOLLAR_MAINNET,topics:encodeEventTopics({abi:[transfer],eventName:"Transfer",args:{from:sender,to:recipient}}),data:encodeAbiParameters([{type:"uint256"}],[big(100)]),logIndex:3,removed:false};
    const reader=(opts:{chain?:number;head?:bigint;canonical?:boolean;logs?:unknown[]}={})=>({getChainId:async()=>opts.chain??42220,getTransactionReceipt:async()=>({status:"success",transactionHash:hash,blockNumber:big(100),blockHash,logs:opts.logs??[log]}),getBlockNumber:async()=>opts.head??big(129),getBlock:async()=>({hash:opts.canonical===false?"other":blockHash,timestamp:big(Math.floor(+now/1000)+1)})}) as never;
    await expect(verifyOutboxReceipt(db,row.intentKey,reader({chain:1}))).rejects.toThrow("network");
    await expect(verifyOutboxReceipt(db,row.intentKey,reader({head:big(128)}))).rejects.toThrow("canonical");
    await expect(verifyOutboxReceipt(db,row.intentKey,reader({canonical:false}))).rejects.toThrow("canonical");
    await expect(verifyOutboxReceipt(db,row.intentKey,reader({logs:[log,{...log,logIndex:4}]}))).rejects.toThrow("one exact transfer");
    const verified=await verifyOutboxReceipt(db,row.intentKey,reader());
    expect(verified).toMatchObject({...proof,token:GOODDOLLAR_MAINNET.toLowerCase()});
    const paid=await confirmWalletReceipt(db,row.intentKey,verified,new Date(+now+2000));
    expect(paid.status).toBe("confirmed");
    expect(await walletReservations(db,sender,new Date(+now+3000))).toMatchObject({gdWei:big(300),celoWei:big(15)});
    expect(await walletReservations(db,sender,new Date(+now+25000))).toMatchObject({gdWei:big(200),celoWei:big(10)});
    await expect(confirmWalletReceipt(db,row.intentKey,{...proof,logIndex:4},now)).rejects.toThrow("cannot be replaced");
    await expect(db.delete(rewardWalletOutbox).where(eq(rewardWalletOutbox.id,row.id))).rejects.toThrow();
    expect((await db.select().from(rewardWalletOutbox).where(eq(rewardWalletOutbox.id,row.id)))[0].status).toBe("confirmed");
  });

  it("dispatch retry broadcasts only identical saved bytes and never after review or confirmation",async()=>{
    const [user]=await db.insert(users).values({wallet:recipient}).returning();
    const row=(await db.select().from(rewardWalletOutbox).where(eq(rewardWalletOutbox.intentKey,"payback:a")))[0];
    await db.insert(dailyRewards).values({idempotencyKey:row.intentKey,kind:"payback",userId:user.id,root:recipient,gdDay:"2026-12-31",wallet:recipient,naira:10,amountWei:row.amountWei,ngnPerGd:"0.15",status:"signed",nonce:row.nonce,rawTx:row.rawTx,txHash:row.expectedHash});
    const broadcast=vi.fn(async()=>{throw Error("network timeout")});
    const chain={status:async()=>null,broadcast,receiptReader:{} as never};
    const first=await dispatchWalletIntent(db,row.intentKey,chain,now);
    const second=await dispatchWalletIntent(db,row.intentKey,chain,now);
    expect(first.status).toBe("unknown");expect(second.hash).toBe(first.hash);
    expect(broadcast.mock.calls).toEqual([[row.rawTx],[row.rawTx]]);
    const paid=(await db.select().from(rewardWalletOutbox).where(eq(rewardWalletOutbox.intentKey,"prize:1")))[0];
    const result=await dispatchWalletIntent(db,paid.intentKey,chain,now);
    expect(result.status).toBe("confirmed");
    expect(broadcast).toHaveBeenCalledTimes(2);
  });
  it("fails closed on nonce replacement or review and never creates a new signed transaction",async()=>{
    const row=(await db.select().from(rewardWalletOutbox).where(eq(rewardWalletOutbox.intentKey,"day:a")))[0];
    const a=adapter({pendingNonce:13,minedNonce:13});
    await expect(prepareWalletIntent(db,fixture("prize:5"),a,now)).rejects.toThrow("requires review");
    await noteWalletResult(db,row.intentKey,row.expectedHash as Hex,"review","nonce replaced",now);
    await expect(prepareWalletIntent(db,fixture("prize:4"),adapter(),now)).rejects.toThrow("requires review");
    expect(a.prepareSigned).not.toHaveBeenCalled();
  });
  it("refuses cutover if any signed legacy reward is absent from the common outbox",async()=>{
    const [user]=await db.select().from(users).where(eq(users.wallet,recipient));
    await db.insert(dailyRewards).values({idempotencyKey:"legacy:missing",kind:"day",userId:user.id,root:recipient,gdDay:"2026-12-31",wallet:recipient,naira:100,amountWei:"100",ngnPerGd:"0.15",status:"signed",nonce:42,rawTx:"0xabcd"});
    const a=adapter();
    await expect(prepareWalletIntent(db,fixture("new:prize"),a,now)).rejects.toThrow("Legacy reward ledger");
    expect(a.prepareSigned).not.toHaveBeenCalled();
    expect(await walletCutoverReadiness(db,sender)).toMatchObject({legacyRows:2,pending:2,invalid:1,ready:false});
    expect(await backfillConfirmedWalletRows(db,sender,{} as never)).toMatchObject({ready:false});
    await expect(backfillConfirmedWalletRows(db,sender,{} as never,{apply:true})).rejects.toThrow("staging");
  });

});
