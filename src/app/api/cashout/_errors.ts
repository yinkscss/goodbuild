import { NextResponse } from "next/server";

import { CashOutError } from "@/server/cashout/paycrest";

/** A cash-out problem in plain words, or null to let the caller's error handler take it. */
export function cashOutErrorResponse(error: unknown) {
  if (!(error instanceof CashOutError)) return null;
  return NextResponse.json({ error: error.code, message: error.message }, { status: error.code === "off" ? 503 : 422 });
}
