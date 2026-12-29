import { createPublicClient, encodeFunctionData, erc20Abi, http, type Abi, type Address, type Chain, type WalletClient } from "viem";

import { STABLECOINS } from "@/config/stablecoins";
import { CELO_FALLBACK_CAP, celoFees } from "@/lib/celo-fees";
import { AlreadySentError, sendOrFindSent, type SentTxReader } from "./already-sent";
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

/**
 * D214: the provider's error code and name, plus its message with every hex value and long number taken out, so the
 * log says why MiniPay refused without holding an address, calldata or amount.
 */
export function walletErrorDetail(error: unknown): string {
  const parts: string[] = [];
  let e: unknown = error;
  for (let i = 0; e && i < 4; i++) {
    const v = e as { code?: unknown; name?: unknown; shortMessage?: unknown; message?: unknown; details?: unknown; cause?: unknown };
    const text = [v.name, v.code, v.details ?? v.shortMessage ?? v.message].filter((x) => typeof x === "string" || typeof x === "number").join(" ");
    if (text) parts.push(text);
    e = v.cause;
  }
  return parts.join(" | ").replace(/0x[0-9a-fA-F]+/g, "0x…").replace(/\d{7,}/g, "#").replace(/\s+/g, " ").slice(0, 300);
}

/** Turn MiniPay's provider error into a safe, actionable message; never surface raw calldata or wallet arguments. */
export function walletTransactionError(error: unknown, externalId: ExternalWalletId | undefined): string | null {
  if (externalId !== "minipay") return null;
  if (error instanceof AlreadySentError) return `${error.message} (MP-SENT)`;
  const value = error as { shortMessage?: string; message?: string; cause?: { shortMessage?: string; message?: string } };
  const text = [value?.shortMessage, value?.message, value?.cause?.shortMessage, value?.cause?.message].filter(Boolean).join(" ").toLowerCase();
  if (["user rejected", "denied", "rejected the request", "cancel"].some((part) => text.includes(part))) return "You cancelled it in MiniPay. No transaction was confirmed. (MP-CANCEL)";
  if (["insufficient funds", "gas required exceeds", "fee currency"].some((part) => text.includes(part)) || (text.includes("not enough") && (text.includes("celo") || text.includes("gas")))) return "Add a few cents of USDT, USDC or USDm in MiniPay for the network fee, then try again. (MP-FEE)";
  if (["estimate", "internal error", "rpc", "provider"].some((part) => text.includes(part))) return "MiniPay couldn't prepare this Celo transaction. Check your connection and fee balance, then try again. (MP-PREPARE)";
  return "MiniPay couldn't send this Celo transaction. Check your connection and try again. (MP-SEND)";
}

async function optionsFor(wallet: WalletState | null | undefined, chain: Chain, account: Address, readBalance?: MiniPayBalanceReader, preferred?: unknown): Promise<Address | null> {
  if (wallet?.externalId !== "minipay") return null;
  // D214: the server just covered the fee in this coin, so ask MiniPay to pay with it.
  if (typeof preferred === "string" && /^0x[0-9a-fA-F]{40}$/.test(preferred)) return preferred as Address;
  const publicClient = createPublicClient({ chain, transport: http() });
  const feeCurrency = await miniPayFeeCurrency(
    chain.id,
    readBalance ?? (async (token, owner) => publicClient.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [owner] })),
    account,
  );
  return feeCurrency;
}

/** A fee-currency hint is only for MiniPay: other wallets get the request without it. */
function withoutFeeHint<T extends Record<string, unknown>>(request: T): T {
  if (!("feeCurrency" in request)) return request;
  const rest = { ...request };
  delete rest.feeCurrency;
  return rest;
}

const CELO_MAINNET = 42220;
const FEE_FIELDS = ["maxFeePerGas", "maxPriorityFeePerGas", "gasPrice", "type"] as const;

/**
 * D239: a Celo write from any wallet but MiniPay carries our fee cap (the base fee times 5/4, never under the 200 gwei
 * floor, plus the tip, D251), the same formula the gas grant is sized from. A wallet that guessed a cap under the base fee
 * had its payment dropped: the hash came back but the transaction never reached Celo. A request that already sets its
 * own fees is left alone. If the fee can't be read, the cap is the floor's cap with a generous tip.
 */
export async function withCeloFees<T extends { chain: Chain }>(request: T): Promise<T> {
  if (request.chain.id !== CELO_MAINNET) return request;
  const fields = request as Record<string, unknown>;
  if (FEE_FIELDS.some((k) => fields[k] !== undefined)) return request;
  try {
    const read = celoFees(createPublicClient({ chain: request.chain, transport: http(undefined, { retryCount: 1, timeout: 4_000 }) }));
    return { ...request, ...(await read) };
  } catch {
    return { ...request, maxFeePerGas: CELO_FALLBACK_CAP };
  }
}

/** The nonce the wallet is about to use, so a transaction found later can be told apart from the same call sent before it. */
async function nextNonce(request: { chain: Chain; account: Address; nonce?: unknown }): Promise<number | undefined> {
  if (typeof request.nonce === "number") return request.nonce;
  try {
    return await createPublicClient({ chain: request.chain, transport: http(undefined, { retryCount: 0, timeout: 4_000 }) }).getTransactionCount({ address: request.account, blockTag: "pending" });
  } catch {
    return undefined;
  }
}

/** When this page last asked the wallet to send. Something that sends by itself (D276) stays out of its way. */
let lastSendAt = -Infinity;
export const walletUsedRecently = (ms = 30_000): boolean => Date.now() - lastSendAt < ms;

const readerFor = (chain: Chain) => createPublicClient({ chain, transport: http() }) as unknown as SentTxReader;

/** Send a contract write with the connected wallet's safe transaction format. */
export async function writeWalletContract(
  client: WalletClient,
  wallet: WalletState | null | undefined,
  request: WalletWriteRequest,
  readBalance?: MiniPayBalanceReader,
): Promise<`0x${string}`> {
  lastSendAt = Date.now();
  const options = await optionsFor(wallet, request.chain, request.account, readBalance, request.feeCurrency);
  const [ready, nonce] = await Promise.all([
    wallet?.externalId === "minipay" ? formatWalletTransactionRequest(request, wallet.externalId, options) : withCeloFees(withoutFeeHint(request)),
    nextNonce(request),
  ]);
  return sendOrFindSent(
    () => client.writeContract(ready as never),
    () => readerFor(request.chain),
    () => ({ from: request.account, to: request.address, data: encodeFunctionData({ abi: request.abi as Abi, functionName: request.functionName, args: request.args }), value: request.value, nonce, nonceFixed: typeof request.nonce === "number" }),
  );
}

/** Send an already-encoded call with the same MiniPay handling as contract writes. */
export async function sendWalletTransaction(
  client: WalletClient,
  wallet: WalletState | null | undefined,
  request: WalletSendRequest,
  readBalance?: MiniPayBalanceReader,
): Promise<`0x${string}`> {
  lastSendAt = Date.now();
  const options = await optionsFor(wallet, request.chain, request.account, readBalance, request.feeCurrency);
  const [ready, nonce] = await Promise.all([
    wallet?.externalId === "minipay" ? formatWalletTransactionRequest(request, wallet.externalId, options) : withCeloFees(withoutFeeHint(request)),
    nextNonce(request),
  ]);
  return sendOrFindSent(
    () => client.sendTransaction(ready as never),
    () => readerFor(request.chain),
    () => ({ from: request.account, to: request.to, data: request.data, value: request.value, nonce, nonceFixed: typeof request.nonce === "number" }),
  );
}
