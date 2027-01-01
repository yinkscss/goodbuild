import "server-only";

import { readFileSync } from "node:fs";
import { createPublicClient, encodeFunctionData, http, parseAbi, type Address, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { celo } from "viem/chains";

import { GOODDOLLAR_MAINNET } from "@/config/gooddollar";

/**
 * The rewards wallet (D196): 0x01AC17dE44222dF5ea96a7843a5f1dc800C7aE47. Its key is a file mounted read-only into the
 * web container, like the gas wallet's (`/opt/goodbuild-secrets/rewards_wallet_key` on the server, mounted at
 * /run/secrets). Never in process.env. No file means no payouts.
 */
export const DEFAULT_REWARDS_KEY_FILE = "/run/secrets/rewards_wallet_key";
const ERC20 = parseAbi(["function transfer(address to, uint256 amount) returns (bool)", "function balanceOf(address owner) view returns (uint256)"]);

export interface RewardSigner {
  address: Address;
  signTransaction(tx: Parameters<ReturnType<typeof privateKeyToAccount>["signTransaction"]>[0]): Promise<Hex>;
}

export interface RewardChain {
  /** Canonical read adapter for dormant shared-outbox reconciliation. */
  receiptReader?: Pick<PublicClient,"getChainId"|"getTransactionReceipt"|"getBlockNumber"|"getBlock">;
  pendingNonce(address: Address): Promise<number>;
  /** How many of this wallet's transactions are mined (D241). Optional: without it every signed payout counts as unmined. */
  minedNonce?(address: Address): Promise<number>;
  fees(): Promise<{ maxFeePerGas: bigint; maxPriorityFeePerGas: bigint }>;
  broadcast(raw: Hex): Promise<Hex>;
  /** "success" | "reverted" once mined, null while not mined (or not found). */
  status(hash: Hex): Promise<"success" | "reverted" | null>;
  /** What the rewards wallet holds, for the low-balance alert (D209). Optional: a chain without it is never checked. */
  balances?(address: Address): Promise<{ celoWei: bigint; gdWei: bigint }>;
}

let cached: RewardSigner | null | undefined;
export function loadRewardSigner(path = process.env.REWARDS_WALLET_KEY_FILE || DEFAULT_REWARDS_KEY_FILE): RewardSigner | null {
  if (cached !== undefined) return cached;
  try {
    const key = readFileSync(path, "utf8").trim();
    if (!/^0x[0-9a-fA-F]{64}$/.test(key)) throw new Error("not a 0x key");
    const account = privateKeyToAccount(key as Hex);
    cached = { address: account.address, signTransaction: (tx) => account.signTransaction(tx) };
  } catch {
    cached = null;
  }
  return cached;
}

export function viemRewardChain(client: PublicClient = createPublicClient({ chain: celo, transport: http(process.env.CELO_RPC_URL || undefined) }) as PublicClient): RewardChain {
  return {
    receiptReader:client,
    pendingNonce: (address) => client.getTransactionCount({ address, blockTag: "pending" }),
    minedNonce: (address) => client.getTransactionCount({ address, blockTag: "latest" }),
    fees: async () => {
      const f = await client.estimateFeesPerGas();
      return { maxFeePerGas: f.maxFeePerGas ?? BigInt(0), maxPriorityFeePerGas: f.maxPriorityFeePerGas ?? BigInt(0) };
    },
    broadcast: (raw) => client.sendRawTransaction({ serializedTransaction: raw }),
    balances: async (address) => {
      const [celoWei, gdWei] = await Promise.all([client.getBalance({ address }), client.readContract({ address: GOODDOLLAR_MAINNET, abi: ERC20, functionName: "balanceOf", args: [address] })]);
      return { celoWei, gdWei };
    },
    status: async (hash) => {
      try {
        const r = await client.getTransactionReceipt({ hash });
        return r.status === "success" ? "success" : "reverted";
      } catch {
        return null;
      }
    },
  };
}

/**
 * Gas limit for a reward transfer. A G$ transfer runs the token's fee and UBI hooks and costs about 215,500 gas on
 * Celo (measured 5 Dec 2026); the old 120,000 limit ran out and every payout reverted. Unused gas is not charged.
 */
export const REWARD_GAS_LIMIT = BigInt(500_000);

/** A signed G$ transfer from the rewards wallet. Signed before anything is saved or sent. */
/** The max fee a payout is signed with: 20% over the estimate, so a small rise in the base fee doesn't strand it. */
export const rewardMaxFee = (fees: { maxFeePerGas: bigint }) => (fees.maxFeePerGas * BigInt(12)) / BigInt(10);

/** The most CELO a payout can cost in network fees. Celo refuses the transaction unless the wallet holds this (D225). */
export const rewardFeeWei = (fees: { maxFeePerGas: bigint }) => REWARD_GAS_LIMIT * rewardMaxFee(fees);

export async function signGdTransfer(signer: RewardSigner, chain: RewardChain, input: { token: Address; to: Address; amountWei: bigint; nonce: number; fees?: {maxFeePerGas: bigint; maxPriorityFeePerGas: bigint} }): Promise<Hex> {
  const fees = input.fees ?? await chain.fees();
  return signer.signTransaction({
    type: "eip1559",
    chainId: celo.id,
    to: input.token,
    data: encodeFunctionData({ abi: ERC20, functionName: "transfer", args: [input.to, input.amountWei] }),
    nonce: input.nonce,
    gas: REWARD_GAS_LIMIT,
    maxFeePerGas: rewardMaxFee(fees),
    maxPriorityFeePerGas: fees.maxPriorityFeePerGas,
    value: BigInt(0),
  });
}
