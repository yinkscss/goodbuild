import { createPublicClient, erc20Abi, http, type Abi, type Address, type Chain, type WalletClient } from "viem";

import { STABLECOINS } from "@/config/stablecoins";
import type { ExternalWalletId, WalletState } from "./types";

const MIN_FEE_BALANCE_DIVISOR = BigInt(100);

export interface WalletWriteRequest {
  account: Address;
  chain: Chain;
  address: Address;
  abi: Abi | readonly unknown[];
  functionName: string;
  args?: readonly unknown[];
  value?: bigint;
  [key: string]: unknown;
}

export interface WalletSendRequest {
  account: Address;
  chain: Chain;
  to?: Address;
  data?: `0x${string}`;
  value?: bigint;
  [key: string]: unknown;
}

export interface MiniPayBalanceReader {
  (token: Address, account: Address): Promise<bigint>;
}

/** A small dollar balance is reserved for fees; use only configured tokens and their Celo fee adapters. */
export async function miniPayFeeCurrency(chainId: number, readBalance: MiniPayBalanceReader, account: Address): Promise<Address | null> {
  let best: { balance: bigint; feeCurrency: Address } | null = null;
  for (const coin of Object.values(STABLECOINS[chainId] ?? {})) {
    try {
      const balance = await readBalance(coin.address, account);
      const normalized = balance * BigInt(10) ** BigInt(18 - coin.decimals);
      if (!best || normalized > best.balance) best = { balance: normalized, feeCurrency: coin.feeCurrency };
    } catch {
      // A single unreadable token must not prevent checking the other supported fee currencies.
    }
  }
  return best && best.balance >= BigInt(10) ** BigInt(18) / MIN_FEE_BALANCE_DIVISOR ? best.feeCurrency : null;
}

/** Keep MiniPay's legacy transaction requirements separate from the wallet's display label. */
export function walletTransactionOptions(externalId: ExternalWalletId | undefined, feeCurrency: Address | null): Record<string, unknown> {
  if (externalId !== "minipay") return {};
  return { type: "legacy", ...(feeCurrency ? { feeCurrency } : {}) };
}

/** Normalize one wallet request; preserve every input unchanged for wallets other than MiniPay. */
export function formatWalletTransactionRequest<T extends Record<string, unknown>>(
  request: T,
  externalId: ExternalWalletId | undefined,
  feeCurrency: Address | null,
): T | (Omit<T, "maxFeePerGas" | "maxPriorityFeePerGas"> & Record<string, unknown>) {
  if (externalId !== "minipay") return request;
  const legacyRequest = { ...request };
  delete legacyRequest.maxFeePerGas;
  delete legacyRequest.maxPriorityFeePerGas;
  return { ...legacyRequest, ...walletTransactionOptions(externalId, feeCurrency) };
}

/** Turn MiniPay's provider error into a safe, actionable message; never surface raw calldata or wallet arguments. */
export function walletTransactionError(error: unknown, externalId: ExternalWalletId | undefined): string | null {
  if (externalId !== "minipay") return null;
  const value = error as { shortMessage?: string; message?: string; cause?: { shortMessage?: string; message?: string } };
  const text = [value?.shortMessage, value?.message, value?.cause?.shortMessage, value?.cause?.message].filter(Boolean).join(" ").toLowerCase();
  if (["user rejected", "denied", "rejected the request", "cancel"].some((part) => text.includes(part))) return "You cancelled it in MiniPay. No transaction was confirmed. (MP-CANCEL)";
  if (["insufficient funds", "gas required exceeds", "fee currency"].some((part) => text.includes(part)) || (text.includes("not enough") && (text.includes("celo") || text.includes("gas")))) return "Add a little CELO or a supported dollar coin for the network fee, then try again. (MP-FEE)";
  if (["estimate", "internal error", "rpc", "provider"].some((part) => text.includes(part))) return "MiniPay couldn't prepare this Celo transaction. Check your connection and fee balance, then try again. (MP-PREPARE)";
  return "MiniPay couldn't send this Celo transaction. Check your connection and try again. (MP-SEND)";
}

async function optionsFor(wallet: WalletState | null | undefined, chain: Chain, account: Address, readBalance?: MiniPayBalanceReader): Promise<Address | null> {
  if (wallet?.externalId !== "minipay") return null;
  const publicClient = createPublicClient({ chain, transport: http() });
  const feeCurrency = await miniPayFeeCurrency(
    chain.id,
    readBalance ?? (async (token, owner) => publicClient.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [owner] })),
    account,
  );
  return feeCurrency;
}

/** Send a contract write with the connected wallet's safe transaction format. */
export async function writeWalletContract(
  client: WalletClient,
  wallet: WalletState | null | undefined,
  request: WalletWriteRequest,
  readBalance?: MiniPayBalanceReader,
): Promise<`0x${string}`> {
  const options = await optionsFor(wallet, request.chain, request.account, readBalance);
  if (wallet?.externalId !== "minipay") return client.writeContract(request as never);
  return client.writeContract(formatWalletTransactionRequest(request, wallet.externalId, options) as never);
}

/** Send an already-encoded call with the same MiniPay handling as contract writes. */
export async function sendWalletTransaction(
  client: WalletClient,
  wallet: WalletState | null | undefined,
  request: WalletSendRequest,
  readBalance?: MiniPayBalanceReader,
): Promise<`0x${string}`> {
  const options = await optionsFor(wallet, request.chain, request.account, readBalance);
  if (wallet?.externalId !== "minipay") return client.sendTransaction(request as never);
  return client.sendTransaction(formatWalletTransactionRequest(request, wallet.externalId, options) as never);
}
