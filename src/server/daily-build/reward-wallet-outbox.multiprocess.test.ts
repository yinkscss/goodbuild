// @vitest-environment node
// Run only against a freshly initialized, private local Unix socket via OUTBOX_TEST_SOCKET.
import { spawn } from "node:child_process";
import { afterAll,beforeAll,describe,expect,it,vi } from "vitest";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { eq } from "drizzle-orm";
import { encodeAbiParameters,encodeEventTopics,parseAbiItem,type Address,type Hex } from "viem";
import type { Db } from "@/server/db/client";
import { rewardWalletOutbox } from "@/server/db/daily-build-schema";
import { GOODDOLLAR_MAINNET } from "@/config/gooddollar";
import { dispatchWalletIntent, walletReservations } from "./reward-wallet-outbox";
const socket=process.env.OUTBOX_TEST_SOCKET;
const sender="0x0000000000000000000000000000000000000001" as Address;
const recipient="0x0000000000000000000000000000000000000002" as Address;
let client:ReturnType<typeof postgres>|undefined,db:Db;
function worker(key:string,mode="normal"){
  let stdout="",stderr="",resolveReady!:()=>void;
  const ready=new Promise<void>(resolve=>{resolveReady=resolve;});
  const child=spawn(process.execPath,["--require","./scripts/worker-preload.cjs","--import","tsx","./scripts/test-fixtures/outbox-child.ts",key,mode],{cwd:process.cwd(),env:{...process.env,NODE_ENV:"test",OUTBOX_TEST_SOCKET:socket},stdio:["ignore","pipe","pipe"]});
  child.stdout.on("data",chunk=>{stdout+=String(chunk);if(stdout.includes("MOCK_SIGN"))resolveReady()});
  child.stderr.on("data",chunk=>{stderr+=String(chunk)});
  const done=new Promise<{code:number|null;stdout:string;stderr:string}>(resolve=>child.on("close",code=>resolve({code,stdout,stderr})));
  return {ready,done};
}
describe.skipIf(!socket)("independent real Postgres process canary",()=>{
  beforeAll(async()=>{
    if(!socket||!/^\/tmp\/gb-outbox-pg-[a-zA-Z0-9]+$/.test(socket))throw Error("Isolated test socket required");
    client=postgres({host:socket,port:55491,database:"outbox_fixture",username:process.env.USER,max:4,prepare:false});
    const pg=drizzle(client);await migrate(pg,{migrationsFolder:"drizzle"});db=pg as unknown as Db;
    vi.stubEnv("REWARD_WALLET_OUTBOX_ENABLED","true");
  },30000);
  afterAll(async()=>{vi.unstubAllEnvs();await client?.end()});
  it("concurrent OS processes share a nonce sequence and one durable idempotent intent",async()=>{
    const keys=["parallel:a","parallel:b","parallel:c","parallel:d","parallel:b","parallel:e"];
    const results=await Promise.all(keys.map(key=>worker(key).done));
    for(const r of results)expect(r.code,r.stderr).toBe(0);
    expect(results.reduce((n,r)=>n+(r.stdout.match(/MOCK_SIGN/g)?.length??0),0)).toBe(5);
    const stored=await db.select().from(rewardWalletOutbox);
    expect(stored).toHaveLength(5);
    expect(stored.map(r=>r.nonce).sort((a,b)=>a-b)).toEqual([10,11,12,13,14]);
  },30000);
  it("crash while holding lock rolls back; another process safely allocates nonce; crash after commit replays without signing",async()=>{
    const doomed=worker("crash:before","crash-before-commit");
    await doomed.ready;
    const contender=worker("crash:contender");
    expect((await doomed.done).code).toBe(77);
    const r=await contender.done;expect(r.code,r.stderr).toBe(0);
    expect(await db.select().from(rewardWalletOutbox).where(eq(rewardWalletOutbox.intentKey,"crash:before"))).toHaveLength(0);
    const [saved]=await db.select().from(rewardWalletOutbox).where(eq(rewardWalletOutbox.intentKey,"crash:contender"));
    expect(saved.nonce).toBe(15);
    expect((await worker("crash:after","crash-after-commit").done).code).toBe(78);
    const [committed]=await db.select().from(rewardWalletOutbox).where(eq(rewardWalletOutbox.intentKey,"crash:after"));
    expect(committed.nonce).toBe(16);
    const replay=await worker("crash:after").done;expect(replay.code,replay.stderr).toBe(0);
    expect(replay.stdout).not.toContain("MOCK_SIGN");
    expect(replay.stdout).toContain(committed.expectedHash);
  },30000);
  it("reorg and uncertain observed receipt keep funds reserved; only canonical exact finality confirms, never resends observed bytes",async()=>{
    const [row]=await db.select().from(rewardWalletOutbox).where(eq(rewardWalletOutbox.intentKey,"crash:after"));
    const blockHash=("0x"+"ab".repeat(32)) as Hex;
    let canonical=false,status:"success"|null="success";
    const log={address:GOODDOLLAR_MAINNET,topics:encodeEventTopics({abi:[parseAbiItem("event Transfer(address indexed from,address indexed to,uint256 value)")],eventName:"Transfer",args:{from:sender,to:recipient}}),data:encodeAbiParameters([{type:"uint256"}],[BigInt(100)]),logIndex:1,removed:false};
    const broadcast=vi.fn(async()=>row.expectedHash as Hex);
    const chain={status:async()=>status,broadcast,receiptReader:{getChainId:async()=>42220,getTransactionReceipt:async()=>({status:"success",transactionHash:row.expectedHash,blockNumber:BigInt(100),blockHash,logs:[log]}),getBlockNumber:async()=>BigInt(129),getBlock:async()=>({hash:canonical?blockHash:"other",timestamp:BigInt(Math.ceil(+row.createdAt/1000)+1)})} as never};
    expect((await dispatchWalletIntent(db,row.intentKey,chain)).status).toBe("observed");
    const before=await walletReservations(db,sender);
    status=null;
    expect((await dispatchWalletIntent(db,row.intentKey,chain)).status).toBe("observed");
    expect((await walletReservations(db,sender)).gdWei).toBe(before.gdWei);
    canonical=true;status="success";
    expect((await dispatchWalletIntent(db,row.intentKey,chain)).status).toBe("confirmed");
    expect(broadcast).not.toHaveBeenCalled();
    expect((await walletReservations(db,sender,new Date(Date.now()+25000))).gdWei).toBe(before.gdWei-BigInt(100));
  },30000);
});
