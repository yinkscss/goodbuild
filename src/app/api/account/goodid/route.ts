import { NextResponse } from "next/server";

import { errorResponse, requireSession } from "@/server/auth/http";
import { FreeGrantError, claimWelcome, freePolicy } from "@/server/credits/free-grants";
import { getDb } from "@/server/db/client";
import { readGoodIdentityOnCelo, readGoodIdRoot, syncGoodId } from "@/server/goodid";
import { publicClientFor } from "@/server/deploy/service";
import { hasVotedForGoodBuild } from "@/server/flowstate/service";
import { FLOWSTATE_CHAIN_ID } from "@/lib/flowstate/config";
import { type Address } from "viem";
import { celo } from "viem/chains";

/** Cash-outs need the wallet's current on-chain status, even if GoodBuild previously recorded verification. */
export async function GET() {
  try {
    const { user } = await requireSession();
    const wallet = user.wallet as Address;
    const root = await readGoodIdRoot(publicClientFor(celo.id), wallet);
    return NextResponse.json({ wallet, verified: Boolean(root) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * Check the signed-in wallet against GoodDollar's Identity contract. Once it's verified, the welcome
 * credits are posted (D123) once they've also voted for GoodBuildIt on FlowState (D125), once per
 * GoodDollar identity. The vote happens in GoodBuild's own dialog.
 * A failed grant never hides the verification: it's reported beside it.
 */
export async function POST() {
  try {
    const session = await requireSession();
    const db = await getDb();
    let verified: boolean;
    try {
      verified = await syncGoodId(db, session.user);
    } catch (error) {
      console.error(error);
      return NextResponse.json({ error: "chain_unavailable", message: "We couldn't reach Celo to check that. Try again in a moment." }, { status: 503 });
    }
    let welcomeMicro = 0;
    let welcomeError: string | undefined;
    let needsVote = false;
    if (verified && freePolicy(process.env) === "verified") {
      try {
        welcomeMicro = (await claimWelcome(db, session.user, {
          readIdentity: readGoodIdentityOnCelo,
          readVoted: (wallet) => hasVotedForGoodBuild(publicClientFor(FLOWSTATE_CHAIN_ID), wallet),
        })).grantedMicro;
      } catch (error) {
        if (error instanceof FreeGrantError) {
          welcomeError = error.message;
          if (error.code === "not_voted") needsVote = true;
        }
        else {
          console.error("welcome grant failed", error);
          welcomeError = "You're verified, but we couldn't add your free credits yet. Try again in a moment.";
        }
      }
    }
    return NextResponse.json({ verified, welcomeMicro, ...(welcomeError ? { welcomeError } : {}), ...(needsVote ? { needsVote } : {}) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
