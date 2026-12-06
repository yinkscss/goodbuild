import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { encodeFunctionData, parseUnits, type Address } from "viem";
import { z } from "zod";

import { CASHOUT_ABI, cashoutContract } from "@/lib/cashout/contract";
import { errorResponse, requireSession } from "@/server/auth/http";
import { cashOuts } from "@/server/db/daily-build-schema";
import { getDb } from "@/server/db/client";
import { PaymentFeeError, sponsorPaymentFee } from "@/server/gas-grant/payment-grant";

const body = z.object({
  orderId: z.string().uuid(),
  permit: z.object({
    value: z.string().regex(/^\d+$/),
    deadline: z.string().regex(/^\d+$/),
    v: z.number().int().min(0).max(255),
    r: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
    s: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
  }),
});

/** Sponsor the exact Paycrest cashout call after the wallet has supplied its optional G$ permit signature. */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const parsed = body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "invalid_body", message: "Cash out is busy right now. Try again." }, { status: 400, headers: { "Cache-Control": "no-store" } });

    const db = await getDb();
    const [row] = await db.select().from(cashOuts).where(and(eq(cashOuts.paycrestId, parsed.data.orderId), eq(cashOuts.userId, session.user.id))).limit(1);
    const contract = cashoutContract();
    if (!row || row.wallet?.toLowerCase() !== session.user.wallet.toLowerCase() || row.status !== "initiated" || !contract || !row.maxGdIn || !row.usdmMax || !row.orderRef || !row.validUntil || row.validUntil.getTime() <= Date.now()) {
      return NextResponse.json({ error: "cash_out", message: "That cash out has expired. Start again with a fresh amount." }, { status: 422, headers: { "Cache-Control": "no-store" } });
    }

    const permit = { ...parsed.data.permit, value: BigInt(parsed.data.permit.value), deadline: BigInt(parsed.data.permit.deadline), r: parsed.data.permit.r as `0x${string}`, s: parsed.data.permit.s as `0x${string}` };
    const data = encodeFunctionData({
      abi: CASHOUT_ABI,
      functionName: "cashOut",
      args: [BigInt(row.maxGdIn), BigInt(row.usdmMax), parseUnits(row.amountToTransfer, 6), row.receiveAddress as Address, row.orderRef as `0x${string}`, permit],
    });
    await sponsorPaymentFee(db, { id: session.user.id, wallet: session.user.wallet }, "cashout", row.paycrestId, { to: contract, data });
    return NextResponse.json({ covered: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof PaymentFeeError) return NextResponse.json({ error: error.code, message: error.message }, { status: error.status, headers: { "Cache-Control": "no-store" } });
    return errorResponse(error);
  }
}

