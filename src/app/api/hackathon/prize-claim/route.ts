import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { getOwnPrize, requestPrize, PrizeError } from "@/server/hackathon/prize-claims";

const headers = { "Cache-Control": "no-store" };
const bodySchema = z.object({ confirmWallet: z.string().regex(/^0x[0-9a-fA-F]{40}$/) }).strict();
function fail(error: unknown) {
  if (error instanceof PrizeError) return NextResponse.json({message:error.message},{status:error.status,headers});
  return errorResponse(error);
}
export async function GET() {
  try {
    const { user } = await requireSession();
    return NextResponse.json(await getOwnPrize(await getDb(),user),{headers});
  } catch(error) { return fail(error); }
}
export async function POST(request: Request) {
  try {
    const { user } = await requireSession();
    const body = bodySchema.safeParse(await request.json().catch(()=>null));
    if (!body.success) return NextResponse.json({message:"Confirm the registered wallet."},{status:400,headers});
    return NextResponse.json(await requestPrize(await getDb(),user,body.data.confirmWallet),{headers});
  } catch(error) { return fail(error); }
}
