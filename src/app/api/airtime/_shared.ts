import "server-only";

import { NextResponse } from "next/server";

import type { AirtimeNetwork, AirtimeOrderView } from "@/lib/airtime";
import { createRateLimiter } from "@/server/app-data/limits";
import { getDb } from "@/server/db/client";
import { recordAirtimeOrder } from "@/server/partners/airtime-orders";
import { JaraError, jaraEnabled, type JaraOrder } from "@/server/partners/jara";

/**
 * Shared by the three airtime routes (D203). Everything the browser sees goes through here, so Jara's own words
 * (error text, `message` on an order) never reach a person: only our plain sentences do.
 *
 * Per-user limits sit well under Jara's per-partner budget (120 quotes or confirms and 600 status calls per 10 minutes,
 * shared by every GoodBuild user), so one person can't use up everyone's share.
 */

let limiter = createRateLimiter();
export const LIMITS = { quote: 5, confirm: 10, status: 30 } as const;

/** For tests: forget everyone's counts. */
export function resetAirtimeLimits() {
  limiter = createRateLimiter();
}

export function plain(error: string, message: string, status: number, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error, message, ...extra }, { status, headers: { "Cache-Control": "no-store" } });
}

/** A 503 until the server holds Jara's key (and while JARA_PARTNER=off). Read at runtime. */
export function airtimeOff() {
  return jaraEnabled() ? null : plain("off", "Airtime isn't available right now.", 503);
}

/** A 429 when this person has asked too often, else null. */
export function tooOften(userId: string, bucket: keyof typeof LIMITS) {
  const wait = limiter.hit(`airtime:${bucket}:${userId}`, LIMITS[bucket]);
  return wait ? plain("slow_down", "That's a lot at once. Try again in a minute.", 429, { retryAfter: wait }) : null;
}

/** A Jara failure in our words. Never forwards `error.message`. */
export function jaraFailure(error: unknown) {
  if (!(error instanceof JaraError)) return null;
  if (error.status === 429) return plain("busy", "Airtime is busy right now. Try again in a minute.", 429);
  if (error.status === 410) return plain("expired", "That price has expired.", 410);
  switch (error.code) {
    case "not_configured":
      console.error("[airtime] Jara key missing or refused");
      return plain("off", "Airtime isn't available right now.", 503);
    case "not_found":
      return plain("not_found", "We couldn't find that airtime order.", 404);
    case "bad_request":
      return plain("invalid", "We couldn't buy airtime for that number and amount. Check them and try again.", 422);
    default:
      return plain("unavailable", "Airtime didn't answer. Try again in a moment.", 502);
  }
}

/** Recovery errors happen after G$ may have moved, so never reuse quote-specific invalid-number copy here. */
export function jaraRecoveryFailure(error: unknown, operation: "confirm" | "status", orderId: string) {
  if (!(error instanceof JaraError)) return null;
  if (error.status !== 400 && error.status !== 410) return jaraFailure(error);

  console.error("[airtime] Jara recovery rejected", { operation, orderId, code: error.code, status: error.status });

  const detail = error.status === 410
    ? "This airtime quote has expired. Jara still needs to resolve your G$ payment."
    : /did not pay|couldn't find.*transaction|transaction.*not found|no .*paid|partnerpay/i.test(error.message)
      ? "Jara hasn't matched this payment to your order yet."
      : "Jara couldn't verify this G$ payment yet.";
  return plain(
    error.status === 410 ? "quote_expired" : "confirmation_rejected",
    detail + " Don't send G$ again. Your order is saved; contact support with reference " + orderId + ".",
    422,
  );
}

/** The order as the browser may see it. Jara's `message`, treasury and refund hash stay behind. */
export function viewOf(order: JaraOrder): AirtimeOrderView {
  return { id: order.id, status: order.status, network: order.network as AirtimeNetwork, phone: order.phone, amountNgn: order.amountNgn, gd: order.gd, txHash: order.txHash };
}

/** The order must have been quoted for this session's wallet. Jara binds the payer when it quotes. */
export const ownedBy = (order: JaraOrder, wallet: string) => order.payer?.toLowerCase() === wallet.toLowerCase();

/** Save what Jara just told us (D271). Best effort: once G$ may have moved, a database problem never blocks recovery. */
export async function remember(userId: string, order: JaraOrder): Promise<void> {
  try {
    await recordAirtimeOrder(await getDb(), userId, order);
  } catch (error) {
    console.error("[airtime] couldn't save an order", { orderId: order.id, error: (error as Error).message });
  }
}
