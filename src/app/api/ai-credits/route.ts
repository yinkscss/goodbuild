import { NextResponse } from "next/server";
import { z } from "zod";

import { buyerWallet, creditsStatus, recordTopUp } from "@/server/ai-credits/topup";
import { errorResponse, requireSession } from "@/server/auth/http";
import { isAdminWallet } from "@/server/settings/mainnet-access";

const headers = { "Cache-Control": "no-store" };
const body = z.object({ txHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/) });
const forbidden = () => NextResponse.json({ error: "forbidden" }, { status: 403 });

/** What GoodBuild's AI credits hold and what a top-up may be (D281). Admin wallets only. */
export async function GET() {
  try {
    const s = await requireSession();
    if (!isAdminWallet(s.user.wallet)) return forbidden();
    const buyer = buyerWallet();
    if (!buyer) return NextResponse.json({ error: "not_set_up", message: "AI credits aren't set up yet." }, { status: 409, headers });
    return NextResponse.json(await creditsStatus(buyer, s.user.wallet as `0x${string}`), { headers });
  } catch (error) {
    return errorResponse(error);
  }
}

/** A G$ payment the owner just sent: pass it to GoodDollar, which adds the credits once. */
export async function POST(request: Request) {
  try {
    const s = await requireSession();
    if (!isAdminWallet(s.user.wallet)) return forbidden();
    const parsed = body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    return NextResponse.json({ status: await recordTopUp(parsed.data.txHash) }, { headers });
  } catch (error) {
    return errorResponse(error);
  }
}
