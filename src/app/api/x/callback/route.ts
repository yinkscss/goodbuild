import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { isProduction } from "@/server/auth/config";
import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { redirectToPath } from "@/server/github/oauth";
import { isAdminWallet } from "@/server/settings/mainnet-access";
import { exchangeXCode, getMe } from "@/server/x-posts/api";
import { finishX, X_ADMIN_PATH, X_STATE_COOKIE, xRedirectUri } from "@/server/x-posts/oauth";
import { saveXAccount } from "@/server/x-posts/run";

function back(x: "connected" | "failed" | "wrong_account") {
  const res = redirectToPath(X_ADMIN_PATH, { x });
  res.cookies.set(X_STATE_COOKIE, "", { httpOnly: true, secure: isProduction(), sameSite: "lax", path: "/api/x", maxAge: 0 });
  return res;
}

/** X sends the admin back with a code that lasts 30 seconds. Trade it, check it is our account, and keep it encrypted (D278). */
export async function GET(request: Request) {
  try {
    const s = await requireSession();
    if (!isAdminWallet(s.user.wallet)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    const url = new URL(request.url);
    const verifier = await finishX((await cookies()).get(X_STATE_COOKIE)?.value, url.searchParams.get("state"), s.user.id);
    const code = url.searchParams.get("code");
    if (!verifier || !code) return back("failed");
    try {
      const tokens = await exchangeXCode(code, verifier, xRedirectUri());
      return back((await saveXAccount(await getDb(), await getMe(tokens.accessToken), tokens.refreshToken)) ? "connected" : "wrong_account");
    } catch (error) {
      console.error("x connect failed", error instanceof Error ? error.message : error);
      return back("failed");
    }
  } catch (error) {
    return errorResponse(error);
  }
}
