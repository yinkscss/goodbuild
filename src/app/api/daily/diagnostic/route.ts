import { NextResponse } from "next/server";

import { errorResponse, requireSession } from "@/server/auth/http";

const CODES = new Set(["MP-CANCEL", "MP-FEE", "MP-PREPARE", "MP-SEND"]);

/** Record only a safe category and correlation reference; never accept a wallet address or transaction payload. */
export async function POST(request: Request) {
  try {
    await requireSession();
    const body = await request.json().catch(() => null) as { reference?: unknown; code?: unknown; stage?: unknown; chainId?: unknown } | null;
    if (
      !body ||
      typeof body.reference !== "string" || !/^[A-F0-9]{8}$/.test(body.reference) ||
      typeof body.code !== "string" || !CODES.has(body.code) ||
      body.stage !== "send" || body.chainId !== 42220
    ) return NextResponse.json({ error: "bad_diagnostic" }, { status: 400 });

    console.warn("[wallet-transaction]", JSON.stringify({ reference: body.reference, code: body.code, stage: body.stage, chainId: body.chainId, wallet: "minipay" }));
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
