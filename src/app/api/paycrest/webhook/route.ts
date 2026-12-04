import { NextResponse } from "next/server";

import { applyPaycrestEvent, verifyPaycrestSignature } from "@/server/cashout/paycrest";
import { getDb } from "@/server/db/client";

/** Paycrest's order updates. Signed with HMAC-SHA256 of the raw body (PAYCREST_API_SECRET); anything unsigned is refused. */
export async function POST(request: Request) {
  const raw = await request.text();
  if (!verifyPaycrestSignature(raw, request.headers.get("x-paycrest-signature"), process.env.PAYCREST_API_SECRET)) {
    return NextResponse.json({ error: "bad_signature" }, { status: 401 });
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }
  await applyPaycrestEvent(await getDb(), payload as Parameters<typeof applyPaycrestEvent>[1]);
  return NextResponse.json({ ok: true });
}
