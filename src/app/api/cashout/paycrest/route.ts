import { NextResponse } from "next/server";
import { z } from "zod";

import { errorResponse, requireSession } from "@/server/auth/http";
import { CashOutError, createCashOut, recordDeposit } from "@/server/cashout/paycrest";
import { getDb } from "@/server/db/client";

const order = z.object({
  amountNaira: z.number().positive().max(5_000_000),
  institution: z.string().trim().min(2).max(40),
  accountIdentifier: z.string().trim().regex(/^\d{10}$/),
  accountName: z.string().trim().min(2).max(120),
});
const deposit = z.object({ paycrestId: z.string().min(4).max(100), txHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/) });

/** Create a Paycrest order for the signed-in person. The refund address is their own wallet, never one from the request. */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const parsed = order.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    const db = await getDb();
    try {
      const o = await createCashOut(db, session.user.id, { ...parsed.data, refundAddress: session.user.wallet });
      return NextResponse.json({ order: o }, { status: 201 });
    } catch (error) {
      if (error instanceof CashOutError) return NextResponse.json({ error: error.code, message: error.message }, { status: error.code === "off" ? 503 : 422 });
      throw error;
    }
  } catch (error) {
    return errorResponse(error);
  }
}

/** The person's wallet sent the USDC: note the transaction for support. Paycrest's webhook decides the status. */
export async function PATCH(request: Request) {
  try {
    const session = await requireSession();
    const parsed = deposit.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    await recordDeposit(await getDb(), session.user.id, parsed.data.paycrestId, parsed.data.txHash);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
