import { NextResponse } from "next/server";

import { errorResponse, requireSession } from "@/server/auth/http";
import { airtimeStatus } from "@/server/partners/jara";
import { airtimeOff, jaraRecoveryFailure, ownedBy, plain, remember, tooOften, viewOf } from "../_shared";

/** Where an airtime order stands (D203). Only the wallet it was quoted for can read it. */
export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const off = airtimeOff();
    if (off) return off;
    const limited = tooOften(session.user.id, "status");
    if (limited) return limited;
    const id = new URL(request.url).searchParams.get("id");
    if (!id || id.length > 100) return plain("invalid", "That order couldn't be found.", 400);
    try {
      const order = await airtimeStatus(id);
      if (!ownedBy(order, session.user.wallet)) return plain("not_found", "We couldn't find that airtime order.", 404);
      await remember(session.user.id, order);
      return NextResponse.json({ order: viewOf(order) }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      return jaraRecoveryFailure(error, "status", id) ?? errorResponse(error);
    }
  } catch (error) {
    return errorResponse(error);
  }
}
