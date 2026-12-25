import { NextResponse } from "next/server";
import { and, eq, isNotNull, sql } from "drizzle-orm";

import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { hackathonApprovals } from "@/server/db/hackathon-schema";
import { users } from "@/server/db/schema";
import { appFriends, dailyGithub } from "@/server/db/daily-build-schema";
import { approveTapPlanKey, CHECKIN_PLAN_KEY, friendTapPlanKey, GITHUB_TAP_PLAN_KEY, sponsorCheckIn } from "@/server/gas-grant/checkin-grant";
import { gasGrantDeps } from "@/server/gas-grant/runtime";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Cover the network fee of the signed-in person's on-chain check-in (D240), once per person. The amount goes to the session
 * wallet only. Always 200 with `{ result }` ("enough", "granted" or "skipped"), since a skip never blocks the check-in's
 * caller. D250: `{ kind: "approve" }` is an approval's tap, covered once per approval (up to 3), apart from the general one.
 * D259: `{ kind: "friend" }` is a friend's tap for a builder's Grow quest, covered once per builder helped (up to 3).
 * D266: `{ kind: "github" }` is the GitHub challenge's tap, covered once per person.
 */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const db = await getDb();
    const body = (await request.json().catch(() => null)) as { kind?: unknown } | null;
    let planKey = CHECKIN_PLAN_KEY;
    if (body?.kind === "approve") {
      const [me] = await db.select({ root: users.goodidRoot }).from(users).where(eq(users.id, session.user.id)).limit(1);
      if (me?.root) {
        const [{ tapped }] = await db
          .select({ tapped: sql<number>`count(*)::int` })
          .from(hackathonApprovals)
          .where(and(eq(hackathonApprovals.goodidRoot, me.root.toLowerCase()), isNotNull(hackathonApprovals.txHash)));
        planKey = approveTapPlanKey(tapped + 1);
      }
    }
    if (body?.kind === "friend") {
      const [me] = await db.select({ root: users.goodidRoot }).from(users).where(eq(users.id, session.user.id)).limit(1);
      if (me?.root) {
        const [{ helped }] = await db.select({ helped: sql<number>`count(*)::int` }).from(appFriends).where(eq(appFriends.friendRoot, me.root.toLowerCase()));
        planKey = friendTapPlanKey(helped + 1);
      }
    }
    if (body?.kind === "github") {
      // Only for someone who has really put an app on GitHub.
      const [done] = await db.select({ id: dailyGithub.projectId }).from(dailyGithub).where(eq(dailyGithub.userId, session.user.id)).limit(1);
      if (done) planKey = GITHUB_TAP_PLAN_KEY;
    }
    const outcome = await sponsorCheckIn(db, session.user, gasGrantDeps(), planKey);
    return NextResponse.json(outcome, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}
