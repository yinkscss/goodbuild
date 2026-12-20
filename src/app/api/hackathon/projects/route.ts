import { NextResponse, after } from "next/server";
import { z } from "zod";
import { celo } from "viem/chains";
import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { publicClientFor } from "@/server/deploy/service";
import { recordingRootReader } from "@/server/goodid";
import {
  approveEntry,
  CommunityError,
  entryInput,
  listEntries,
  ownEntry,
  saveEntry,
} from "@/server/hackathon/community";
import { payHackathonBonusAfterEntry } from "@/server/daily-build/runtime";
import { checkApprovalTap, claimsContractFor, isTxHash } from "@/server/hackathon/approval-tap";
import { withRankMoves } from "@/server/hackathon/ranks";
const headers = { "Cache-Control": "no-store" };
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    if (params.has("mine")) {
      const s = await requireSession();
      return NextResponse.json(await ownEntry(await getDb(), s.user.id), {
        headers,
      });
    }
    const db = await getDb();
    return NextResponse.json(await withRankMoves(db, await listEntries(db)), { headers });
  } catch (e) {
    return errorResponse(e);
  }
}
export async function POST(request: Request) {
  try {
    const s = await requireSession();
    const body = await request.json().catch(() => null);
    const approval = z.object({ entryId: z.uuid(), txHash: z.string().optional() }).safeParse(body);
    if (approval.success) {
      const db = await getDb();
      const client = publicClientFor(celo.id);
      // D250: the approval's wallet tap, checked on Celo before anything is saved. Without one (a tap that stopped on
      // GoodBuild's side, or no Claims contract set) the approval is still saved and the win-back card asks again later.
      let txHash: string | null = null;
      const claims = claimsContractFor(celo.id);
      if (claims && approval.data.txHash !== undefined) {
        if (!isTxHash(approval.data.txHash)) return NextResponse.json({ message: "That wallet tap didn’t look right. Tap Approve again." }, { status: 400, headers });
        const check = await checkApprovalTap(client, approval.data.txHash, [s.user.wallet], claims);
        // A tap that isn't a claim("approve") to our contract is refused. Anything else (our node behind, a different
        // wallet of theirs, a revert) saves the approval without the hash: our side never costs an approval, and the
        // confirm card asks them again.
        if (!check.ok && (check.reason === "wrong_contract" || check.reason === "wrong_call")) return NextResponse.json({ message: "That wallet tap wasn’t an approval. Tap Approve again." }, { status: 400, headers });
        if (check.ok) txHash = approval.data.txHash;
      }
      return NextResponse.json(
        await approveEntry(
          db,
          s.user,
          approval.data.entryId,
          recordingRootReader(db, s.user, client),
          new Date(),
          txHash,
        ),
        { headers },
      );
    }
    const entry = entryInput.safeParse(body);
    if (!entry.success)
      return NextResponse.json(
        {
          message:
            "Add an alias, app name, a pitch up to 160 characters, and valid https:// links (or leave links empty).",
        },
        { status: 400 },
      );
    const db = await getDb();
    const saved = await saveEntry(db, s.user, entry.data);
    // The 28-day build's +₦15 for adding a daily build (D209), after the response. Never fails the submission.
    try {
      after(() => payHackathonBonusAfterEntry(db, s.user));
    } catch {
      void payHackathonBonusAfterEntry(db, s.user); // outside a request scope (tests, scripts)
    }
    return NextResponse.json(saved, { headers });
  } catch (e) {
    if (e instanceof CommunityError)
      return NextResponse.json(
        { message: e.message },
        { status: e.status, headers },
      );
    return errorResponse(e);
  }
}
