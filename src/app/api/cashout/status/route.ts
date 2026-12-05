import { NextResponse } from "next/server";
import { z } from "zod";

import { errorResponse, requireSession } from "@/server/auth/http";
import { reportTx, status as goodCashStatus } from "@/server/cashout/goodcash";
import { cashOutStatus } from "@/server/cashout/one-tap";
import { cashOutProvider } from "@/server/cashout/provider";
import { getDb } from "@/server/db/client";
import { cashOutErrorResponse } from "../_errors";

const noStore = { "Cache-Control": "no-store" };

/** Where a cash out stands (sending, converting, paid, refunded), from the provider's status and webhook. */
export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const id = new URL(request.url).searchParams.get("id");
    if (!id || id.length > 100) return NextResponse.json({ error: "invalid_id" }, { status: 400 });
    if (cashOutProvider() === "goodcash") {
      if (!z.uuid().safeParse(id).success) return NextResponse.json({ error: "not_found" }, { status: 404 });
      const status = await goodCashStatus(await getDb(), session.user.id, id);
      return status ? NextResponse.json(status, { headers: noStore }) : NextResponse.json({ error: "not_found" }, { status: 404 });
    }
    const status = await cashOutStatus(await getDb(), session.user.id, id);
    if (!status) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json(status, { headers: noStore });
  } catch (error) {
    return errorResponse(error);
  }
}

const sent = z.object({ id: z.uuid(), txHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/) });

/** GoodCash only: the person's wallet sent the transfer, so tell GoodCash which one. */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    if (cashOutProvider() !== "goodcash") return NextResponse.json({ error: "not_found" }, { status: 404 });
    const parsed = sent.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    try {
      const status = await reportTx(await getDb(), session.user.id, parsed.data.id, parsed.data.txHash);
      return status ? NextResponse.json(status, { headers: noStore }) : NextResponse.json({ error: "not_found" }, { status: 404 });
    } catch (error) {
      return cashOutErrorResponse(error) ?? errorResponse(error);
    }
  } catch (error) {
    return errorResponse(error);
  }
}
