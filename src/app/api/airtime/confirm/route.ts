import { NextResponse } from "next/server";
import { z } from "zod";

import { errorResponse, requireSession } from "@/server/auth/http";
import { JaraError, airtimeStatus, confirmAirtime, type JaraOrder } from "@/server/partners/jara";
import { airtimeOff, jaraRecoveryFailure, ownedBy, plain, remember, tooOften, viewOf } from "../_shared";

const body = z.object({ id: z.string().min(1).max(100), txHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/) });

/**
 * The person's wallet has sent the G$: tell Jara which transaction (D203). Safe to repeat. The order must have been
 * quoted for this session's wallet. 202 means the payment isn't on Celo yet: ask again in a few seconds.
 */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const off = airtimeOff();
    if (off) return off;
    const limited = tooOften(session.user.id, "confirm");
    if (limited) return limited;
    const parsed = body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return plain("invalid", "That payment couldn't be checked.", 400);
    const { id, txHash } = parsed.data;

    let current: JaraOrder;
    try {
      current = await airtimeStatus(id);
    } catch (error) {
      return jaraRecoveryFailure(error, "status", id) ?? errorResponse(error);
    }
    if (!ownedBy(current, session.user.wallet)) return plain("not_found", "We couldn't find that airtime order.", 404);
    await remember(session.user.id, current);
    // Once Jara holds the payment, repeating the confirm would only spend our shared budget. "quoted" and "expired" still
    // need it: a payment that landed after the price ran out is only refunded once Jara is told which transaction it was.
    if (current.status !== "quoted" && current.status !== "expired") return NextResponse.json({ order: viewOf(current) }, { headers: { "Cache-Control": "no-store" } });
    try {
      const order = await confirmAirtime(id, txHash as `0x${string}`);
      await remember(session.user.id, order);
      return NextResponse.json({ order: viewOf(order) }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      if (error instanceof JaraError && error.code === "retry") return NextResponse.json({ pending: true }, { status: 202, headers: { "Cache-Control": "no-store" } });
      return jaraRecoveryFailure(error, "confirm", id) ?? errorResponse(error);
    }
  } catch (error) {
    return errorResponse(error);
  }
}
