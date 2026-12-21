import "server-only";

import { and, eq } from "drizzle-orm";
import type { Address } from "viem";

import type { Db } from "@/server/db/client";
import { ledgerEntries } from "@/server/db/schema";

import { ensureGas, grantsEnabled, type GrantDeps, type GrantRule } from "./grant";

/**
 * Network fee for a mainnet deploy, paid by the gas wallet (D157). Silent: the person just deploys.
 *
 * What it does: when a verified person prepares a Celo mainnet deploy and their wallet can't pay the
 * fee, the gas wallet tops that wallet up to the estimated fee, before the plan is returned. The person
 * still signs and sends every deploy transaction themselves (D2, CLAUDE.md rule 8): this only sends CELO.
 *
 * It never blocks or fails a deploy. If anything is off (no key, switch off, fund empty, limit reached,
 * not verified, estimate too high), prepare carries on and the deploy modal's existing "add CELO" help applies.
 *
 * Limits, all settable here: per person per UTC day (resets at midnight UTC, doesn't accumulate), with a
 * higher limit for people who have bought credits, a per-deploy ceiling, and a daily budget in CELO.
 */
export const DEPLOY_GRANTS_PER_DAY = 3;
export const DEPLOY_GRANTS_PER_DAY_BUYER = 10;
// No per-deploy ceiling and no daily CELO budget (owner, 11 Dec 2026): a top-up fails only when the gas wallet is out of CELO.
export const GAS_DEPLOY_GRANTS_KEY = "gas_deploy_grants";

/** Fixed cost of a creation plus a guess for the constructor's storage writes. */
const BASE_GAS = 150_000;
/** Measured 6 Nov 2026 on mainnet: 479,062 gas for 2,157 bytes (about 222 a byte, constructor included). */
const GAS_PER_BYTE = 230;
/** Headroom on the whole estimate. Email wallets add 30% to the gas they send (use-deploy.ts). */
const MARGIN_NUM = BigInt(12);
const MARGIN_DEN = BigInt(10);
/**
 * On an exact estimate. D251: 873 streak days (10 to 20 Dec 2026) sent 1.0 to 1.2 times the gas used (14 wallets sent
 * about 3 times, which no margin here would cover), so 1.3 covers the rest; 1.5 only left CELO idle.
 */
const EXACT_MARGIN_NUM = BigInt(13);
const EXACT_MARGIN_DEN = BigInt(10);

export interface DeployFeePlan {
  projectId: string;
  chainId: number;
  sourceHash: string;
  steps: Array<{ name: string; bytecodeBytes: number; upgradeable?: { kind: string; proxyBytecode?: string } }>;
  alreadyDeployed: Record<string, unknown>;
}

/**
 * The bytecode size that makes the size guess cover `gas` with the exact-estimate margin (1.3), for a transaction whose
 * gas is known but whose code is small: a 28-day pointer app (D252) is about 400 bytes yet runs a setup and makes a pot.
 */
export function bytesForGas(gas: number): number {
  const target = (gas * Number(EXACT_MARGIN_NUM) * Number(MARGIN_DEN)) / (Number(EXACT_MARGIN_DEN) * Number(MARGIN_NUM));
  return Math.max(0, Math.ceil((target - BASE_GAS) / GAS_PER_BYTE));
}

/** An estimate, not a simulation: the contracts still to deploy, at the current fee cap. UNVERIFIED for large or multi-contract plans. */
export function estimateDeployFeeWei(plan: DeployFeePlan, maxFeePerGas: bigint): bigint {
  let gas = BigInt(0);
  for (const step of plan.steps) {
    if (plan.alreadyDeployed[step.name]) continue;
    let bytes = step.bytecodeBytes;
    // A first deploy of an upgradeable contract also creates its proxy.
    if (step.upgradeable?.kind === "first" && step.upgradeable.proxyBytecode) bytes += (step.upgradeable.proxyBytecode.length - 2) / 2;
    gas += BigInt(BASE_GAS) + BigInt(Math.ceil(bytes)) * BigInt(GAS_PER_BYTE);
  }
  return (gas * maxFeePerGas * MARGIN_NUM) / MARGIN_DEN;
}

/** Whoever has bought credits on-chain at least once. Free and referral credits don't count. */
export async function hasBoughtCredits(db: Db, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: ledgerEntries.id })
    .from(ledgerEntries)
    .where(and(eq(ledgerEntries.userId, userId), eq(ledgerEntries.kind, "deposit"), eq(ledgerEntries.refType, "onchain")))
    .limit(1);
  return Boolean(row);
}

/**
 * D214: MiniPay pays network fees only in dollar coins, never CELO (docs.celo.org MiniPay overview: "Do not build
 * flows that assume a CELO balance"). So a CELO top-up does nothing for a MiniPay wallet. For those, the gas wallet
 * sends USDm (18 decimals; its own address is its fee currency) and the app names USDm as the fee currency.
 * Limits are in USDm.
 */
export const FEE_COIN_MAX = BigInt("1000000000000000000"); // $1 per deploy
export const FEE_COIN_DAY_BUDGET = BigInt("10000000000000000000"); // $10 a UTC day, over everyone
/** MiniPay may treat a few cents as dust and pick another coin, so never top up to less than this. */
export const FEE_COIN_MIN = BigInt("20000000000000000"); // $0.02
/** A fee-currency transaction also pays for debiting and crediting the coin (Celo adds about 50,000 to 70,000 gas). */
const FEE_COIN_EXTRA_GAS = BigInt(100_000);

export function deployRule(plan: DeployFeePlan, needWei: bigint, buyer: boolean, now: Date): GrantRule {
  const day = now.toISOString().slice(0, 10);
  return {
    reason: "deploy",
    targetWei: needWei,
    planKey: `${plan.projectId}:${plan.chainId}:${plan.sourceHash}:${day}`,
    dayLimit: buyer ? DEPLOY_GRANTS_PER_DAY_BUYER : DEPLOY_GRANTS_PER_DAY,
    scope: "person",
  };
}

export async function deployGrantsEnabled(db: Db): Promise<boolean> {
  return (await grantsEnabled(db)) && (await grantsEnabled(db, GAS_DEPLOY_GRANTS_KEY));
}

export type SponsorResult = "enough" | "granted" | "skipped";

/**
 * Cover the network fee of this plan, if the person qualifies. Returns what happened; never throws, because
 * a failed grant must not stop someone deploying. `skipped` covers every refusal, which is logged.
 */
export async function sponsorDeployFee(
  db: Db,
  user: { id: string; wallet: string },
  plan: DeployFeePlan,
  deps: GrantDeps,
  now = new Date(),
  /** D236: the gas of the exact transaction, when the caller could estimate it. Covers it with an email wallet's 30% margin. */
  exactGas?: bigint,
): Promise<SponsorResult> {
  try {
    if (plan.chainId !== 42220) return "skipped"; // mainnet only; Celo Sepolia has its faucet
    if (plan.steps.every((s) => plan.alreadyDeployed[s.name])) return "skipped"; // nothing left to send
    if (!deps.signer || !(await deployGrantsEnabled(db))) return "skipped";
    const { maxFeePerGas } = await deps.chain.fees();
    const guess = estimateDeployFeeWei(plan, maxFeePerGas);
    const exact = exactGas ? (exactGas * EXACT_MARGIN_NUM * maxFeePerGas) / EXACT_MARGIN_DEN : BigInt(0);
    const need = exact > guess ? exact : guess;
    const rule = deployRule(plan, need, await hasBoughtCredits(db, user.id), now);
    const outcome = await ensureGas(db, { id: user.id, wallet: user.wallet as Address }, need, "deploy", { ...deps, now: () => now, waitMs: deps.waitMs ?? 20_000 }, rule);
    return outcome.kind === "enough" ? "enough" : "granted";
  } catch (error) {
    // Expected refusals (limit, empty, not verified, already used today) carry plain-words messages.
    console.warn("[gas-grant] deploy fee not covered:", (error as Error).message);
    return "skipped";
  }
}

/** The gas of the contracts still to deploy, with the same margin as `estimateDeployFeeWei`. */
export function deployGas(plan: DeployFeePlan): bigint {
  return estimateDeployFeeWei(plan, BigInt(1));
}

/**
 * D214: make sure `user` holds enough USDm to pay `gas` as a MiniPay fee, topping them up from the gas wallet once per
 * `planKey`. Throws GasGrantError (or a plain Error) when it can't; callers decide whether that blocks anything.
 */
export async function ensureFeeCoin(db: Db, user: { id: string; wallet: string }, coin: Address, gas: bigint, planKey: string, dayLimit: number, deps: GrantDeps) {
  if (!deps.chain.gasPriceIn) throw new Error("this chain can't price fees in USDm");
  // Doubled, so a fee spike between now and the signature is still covered.
  const price = (await deps.chain.gasPriceIn(coin)) * BigInt(2);
  let need = (gas + FEE_COIN_EXTRA_GAS) * price;
  if (need < FEE_COIN_MIN) need = FEE_COIN_MIN;
  if (need > FEE_COIN_MAX) throw new Error(`fee estimate ${need} USDm units is above the ceiling`);
  const rule: GrantRule = { reason: "fee_coin", targetWei: need, planKey, dayLimit, scope: "person", dayBudgetWei: FEE_COIN_DAY_BUDGET, token: coin };
  return ensureGas(db, { id: user.id, wallet: user.wallet as Address }, need, "fee_coin", deps, rule);
}

/**
 * D214: the same cover as `sponsorDeployFee`, paid in USDm for a MiniPay wallet. Returns what happened and never
 * throws. `coin` is USDm on this chain: its token address is also its fee currency.
 */
export async function sponsorDeployFeeInCoin(
  db: Db,
  user: { id: string; wallet: string },
  plan: DeployFeePlan,
  coin: Address,
  deps: GrantDeps,
  now = new Date(),
): Promise<SponsorResult> {
  try {
    if (plan.chainId !== 42220) return "skipped";
    if (plan.steps.every((s) => plan.alreadyDeployed[s.name])) return "skipped";
    if (!deps.signer || !deps.chain.gasPriceIn || !(await deployGrantsEnabled(db))) return "skipped";
    const gas = deployGas(plan);
    const base = deployRule(plan, BigInt(0), await hasBoughtCredits(db, user.id), now);
    const outcome = await ensureFeeCoin(db, user, coin, gas, `usdm:${base.planKey}`, base.dayLimit, { ...deps, now: () => now, waitMs: deps.waitMs ?? 20_000 });
    return outcome.kind === "enough" ? "enough" : "granted";
  } catch (error) {
    console.warn("[gas-grant] MiniPay deploy fee not covered:", (error as Error).message);
    return "skipped";
  }
}
