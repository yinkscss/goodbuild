import "server-only";

import { createPublicClient, http, isAddress, parseAbi, type Address } from "viem";
import { base, celo } from "viem/chains";

import { GD_AI_VAULT } from "@/lib/ai-credits";
import { aiCreditsConfig } from "@/server/agent/ai-credits";

/**
 * Buying AI credits with G$ (D281): what the buyer wallet holds on AntSeed, what a top-up may be, and telling GoodDollar
 * about a payment. The owner's own wallet signs the payment in the browser; the server only reads and reports it.
 *
 * Addresses and calls checked on 29 Dec 2026: GoodDollar's Base operator funds the same AntSeed deposits contract that the
 * gateway spends from.
 */

type Env = Record<string, string | undefined>;

/** GoodDollar's service that turns a G$ payment into credits. */
export const GD_AI_WORKER = "https://gooddollar-antseed-integration.goodworker.workers.dev";
const ANTSEED_DEPOSITS: Address = "0x0F7a3a8f4Da01637d1202bb5443fcF7F88F99fD2";
const DEPOSITS_ABI = parseAbi(["function getBuyerBalance(address) view returns (uint256 available, uint256 reserved, uint256 lastActivity)", "function getBuyerCreditLimit(address) view returns (uint256)"]);
const VAULT_ABI = parseAbi(["function gdUsdPerToken(uint128) view returns (uint256)", "function minFirstDepositUsd() view returns (uint256)", "function totalDepositedGd(address) view returns (uint256)"]);

/** The price is read for this much G$. */
const PRICE_FOR_GD = 100_000;
/** GoodDollar prices the payment again when it lands, so stay this far inside AntSeed's limit: over it, the G$ is spent and the credits don't arrive. */
const LIMIT_MARGIN = 0.9;
/** Warn the owner under this. A channel with one seller can hold $1 of it. */
export const LOW_CREDITS_USD = 2;

export interface CreditsStatus {
  buyer: Address;
  /** Dollars ready to spend, and dollars set aside with sellers that are being used. */
  availableUsd: number;
  reservedUsd: number;
  /** What one G$ buys, in dollars. */
  usdPerGd: number;
  /** The smallest and largest top-up right now, in whole G$. `maxGd` is 0 when the wallet is full. */
  minGd: number;
  maxGd: number;
}

/** GoodBuild's buyer wallet on AntSeed: the gateway made it and holds its key. This is only its address. */
export function buyerWallet(env: Env = process.env): Address | null {
  const v = env.AI_CREDITS_BUYER_ADDRESS?.trim();
  return v && isAddress(v) ? v : null;
}

type Reader = { readContract: (args: never) => Promise<unknown> };
export interface ChainDeps {
  base?: Reader;
  celo?: Reader;
}
const onBase = (env: Env) => createPublicClient({ chain: base, transport: http(env.BASE_RPC_URL || undefined, { timeout: 8_000 }) }) as unknown as Reader;
const onCelo = (env: Env) => createPublicClient({ chain: celo, transport: http(env.CELO_RPC_URL || undefined, { timeout: 8_000 }) }) as unknown as Reader;
const read = <T>(client: Reader, address: Address, abi: unknown, functionName: string, args: unknown[] = []) => client.readContract({ address, abi, functionName, args } as never) as Promise<T>;

/** The buyer wallet's credits, in dollars. */
export async function creditsBalance(buyer: Address, env: Env = process.env, deps: ChainDeps = {}): Promise<{ availableUsd: number; reservedUsd: number }> {
  const [available, reserved] = await read<readonly [bigint, bigint, bigint]>(deps.base ?? onBase(env), ANTSEED_DEPOSITS, DEPOSITS_ABI, "getBuyerBalance", [buyer]);
  return { availableUsd: Number(available) / 1e6, reservedUsd: Number(reserved) / 1e6 };
}

/** Everything the top-up card shows. `payer` is the wallet that will pay: a first payment has a higher minimum. */
export async function creditsStatus(buyer: Address, payer: Address, env: Env = process.env, deps: ChainDeps = {}): Promise<CreditsStatus> {
  const b = deps.base ?? onBase(env);
  const c = deps.celo ?? onCelo(env);
  const [balance, limit, priced, minFirst, paidBefore] = await Promise.all([
    creditsBalance(buyer, env, { base: b }),
    read<bigint>(b, ANTSEED_DEPOSITS, DEPOSITS_ABI, "getBuyerCreditLimit", [buyer]),
    read<bigint>(c, GD_AI_VAULT, VAULT_ABI, "gdUsdPerToken", [BigInt(PRICE_FOR_GD) * BigInt(10) ** BigInt(18)]),
    read<bigint>(c, GD_AI_VAULT, VAULT_ABI, "minFirstDepositUsd"),
    read<bigint>(c, GD_AI_VAULT, VAULT_ABI, "totalDepositedGd", [payer]),
  ]);
  const usdPerGd = Number(priced) / 1e18 / PRICE_FOR_GD;
  if (!(usdPerGd > 0)) throw new Error("GoodDollar gave no G$ price.");
  const held = balance.availableUsd + balance.reservedUsd;
  // AntSeed itself takes no first deposit under $1, whoever pays; 5% over it covers a price that moves meanwhile.
  const minUsd = Math.max(paidBefore === BigInt(0) ? Number(minFirst) / 1e18 : Number(minFirst) / 1e19, held === 0 ? 1 : 0) * 1.05;
  const room = Math.max(0, Number(limit) / 1e6 - held) * LIMIT_MARGIN;
  const minGd = Math.ceil(minUsd / usdPerGd);
  const maxGd = Math.floor(room / usdPerGd);
  return { buyer, ...balance, usdPerGd, minGd, maxGd: maxGd < minGd ? 0 : maxGd };
}

export type RecordResult = "added" | "waiting" | "failed";

/**
 * Tell GoodDollar about a payment, by its transaction. Safe to repeat: it credits a payment once. "waiting" covers a
 * payment it can't see yet and one it hasn't funded yet; the page asks again. "failed": it has the G$ and couldn't fund it.
 */
export async function recordTopUp(txHash: string, fetcher: typeof fetch = fetch): Promise<RecordResult> {
  try {
    const res = await fetcher(`${GD_AI_WORKER}/v1/celo/events/record`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ txHash }), signal: AbortSignal.timeout(25_000) });
    if (!res.ok) {
      console.warn(`[ai-credits] GoodDollar answered ${res.status} for ${txHash}`);
      return "waiting";
    }
    const { events = [] } = (await res.json()) as { events?: Array<{ fundingStatus?: string }> };
    if (events.some((e) => e.fundingStatus === "failed")) return "failed";
    return events.length > 0 && events.every((e) => e.fundingStatus === "funded") ? "added" : "waiting";
  } catch (error) {
    console.warn(`[ai-credits] couldn't reach GoodDollar: ${(error as Error).message}`);
    return "waiting";
  }
}

export type GatewayState = "ready" | "off" | "down";

/** Is the gateway up, and does it offer the model? Free: it lists the model and buys nothing. */
export async function gatewayState(env: Env = process.env, fetcher: typeof fetch = fetch): Promise<GatewayState> {
  const config = aiCreditsConfig(env);
  if (!config) return "off";
  try {
    const res = await fetcher(`${config.baseURL}/models/${encodeURIComponent(config.model)}`, { headers: { Authorization: `Bearer ${config.apiKey}` }, signal: AbortSignal.timeout(8_000) });
    return res.ok ? "ready" : "down";
  } catch {
    return "down";
  }
}
