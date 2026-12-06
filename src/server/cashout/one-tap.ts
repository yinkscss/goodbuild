import "server-only";

import { and, desc, eq } from "drizzle-orm";
import { createPublicClient, formatUnits, http, keccak256, parseUnits, toHex, type Address, type Hex, type PublicClient } from "viem";
import { celo } from "viem/chains";

import { BROKER_ABI, CELO, ERC20_ABI, QUOTER_ABI, cashoutContract } from "@/lib/cashout/contract";
import type { Db } from "@/server/db/client";
import { cashOuts, cashoutAccounts } from "@/server/db/daily-build-schema";
import { dailySettings } from "@/server/daily-build/rules";
import { CashOutError, createCashOut } from "./paycrest";

/**
 * One-tap cash out (D201). The person types nothing but (once) their bank: the server prices the naira, creates the
 * Paycrest order, and works out the swap limits; their wallet makes one GoodBuildCashout call that pays Paycrest
 * exactly. GoodBuild never holds the money: G$ goes from the person's wallet through the swaps to Paycrest in one
 * transaction, and Paycrest refunds the USDC to that same wallet if a payout fails.
 */

const PAYCREST_V1 = "https://api.paycrest.io/v1";
/** USDm bought on top of the quote, for the second hop's price moving between quote and transaction. Unused USDm comes back. */
const USDM_BUFFER_BPS = BigInt(50);
/** G$ allowed on top of the broker's quote. Unused G$ comes back. */
const GD_BUFFER_BPS = BigInt(200);
const BPS = BigInt(10_000);

type Env = Record<string, string | undefined>;
type Fetch = typeof fetch;

export interface ChainReader {
  usdmForUsdc(usdcOut: bigint): Promise<bigint>;
  gdForUsdm(usdm: bigint): Promise<bigint>;
  gdBalance(owner: Address): Promise<bigint>;
  allowance(owner: Address, spender: Address): Promise<bigint>;
  nonce(owner: Address): Promise<bigint>;
}

export function viemCashoutReader(client: PublicClient = createPublicClient({ chain: celo, transport: http(process.env.CELO_RPC_URL || undefined) }) as PublicClient): ChainReader {
  return {
    async usdmForUsdc(usdcOut) {
      const { result } = await client.simulateContract({
        address: CELO.uniswapQuoterV2,
        abi: QUOTER_ABI,
        functionName: "quoteExactOutputSingle",
        args: [{ tokenIn: CELO.usdm, tokenOut: CELO.usdc, amount: usdcOut, fee: CELO.usdmUsdcFee, sqrtPriceLimitX96: BigInt(0) }],
      });
      return result[0];
    },
    gdForUsdm: (usdm) => client.readContract({ address: CELO.gdBroker, abi: BROKER_ABI, functionName: "getAmountIn", args: [CELO.gdExchangeProvider, CELO.gdExchangeId, CELO.gd, CELO.usdm, usdm] }),
    gdBalance: (owner) => client.readContract({ address: CELO.gd, abi: ERC20_ABI, functionName: "balanceOf", args: [owner] }),
    allowance: (owner, spender) => client.readContract({ address: CELO.gd, abi: ERC20_ABI, functionName: "allowance", args: [owner, spender] }),
    nonce: (owner) => client.readContract({ address: CELO.gd, abi: ERC20_ABI, functionName: "nonces", args: [owner] }),
  };
}

/** Naira per USDC from Paycrest's public rate (v1; v2 has no rate route, checked 4 Dec 2026). */
export async function nairaPerUsdc(usdc: number, deps: { fetch?: Fetch } = {}): Promise<number> {
  const res = await (deps.fetch ?? fetch)(`${PAYCREST_V1}/rates/USDC/${Math.max(1, Math.ceil(usdc))}/NGN?network=celo`, { signal: AbortSignal.timeout(10_000) });
  const json = (await res.json().catch(() => null)) as { data?: string | number } | null;
  const rate = Number(json?.data);
  if (!res.ok || !(rate > 100 && rate < 100_000)) throw new CashOutError("provider", "We couldn't get today's naira rate. Try again in a minute.");
  return rate;
}

/** Paycrest's account-name check. The name comes back as the data string (or data.accountName). */
export async function verifyAccount(institution: string, accountIdentifier: string, deps: { fetch?: Fetch } = {}): Promise<string> {
  if (!/^\d{10}$/.test(accountIdentifier)) throw new CashOutError("bad_account", "A Nigerian account number has 10 digits.");
  const res = await (deps.fetch ?? fetch)(`${PAYCREST_V1}/verify-account`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ institution, accountIdentifier }),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => null)) as { status?: string; data?: string | { accountName?: string } } | null;
  const name = typeof json?.data === "string" ? json.data : json?.data?.accountName;
  if (!res.ok || json?.status === "error" || !name?.trim()) throw new CashOutError("bad_account", "We couldn't find that account. Check the bank and the number.");
  return name.trim();
}

export async function savedAccount(db: Db, userId: string) {
  const [row] = await db.select().from(cashoutAccounts).where(eq(cashoutAccounts.userId, userId)).limit(1);
  return row ? { institution: row.institution, institutionName: row.institutionName, last4: row.accountIdentifier.slice(-4), accountName: row.accountName } : null;
}

/** Check the account with Paycrest, then keep it for every later cash out. */
export async function saveAccount(db: Db, userId: string, input: { institution: string; institutionName: string; accountIdentifier: string }, deps: { fetch?: Fetch } = {}) {
  const accountName = await verifyAccount(input.institution, input.accountIdentifier, deps);
  const row = { userId, institution: input.institution, institutionName: input.institutionName.slice(0, 80), accountIdentifier: input.accountIdentifier, accountName, updatedAt: new Date() };
  await db.insert(cashoutAccounts).values(row).onConflictDoUpdate({ target: cashoutAccounts.userId, set: { ...row } });
  return { institution: row.institution, institutionName: row.institutionName, last4: row.accountIdentifier.slice(-4), accountName };
}

/** What the button says before the tap: about how much G$ ₦X costs today. */
export async function quoteCashOut(naira: number, deps: { fetch?: Fetch; reader?: ChainReader; env?: Env } = {}) {
  const s = dailySettings(deps.env ?? process.env);
  if (!(naira >= s.cashOutMinNaira)) throw new CashOutError("too_small", `Cash out starts at ₦${s.cashOutMinNaira.toLocaleString("en-NG")}.`);
  const reader = deps.reader ?? viemCashoutReader();
  const rate = await nairaPerUsdc(naira / 1400, deps);
  const usdc = parseUnits((naira / rate).toFixed(6), 6);
  const limits = await swapLimits(reader, usdc);
  return { naira, nairaPerUsdc: rate, gdEstimate: Number(formatUnits(limits.maxGdIn, 18)) };
}

async function swapLimits(reader: ChainReader, usdcOut: bigint) {
  let usdm: bigint;
  try {
    usdm = await reader.usdmForUsdc(usdcOut);
  } catch {
    throw new CashOutError("provider", "Cash out is busy right now. Try a smaller amount, or try again later.");
  }
  const usdmMax = (usdm * (BPS + USDM_BUFFER_BPS)) / BPS;
  let gd: bigint;
  try {
    gd = await reader.gdForUsdm(usdmMax);
  } catch {
    throw new CashOutError("provider", "GoodDollar's exchange isn't taking G$ right now. Try again later.");
  }
  return { usdmMax, maxGdIn: (gd * (BPS + GD_BUFFER_BPS)) / BPS };
}

export interface StartedCashOut {
  id: string;
  naira: number;
  bank: string;
  last4: string;
  call: { contract: Address; maxGdIn: string; usdmMax: string; usdcOut: string; payTo: Address; orderRef: Hex };
  /** Set when the wallet must sign a G$ permit first (one signature, no gas). */
  permit: { nonce: string; deadline: string } | null;
  validUntil: string | null;
}

/**
 * Create the Paycrest order for ₦`naira` to the saved account, then everything the wallet call needs. The refund address
 * is always the person's own wallet.
 */
export async function startCashOut(db: Db, userId: string, wallet: Address, naira: number, deps: { fetch?: Fetch; reader?: ChainReader; env?: Env } = {}): Promise<StartedCashOut> {
  const env = deps.env ?? process.env;
  const contract = cashoutContract(env);
  if (!contract) throw new CashOutError("off", "Cash out opens soon.");
  const [account] = await db.select().from(cashoutAccounts).where(eq(cashoutAccounts.userId, userId)).limit(1);
  if (!account) throw new CashOutError("bad_account", "Add your bank first.");
  const reader = deps.reader ?? viemCashoutReader();

  // Check the balance against a fresh estimate before asking Paycrest for an order nobody can pay.
  const estimate = await quoteCashOut(naira, { ...deps, reader, env });
  const balance = await reader.gdBalance(wallet);
  if (balance < parseUnits(estimate.gdEstimate.toFixed(18), 18)) throw new CashOutError("too_small", "You don't have enough G$ for that yet. Try a smaller amount.");

  const order = await createCashOut(db, userId, { amountNaira: naira, institution: account.institution, accountIdentifier: account.accountIdentifier, accountName: account.accountName, refundAddress: wallet }, { fetch: deps.fetch, env });
  const usdcOut = parseUnits(order.amountToTransfer, 6);
  const { usdmMax, maxGdIn } = await swapLimits(reader, usdcOut);
  if (balance < maxGdIn) throw new CashOutError("too_small", "You don't have enough G$ for that yet. Try a smaller amount.");
  const orderRef = keccak256(toHex(order.id));
  await db.update(cashOuts).set({ wallet: wallet.toLowerCase(), naira: Math.round(naira), maxGdIn: maxGdIn.toString(), usdmMax: usdmMax.toString(), orderRef, updatedAt: new Date() }).where(eq(cashOuts.paycrestId, order.id));

  const allowance = await reader.allowance(wallet, contract);
  const permit = allowance >= maxGdIn ? null : { nonce: (await reader.nonce(wallet)).toString(), deadline: String(Math.floor(Date.now() / 1000) + 30 * 60) };
  return {
    id: order.id,
    naira: Math.round(naira),
    bank: account.institutionName,
    last4: account.accountIdentifier.slice(-4),
    call: { contract, maxGdIn: maxGdIn.toString(), usdmMax: usdmMax.toString(), usdcOut: usdcOut.toString(), payTo: order.receiveAddress as Address, orderRef },
    permit,
    validUntil: order.validUntil,
  };
}

/** Where a cash out stands, in the three steps the person sees. */
export async function cashOutStatus(db: Db, userId: string, paycrestId: string) {
  const [row] = await db.select().from(cashOuts).where(and(eq(cashOuts.paycrestId, paycrestId), eq(cashOuts.userId, userId))).limit(1);
  if (!row) return null;
  return { status: row.status, step: stepFor(row.status, Boolean(row.depositTxHash)), naira: row.naira, last4: row.accountLast4, txHash: row.depositTxHash };
}

export function stepFor(status: string, sent: boolean): "sending" | "converting" | "paid" | "refunded" | "failed" {
  if (status === "validated" || status === "settling" || status === "settled") return "paid";
  if (status === "refunded" || status === "refunding") return "refunded";
  if (status === "expired" || status === "compliance_hold") return sent ? "refunded" : "failed";
  if (status === "deposited" || status === "pending" || status === "fulfilling") return "converting";
  return sent ? "converting" : "sending";
}

export async function lastCashOut(db: Db, userId: string) {
  const [row] = await db.select().from(cashOuts).where(eq(cashOuts.userId, userId)).orderBy(desc(cashOuts.createdAt)).limit(1);
  return row ?? null;
}
