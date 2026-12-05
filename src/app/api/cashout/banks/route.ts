import { NextResponse } from "next/server";

import { errorResponse, requireSession } from "@/server/auth/http";
import { listBanks as goodCashBanks } from "@/server/cashout/goodcash";
import { listBanks } from "@/server/cashout/paycrest";
import { cashOutProvider } from "@/server/cashout/provider";
import { cashOutErrorResponse } from "../_errors";

/** Nigerian banks the cash out can pay (the active provider's own list: the codes differ). */
export async function GET() {
  try {
    await requireSession();
    const banks = cashOutProvider() === "goodcash" ? await goodCashBanks() : await listBanks();
    return NextResponse.json({ banks }, { headers: { "Cache-Control": "private, max-age=3600" } });
  } catch (error) {
    return cashOutErrorResponse(error) ?? errorResponse(error);
  }
}
