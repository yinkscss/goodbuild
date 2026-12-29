import { NextResponse } from "next/server";
import { z } from "zod";

import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { isAdminWallet } from "@/server/settings/mainnet-access";
import { xPostAct } from "@/server/x-posts/run";

const body = z.union([
  z.object({ action: z.enum(["start", "stop", "retry", "was_posted", "was_not_posted"]) }),
  z.object({ action: z.enum(["skip", "unskip"]), id: z.string().regex(/^[a-z0-9-]{1,80}$/) }),
]);

/** The owner's buttons for the daily X posts (D278). Admin wallets only. */
export async function POST(request: Request) {
  try {
    const s = await requireSession();
    if (!isAdminWallet(s.user.wallet)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    const parsed = body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    await xPostAct(await getDb(), parsed.data);
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
