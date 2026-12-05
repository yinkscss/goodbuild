import type { FeeLine, Quote } from "@/lib/goodcash/cashout";

/**
 * Pure pieces of the 28-day build's cash out through GoodCash (D207). Safe in the browser: no secrets, no I/O.
 * The sheet and the server agree on these: the steps a person sees, the fee lines, the minimum, the plain-word errors.
 */

export type StreakStep = "sending" | "converting" | "paid" | "refunded" | "failed" | "expired";

/** GoodCash's status as the three steps the person sees (Sending, Converting, Paid), or how it ended. */
export function stepForGoodCash(status: string): StreakStep {
  switch (status) {
    case "paid": return "paid";
    case "refunded": return "refunded";
    case "failed": return "failed";
    case "expired": return "expired";
    case "sent":
    case "processing": return "converting";
    default: return "sending";
  }
}

const FEE_WORDS: Record<string, string> = {
  gooddollar_contribution: "GoodDollar exit contribution",
  goodcash_fee: "Service fee",
  partner_fee: "GoodBuild fee",
  payout_fee: "Bank transfer fee",
};

/**
 * One fee line in our own words. The amount and the percent are GoodCash's, untouched; only the name is ours, so no
 * provider is named in the app (D207). An unknown type falls back to GoodCash's label with the provider's name removed.
 */
export function feeLabel(line: FeeLine): string {
  const name = FEE_WORDS[line.type] ?? line.label.replace(/goodcash/gi, "Service").replace(/\s+/g, " ").trim();
  return typeof line.percent === "number" && line.percent > 0 ? `${name} (${trimPercent(line.percent)}%)` : name;
}
const trimPercent = (n: number) => String(Number(n.toFixed(2)));

export interface QuoteView {
  amountG: number;
  /** What lands in the bank, whole naira. */
  naira: number;
  /** Send back as `feePercentShown` when the cash out is created. */
  feePercent: number;
  fees: Array<{ key: string; label: string; naira: number | null }>;
  expiresAt: string;
  /** False when GoodCash says this amount can't be paid out (below its minimum after fees). */
  enough: boolean;
  minimumG: number;
}

export function quoteView(q: Quote): QuoteView {
  return {
    amountG: Number(q.amountG),
    naira: Math.floor(q.receive.naira),
    feePercent: q.feePercent,
    fees: q.fees.map((f) => ({ key: f.type, label: feeLabel(f), naira: typeof f.naira === "number" ? f.naira : null })),
    expiresAt: q.expiresAt,
    enough: q.enough,
    minimumG: q.minimumG,
  };
}

/** The fewest G$ one cash out may be: GoodCash's minimum, and the streak's own naira floor at today's price. */
export function minimumGFor(limitsMinimumG: number, minNaira: number, ngnPerGd: number | null): number {
  const floor = ngnPerGd && ngnPerGd > 0 ? Math.ceil(minNaira / ngnPerGd) : 0;
  return Math.max(Math.ceil(limitsMinimumG), floor);
}

/** "Cash out opens at ₦X": the naira value of the minimum, rounded up so reaching it always opens it. */
export const openAtNaira = (minimumG: number, ngnPerGd: number | null): number | null => (ngnPerGd && ngnPerGd > 0 ? Math.ceil(minimumG * ngnPerGd) : null);

/** Plain words for each GoodCash error code (never GoodCash's own message, which can name the provider). */
export function plainCashOutError(code: string | undefined, fallback = "Cash out didn't go through. Nothing was sent. Try again in a minute."): string {
  switch (code) {
    case "not_verified": return "Your GoodDollar face check has run out. Verify again, then come back. Your G$ is safe.";
    case "verification_unavailable": return "We couldn't check your GoodDollar verification just now. Try again in a minute.";
    case "amount_too_small": return "That's less than the smallest amount you can cash out right now.";
    case "amount_too_large": return "That's more than you can cash out in one go. Try a smaller amount.";
    case "insufficient_balance": return "You don't have that much G$ in your wallet. Try a smaller amount.";
    case "fee_mismatch": return "The fees changed while you were looking. We've updated them. Check the new amount and tap again.";
    case "price_unavailable":
    case "cashout_paused": return "Cashing out is paused for a little while. Your G$ is safe. Try again in a few minutes.";
    case "bank_account_not_found": return "We couldn't find that account. Check the bank and the number.";
    case "needs_network_fee": return "Your wallet needs a little CELO to send this. Message us and we'll help.";
    case "rate_limited": return "Too many tries. Wait a minute and try again.";
    case "idempotency_in_progress": return "Your cash out is still being set up. Wait a few seconds and tap again.";
    case "idempotency_conflict": return "That tap didn't match your last one. Tap again.";
    case "transaction_mismatch": return "That payment doesn't belong to this cash out.";
    default: return fallback;
  }
}

/** What the person reads when a cash out ends without paying. */
export function endedText(step: StreakStep): { title: string; body: string } {
  if (step === "refunded") return { title: "Your bank couldn't take it this time", body: "The G$ is back in your wallet. Nothing is lost. You can try again." };
  if (step === "expired") return { title: "That timed out before you confirmed", body: "Nothing left your wallet. You can try again." };
  return { title: "That didn't go through", body: "Nothing was lost. If your G$ left your wallet it comes back by itself. You can try again." };
}
