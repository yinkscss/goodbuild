import "server-only";

import { BaseError, createPublicClient, decodeErrorResult, encodeFunctionData, fallback, getAddress, http, type Address, type Hex } from "viem";
import { celo } from "viem/chains";

import { modelClient } from "@/server/agent";
import { hasCheapModel } from "@/server/agent/ai-credits";
import { readGoodIdentityOnCelo } from "@/server/goodid";
import type { Db } from "@/server/db/client";
import { prepareDeploy, publicClientFor } from "@/server/deploy/service";
import { FLOWSTATE_CHAIN_ID } from "@/lib/flowstate/config";
import { bytesForGas, DEPLOY_GRANTS_PER_DAY, ensureFeeCoin, sponsorDeployFee, sponsorDeployFeeInCoin } from "@/server/gas-grant/deploy-grant";
import { STABLECOINS } from "@/config/stablecoins";
import { ensureGas } from "@/server/gas-grant/grant";
import { sendTelegram } from "@/server/support/ticket";
import { gasGrantDeps } from "@/server/gas-grant/runtime";

import { bankOn, bankSettings } from "./bank-store";
import { claimHackathonPostBonus } from "./hackathon-bonus";
import { dailyBuildEnabled, dailySettings } from "./rules";
import { DAILY_ABI, findCompletions, readCompletion } from "./contract";
import { loadRewardSigner, viemRewardChain } from "./payout";
import { ngnPerGd } from "./price";
import { runTapExtras } from "./tap-extras";
import { prepareDailyVote, type VoteDeps } from "./vote";
import { verifyDailyDeployment } from "./verify";
import { CHAIN_ID, DailyError, payDay, prepareDay, recoverDay, releaseGrowDays, repayCapSkipped, type completeDay, type DailyTx } from "./service";

/** The live wiring the API routes use: Celo, the turn pipeline, the gas wallet and the rewards wallet. */

export const readIdentity = readGoodIdentityOnCelo;

/** The cheap model for the rare value code can't apply as typed (D206). Absent in dev with no keys: such a value stays as designed. */
export function rewriteModel() {
  try {
    return hasCheapModel() || process.env.ANTHROPIC_API_KEY || process.env.GOODBUILD_DEMO_MODEL === "1" ? modelClient() : null;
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
/** GoodBuildDaily's errors, to tell a revert apart before the person's wallet is opened. */
const DAILY_ERRORS = [
  { type: "error", name: "NotAdmin", inputs: [] },
  { type: "error", name: "IsPaused", inputs: [] },
  { type: "error", name: "BadDay", inputs: [] },
  { type: "error", name: "DeployFailed", inputs: [] },
] as const;

const REVERT_WORDS: Record<string, string> = {
  IsPaused: "The 28-day build is paused for a few minutes. Nothing was sent from your wallet. Try again soon.",
  BadDay: "This build doesn't match a day of the 28-day build. Nothing was sent from your wallet. Tell support.",
  DeployFailed: "Celo refused this build's contract, so nothing was sent from your wallet. Tell support and we'll fix it.",
};

/** The revert data in a viem call error, if the node returned any. */
function revertData(error: unknown): Hex | null {
  let found: Hex | null = null;
  if (error instanceof BaseError) error.walk((e) => {
    const data = (e as { data?: unknown }).data;
    if (typeof data === "string" && data.startsWith("0x") && data.length >= 10) found = data as Hex;
    return false;
  });
  return found;
}

/**
 * Run the day's transaction as a read first (D214). A transaction that would revert makes MiniPay fail while
 * preparing it, with a message that doesn't say why, so catch it here and say it in plain words. A node that
 * can't be reached doesn't block the day: only a clear revert does.
 */
export async function checkDailyCall(client: { call(args: { account: Address; to: Address; data: Hex }): Promise<unknown> }, account: Address, to: Address, data: Hex) {
  try {
    await client.call({ account, to, data });
  } catch (error) {
    const message = (error as Error).message?.toLowerCase() ?? "";
    const raw = revertData(error);
    if (!raw && !message.includes("revert")) {
      console.warn("[daily-build] pre-check skipped, the node didn't answer:", (error as Error).message?.slice(0, 200));
      return;
    }
    let name = "unknown";
    try {
      if (raw) name = decodeErrorResult({ abi: DAILY_ERRORS, data: raw }).errorName;
    } catch {
      // An error this contract doesn't declare (a constructor revert inside CREATE2 surfaces as DeployFailed).
    }
    console.warn("[daily-build] the day's transaction would revert:", name, account);
    throw new DailyError("deploy_failed", REVERT_WORDS[name] ?? REVERT_WORDS.DeployFailed);
  }
}

/** The most the day's exact gas estimate may take before the size guess is used instead (D236). */
const ESTIMATE_BUDGET_MS = 4_000;

export interface DailyTxOptions {
  /** The wallet the person signs with. MiniPay pays network fees only in dollar coins (D214). */
  wallet?: "minipay";
}

export async function dailyTransaction(db: Db, user: { id: string; wallet: string }, projectId: string, options: DailyTxOptions = {}) {
  const tx: DailyTx = await prepareFor(db, user)(projectId);
  const data: Hex = encodeFunctionData({ abi: DAILY_ABI, functionName: "complete", args: [tx.day, tx.creationCode, tx.salt] });
  // Before any grant, so no fee is sent for a transaction that can't succeed.
  await checkDailyCall(dailyReadClient(), getAddress(user.wallet), tx.to, data);
  const plan = { projectId, chainId: CHAIN_ID, sourceHash: tx.plan?.sourceHash ?? `daily:${projectId}`, steps: [{ name: tx.contractName ?? "GoodBuildDaily", bytecodeBytes: tx.gasHint ? bytesForGas(tx.gasHint) : Math.max(200, (tx.creationCode.length - 2) / 2) }], alreadyDeployed: {} };
  let feeCurrency: Address | null = null;
  if (options.wallet === "minipay") {
    // MiniPay ignores CELO for fees, so cover the fee in USDm and ask MiniPay to pay with it.
    const usdm = STABLECOINS[CHAIN_ID]?.USDM;
    if (usdm) {
      const r = await sponsorDeployFeeInCoin(db, user, plan, usdm.address, gasGrantDeps());
      if (r !== "skipped") feeCurrency = usdm.feeCurrency;
    }
  } else {
    // D236: size the top-up from the day's real transaction; the bytecode-size guess ran short and left people stuck.
    // A short, single-try budget: a slow node must not hold up the day; the size guess covers it then.
    const exactGas = await Promise.race([
      createPublicClient({ chain: celo, transport: http(process.env.CELO_RPC_URL || undefined, { retryCount: 0, timeout: ESTIMATE_BUDGET_MS }) })
        .estimateGas({ account: getAddress(user.wallet), to: tx.to, data })
        .catch(() => undefined),
      new Promise<undefined>((r) => setTimeout(() => r(undefined), ESTIMATE_BUDGET_MS)),
    ]);
    // D252: a pointer day's code is small but its setup isn't, so without an estimate its measured ceiling is used.
    await sponsorDeployFee(db, user, plan, gasGrantDeps(), new Date(), exactGas ?? (tx.gasHint ? BigInt(tx.gasHint) : undefined));
  }
  return { to: tx.to, data, chainId: CHAIN_ID, day: tx.day, predicted: tx.predicted, feeCurrency };
}

/**
 * The Celo reader for counting a day. The default public node is load-balanced and some of its nodes lag, so a receipt
 * can be found on one and its block missing on the next. Tries CELO_RPC_URL, any extras in DAILY_RPC_FALLBACKS (comma
 * separated), then two public nodes, and `readCompletion` retries a missing block itself. Only the daily reader uses
 * this: `publicClientFor` is shared with deploys.
 */
export function dailyReadClient() {
  const urls = [process.env.CELO_RPC_URL, ...(process.env.DAILY_RPC_FALLBACKS ?? "").split(","), "https://forno.celo.org", "https://rpc.ankr.com/celo"].map((u) => u?.trim()).filter((u): u is string => Boolean(u));
  return createPublicClient({ chain: celo, transport: fallback([...new Set(urls)].map((u) => http(u, { retryCount: 1, timeout: 12_000 }))) });
}

export const completionReader = (daily: Address, hash: Hex) => readCompletion(dailyReadClient() as never, daily, hash);

const findLogs = (daily: Address, account: Address, since: Date) => findCompletions(dailyReadClient() as never, daily, account, since);

/**
 * The product contract's source verification on Sourcify, after the reply (like a normal deploy's), so Sourcify never
 * holds up the count or the reward. Outside a request (a script, a test) it just runs. Never throws.
 */
async function verifyAfterReply(db: Db, deploymentId: string | null | undefined) {
  if (!deploymentId) return;
  const run = () => verifyDailyDeployment(db, deploymentId).then(() => undefined);
  try {
    const { after } = await import("next/server");
    after(run);
  } catch {
    void run();
  }
}

/** What the day's reply says once it is counted: paid, and the app published with its vote planned (D208). Never throws past the day. */
export async function payAndExtras(db: Db, user: { id: string; wallet: string }, done: Awaited<ReturnType<typeof completeDay>>, options: DailyTxOptions = {}) {
  await verifyAfterReply(db, done.deploymentId);
  let reward;
  try {
    reward = await payDay(db, done.completion.id, payDeps());
  } catch (error) {
    console.error("[daily-build] payout failed; the day still counts", error);
    reward = { status: "needs_review" as const, amountGd: 0 };
  }
  // After the day is counted and paid, so neither can be held up or undone by what follows (D208). Never throws.
  const extras = await tapExtras(db, user, done, options);
  // D261: a bank day has no fixed worth: the share is set when the bank is split.
  const bankDay = bankOn(await bankSettings(db), done.completion.gdDay);
  // Outside the reward window (D258) the day is worth the small flat amount, added to the next in-window reward.
  const naira = reward.status === "skipped" && reward.reason === "outside_window" ? dailySettings().stipendNaira : bankDay ? 0 : done.naira;
  return { projectId: done.completion.projectId, streak: done.completion.streak, day: done.completion.day, naira, deployed: done.completion.deployed, reward, url: extras.url, vote: extras.vote };
}

/** Count a day that is on Celo but was never counted, then pay it (see `recoverDay`). `reply` is what the complete route sends. */
export async function recoverAndPay(db: Db, user: { id: string; wallet: string }) {
  const r = await recoverDay(db, user, { readIdentity, readCompletion: completionReader, prepare: prepareFor(db, user), findLogs });
  if (r.state !== "counted") return { state: r.state } as const;
  return { state: "counted", reply: await payAndExtras(db, user, r.done) } as const;
}

/**
 * The FlowState vote that rides along with the build tap (D208): planned here, signed by the person's own wallet.
 * The network fee for it is covered from the gas wallet like the deploy's, within the same per-person daily limit.
 */
export const voteFor = (db: Db, user: { id: string; wallet: string }, options: DailyTxOptions = {}) => (completion: { id: string; gdDay: string }) => {
  const client = publicClientFor(FLOWSTATE_CHAIN_ID) as unknown as VoteDeps["client"];
  // D214: MiniPay pays the vote's fee in USDm, covered once per completion like the CELO top-up below.
  const usdm = options.wallet === "minipay" && FLOWSTATE_CHAIN_ID === CHAIN_ID ? STABLECOINS[CHAIN_ID]?.USDM : undefined;
  const feeCoin: VoteDeps["feeCoin"] = usdm
    ? {
        feeCurrency: usdm.feeCurrency,
        ensure: async (gas) => {
          await ensureFeeCoin(db, user, usdm.address, gas, `usdm:daily-vote:${completion.id}`, DEPLOY_GRANTS_PER_DAY, gasGrantDeps());
        },
      }
    : undefined;
  return prepareDailyVote(db, user, completion, {
    client,
    ...(feeCoin ? { feeCoin } : {}),
    ensureGas: async (needWei) => {
      const rule = { reason: "deploy" as const, targetWei: needWei, planKey: `daily-vote:${completion.id}`, dayLimit: DEPLOY_GRANTS_PER_DAY, scope: "person" as const };
      await ensureGas(db, user, needWei, "deploy", gasGrantDeps(), rule);
    },
  });
};

/** Publish the product as an app and plan the vote, after the day is counted and paid (D208). Never throws. */
export const tapExtras = (db: Db, user: { id: string; wallet: string }, done: { completion: { id: string; gdDay: string; projectId: string | null } }, options: DailyTxOptions = {}) =>
  runTapExtras(db, user, done, { vote: voteFor(db, user, options) });

/** Pay this person's days the old day limit skipped (D220). Never throws: it runs beside the page load. */
export async function repaySkippedDays(db: Db, userId: string): Promise<void> {
  try {
    await repayCapSkipped(db, userId, payDeps());
  } catch (error) {
    console.error("[daily-build] repay of skipped days failed:", (error as Error).message);
  }
  // D259: Grow days whose friends are in but whose payment failed (price, wallet, network) are tried again here.
  // Apart from the held days above, so one failing doesn't stop the other. releaseGrowDays never throws.
  await releaseGrowDays(db, userId, payDeps());
}

/** The rewards wallet's low-balance alert goes to the owner's support Telegram chat, like the gas wallet's (D209). */
export const payDeps = () => ({ signer: loadRewardSigner(), chain: viemRewardChain(), price: ngnPerGd, alert: (text: string) => sendTelegram(text, process.env, fetch) });

/**
 * Pay the +₦15 hackathon bonus (D209) right after a hackathon entry is saved. Best effort: a person who isn't in the 28-day
 * build, isn't verified, or whose entry isn't one of their own daily builds simply isn't paid here. Never throws.
 */
export async function payHackathonBonusAfterEntry(db: Db, user: { id: string; wallet: string }): Promise<void> {
  try {
    if (!dailyBuildEnabled()) return;
    await claimHackathonPostBonus(db, user, { ...payDeps(), readIdentity });
  } catch (error) {
    if (!(error instanceof DailyError)) console.error("[daily-build] hackathon bonus failed:", (error as Error).message);
  }
}

export function dailyErrorResponse(error: unknown): { body: { error: string; message: string }; status: number } | null {
  if (!(error instanceof DailyError)) return null;
  const status = error.code === "off" || error.code === "no_contract" ? 503 : error.code === "not_entered" || error.code === "not_live" ? 403 : error.code === "too_many" ? 429 : error.code === "bad_image" ? 400 : error.code === "not_found" ? 404 : error.code === "pending" ? 202 : 409;
  return { body: { error: error.code, message: error.message }, status };
}
