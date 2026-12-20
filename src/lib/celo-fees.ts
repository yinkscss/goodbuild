import type { PublicClient } from "viem";

/** Celo's base fee floor (D239). A cap under it can never be mined: the wallet's transaction just gets dropped. */
export const CELO_BASE_FEE_FLOOR = BigInt(200) * BigInt(10) ** BigInt(9);

/**
 * D251: the cap is the base fee times 5/4, not twice it. A wallet must hold gas × cap before it can send, so the cap
 * sets how much CELO every gas top-up leaves behind. Twice the base fee left about 0.35 CELO idle per streak day, which
 * was then spent on other apps or swept out. The base fee sat at the 200 gwei floor in every block checked on 20 Dec
 * 2026 (blocks at most 15% full). It is said to rise at most 12.5% a block (EIP-1559; UNVERIFIED for Celo today), so 5/4
 * covers one full block. Past that, a transaction waits rather than failing.
 */
const CAP_NUM = BigInt(5);
const CAP_DEN = BigInt(4);

/** The cap for a base fee (read below the floor counts as the floor) and a tip. The one formula, in the browser and the server. */
export function celoFeeCap(baseFee: bigint | null | undefined, tip: bigint): bigint {
  const read = baseFee ?? BigInt(0);
  const base = read > CELO_BASE_FEE_FLOOR ? read : CELO_BASE_FEE_FLOOR;
  return (base * CAP_NUM) / CAP_DEN + tip;
}

/** The tip assumed when the fee can't be read at all. Celo's tip has been about 2.5 gwei. */
const FALLBACK_TIP = BigInt(5) * BigInt(10) ** BigInt(9);
/** The cap used when the fee can't be read: the floor's cap with a generous tip. */
export const CELO_FALLBACK_CAP = celoFeeCap(CELO_BASE_FEE_FLOOR, FALLBACK_TIP);

/**
 * The fee cap every CELO-paid transaction uses, on the server (gas grants, payouts) and in the browser (wallet writes):
 * the base fee (never read below the 200 gwei floor) times 5/4, plus the tip. One formula, so a gas grant sized from it
 * always covers what the wallet then asks for.
 */
export async function celoFees(client: Pick<PublicClient, "getBlock" | "estimateMaxPriorityFeePerGas">) {
  const [block, tip] = await Promise.all([client.getBlock({ blockTag: "latest" }), client.estimateMaxPriorityFeePerGas()]);
  return { maxFeePerGas: celoFeeCap(block.baseFeePerGas, tip), maxPriorityFeePerGas: tip };
}
