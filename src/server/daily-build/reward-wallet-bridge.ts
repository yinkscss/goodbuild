import "server-only";

import { sql } from "drizzle-orm";
import { type Address } from "viem";
import { CELO_MAINNET_ID, GOODDOLLAR_MAINNET } from "@/config/gooddollar";
import type { Db } from "@/server/db/client";
import { dailyRewards } from "@/server/db/daily-build-schema";
import { setAside, TYPICAL_PAYOUT_GAS, type PayClaim } from "./bank-store";
import { rewardFeeWei, signGdTransfer, type RewardChain, type RewardSigner } from "./payout";
import { prepareWalletIntent, savedWalletTransfer, walletOutboxEnabled } from "./reward-wallet-outbox";

/** One allocation point for the day, bank day, bonus, referral and payback producers.
 * Caller already holds daily-rewards lock and saves the legacy entitlement mirror in this same transaction.
 * Disabled path preserves the existing behavior verbatim. Enabled path is not production-ready until cutover.
 */
export async function prepareDailyTransfer(tx:Db,input:{key:string;source:"day"|"payback"|"bonus";recipient:Address;amountWei:bigint;claim:PayClaim;now:Date},deps:{signer:RewardSigner;chain:RewardChain}){
  if(!walletOutboxEnabled()){
    const [maxRow]=await tx.select({n:sql<number|null>`max(${dailyRewards.nonce})`}).from(dailyRewards);
    const nonce=Math.max(await deps.chain.pendingNonce(deps.signer.address),(maxRow?.n??-1)+1);
    return {nonce,rawTx:await signGdTransfer(deps.signer,deps.chain,{token:GOODDOLLAR_MAINNET,to:input.recipient,amountWei:input.amountWei,nonce})};
  }
  if(!deps.chain.balances||!deps.chain.minedNonce)throw Error("Wallet outbox requires a full chain funding reader");
  const fees=await deps.chain.fees();
  const maxFeeWei=rewardFeeWei(fees);
  await prepareWalletIntent(tx,{intentKey:input.key,source:input.source,sender:deps.signer.address,recipient:input.recipient,amountWei:input.amountWei,maxFeeWei},{
    funding:async locked=>{
      const keep=await setAside(locked,input.claim,input.now);
      const [balance,pendingNonce,minedNonce]=await Promise.all([deps.chain.balances!(deps.signer.address),deps.chain.pendingNonce(deps.signer.address),deps.chain.minedNonce!(deps.signer.address)]);
      return {chainId:CELO_MAINNET_ID,pendingNonce,minedNonce,...balance,protectedGdWei:keep.gdWei,protectedCeloWei:fees.maxFeePerGas*TYPICAL_PAYOUT_GAS*BigInt(keep.payouts),readAt:new Date()};
    },
    prepareSigned:scope=>signGdTransfer(deps.signer,deps.chain,{token:scope.token,to:scope.recipient,amountWei:scope.amountWei,nonce:scope.nonce,fees}),
  });
  return savedWalletTransfer(tx,input.key);
}
