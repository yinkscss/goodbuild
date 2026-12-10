import { NextResponse } from "next/server";

import { errorResponse, requireSession } from "@/server/auth/http";
import { nudge } from "@/server/cashout/nudge";

/** GET → { canCashOut, bonus }: whether to show the Cash Out Week card and line, and the ₦300 sentence (D227). Never a balance or a minimum. */
export async function GET() {
  try {
    const session = await requireSession();
    return NextResponse.json(await nudge({ wallet: session.user.wallet }), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
