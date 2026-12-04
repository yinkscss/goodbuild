import "server-only";

import { encodeFunctionData, type Address, type Hex } from "viem";

import { modelClient } from "@/server/agent";
import { readGoodIdentityOnCelo } from "@/server/goodid";
import type { Db } from "@/server/db/client";
import { prepareDeploy, publicClientFor } from "@/server/deploy/service";
import { sponsorDeployFee } from "@/server/gas-grant/deploy-grant";
import { gasGrantDeps } from "@/server/gas-grant/runtime";

import { DAILY_ABI, readCompletion } from "./contract";
import { loadRewardSigner, viemRewardChain } from "./payout";
import { ngnPerGd } from "./price";
import { CHAIN_ID, DailyError, prepareDay, type DailyTx } from "./service";

/** The live wiring the API routes use: Celo, the turn pipeline, the gas wallet and the rewards wallet. */

export const readIdentity = readGoodIdentityOnCelo;

/** The cheap model for the rare value code can't apply as typed (D206). Absent in dev with no keys: such a value stays as designed. */
export function rewriteModel() {
  try {
    return process.env.DEEPSEEK_API_KEY || process.env.ANTHROPIC_API_KEY || process.env.GOODBUILD_DEMO_MODEL === "1" ? modelClient() : null;
  } catch {
    return null;
  }
}

export const prepareFor = (db: Db, user: { id: string; wallet: string }) => (projectId: string) =>
  prepareDay(db, user, projectId, { prepareDeploy: (id, wallet) => prepareDeploy(db, { projectId: id, chainId: CHAIN_ID, wallet }) });

/** The day's transaction for the browser, and the network fee covered from the gas wallet (D157) when the person qualifies. */
export async function dailyTransaction(db: Db, user: { id: string; wallet: string }, projectId: string) {
  const tx: DailyTx = await prepareFor(db, user)(projectId);
  await sponsorDeployFee(
    db,
    user,
    { projectId, chainId: CHAIN_ID, sourceHash: tx.plan?.sourceHash ?? `daily:${projectId}`, steps: [{ name: tx.contractName ?? "GoodBuildDaily", bytecodeBytes: Math.max(200, (tx.creationCode.length - 2) / 2) }], alreadyDeployed: {} },
    gasGrantDeps(),
  );
  const data: Hex = encodeFunctionData({ abi: DAILY_ABI, functionName: "complete", args: [tx.day, tx.creationCode, tx.salt] });
  return { to: tx.to, data, chainId: CHAIN_ID, day: tx.day, predicted: tx.predicted };
}

export const completionReader = (daily: Address, hash: Hex) => readCompletion(publicClientFor(CHAIN_ID) as never, daily, hash);

export const payDeps = () => ({ signer: loadRewardSigner(), chain: viemRewardChain(), price: ngnPerGd });

export function dailyErrorResponse(error: unknown): { body: { error: string; message: string }; status: number } | null {
  if (!(error instanceof DailyError)) return null;
  const status = error.code === "off" || error.code === "no_contract" ? 503 : error.code === "not_found" ? 404 : error.code === "pending" ? 202 : 409;
  return { body: { error: error.code, message: error.message }, status };
}
