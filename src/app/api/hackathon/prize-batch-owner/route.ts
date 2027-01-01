import { requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { makePrizeOwnerHandlers } from "@/server/hackathon/prize-owner-http";

// No real signer or dispatch adapter is reachable from this HTTP route. The owner-only
// staging handler is exercised using explicit synthetic dependencies in integration tests.
const handlers=makePrizeOwnerHandlers({session:requireSession,db:getDb});
export const GET=handlers.GET;
export const POST=handlers.POST;
