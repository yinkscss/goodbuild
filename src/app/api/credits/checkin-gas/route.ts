import { NextResponse } from "next/server";

import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { sponsorCheckIn } from "@/server/gas-grant/checkin-grant";
import { gasGrantDeps } from "@/server/gas-grant/runtime";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Cover the network fee of the signed-in person's on-chain check-in (D240), once per person. Takes no input: the amount
 * goes to the session wallet only. Always 200 with `{ result }` ("enough", "granted" or "skipped"), since a skip never
 * blocks the check-in's caller.
 */
export async function POST() {
  try {
    const session = await requireSession();
    const outcome = await sponsorCheckIn(await getDb(), session.user, gasGrantDeps());
    return NextResponse.json(outcome, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}
