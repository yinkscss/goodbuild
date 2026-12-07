import "server-only";

import { JARA_PAY_CONTRACT } from "@/lib/airtime";

/**
 * Jara airtime (D198, D215). Jara (usejara.xyz, a GoodBuilders S5 partner) sells Nigerian airtime for G$. Its partner API
 * (Calebux/jara PR #8, `docs/partner-airtime.md` there) lets a GoodBuild user pay from their own wallet with no Jara
 * account:
 *   1. `quoteAirtime` → G$ amount, the paying wallet, `payContract` (JaraPartnerPay) and `orderRef`, valid 15 minutes
 *   2. the user's wallet approves exactly `gdWei` G$ for `payContract`, then calls `pay(orderRef, gdWei)` on it
 *      (GoodBuild never touches the money). A plain G$ transfer is never accepted (Jara answers 400).
 *   3. `confirmAirtime(id, payTxHash)` → Jara reads the `Paid` event of that pay transaction on Celo and buys the airtime
 *   4. `airtimeStatus(id)` until `done` or `refunded`
 * Server only: JARA_PARTNER_KEY is the key Jara gives us (they keep only its hash). JARA_BASE_URL defaults to
 * https://usejara.xyz. The cash-out sheet offers airtime only when `jaraEnabled()`: a key is set and JARA_PARTNER isn't "off"
 * (a runtime check, D203).
 */

export type JaraNetwork = "mtn" | "airtel" | "glo" | "9mobile";
export type JaraOrderStatus = "quoted" | "paid" | "submitted" | "done" | "refund_pending" | "refunded" | "expired";

export interface JaraOrder {
  id: string;
  status: JaraOrderStatus;
  network: JaraNetwork;
  /** Masked by Jara: 0803•••567. */
  phone: string;
  amountNgn: number;
  /** G$ as a decimal string, for people. */
  gd: string;
  /** G$ in wei: send exactly this. */
  gdWei: string;
  /** Jara's treasury: where the G$ goes. */
  payTo: `0x${string}`;
  payer: `0x${string}`;
  /** The G$ token contract. */
  token: `0x${string}`;
  /** JaraPartnerPay: the wallet pays through it. Null when Jara hasn't deployed it. */
  payContract?: `0x${string}` | null;
  /** keccak256 of `id`: the order as JaraPartnerPay sees it. */
  orderRef?: `0x${string}`;
  /** Jara's two wallet calls (approve, then pay). We build our own and only compare. */
  calls?: { to: string; data: string }[];
  expiresAt: string;
  txHash: string | null;
  refundHash: string | null;
  explorerUrl: string | null;
  message: string | null;
}

export class JaraError extends Error {
  constructor(
    readonly code: "not_configured" | "bad_request" | "not_found" | "retry" | "unavailable",
    message: string,
    readonly status = 502,
  ) {
    super(message);
    this.name = "JaraError";
  }
}

const DEFAULT_BASE = "https://usejara.xyz";
export const AIRTIME_MIN_NGN = 100; // Jara's minimum (owner, 4 Dec 2026)

function config() {
  const key = process.env.JARA_PARTNER_KEY?.trim();
  if (!key) throw new JaraError("not_configured", "Airtime through Jara isn't set up yet.", 503);
  return { key, base: (process.env.JARA_BASE_URL?.trim() || DEFAULT_BASE).replace(/\/$/, "") };
}

/** The JaraPartnerPay address we pay, pinned (JARA_PAY_CONTRACT overrides the known deployment). */
export function jaraPayContract(env: Record<string, string | undefined> = process.env): `0x${string}` {
  const a = env.JARA_PAY_CONTRACT?.trim();
  return (a && /^0x[0-9a-fA-F]{40}$/.test(a) ? a : JARA_PAY_CONTRACT) as `0x${string}`;
}

/** True when the server can talk to Jara. */
export function jaraConfigured(): boolean {
  return Boolean(process.env.JARA_PARTNER_KEY?.trim());
}

async function call<T>(path: string, init: { method: "GET" | "POST"; body?: unknown }, fetchImpl: typeof fetch = fetch): Promise<T> {
  const { key, base } = config();
  let res: Response;
  try {
    res = await fetchImpl(`${base}${path}`, {
      method: init.method,
      headers: { authorization: `Bearer ${key}`, ...(init.body ? { "content-type": "application/json" } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(65_000),
    });
  } catch {
    throw new JaraError("unavailable", "Jara didn't answer. Try again in a moment.");
  }
  const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (res.ok && json) return json;
  const message = json?.error ?? "Jara couldn't do that right now.";
  if (res.status === 404) throw new JaraError("not_found", message, 404);
  if (res.status === 409) throw new JaraError("retry", message, 409);
  if (res.status === 400 || res.status === 410 || res.status === 429) throw new JaraError("bad_request", message, res.status);
  if (res.status === 401) throw new JaraError("not_configured", "Jara refused our partner key.", 503);
  throw new JaraError("unavailable", message, 502);
}

/** Step 1: price airtime in G$ and fix the wallet that pays. `network` is optional (Jara detects it). */
export function quoteAirtime(input: { phone: string; amountNgn: number; payer: `0x${string}`; network?: JaraNetwork }, fetchImpl?: typeof fetch): Promise<JaraOrder> {
  if (!Number.isInteger(input.amountNgn) || input.amountNgn < AIRTIME_MIN_NGN) {
    return Promise.reject(new JaraError("bad_request", `Airtime starts from ₦${AIRTIME_MIN_NGN}.`, 400));
  }
  return call<JaraOrder>("/api/partner/airtime/quote", { method: "POST", body: input }, fetchImpl);
}

/** Step 3: the user's wallet sent the G$. Jara verifies it on Celo and buys. Safe to repeat; `retry` means not mined yet. */
export function confirmAirtime(id: string, txHash: `0x${string}`, fetchImpl?: typeof fetch): Promise<JaraOrder> {
  return call<JaraOrder>("/api/partner/airtime/confirm", { method: "POST", body: { id, txHash } }, fetchImpl);
}

/** Step 4: where an order is. */
export function airtimeStatus(id: string, fetchImpl?: typeof fetch): Promise<JaraOrder> {
  return call<JaraOrder>(`/api/partner/airtime/${encodeURIComponent(id)}`, { method: "GET" }, fetchImpl);
}

/** Finished for the user: delivered, refunded, or never paid. */
export function isFinal(status: JaraOrderStatus): boolean {
  return status === "done" || status === "refunded" || status === "expired";
}

/** Airtime is on when we hold Jara's key, unless JARA_PARTNER=off switches it off (read at runtime, D203). */
export const jaraEnabled = (env: Record<string, string | undefined> = process.env) => Boolean(env.JARA_PARTNER_KEY?.trim()) && env.JARA_PARTNER?.trim().toLowerCase() !== "off";
