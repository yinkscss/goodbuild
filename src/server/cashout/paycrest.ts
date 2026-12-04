import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

import { and, eq } from "drizzle-orm";

import type { Db } from "@/server/db/client";
import { cashOuts } from "@/server/db/daily-build-schema";
import { dailySettings } from "@/server/daily-build/rules";

/**
 * Cash out to a Nigerian bank through Paycrest (D197). Non-custodial: GoodBuild's server creates the order with the API
 * key (server env PAYCREST_API_KEY, never sent to the browser); the person's own wallet sends USDC on Celo to the
 * order's receive address. Paycrest takes USDT, USDC and cNGN on Celo, not G$ (docs.paycrest.io, read 4 Dec 2026).
 * Webhooks are signed with HMAC-SHA256 of the raw body using PAYCREST_API_SECRET.
 */

const API = "https://api.paycrest.io/v2";
export const CASHOUT_TOKEN = { symbol: "USDC", address: "0xcebA9300f2b948710d2653dD7B07f33A8B32118C", decimals: 6 } as const;

export class CashOutError extends Error {
  constructor(
    public code: "off" | "too_small" | "bad_account" | "paycrest",
    message: string,
  ) {
    super(message);
  }
}

type Env = Record<string, string | undefined>;
export const paycrestEnabled = (env: Env = process.env) => Boolean(env.PAYCREST_API_KEY?.trim());

export interface OrderInput {
  amountNaira: number;
  institution: string;
  accountIdentifier: string;
  accountName: string;
  refundAddress: string;
}

export interface PaycrestOrder {
  id: string;
  receiveAddress: string;
  amountToTransfer: string;
  validUntil: string | null;
  currency: string;
}

export async function createCashOut(db: Db, userId: string, input: OrderInput, deps: { fetch?: typeof fetch; env?: Env } = {}): Promise<PaycrestOrder> {
  const env = deps.env ?? process.env;
  const key = env.PAYCREST_API_KEY?.trim();
  if (!key) throw new CashOutError("off", "Cash out isn't open yet.");
  const s = dailySettings(env);
  if (!(input.amountNaira >= s.cashOutMinNaira)) throw new CashOutError("too_small", `Cash out starts at ₦${s.cashOutMinNaira.toLocaleString("en-NG")}.`);
  if (!/^\d{10}$/.test(input.accountIdentifier)) throw new CashOutError("bad_account", "A Nigerian account number has 10 digits.");
  const res = await (deps.fetch ?? fetch)(`${API}/sender/orders`, {
    method: "POST",
    headers: { "API-Key": key, "Content-Type": "application/json" },
    body: JSON.stringify({
      amount: String(Math.round(input.amountNaira)),
      amountIn: "fiat",
      source: { type: "crypto", currency: CASHOUT_TOKEN.symbol, network: "celo", refundAddress: input.refundAddress },
      destination: { type: "fiat", currency: "NGN", recipient: { institution: input.institution, accountIdentifier: input.accountIdentifier, accountName: input.accountName, memo: "GoodBuild cash out" } },
      reference: `gb-${userId.slice(0, 8)}-${Date.now()}`,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => null)) as { message?: string; data?: { id?: string; providerAccount?: { receiveAddress?: string; amountToTransfer?: string; validUntil?: string; currency?: string } } } | null;
  const acct = json?.data?.providerAccount;
  if (!res.ok || !json?.data?.id || !acct?.receiveAddress || !acct.amountToTransfer) throw new CashOutError("paycrest", json?.message ? `Paycrest: ${json.message}` : "Paycrest didn't take the order. Try again in a minute.");
  const order: PaycrestOrder = { id: json.data.id, receiveAddress: acct.receiveAddress, amountToTransfer: acct.amountToTransfer, validUntil: acct.validUntil ?? null, currency: acct.currency ?? CASHOUT_TOKEN.symbol };
  await db.insert(cashOuts).values({
    userId,
    paycrestId: order.id,
    token: order.currency,
    amountToTransfer: order.amountToTransfer,
    receiveAddress: order.receiveAddress,
    validUntil: order.validUntil ? new Date(order.validUntil) : null,
    institution: input.institution,
    accountLast4: input.accountIdentifier.slice(-4),
  });
  return order;
}

/** The person says which transaction sent the USDC; the webhook still decides whether the naira went out. */
export async function recordDeposit(db: Db, userId: string, paycrestId: string, txHash: string) {
  await db.update(cashOuts).set({ depositTxHash: txHash.toLowerCase(), updatedAt: new Date() }).where(and(eq(cashOuts.paycrestId, paycrestId), eq(cashOuts.userId, userId)));
}

export function verifyPaycrestSignature(rawBody: string, signature: string | null, secret: string | undefined): boolean {
  if (!secret || !signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature.trim().toLowerCase());
  return a.length === b.length && timingSafeEqual(a, b);
}

const STATUSES = new Set(["initiated", "deposited", "pending", "fulfilling", "validated", "settling", "settled", "expired", "refunding", "refunded", "compliance_hold"]);

/** Apply a verified webhook: only the order's status changes. Unknown orders are ignored. */
export async function applyPaycrestEvent(db: Db, payload: { event?: string; data?: { id?: string; status?: string } }) {
  const id = payload.data?.id;
  const status = payload.data?.status ?? payload.event?.replace(/^payment_order\./, "");
  if (!id || !status || !STATUSES.has(status)) return false;
  const updated = await db.update(cashOuts).set({ status, updatedAt: new Date() }).where(eq(cashOuts.paycrestId, id)).returning({ id: cashOuts.id });
  return updated.length > 0;
}

/** Nigerian banks Paycrest pays out to (`GET /v2/institutions/NGN`; UNVERIFIED on v2, falls back to v1). */
export async function listBanks(deps: { fetch?: typeof fetch } = {}): Promise<Array<{ code: string; name: string }>> {
  const f = deps.fetch ?? fetch;
  for (const url of [`${API}/institutions/NGN`, "https://api.paycrest.io/v1/institutions/NGN"]) {
    try {
      const res = await f(url, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) continue;
      const json = (await res.json()) as { data?: Array<{ code?: string; name?: string; type?: string }> };
      const banks = (json.data ?? []).filter((b) => b.code && b.name && (!b.type || b.type === "bank")).map((b) => ({ code: b.code!, name: b.name! }));
      if (banks.length) return banks;
    } catch {
      /* try the next */
    }
  }
  return [];
}
