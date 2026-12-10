import "server-only";

import { createPublicClient, http, type Address, type Hex, type PublicClient } from "viem";
import { celo } from "viem/chains";

import type { Db } from "@/server/db/client";
import { ensureGas, GasGrantError, type GrantDeps, type GrantRule } from "./grant";
import { DEPLOY_DAY_BUDGET_WEI, DEPLOY_GRANTS_PER_DAY } from "./deploy-grant";
import { gasGrantDeps } from "./runtime";

const FEE_BUFFER_NUM = BigInt(13);
const FEE_BUFFER_DEN = BigInt(10);
export type PaymentAction = "airtime" | "cashout";
/**
 * The most we cover for one payment, after the fee margins (base fee doubled, then ×1.3). A GoodCash cash-out
 * (`G$.transferAndCall` into the router's swap) uses about 1M gas, so its covered amount is about 0.6 CELO at the
 * 200 gwei base fee while it really costs about 0.2 CELO: it needs a higher cap than airtime (D219).
 */
export const PAYMENT_MAX_FEE_WEI: Record<PaymentAction, bigint> = {
  airtime: BigInt("300000000000000000"), // 0.3 CELO
  cashout: BigInt("1000000000000000000"), // 1 CELO
};
/** One call the person will sign. `gas` fixes its gas when it can't be estimated yet (it depends on an earlier call). */
export type PaymentTx = { to: Address; data: Hex; value?: bigint; gas?: bigint };
export type PaymentFeeDeps = {
  grant: GrantDeps;
  estimateGas: (wallet: Address, tx: PaymentTx) => Promise<bigint>;
  now?: () => Date;
};

export class PaymentFeeError extends Error {
  readonly code = "network_fee";
  readonly status = 422;
  /** `needs_network_fee` when we couldn't cover the fee and the wallet needs its own CELO (D227: the cash-out sheet links GoodCash's help). */
  constructor(message: string, readonly reason?: "needs_network_fee") {
    super(message);
  }
}

export function paymentFeeRule(action: PaymentAction, operationId: string, wallet: string, needWei: bigint): GrantRule {
  return {
    reason: "payment",
    targetWei: needWei,
    planKey: `${action}:${operationId}:${wallet.toLowerCase()}`,
    dayLimit: DEPLOY_GRANTS_PER_DAY,
    scope: "person",
    dayBudgetWei: DEPLOY_DAY_BUDGET_WEI,
  };
}

export function paymentFeeDeps(client?: PublicClient): PaymentFeeDeps {
  const feeClient = client ?? createPublicClient({ chain: celo, transport: http(process.env.CELO_RPC_URL || undefined) }) as PublicClient;
  return {
    grant: gasGrantDeps(),
    estimateGas: (wallet, tx) => feeClient.estimateGas({ account: wallet, to: tx.to, data: tx.data, value: tx.value ?? BigInt(0) }),
  };
}

/** Cover the exact Celo transaction(s) the person is about to sign, while they still sign and send them. Several calls are covered together, once. */
export async function sponsorPaymentFee(
  db: Db,
  user: { id: string; wallet: string },
  action: PaymentAction,
  operationId: string,
  tx: PaymentTx | PaymentTx[],
  deps: PaymentFeeDeps = paymentFeeDeps(),
): Promise<"enough" | "granted"> {
  const wallet = user.wallet.toLowerCase() as Address;
  let gas: bigint;
  let maxFeePerGas: bigint;
  try {
    const txs = Array.isArray(tx) ? tx : [tx];
    const gasEach = await Promise.all(txs.map((t) => (t.gas !== undefined ? Promise.resolve(t.gas) : deps.estimateGas(wallet, t))));
    gas = gasEach.reduce((a, b) => a + b, BigInt(0));
    ({ maxFeePerGas } = await deps.grant.chain.fees());
  } catch {
    throw new PaymentFeeError("We couldn't estimate the network fee. Try again in a moment.");
  }
  const needWei = (gas * maxFeePerGas * FEE_BUFFER_NUM + FEE_BUFFER_DEN - BigInt(1)) / FEE_BUFFER_DEN;
  if (needWei <= BigInt(0)) {
    throw new PaymentFeeError("The network fee could not be estimated. Try again in a moment.");
  }
  try {
    if ((await deps.grant.chain.getBalance(wallet)) >= needWei) return "enough";
  } catch {
    throw new PaymentFeeError("We couldn't check your network-fee balance. Try again in a moment.");
  }
  if (needWei > PAYMENT_MAX_FEE_WEI[action]) {
    throw new PaymentFeeError("Network fees are unusually high right now. Please try again later.");
  }
  try {
    const outcome = await ensureGas(
      db,
      { id: user.id, wallet },
      needWei,
      "payment",
      { ...deps.grant, now: deps.now ?? deps.grant.now },
      paymentFeeRule(action, operationId, wallet, needWei),
    );
    return outcome.kind === "enough" ? "enough" : "granted";
  } catch (error) {
    if (error instanceof GasGrantError && error.code === "not_verified") {
      throw new PaymentFeeError("Verify with GoodDollar to get network fees covered, or add a little CELO to your wallet.");
    }
    if (error instanceof GasGrantError && error.code === "pending") {
      throw new PaymentFeeError("Your network-fee top-up is still confirming. Wait a moment and try again.");
    }
    throw new PaymentFeeError("Network fee needed. Add a little CELO to your wallet, or try again in a moment.", "needs_network_fee");
  }
}
