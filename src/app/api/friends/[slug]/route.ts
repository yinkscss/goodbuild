import { NextResponse, after } from "next/server";
import { and, eq } from "drizzle-orm";
import { celo } from "viem/chains";
import { z } from "zod";
import type { Address } from "viem";

import { currentSession, errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { appFriends } from "@/server/db/daily-build-schema";
import { users } from "@/server/db/schema";
import { publicClientFor } from "@/server/deploy/service";
import { recordingRootReader } from "@/server/goodid";
import { appForFriends, GrowError, recordFriend } from "@/server/daily-build/grow";
import { payDeps } from "@/server/daily-build/runtime";
import { releaseGrowDays } from "@/server/daily-build/service";
import { checkApprovalTap, claimsContractFor, isTxHash } from "@/server/hackathon/approval-tap";
import { hasVoted } from "@/server/hackathon/community";

const headers = { "Cache-Control": "no-store" };
const missing = () => NextResponse.json({ message: "This app isn't live any more." }, { status: 404, headers });

/**
 * D259, the friend page's API. GET: the app and its builder, and whether the signed-in visitor already counts as their
 * friend. POST `{ txHash }`: count the visitor as the builder's friend. They must be verified with GoodDollar, have voted
 * for GoodBuild on FlowState, and `txHash` must be their own `claim("friend")` on the Claims contract, checked on Celo.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/friends/[slug]">) {
  try {
    const db = await getDb();
    const app = await appForFriends(db, (await ctx.params).slug);
    if (!app) return missing();
    const session = await currentSession();
    // Counted by GoodDollar identity, as recordFriend counts: another account of the same person already counts too.
    const [me] = session ? await db.select({ root: users.goodidRoot }).from(users).where(eq(users.id, session.user.id)).limit(1) : [];
    const who = me?.root ? eq(appFriends.friendRoot, me.root.toLowerCase()) : session ? eq(appFriends.friendUserId, session.user.id) : null;
    const mine = who ? (await db.select({ id: appFriends.id }).from(appFriends).where(and(eq(appFriends.builderUserId, app.builderUserId), who)).limit(1))[0] : undefined;
    return NextResponse.json(
      { name: app.name, url: app.url, builder: app.builderName ?? "A GoodBuild builder", own: session?.user.id === app.builderUserId, counted: !!mine },
      { headers },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request, ctx: RouteContext<"/api/friends/[slug]">) {
  try {
    const s = await requireSession();
    const db = await getDb();
    const app = await appForFriends(db, (await ctx.params).slug);
    if (!app) return missing();
    const body = z.object({ txHash: z.string() }).safeParse(await request.json().catch(() => null));
    if (!body.success || !isTxHash(body.data.txHash)) return NextResponse.json({ message: "That wallet tap didn’t look right. Tap again." }, { status: 400, headers });
    const claims = claimsContractFor(celo.id);
    if (!claims) return NextResponse.json({ message: "Helping apps is switched off right now." }, { status: 409, headers });
    const client = publicClientFor(celo.id);
    const root = await recordingRootReader(db, s.user, client)(s.user.wallet as Address);
    if (!root) return NextResponse.json({ message: "Please verify with GoodDollar first." }, { status: 403, headers });
    if (!(await hasVoted(db, s.user.id))) return NextResponse.json({ message: "Please support GoodBuild on FlowState first." }, { status: 403, headers });
    const check = await checkApprovalTap(client, body.data.txHash, [s.user.wallet], claims, { kind: "friend" });
    if (!check.ok) return NextResponse.json({ message: "We couldn’t find your wallet tap on Celo yet. Wait a few seconds and tap again." }, { status: 400, headers });
    const result = await recordFriend(db, { builderUserId: app.builderUserId, builderRoot: app.builderRoot, projectId: app.projectId, friendUserId: s.user.id, friendRoot: root, txHash: body.data.txHash });
    // A new friend may complete the builder's Grow target: pay their waiting Grow days after the response.
    if (result.counted) {
      const release = () => releaseGrowDays(db, app.builderUserId, payDeps()).then(() => undefined, () => undefined);
      try {
        after(release);
      } catch {
        void release();
      }
    }
    return NextResponse.json({ counted: result.counted, already: result.already }, { headers });
  } catch (error) {
    if (error instanceof GrowError) return NextResponse.json({ message: error.message }, { status: 409, headers });
    return errorResponse(error);
  }
}
