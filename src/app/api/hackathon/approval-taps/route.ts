import { NextResponse } from "next/server";
import { celo } from "viem/chains";
import { z } from "zod";

import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { publicClientFor } from "@/server/deploy/service";
import { recordingRootReader } from "@/server/goodid";
import { checkApprovalTap, claimsContractFor, isTxHash } from "@/server/hackathon/approval-tap";
import { approvalThanksCredits, attachApprovalTap, untappedApprovals } from "@/server/hackathon/approval-winback";
import type { Address } from "viem";

const headers = { "Cache-Control": "no-store" };

/**
 * D250 win-back. GET: how many of the signed-in person's approvals have no on-chain tap yet, and the thank-you on offer.
 * POST `{ txHash }`: a `claim("approve")` from their wallet, checked on Celo, attached to their oldest untapped approval.
 */
export async function GET() {
  try {
    const s = await requireSession();
    const db = await getDb();
    const claims = claimsContractFor(celo.id);
    const root = claims ? await recordingRootReader(db, s.user, publicClientFor(celo.id))(s.user.wallet as Address) : null;
    const untapped = root ? await untappedApprovals(db, root) : 0;
    return NextResponse.json({ untapped, thanksCredits: approvalThanksCredits() }, { headers });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(request: Request) {
  try {
    const s = await requireSession();
    const body = z.object({ txHash: z.string() }).safeParse(await request.json().catch(() => null));
    if (!body.success || !isTxHash(body.data.txHash)) return NextResponse.json({ message: "That wallet tap didn’t look right. Try again." }, { status: 400, headers });
    const claims = claimsContractFor(celo.id);
    if (!claims) return NextResponse.json({ message: "Recording approvals is switched off right now." }, { status: 409, headers });
    const db = await getDb();
    const client = publicClientFor(celo.id);
    const root = await recordingRootReader(db, s.user, client)(s.user.wallet as Address);
    if (!root) return NextResponse.json({ message: "Please verify your wallet with GoodDollar first." }, { status: 403, headers });
    const check = await checkApprovalTap(client, body.data.txHash, [s.user.wallet], claims);
    if (!check.ok) return NextResponse.json({ message: "We couldn’t find your wallet tap on Celo yet. Wait a few seconds and try again." }, { status: 400, headers });
    return NextResponse.json(await attachApprovalTap(db, { userId: s.user.id, root, txHash: body.data.txHash }), { headers });
  } catch (e) {
    return errorResponse(e);
  }
}
