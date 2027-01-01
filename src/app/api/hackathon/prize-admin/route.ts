import { NextResponse } from "next/server";
import { z } from "zod";
import { celo } from "viem/chains";
import type { Hex } from "viem";
import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { publicClientFor } from "@/server/deploy/service";
import { configuredPrizeSender, freezePrizeAwards, prizeAdminList, PrizeError, recordPrizeReceipt } from "@/server/hackathon/prize-claims";
import { isAdminWallet } from "@/server/settings/mainnet-access";

const headers = { "Cache-Control": "no-store" };
const actionSchema = z.discriminatedUnion("action",[
  z.object({action:z.literal("open"),confirm:z.literal(true)}).strict(),
  z.object({action:z.literal("receipt"),awardId:z.uuid(),txHash:z.string().regex(/^0x[0-9a-fA-F]{64}$/)}).strict(),
]);
const forbidden = () => NextResponse.json({message:"Not allowed."},{status:403,headers});
function fail(error: unknown) {
  if (error instanceof PrizeError) return NextResponse.json({message:error.message},{status:error.status,headers});
  return errorResponse(error);
}
export async function GET() {
  try {
    const {user} = await requireSession();
    if (!isAdminWallet(user.wallet)) return forbidden();
    return NextResponse.json({awards:await prizeAdminList(await getDb()),senderConfigured:Boolean(configuredPrizeSender())},{headers});
  } catch(error) { return fail(error); }
}
export async function POST(request:Request) {
  try {
    const {user} = await requireSession();
    if (!isAdminWallet(user.wallet)) return forbidden();
    const body = actionSchema.safeParse(await request.json().catch(()=>null));
    if (!body.success) return NextResponse.json({message:"Choose an action and confirm its details."},{status:400,headers});
    const db=await getDb();
    if (body.data.action==="open") await freezePrizeAwards(db,user.id);
    else await recordPrizeReceipt(db,user.id,body.data.awardId,body.data.txHash as Hex,publicClientFor(celo.id));
    return NextResponse.json({awards:await prizeAdminList(db),senderConfigured:Boolean(configuredPrizeSender())},{headers});
  } catch(error) { return fail(error); }
}
