import { NextResponse } from "next/server";
import { z } from "zod";

import { errorResponse, requireSession } from "@/server/auth/http";
import { quote } from "@/server/cashout/goodcash";
import { cashOutProvider } from "@/server/cashout/provider";
import { cashOutErrorResponse } from "../_errors";

/** GET ?amountG=5200 → the naira the bank gets and each fee line, for the amount in G$ (D210; GoodCash only). */
export async function GET(request: Request) {
  try {
    await requireSession();
    if (cashOutProvider() !== "goodcash") return NextResponse.json({ error: "not_found" }, { status: 404 });
    const amountG = z.coerce.number().int().positive().max(10_000_000).safeParse(new URL(request.url).searchParams.get("amountG"));
    if (!amountG.success) return NextResponse.json({ error: "bad_amount", message: "Enter a whole number of G$." }, { status: 400 });
    try {
      return NextResponse.json({ quote: await quote(amountG.data) }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      return cashOutErrorResponse(error) ?? errorResponse(error);
    }
  } catch (error) {
    return errorResponse(error);
  }
}
