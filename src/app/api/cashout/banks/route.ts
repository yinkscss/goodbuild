import { NextResponse } from "next/server";

import { errorResponse, requireSession } from "@/server/auth/http";
import { listBanks } from "@/server/cashout/paycrest";

/** Nigerian banks Paycrest can pay out to. */
export async function GET() {
  try {
    await requireSession();
    return NextResponse.json({ banks: await listBanks() }, { headers: { "Cache-Control": "private, max-age=3600" } });
  } catch (error) {
    return errorResponse(error);
  }
}
