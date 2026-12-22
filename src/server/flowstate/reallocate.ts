import "server-only";
import { isAddress, type Address, type PublicClient } from "viem";
import {
  FLOWSTATE_ABI,
  FLOWSTATE_COUNCIL,
  GOODCASH_RECIPIENT as GOODCASH_PARTNER,
} from "@/lib/flowstate/config";
import { planReallocation, type Allocation } from "./plan";
import { flowstateStatus } from "./service";

export { planReallocation, type Allocation, type Reallocation, type ReallocationInput } from "./plan";

/**
 * The 28-day build's vote (D208): all of a wallet's FlowState points, split 50/50 between GoodBuildIt and GoodCash,
 * including points now sitting on other projects. This file only plans. The person's own wallet signs the result.
 */

const lc = (a: string) => a.toLowerCase();

/** GoodCash's FlowState recipient (D214). Checked as an active council recipient on every plan. */
export const GOODCASH_RECIPIENT = GOODCASH_PARTNER as Address;

/**
 * GoodCash's recipient: FLOWSTATE_GOODCASH_RECIPIENT when set, otherwise GOODCASH_RECIPIENT. A set value that is not an
 * address gives null, and the plan is 100% GoodBuildIt.
 */
export function goodcashRecipient(env: Record<string, string | undefined> = process.env): Address | null {
  // D235: the streak vote goes 100% to GoodBuildIt. The 50/50 split with GoodCash comes back only with
  // DAILY_VOTE_SPLIT_GOODCASH=on, so a leftover FLOWSTATE_GOODCASH_RECIPIENT can't turn it on by itself.
  if (env.DAILY_VOTE_SPLIT_GOODCASH !== "on") return null;
  const v = env.FLOWSTATE_GOODCASH_RECIPIENT?.trim();
  if (!v) return GOODCASH_RECIPIENT;
  return isAddress(v, { strict: false }) ? (lc(v) as Address) : null;
}

export type VotePlan =
  | { status: "skipped" | "noop"; reason: string; power?: bigint; before?: Allocation[]; goodcash?: Address | null; target?: Allocation[] }
  | {
      status: "ready";
      power: bigint;
      before: Allocation[];
      goodcash: Address | null;
      target: Allocation[];
      votes: Allocation[];
      gas: bigint;
    };

/**
 * Reads the wallet's FlowState state and plans its vote. Skips when the person isn't verified or registered, or when
 * the contract would refuse the vote (simulation). A contract that isn't the reviewed one throws (flowstateStatus).
 */
export async function planDailyVote(client: PublicClient, wallet: Address, env: Record<string, string | undefined> = process.env): Promise<VotePlan> {
  const status = await flowstateStatus(client, wallet);
  if (!status.verified) return { status: "skipped", reason: "not_verified" };
  if (!status.registered) return { status: "skipped", reason: "not_registered" };
  const power = BigInt(status.votingPower);
  const [votes, maxSpread] = await Promise.all([
    client.readContract({ address: FLOWSTATE_COUNCIL, abi: FLOWSTATE_ABI, functionName: "getVotes", args: [wallet] }),
    client.readContract({ address: FLOWSTATE_COUNCIL, abi: FLOWSTATE_ABI, functionName: "maxVotingSpread" }),
  ]);
  const before = votes.map((v) => ({ recipient: lc(v.recipient) as Address, amount: v.amount }));
  let goodcash = goodcashRecipient(env);
  if (goodcash) {
    // Only a recipient the council lists as active can take votes: otherwise the whole vote would revert.
    const [account] = await client.readContract({ address: FLOWSTATE_COUNCIL, abi: FLOWSTATE_ABI, functionName: "recipients", args: [goodcash] });
    if (lc(account) !== goodcash) goodcash = null;
  }
  const plan = planReallocation({ power, current: before, goodcash, maxSpread });
  if (plan.unchanged) return { status: "noop", reason: "already_allocated", power, before, goodcash, target: plan.target };
  const call = { account: wallet, address: FLOWSTATE_COUNCIL, abi: FLOWSTATE_ABI, functionName: "vote" as const, args: [plan.votes] as const };
  try {
    await client.simulateContract(call);
  } catch (e) {
    return { status: "skipped", reason: `simulation_refused: ${(e as Error).message.slice(0, 160)}`, power, before, goodcash, target: plan.target };
  }
  const estimated = await client.estimateContractGas(call);
  return { status: "ready", power, before, goodcash, target: plan.target, votes: plan.votes, gas: (estimated * BigInt(120) + BigInt(99)) / BigInt(100) };
}
