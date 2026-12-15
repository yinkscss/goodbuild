import type { PublicClient } from "viem";

/** Celo's base fee floor (D238). A cap under it can never be mined: the wallet's transaction just gets dropped. */
export const CELO_BASE_FEE_FLOOR = BigInt(200) * BigInt(10) ** BigInt(9);

/**
 * The fee cap every CELO-paid transaction uses, on the server (gas grants, payouts) and in the browser (wallet writes):
 * twice the base fee, never read below the 200 gwei floor, plus the tip. One formula, so a gas grant sized from it
 * always covers what the wallet then asks for.
 */
export async function celoFees(client: Pick<PublicClient, "getBlock" | "estimateMaxPriorityFeePerGas">) {
  const [block, tip] = await Promise.all([client.getBlock({ blockTag: "latest" }), client.estimateMaxPriorityFeePerGas()]);
  const read = block.baseFeePerGas ?? BigInt(0);
  const base = read > CELO_BASE_FEE_FLOOR ? read : CELO_BASE_FEE_FLOOR;
  return { maxFeePerGas: base * BigInt(2) + tip, maxPriorityFeePerGas: tip };
}
