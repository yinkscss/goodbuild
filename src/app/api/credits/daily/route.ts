import { NextResponse } from "next/server";
import type { Hex } from "viem";

import { errorResponse, requireSession } from "@/server/auth/http";
import { creditsClient } from "@/server/credits/chain-client";
import { claimsContract } from "@/server/credits/contract-address";
import { getDb } from "@/server/db/client";
import { DailyClaimError, claimToday, dailyStatus, readCheckInFrom } from "@/server/daily-claim/service";
import { readGoodIdentityOnCelo } from "@/server/goodid";

const NO_STORE = { "Cache-Control": "no-store" };
const CHAIN_ID = 42220;

/** Where "Claim today" stands for the signed-in person (D194). Reads the database only. */
export async function GET() {
  try {
    const session = await requireSession();
    return NextResponse.json(await dailyStatus(await getDb(), session.user.id), { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * Claim today with the check-in transaction the person's wallet just sent. The server reads that transaction
 * from Celo before it writes anything or adds credits.
 */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const body = (await request.json().catch(() => ({}))) as { txHash?: unknown };
    if (typeof body.txHash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(body.txHash)) {
      return NextResponse.json({ error: "bad_request", message: "That check-in isn't valid." }, { status: 400, headers: NO_STORE });
    }
    const claims = claimsContract(CHAIN_ID);
    try {
      const result = await claimToday(await getDb(), session.user, body.txHash as Hex, {
        readIdentity: readGoodIdentityOnCelo,
        readCheckIn: async (hash) => (claims ? readCheckInFrom(creditsClient(CHAIN_ID) as never, claims, hash) : null),
      });
      return NextResponse.json(result, { headers: NO_STORE });
    } catch (error) {
      if (error instanceof DailyClaimError) {
        const status = error.code === "off" ? 410 : error.code === "not_verified" || error.code === "expired" ? 403 : error.code === "pending" ? 202 : 409;
        return NextResponse.json({ error: error.code, message: error.message }, { status, headers: NO_STORE });
      }
      if (error instanceof Error && /fetch|network|timeout|rpc|receipt/i.test(error.message)) {
        console.error(error);
        return NextResponse.json({ error: "chain_unavailable", message: "We couldn't reach Celo to check that. Try again in a moment." }, { status: 503, headers: NO_STORE });
      }
      throw error;
    }
  } catch (error) {
    return errorResponse(error);
  }
}
