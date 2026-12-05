import { NextResponse } from "next/server";
import { z } from "zod";

import { errorResponse, requireSession } from "@/server/auth/http";
import { saveAccount as saveGoodCashAccount, savedAccount as savedGoodCashAccount } from "@/server/cashout/goodcash";
import { saveAccount, savedAccount } from "@/server/cashout/one-tap";
import { cashOutProvider } from "@/server/cashout/provider";
import { getDb } from "@/server/db/client";
import { cashOutErrorResponse } from "../_errors";

const body = z.object({ institution: z.string().trim().min(2).max(40), institutionName: z.string().trim().min(2).max(80), accountIdentifier: z.string().trim().regex(/^\d{10}$/) });

/** The bank this person cashes out to (D201), or null. */
export async function GET() {
  try {
    const session = await requireSession();
    const db = await getDb();
    return NextResponse.json({ account: cashOutProvider() === "goodcash" ? await savedGoodCashAccount(db, session.user.id) : await savedAccount(db, session.user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Check the account name with the provider and keep it. Returns the account holder's name so the person can confirm it. */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const parsed = body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "invalid_body", message: "Pick your bank and type the 10-digit account number." }, { status: 400 });
    try {
      const db = await getDb();
      const account = cashOutProvider() === "goodcash" ? await saveGoodCashAccount(db, session.user.id, parsed.data) : await saveAccount(db, session.user.id, parsed.data);
      return NextResponse.json({ account });
    } catch (error) {
      return cashOutErrorResponse(error) ?? errorResponse(error);
    }
  } catch (error) {
    return errorResponse(error);
  }
}
