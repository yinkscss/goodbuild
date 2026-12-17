import { NextResponse } from "next/server";

import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { checkInEventInput, recordCheckInEvent } from "@/server/gas-grant/checkin-events";

const NO_STORE = { "Cache-Control": "no-store" };

/** The browser reports how a check-in went (D244): shown, snoozed, confirmed, refused, or where it stopped. Signed-in only. */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const parsed = checkInEventInput.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400, headers: NO_STORE });
    const recorded = await recordCheckInEvent(await getDb(), session.user.id, parsed.data);
    return NextResponse.json({ recorded }, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}
