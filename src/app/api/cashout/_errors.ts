import { NextResponse } from "next/server";

import { StreakCashOutError, plainError } from "@/server/cashout/goodcash";
import { CashOutError } from "@/server/cashout/paycrest";
import { GoodCashError } from "@/server/goodcash/client";

/** A cash-out problem in plain words, or null to let the caller's error handler take it. */
export function cashOutErrorResponse(error: unknown) {
  if (error instanceof GoodCashError) error = plainError(error);
  if (error instanceof StreakCashOutError) return NextResponse.json({ error: error.code, message: error.message }, { status: error.status, headers: { "Cache-Control": "no-store" } });
  if (!(error instanceof CashOutError)) return null;
  return NextResponse.json({ error: error.code, message: error.message }, { status: error.code === "off" ? 503 : 422 });
}
