import { NextResponse } from "next/server";
import { z } from "zod";

import { errorResponse, requireSession } from "@/server/auth/http";
import { start as startGoodCash } from "@/server/cashout/goodcash";
import { startCashOut } from "@/server/cashout/one-tap";
import { cashOutProvider } from "@/server/cashout/provider";
import { getDb } from "@/server/db/client";
import { cashOutErrorResponse } from "../_errors";
import { GOODDOLLAR_MAINNET } from "@/config/gooddollar";
import { sponsorPaymentFee, PaymentFeeError } from "@/server/gas-grant/payment-grant";
import type { Address, Hex } from "viem";

const paycrest = z.object({ naira: z.number().int().positive().max(5_000_000) });
const goodcash = z.object({
  amountG: z.number().int().positive().max(10_000_000),
  /** The quote's fee percent the person was shown; the cash out is refused if it no longer equals the fee charged. */
  feePercentShown: z.number().min(0).max(100),
  /** One per tap: the idempotency key and our reference. */
  attemptKey: z.string().regex(/^[A-Za-z0-9_-]{8,48}$/),
});
const noStore = { "Cache-Control": "no-store" };

/**
 * Create the cash out and the wallet call for one tap. `CASHOUT_PROVIDER=goodcash` (default, D210): an order whose one
 * `transferAndCall` the server has already checked. `paycrest` (D201): the Paycrest order and GoodBuildCashout call.
 * The wallet is always the session's, never a value from the request.
 */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const raw = await request.json().catch(() => null);
    try {
      if (cashOutProvider() === "goodcash") {
        const parsed = goodcash.safeParse(raw);
        if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400, headers: noStore });
        const db = await getDb();
        const cashOut = await startGoodCash(db, { id: session.user.id, wallet: session.user.wallet }, parsed.data);
        if (!cashOut.testMode) {
          await sponsorPaymentFee(db, { id: session.user.id, wallet: session.user.wallet }, "cashout", cashOut.cashOut.id, {
            to: GOODDOLLAR_MAINNET as Address,
            data: cashOut.transaction.data as Hex,
            value: BigInt(cashOut.transaction.value || "0"),
          });
        }
        return NextResponse.json({ cashOut }, { status: 201, headers: noStore });
      }
      const parsed = paycrest.safeParse(raw);
      if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
      const started = await startCashOut(await getDb(), session.user.id, session.user.wallet as `0x${string}`, parsed.data.naira);
      return NextResponse.json({ cashOut: started }, { status: 201 });
    } catch (error) {
      if (error instanceof PaymentFeeError) return NextResponse.json({ error: error.reason ?? error.code, message: error.message }, { status: error.status, headers: noStore });
      return cashOutErrorResponse(error) ?? errorResponse(error);
    }
  } catch (error) {
    return errorResponse(error);
  }
}
