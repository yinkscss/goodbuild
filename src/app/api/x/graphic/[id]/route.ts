import { NextResponse } from "next/server";

import { errorResponse, requireSession } from "@/server/auth/http";
import { isAdminWallet } from "@/server/settings/mainnet-access";
import { readGraphic } from "@/server/x-posts/posts";

/** A post's picture, for the owner page (D278). Admin wallets only: it may show something not announced yet. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const s = await requireSession();
    const png = isAdminWallet(s.user.wallet) ? readGraphic((await params).id) : null;
    if (!png) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return new NextResponse(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=300" } });
  } catch (error) {
    return errorResponse(error);
  }
}
