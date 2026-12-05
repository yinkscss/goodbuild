import { NextResponse } from "next/server";
import { z } from "zod";

import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { decideFollowClaim, listFollowClaims } from "@/server/daily-build/follow";
import { dailyErrorResponse, payDeps, readIdentity } from "@/server/daily-build/runtime";
import { isAdminWallet } from "@/server/settings/mainnet-access";

export const maxDuration = 60;
const headers = { "Cache-Control": "no-store" };
const body = z.object({ id: z.uuid(), action: z.enum(["approve", "reject"]) });

/** Pending and rejected X-follow claims, for the owner (D209). Admin wallets only. */
export async function GET() {
  try {
    const s = await requireSession();
    if (!isAdminWallet(s.user.wallet)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    return NextResponse.json({ claims: await listFollowClaims(await getDb()) }, { headers });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Approve (pays the bonus once) or reject a pending claim. The picture is deleted either way. Admin wallets only. */
export async function POST(request: Request) {
  try {
    const s = await requireSession();
    if (!isAdminWallet(s.user.wallet)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    const parsed = body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    try {
      const result = await decideFollowClaim(await getDb(), parsed.data.id, parsed.data.action, s.user.wallet, { ...payDeps(), readIdentity });
      return NextResponse.json(result, { headers });
    } catch (error) {
      const r = dailyErrorResponse(error);
      if (r) return NextResponse.json(r.body, { status: r.status });
      throw error;
    }
  } catch (error) {
    return errorResponse(error);
  }
}
