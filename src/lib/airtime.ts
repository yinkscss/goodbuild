/**
 * Airtime for G$ (D198, D203). Shared by the cash-out sheet and the API routes: the networks, how a Nigerian number is
 * cleaned up, and which network a number most likely belongs to. Pure, no server imports.
 */

export const NETWORKS = [
  { id: "mtn", label: "MTN" },
  { id: "airtel", label: "Airtel" },
  { id: "glo", label: "Glo" },
  { id: "9mobile", label: "9mobile" },
] as const;
export type AirtimeNetwork = (typeof NETWORKS)[number]["id"];

/** The smallest order (same number as AIRTIME_MIN_NGN in the server client; a test keeps them equal). */
export const AIRTIME_MIN = 100;
/** The most one tap buys. Jara has its own daily cap on top; this keeps a typo from being a big spend. */
export const AIRTIME_MAX = 50_000;
export const AIRTIME_CHIPS = [100, 200, 500, 1_000] as const;

/**
 * A Nigerian mobile number as 11 digits (08031234567), from what people type: spaces, dashes, +234 or 234 in front, or
 * the leading 0 left off. Null when it isn't one.
 */
export function normalisePhone(input: string): string | null {
  let d = input.replace(/[\s().-]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  if (d.startsWith("234") && d.length === 13) d = `0${d.slice(3)}`;
  else if (d.length === 10 && /^[789]/.test(d)) d = `0${d}`;
  return /^0[789][01]\d{8}$/.test(d) ? d : null;
}

/** Common prefixes by network. Numbers can move between networks, so the sheet only preselects a chip. */
const PREFIXES: Record<AirtimeNetwork, string[]> = {
  mtn: ["0803", "0806", "0703", "0706", "0813", "0816", "0810", "0814", "0903", "0906", "0913", "0916", "0704", "07025", "07026"],
  airtel: ["0802", "0808", "0708", "0812", "0701", "0902", "0901", "0904", "0907", "0912"],
  glo: ["0805", "0807", "0705", "0815", "0811", "0905", "0915"],
  "9mobile": ["0809", "0818", "0817", "0909", "0908"],
};

export function detectNetwork(input: string): AirtimeNetwork | null {
  const phone = normalisePhone(input) ?? input.replace(/\D/g, "");
  if (phone.length < 4) return null;
  for (const n of NETWORKS) if (PREFIXES[n.id].some((p) => phone.startsWith(p))) return n.id;
  return null;
}

/** 3260.4 → "3,261 G$": whole G$, rounded up so the number never understates the cost. */
export const gdText = (n: number) => `${Math.ceil(n).toLocaleString("en-US")} G$`;

/** Where an order is, as Jara reports it. */
export type AirtimeStatus = "quoted" | "paid" | "submitted" | "done" | "refund_pending" | "refunded" | "expired";

/** What /api/airtime/quote returns: just what the wallet needs to pay. The browser always pays the G$ contract it knows. */
export interface AirtimeQuote {
  id: string;
  network: AirtimeNetwork;
  phone: string;
  amountNgn: number;
  gd: string;
  gdWei: string;
  payTo: `0x${string}`;
  expiresAt: string;
}

/** What confirm and status return. Never carries a provider message. */
export interface AirtimeOrderView {
  id: string;
  status: AirtimeStatus;
  network: AirtimeNetwork;
  phone: string;
  amountNgn: number;
  gd: string;
  txHash: string | null;
}
