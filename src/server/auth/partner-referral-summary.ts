import "server-only";

import { count, eq, sql } from "drizzle-orm";
import type { Db } from "@/server/db/client";
import { users } from "@/server/db/schema";

/** Private aggregate only. A public URL tag is not verified membership or campaign/reward attribution. */
export async function goodDropsReferralSummary(db: Db) {
  const [row] = await db.select({
    signups: count(),
    verifiedIdentities: sql<number>`count(distinct case when ${users.verifiedAt} is not null then ${users.goodidRoot} end)::int`,
  }).from(users).where(eq(users.signupReferral, "gooddrops"));
  return { signups: Number(row.signups), verifiedIdentities: Number(row.verifiedIdentities) };
}
