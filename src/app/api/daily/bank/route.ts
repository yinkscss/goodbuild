import { NextResponse } from "next/server";
import { z } from "zod";

import { errorResponse, requireSession } from "@/server/auth/http";
import { bankFunding, MAX_BANK_GD, setBank } from "@/server/daily-build/bank";
import { payDeps } from "@/server/daily-build/runtime";
import { getDb } from "@/server/db/client";
import { isAdminWallet } from "@/server/settings/mainnet-access";

const headers = { "Cache-Control": "no-store" };
const body = z.object({ bankGd: z.number().int().min(0).max(MAX_BANK_GD), potGd: z.number().int().min(0).max(MAX_BANK_GD).optional() });

/** Set how much G$ each day's reward bank and the Level 5 and up pot hold, from the next one on (D261, D267). Admin wallets only. */
export async function POST(request: Request) {
  try {
    const s = await requireSession();
    if (!isAdminWallet(s.user.wallet)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    const parsed = body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "invalid_body", message: `Enter a whole number up to ${MAX_BANK_GD.toLocaleString("en-US")}.` }, { status: 400 });
    const db = await getDb();
    const settings = await setBank(db, parsed.data.bankGd, s.user.wallet, new Date(), parsed.data.potGd);
    return NextResponse.json({ startDay: settings.startDay, bankGd: settings.bankGd, potGd: settings.potGd, funding: await bankFunding(db, payDeps(), new Date()).catch(() => null) }, { headers });
  } catch (error) {
    return errorResponse(error);
  }
}
