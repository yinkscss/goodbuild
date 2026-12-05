import { NextResponse } from "next/server";

import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { followClaimImage } from "@/server/daily-build/follow";
import { isAdminWallet } from "@/server/settings/mainnet-access";

/** The screenshot of a pending follow claim, for the owner only (D209). Gone once the claim is decided. */
export async function GET(_request: Request, ctx: RouteContext<"/api/daily/follow-claims/[id]/image">) {
  try {
    const s = await requireSession();
    if (!isAdminWallet(s.user.wallet)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    const { id } = await ctx.params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse(null, { status: 404 });
    const image = await followClaimImage(await getDb(), id);
    if (!image) return new NextResponse(null, { status: 404 });
    return new NextResponse(new Uint8Array(image.bytes), {
      headers: { "Content-Type": image.type, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
