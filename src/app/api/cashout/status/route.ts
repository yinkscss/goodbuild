import { NextResponse } from "next/server";

import { errorResponse, requireSession } from "@/server/auth/http";
import { cashOutStatus } from "@/server/cashout/one-tap";
import { getDb } from "@/server/db/client";

/** Where a cash out stands (sending, converting, paid, refunded), from Paycrest's webhook. */
export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const id = new URL(request.url).searchParams.get("id");
    if (!id || id.length > 100) return NextResponse.json({ error: "invalid_id" }, { status: 400 });
    const status = await cashOutStatus(await getDb(), session.user.id, id);
    if (!status) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json(status, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
