import { NextResponse, connection } from "next/server";

import { publishedAppsDomain } from "@/lib/published-host";
import { errorResponse } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { effectiveHost } from "@/server/edge";
import { PreviewBuildError, buildSharedPreview } from "@/server/preview/service";
import { sharedVersion } from "@/server/share";

export const maxDuration = 60;

/**
 * Build a shared app for its share page (D239). Anyone with the link may ask: the files are the shared
 * version only, and the same files reuse the build, so asking again costs nothing.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/share/[code]/preview">) {
  await connection();
  try {
    const { code } = await ctx.params;
    const db = await getDb();
    const shared = await sharedVersion(db, code);
    if (!shared) return NextResponse.json({ error: "not_found" }, { status: 404 });
    const info = await buildSharedPreview(db, shared.project, code, shared.files, effectiveHost(request.headers), publishedAppsDomain(), { assetIds: shared.assetIds });
    return NextResponse.json({ url: info.url, origin: info.origin }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof PreviewBuildError) return NextResponse.json({ error: "build_failed" }, { status: 422 });
    return errorResponse(error);
  }
}
