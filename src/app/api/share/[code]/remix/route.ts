import { NextResponse } from "next/server";

import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { mainnetAllowedFor } from "@/server/settings/mainnet-access";
import { ShareError, remixShared } from "@/server/share";

/** Copy a shared project into the signed-in person's own projects (D238). Free: no AI runs. */
export async function POST(_request: Request, ctx: RouteContext<"/api/share/[code]/remix">) {
  try {
    const session = await requireSession();
    const { code } = await ctx.params;
    const db = await getDb();
    const mainnetAllowed = await mainnetAllowedFor(db, session.user.wallet);
    const copy = await remixShared(db, code, { id: session.user.id }, { mainnetAllowed });
    return NextResponse.json(copy, { status: 201, headers: { "Cache-Control": "no-store, private" } });
  } catch (error) {
    if (error instanceof ShareError) return NextResponse.json({ error: error.code }, { status: error.status });
    return errorResponse(error);
  }
}
