// Independent OS-process test worker. Refuses all production or TCP database paths.
// No real signed transaction, private key, chain RPC or outbound network call.
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import type { Address, Hex } from "viem";
import type { Db } from "@/server/db/client";
import { prepareWalletIntent } from "@/server/daily-build/reward-wallet-outbox";

async function main(){
  const socket=process.env.OUTBOX_TEST_SOCKET;
  if(process.env.NODE_ENV!=="test"||!socket||!/^\/tmp\/gb-outbox-pg-[a-zA-Z0-9]+$/.test(socket))throw Error("Isolated test socket required");
  const client=postgres({host:socket,port:55491,database:"outbox_fixture",username:process.env.USER,max:1,prepare:false});
  const db=drizzle(client) as unknown as Db;
  process.env.REWARD_WALLET_OUTBOX_ENABLED="true";
  const key=process.argv[2],mode=process.argv[3]??"normal";
  const sender="0x0000000000000000000000000000000000000001" as Address,recipient="0x0000000000000000000000000000000000000002" as Address;
  const now=new Date();
  try{
    const saved=await prepareWalletIntent(db,{intentKey:key,source:"prize",sender,recipient,amountWei:BigInt(100),maxFeeWei:BigInt(10),authorization:{owner:sender,digest:"a".repeat(64)}},{
      funding:async()=>({chainId:42220,minedNonce:10,pendingNonce:10,gdWei:BigInt(100000),celoWei:BigInt(10000),protectedGdWei:BigInt(1000),protectedCeloWei:BigInt(100),readAt:new Date()}),
      prepareSigned:async(s)=>{
        process.stdout.write("MOCK_SIGN\n");
        if(mode==="crash-before-commit"){
          await new Promise(resolve=>setTimeout(resolve,500));
          process.exit(77);
        }
        return ("0x"+s.nonce.toString(16).padStart(4,"0")+"abcd") as Hex;
      },
      inspectSigned:async()=>undefined,
    },now);
    if(mode==="crash-after-commit")process.exit(78);
    process.stdout.write(JSON.stringify(saved)+"\n");
  }finally{await client.end()}
}
void main().catch(error=>{console.error((error as Error).message);process.exitCode=1});
