import { NextResponse } from "next/server";

import { isProduction } from "@/server/auth/config";
import { errorResponse, requireSession } from "@/server/auth/http";
import { redirectToPath } from "@/server/github/oauth";
import { isAdminWallet } from "@/server/settings/mainnet-access";
import { xConfig } from "@/server/x-posts/api";
import { startX, X_ADMIN_PATH, X_STATE_COOKIE } from "@/server/x-posts/oauth";

/** Start connecting the X account the daily posts go to (D278). Admin wallets only. */
export async function GET() {
  try {
    const s = await requireSession();
    if (!isAdminWallet(s.user.wallet)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    const config = xConfig();
    if (!config) return redirectToPath(X_ADMIN_PATH, { x: "no_keys" });
    const { url, cookie } = await startX(config.clientId, s.user.id);
    const res = NextResponse.redirect(url);
    // Lax: X sends the browser back here from another site, and that visit must carry this cookie.
    res.cookies.set(X_STATE_COOKIE, cookie, { httpOnly: true, secure: isProduction(), sameSite: "lax", path: "/api/x", maxAge: 600 });
    return res;
  } catch (error) {
    return errorResponse(error);
  }
}
