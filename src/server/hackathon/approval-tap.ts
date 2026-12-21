import { decodeFunctionData, keccak256, toBytes, type Address, type Hex } from "viem";

/**
 * D250: approving a hackathon project is the on-chain check-in. The approver's own wallet sends `claim("approve")` to
 * GoodBuild's Claims contract (D192), so every approval is a verified person's transaction to a registered GoodBuild
 * address, which is what the GoodDollar Builders board counts. Before D250 an approval lived only in GoodBuild's database
 * and the tap was an optional card after it (D244), which 7 of 21 approvers pressed.
 *
 * The server never takes the browser's word for it: the transaction must be mined and successful, from the approver's
 * wallet, to the Claims contract, calling `claim` with the "approve" kind. Each hash can back one approval only (a unique
 * index on `hackathon_approvals.tx_hash`).
 */

export const CLAIM_ABI = [{ type: "function", name: "claim", stateMutability: "nonpayable", inputs: [{ name: "kind", type: "bytes32" }], outputs: [] }] as const;
export const APPROVE_KIND = keccak256(toBytes("approve"));

/** The Claims contract for a chain, from CLAIMS_CONTRACT_<chainId> (the same setting the check-in reads); null when not set. */
export function claimsContractFor(chainId: number, env: Record<string, string | undefined> = process.env): Address | null {
  const raw = env[`CLAIMS_CONTRACT_${chainId}`]?.trim();
  return raw && /^0x[0-9a-fA-F]{40}$/.test(raw) ? (raw as Address) : null;
}

export interface TapReader {
  getTransaction(args: { hash: Hex }): Promise<{ from: Address; to: Address | null; input: Hex }>;
  getTransactionReceipt(args: { hash: Hex }): Promise<{ status: "success" | "reverted" }>;
}

export type TapCheck = { ok: true } | { ok: false; reason: "not_found" | "reverted" | "wrong_wallet" | "wrong_contract" | "wrong_call" };

/**
 * Is `hash` a successful `claim("approve")` from one of `wallets` to `claims`? Never throws: a read that fails is
 * not_found. The browser has just seen it mined, but GoodBuild's node can be a block behind, so a missing one is read again.
 */
export async function checkApprovalTap(reader: TapReader, hash: Hex, wallets: string[], claims: Address, opts: { tries?: number; waitMs?: number; kind?: string } = {}): Promise<TapCheck> {
  const kind = opts.kind ? keccak256(toBytes(opts.kind)) : APPROVE_KIND;
  const tries = opts.tries ?? 4;
  let tx: Awaited<ReturnType<TapReader["getTransaction"]>> | undefined;
  let receipt: Awaited<ReturnType<TapReader["getTransactionReceipt"]>> | undefined;
  for (let i = 0; i < tries && !receipt; i++) {
    if (i) await new Promise((r) => setTimeout(r, opts.waitMs ?? 2_000));
    try {
      [tx, receipt] = await Promise.all([reader.getTransaction({ hash }), reader.getTransactionReceipt({ hash })]);
    } catch {
      tx = receipt = undefined;
    }
  }
  if (!tx || !receipt) return { ok: false, reason: "not_found" };
  if (receipt.status !== "success") return { ok: false, reason: "reverted" };
  const mine = new Set(wallets.map((w) => w.toLowerCase()));
  if (!mine.has(tx.from.toLowerCase())) return { ok: false, reason: "wrong_wallet" };
  if (tx.to?.toLowerCase() !== claims.toLowerCase()) return { ok: false, reason: "wrong_contract" };
  try {
    const call = decodeFunctionData({ abi: CLAIM_ABI, data: tx.input });
    if (call.functionName !== "claim" || call.args[0].toLowerCase() !== kind.toLowerCase()) return { ok: false, reason: "wrong_call" };
  } catch {
    return { ok: false, reason: "wrong_call" };
  }
  return { ok: true };
}

/** A transaction hash as the browser sends it. */
export const isTxHash = (v: unknown): v is Hex => typeof v === "string" && /^0x[0-9a-fA-F]{64}$/.test(v);
