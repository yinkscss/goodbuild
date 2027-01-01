import { NextResponse } from "next/server";
import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { prizeClaimsCsv } from "@/server/hackathon/prize-claims";
import { isAdminWallet } from "@/server/settings/mainnet-access";
export async function GET() {
  try {
    const {user}=await requireSession();
    if (!isAdminWallet(user.wallet)) return NextResponse.json({message:"Not allowed."},{status:403,headers:{"Cache-Control":"no-store"}});
    return new Response("\uFEFF"+await prizeClaimsCsv(await getDb()),{headers:{"Content-Type":"text/csv; charset=utf-8","Content-Disposition":'attachment; filename="goodbuild-ranks-11-20-claims.csv"',"Cache-Control":"no-store"}});
  } catch(error) { return errorResponse(error); }
}
