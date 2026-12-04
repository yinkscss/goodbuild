import { NextResponse } from "next/server";
import { z } from "zod";

import { errorResponse, requireSession } from "@/server/auth/http";
import { startCashOut } from "@/server/cashout/one-tap";
import { getDb } from "@/server/db/client";
import { cashOutErrorResponse } from "../_errors";

const body = z.object({ naira: z.number().int().positive().max(5_000_000) });

/** Create the Paycrest order and the wallet call for a one-tap cash out (D201). The refund address is the session's wallet. */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const parsed = body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    try {
      const started = await startCashOut(await getDb(), session.user.id, session.user.wallet as `0x${string}`, parsed.data.naira);
      return NextResponse.json({ cashOut: started }, { status: 201 });
    } catch (error) {
      return cashOutErrorResponse(error) ?? errorResponse(error);
    }
  } catch (error) {
    return errorResponse(error);
  }
}
