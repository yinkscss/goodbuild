import { and, eq, isNotNull } from "drizzle-orm";

import type { Db } from "@/server/db/client";
import { flowstateVoters, hackathonApprovals, hackathonParticipants } from "@/server/db/hackathon-schema";
import { users } from "@/server/db/schema";

/**
 * Has this GoodDollar identity voted in the GoodBuild hackathon (D209)? Read only from what the server recorded, never
 * from a client claim: a confirmed FlowState vote (`flowstate_voters`, or a signup marked "voted") by any account of
 * the same person, or a project approval they assigned. Nothing here writes to the hackathon's tables.
 */
export async function hasRecordedVote(db: Db, userId: string, root: string): Promise<boolean> {
  const person = root.toLowerCase();
  const [flowstate] = await db
    .select({ at: flowstateVoters.votedAt })
    .from(flowstateVoters)
    .innerJoin(users, eq(users.id, flowstateVoters.userId))
    .where(and(isNotNull(flowstateVoters.votedAt), eq(users.goodidRoot, person)))
    .limit(1);
  if (flowstate) return true;
  const [own] = await db
    .select({ at: flowstateVoters.votedAt })
    .from(flowstateVoters)
    .where(and(eq(flowstateVoters.userId, userId), isNotNull(flowstateVoters.votedAt)))
    .limit(1);
  if (own) return true;
  const [signup] = await db
    .select({ id: hackathonParticipants.userId })
    .from(hackathonParticipants)
    .where(and(eq(hackathonParticipants.userId, userId), eq(hackathonParticipants.flowstate, "voted")))
    .limit(1);
  if (signup) return true;
  const [approval] = await db.select({ id: hackathonApprovals.id }).from(hackathonApprovals).where(eq(hackathonApprovals.goodidRoot, person)).limit(1);
  return Boolean(approval);
}
