import "server-only";

import { and, eq } from "drizzle-orm";
import { decodeFunctionData, encodeFunctionData, type Address, type Hex, type PublicClient } from "viem";

import { FLOWSTATE_ABI, FLOWSTATE_CHAIN_ID, FLOWSTATE_COUNCIL } from "@/lib/flowstate/config";
import type { Db } from "@/server/db/client";
import { dailyVotes } from "@/server/db/daily-build-schema";
import { planDailyVote, type Allocation, type VotePlan } from "@/server/flowstate/reallocate";
import { celoFees } from "@/server/gas-grant/grant";

/**
 * The FlowState vote that rides along with each streak build (D208). The server plans it and keeps the audit row; the
 * person's own wallet signs it (GoodBuild never holds keys). It never throws: whatever goes wrong becomes a `skipped` or
 * `failed` row, and the build, its reward and its publish are untouched.
 */

export interface VoteDeps {
  client: Pick<PublicClient, "getBalance" | "getBlock" | "estimateMaxPriorityFeePerGas" | "readContract" | "getCode" | "simulateContract" | "estimateContractGas">;
  /** Covers the network fee from the gas wallet when the wallet can't pay it. Throws when it can't. */
  ensureGas?: (needWei: bigint) => Promise<void>;
  /**
   * D214: a MiniPay wallet pays the fee in USDm, not CELO. `ensure` covers this much gas in USDm (or throws), and the
   * browser asks MiniPay to pay with `feeCurrency`.
   */
  feeCoin?: { feeCurrency: Address; ensure(gas: bigint): Promise<void> };
  env?: Record<string, string | undefined>;
  /** Replaces the live planner in tests. */
  plan?: (wallet: Address) => Promise<VotePlan>;
}

export interface VoteForBrowser {
  id: string;
  to: Address;
  data: Hex;
  chainId: number;
  /** D214: the coin the fee was covered in, for MiniPay. */
  feeCurrency?: Address;
}

const strings = (a: Allocation[] | undefined) => a?.map((x) => ({ recipient: x.recipient, amount: String(x.amount) }));

export async function prepareDailyVote(
  db: Db,
  user: { id: string; wallet: string },
  completion: { id: string; gdDay: string },
  deps: VoteDeps,
): Promise<VoteForBrowser | null> {
  const wallet = user.wallet.toLowerCase() as Address;
  const base = { completionId: completion.id, userId: user.id, wallet, gdDay: completion.gdDay };
  const [row] = await db.insert(dailyVotes).values({ ...base, status: "failed", reason: "planning" }).onConflictDoNothing().returning({ id: dailyVotes.id });
  if (!row) return null; // this completion already has its vote row
  const finish = (set: Partial<typeof dailyVotes.$inferInsert>) => db.update(dailyVotes).set({ ...set, updatedAt: new Date() }).where(eq(dailyVotes.id, row.id));
  try {
    const plan = await (deps.plan ? deps.plan(wallet) : planDailyVote(deps.client as unknown as PublicClient, wallet, deps.env));
    const details = { power: plan.power === undefined ? null : String(plan.power), before: strings(plan.before) ?? null, target: strings(plan.target) ?? null, goodcashRecipient: plan.goodcash ?? null };
    if (plan.status !== "ready") {
      await finish({ status: plan.status, reason: plan.reason, ...details });
      return null;
    }
    const data = encodeFunctionData({ abi: FLOWSTATE_ABI, functionName: "vote", args: [plan.votes] });
    // The network fee: the gas wallet tops the person up when needed. If it can't, nothing is sent to sign.
    try {
      if (deps.feeCoin) await deps.feeCoin.ensure(plan.gas);
      else {
        const fees = await celoFees(deps.client);
        const need = plan.gas * fees.maxFeePerGas;
        if ((await deps.client.getBalance({ address: wallet })) < need) {
          if (!deps.ensureGas) throw new Error("no gas top-up available");
          await deps.ensureGas(need);
        }
      }
    } catch (e) {
      await finish({ status: "skipped", reason: `no_gas: ${(e as Error).message.slice(0, 160)}`, ...details, planned: strings(plan.votes) });
      return null;
    }
    await finish({ status: "planned", reason: null, ...details, planned: strings(plan.votes) });
    return { id: row.id, to: FLOWSTATE_COUNCIL, data, chainId: FLOWSTATE_CHAIN_ID, ...(deps.feeCoin ? { feeCurrency: deps.feeCoin.feeCurrency } : {}) };
  } catch (e) {
    console.warn("[daily-build] vote planning failed:", (e as Error).message);
    await finish({ status: "failed", reason: (e as Error).message.slice(0, 200) }).catch(() => undefined);
    return null;
  }
}

/**
 * The browser reports the hash it sent. Only a transaction from this wallet, to the council, that succeeded on Celo and
 * carries exactly the planned entries is recorded as confirmed. Anything else is recorded as failed.
 */
export async function recordDailyVote(
  db: Db,
  user: { id: string; wallet: string },
  input: { id: string; txHash: Hex },
  client: Pick<PublicClient, "getTransaction" | "getTransactionReceipt">,
): Promise<{ status: "confirmed" | "failed" | "not_found" | "pending" }> {
  const [row] = await db.select().from(dailyVotes).where(and(eq(dailyVotes.id, input.id), eq(dailyVotes.userId, user.id))).limit(1);
  if (!row || row.status === "confirmed") return { status: row ? "confirmed" : "not_found" };
  const fail = async (reason: string) => {
    await db.update(dailyVotes).set({ status: "failed", reason, txHash: input.txHash.toLowerCase(), updatedAt: new Date() }).where(eq(dailyVotes.id, row.id));
    return { status: "failed" as const };
  };
  try {
    const [tx, receipt] = await Promise.all([client.getTransaction({ hash: input.txHash }), client.getTransactionReceipt({ hash: input.txHash }).catch(() => null)]);
    if (!receipt) return { status: "pending" };
    if (tx.from.toLowerCase() !== user.wallet.toLowerCase()) return await fail("wrong_sender");
    if (tx.to?.toLowerCase() !== FLOWSTATE_COUNCIL || tx.value !== BigInt(0)) return await fail("wrong_target");
    if (receipt.status !== "success") return await fail("reverted");
    const decoded = decodeFunctionData({ abi: FLOWSTATE_ABI, data: tx.input });
    // jsonb doesn't keep key order, so compare as plain "recipient:amount" lines.
    const line = (x: { recipient: string; amount: string | bigint }) => `${x.recipient.toLowerCase()}:${x.amount}`;
    const sent = decoded.functionName === "vote" && decoded.args ? (decoded.args[0] as readonly { recipient: string; amount: bigint }[]).map(line).join(",") : null;
    const planned = ((row.planned as Array<{ recipient: string; amount: string }> | null) ?? []).map(line).join(",");
    if (!sent || sent !== planned) return await fail("different_from_plan");
    await db.update(dailyVotes).set({ status: "confirmed", txHash: input.txHash.toLowerCase(), updatedAt: new Date() }).where(eq(dailyVotes.id, row.id));
    return { status: "confirmed" };
  } catch (e) {
    return await fail(`unreadable: ${(e as Error).message.slice(0, 120)}`);
  }
}
