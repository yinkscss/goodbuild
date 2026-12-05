import "server-only";

import { encodeFunctionData, type Address, type Hex } from "viem";

import { modelClient } from "@/server/agent";
import { readGoodIdentityOnCelo } from "@/server/goodid";
import type { Db } from "@/server/db/client";
import { prepareDeploy, publicClientFor } from "@/server/deploy/service";
import { FLOWSTATE_CHAIN_ID } from "@/lib/flowstate/config";
import { DEPLOY_DAY_BUDGET_WEI, DEPLOY_GRANTS_PER_DAY, sponsorDeployFee } from "@/server/gas-grant/deploy-grant";
import { ensureGas } from "@/server/gas-grant/grant";
import { sendTelegram } from "@/server/support/ticket";
import { gasGrantDeps } from "@/server/gas-grant/runtime";

import { claimVoteBonus } from "./bonus";
import { dailyBuildEnabled } from "./rules";
import { DAILY_ABI, readCompletion } from "./contract";
import { loadRewardSigner, viemRewardChain } from "./payout";
import { ngnPerGd } from "./price";
import { runTapExtras } from "./tap-extras";
import { prepareDailyVote, type VoteDeps } from "./vote";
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

/** The cheap vision model that reads the follow screenshot (D209). Null without its key: the claim then waits for the owner. */
export function followModel() {
  try {
    return process.env.DEEPSEEK_API_KEY ? modelClient() : null;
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

/**
 * The FlowState vote that rides along with the build tap (D208): planned here, signed by the person's own wallet.
 * The network fee for it is covered from the gas wallet like the deploy's, within the same per-person daily limit.
 */
export const voteFor = (db: Db, user: { id: string; wallet: string }) => (completion: { id: string; gdDay: string }) => {
  const client = publicClientFor(FLOWSTATE_CHAIN_ID) as unknown as VoteDeps["client"];
  return prepareDailyVote(db, user, completion, {
    client,
    ensureGas: async (needWei) => {
      const rule = { reason: "deploy" as const, targetWei: needWei, planKey: `daily-vote:${completion.id}`, dayLimit: DEPLOY_GRANTS_PER_DAY, scope: "person" as const, dayBudgetWei: DEPLOY_DAY_BUDGET_WEI };
      await ensureGas(db, user, needWei, "deploy", gasGrantDeps(), rule);
    },
  });
};

/** Publish the product as an app and plan the vote, after the day is counted and paid (D208). Never throws. */
export const tapExtras = (db: Db, user: { id: string; wallet: string }, done: { completion: { id: string; gdDay: string; projectId: string | null } }) =>
  runTapExtras(db, user, done, { vote: voteFor(db, user) });

/** The rewards wallet's low-balance alert goes to the owner's support Telegram chat, like the gas wallet's (D209). */
export const payDeps = () => ({ signer: loadRewardSigner(), chain: viemRewardChain(), price: ngnPerGd, alert: (text: string) => sendTelegram(text, process.env, fetch) });

/**
 * Pay the +₦50 vote bonus (D209) as soon as a hackathon vote is confirmed on the server (`flowstate_voters`, set only by the
 * hackathon vote route). Best effort: a person who isn't in the 28-day build, isn't verified, or can't be paid now simply
 * isn't paid here, and the "Claim" button on the streak page stays as the fallback. The automatic FlowState vote on each
 * build (`daily_votes`, D208) is never read by the bonus. Never throws.
 */
export async function payVoteBonusAfterVote(db: Db, user: { id: string; wallet: string }): Promise<void> {
  try {
    if (!dailyBuildEnabled()) return;
    await claimVoteBonus(db, user, { ...payDeps(), readIdentity });
  } catch (error) {
    if (!(error instanceof DailyError)) console.error("[daily-build] vote bonus after vote failed:", (error as Error).message);
  }
}

export function dailyErrorResponse(error: unknown): { body: { error: string; message: string }; status: number } | null {
  if (!(error instanceof DailyError)) return null;
  const status = error.code === "off" || error.code === "no_contract" ? 503 : error.code === "not_voted" ? 403 : error.code === "too_many" ? 429 : error.code === "bad_image" ? 400 : error.code === "not_found" ? 404 : error.code === "pending" ? 202 : 409;
  return { body: { error: error.code, message: error.message }, status };
}
