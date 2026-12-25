import "server-only";

import type { Address } from "viem";

import { CELO_BASE_FEE_FLOOR, celoFeeCap } from "@/lib/celo-fees";
import type { Db } from "@/server/db/client";

import { ensureGas, GasGrantError, type GrantDeps, type GrantRule } from "./grant";

/**
 * Network fee for the on-chain check-in (D192), paid by the gas wallet (D240). Most verified people use an email wallet
 * with no CELO, so the check-in was skipped and they never sent a transaction to a GoodBuild address: on 15 Dec 2026,
 * 190 of 334 verified people had none, so the S5 dashboard didn't count them. This sends just enough CELO for one
 * check-in, once per person (GoodDollar root). The person still signs and sends the check-in themselves.
 *
 * Never blocks anything: every refusal comes back as a plain outcome and the caller carries on.
 */

/** A `claim(bytes32)` uses about 25,000 gas; room for a busy block and for the 30% email wallets add (use-deploy.ts). */
export const CHECKIN_GAS = BigInt(65_000);
/** The whole grant row for one person, ever: their first check-in. Later check-ins are paid from their own CELO or skipped. */
export const CHECKIN_PLAN_KEY = "checkin";
export const CHECKIN_GRANTS_PER_DAY = 150;
/** At most this much CELO a day over everyone (about 0.03 CELO each at the 200 gwei floor). */
export const CHECKIN_DAY_BUDGET_WEI = BigInt("5000000000000000000"); // 5 CELO
/** Above this the fee is unusually high: skip rather than pay. */
export const CHECKIN_MAX_WEI = BigInt("100000000000000000"); // 0.1 CELO

export type CheckInGasResult = "enough" | "granted" | "skipped";

/** Top up a fifth above the need, so the browser's own fee read (taken a moment later) still finds enough. */
export function checkInRule(needWei: bigint, planKey: string = CHECKIN_PLAN_KEY): GrantRule {
  return { reason: "checkin", targetWei: (needWei * BigInt(12)) / BigInt(10), planKey, dayLimit: CHECKIN_GRANTS_PER_DAY, scope: "everyone", dayBudgetWei: CHECKIN_DAY_BUDGET_WEI };
}

/**
 * What one check-in can cost at today's fee cap, the same sum the browser makes (use-claim-checkin.ts): `celoFeeCap`,
 * never under the floor's cap. The wallet needs the cap, not the fee, in its balance.
 */
export async function checkInFeeWei(deps: Pick<GrantDeps, "chain">): Promise<bigint> {
  const { maxFeePerGas, maxPriorityFeePerGas } = await deps.chain.fees();
  const floorCap = celoFeeCap(CELO_BASE_FEE_FLOOR, maxPriorityFeePerGas);
  return CHECKIN_GAS * (maxFeePerGas > floorCap ? maxFeePerGas : floorCap);
}

/**
 * D250: approving a hackathon project is itself a check-in, and a person has up to 3 approvals. Each one may need its own
 * fee covered, so approvals get their own grants, one per approval slot (`checkin:approve:1` to `:3`), apart from the
 * person's one general check-in grant.
 */
export const APPROVE_TAP_GRANTS = 3;
export const approveTapPlanKey = (slot: number) => `${CHECKIN_PLAN_KEY}:approve:${Math.min(Math.max(1, Math.floor(slot)), APPROVE_TAP_GRANTS)}`;
/** D259: a friend's tap for a builder's Grow quest is covered once per builder they help, up to 3 (the most one friend counts for). */
export const FRIEND_TAP_GRANTS = 3;
export const friendTapPlanKey = (slot: number) => `${CHECKIN_PLAN_KEY}:friend:${Math.min(Math.max(1, Math.floor(slot)), FRIEND_TAP_GRANTS)}`;
/** D266: the GitHub challenge's tap has its own cover, once per person, so an earlier check-in doesn't use it up. */
export const GITHUB_TAP_PLAN_KEY = `${CHECKIN_PLAN_KEY}:github`;

/** Make sure `user` can pay for one check-in, topping them up once from the gas wallet (once per plan key). Never throws. */
export async function sponsorCheckIn(db: Db, user: { id: string; wallet: string }, deps: GrantDeps, planKey: string = CHECKIN_PLAN_KEY): Promise<{ result: CheckInGasResult; reason?: string }> {
  try {
    const need = await checkInFeeWei(deps);
    if (need > CHECKIN_MAX_WEI) return { result: "skipped", reason: "too_expensive" };
    const outcome = await ensureGas(db, { id: user.id, wallet: user.wallet as Address }, need, "checkin", { ...deps, waitMs: deps.waitMs ?? 20_000 }, checkInRule(need, planKey));
    return { result: outcome.kind === "enough" ? "enough" : "granted" };
  } catch (error) {
    const reason = error instanceof GasGrantError ? error.code : "error";
    console.warn("[gas-grant] check-in fee not covered:", reason, (error as Error).message);
    return { result: "skipped", reason };
  }
}
