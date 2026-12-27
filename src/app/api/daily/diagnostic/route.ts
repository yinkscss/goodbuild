import { NextResponse } from "next/server";

import { errorResponse, requireSession } from "@/server/auth/http";

const CODES = new Set(["MP-CANCEL", "MP-FEE", "MP-PREPARE", "MP-SEND", "MP-SENT"]);

/** Record only a safe category and correlation reference; never accept a wallet address or transaction payload. */
export async function POST(request: Request) {
  try {
    await requireSession();
    const body = await request.json().catch(() => null) as { reference?: unknown; code?: unknown; stage?: unknown; chainId?: unknown; detail?: unknown } | null;
    if (
      !body ||
      typeof body.reference !== "string" || !/^[A-F0-9]{8}$/.test(body.reference) ||
      typeof body.code !== "string" || !CODES.has(body.code) ||
      body.stage !== "send" || body.chainId !== 42220
    ) return NextResponse.json({ error: "bad_diagnostic" }, { status: 400 });

    // D214: MiniPay's own error, cleaned again here so no address, calldata or amount reaches the log.
    const detail = typeof body.detail === "string" ? body.detail.replace(/0x[0-9a-fA-F]+/g, "0x…").replace(/\d{7,}/g, "#").slice(0, 300) : undefined;
    console.warn("[wallet-transaction]", JSON.stringify({ reference: body.reference, code: body.code, stage: body.stage, chainId: body.chainId, wallet: "minipay", ...(detail ? { detail } : {}) }));
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
