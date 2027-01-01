import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { ownerBatchReview } from "@/server/hackathon/prize-batch-owner";
import { isAdminWallet } from "@/server/settings/mainnet-access";

const headers={"Cache-Control":"no-store"};
const choice=z.coerce.number().pipe(z.union([z.literal(1),z.literal(2),z.literal(3)]));
const submission=z.object({choice:z.union([z.literal(1),z.literal(2),z.literal(3)]),digest:z.string().regex(/^[0-9a-f]{64}$/),confirm:z.literal(true),rank3Reviewed:z.literal(true).optional()}).strict();
export async function GET(request:Request){
  try{
    const {user}=await requireSession();
    if(!isAdminWallet(user.wallet))return NextResponse.json({message:"Not allowed."},{status:403,headers});
    const parsed=choice.safeParse(new URL(request.url).searchParams.get("choice"));
    if(!parsed.success)return NextResponse.json({message:"Choose a batch."},{status:400,headers});
    return NextResponse.json(await ownerBatchReview(await getDb(),user,parsed.data),{headers});
  }catch{return NextResponse.json({message:"Owner batch review unavailable."},{status:403,headers})}
}
export async function POST(request:Request){
  try{
    const {user}=await requireSession();
    if(!isAdminWallet(user.wallet)||user.wallet.toLowerCase()!==process.env.HACKATHON_PRIZE_OWNER_WALLET?.toLowerCase())return NextResponse.json({message:"Not allowed."},{status:403,headers});
    if(!submission.safeParse(await request.json().catch(()=>null)).success)return NextResponse.json({message:"Confirm the exact reviewed batch."},{status:400,headers});
    // No signer, dispatch adapter, or activation wired to this HTTP entry point.
    // The test-only service accepts dependency-injected fixtures, never real funds.
    return NextResponse.json({message:"Prize execution remains disabled until wallet cutover is complete and independently approved."},{status:503,headers});
  }catch{return NextResponse.json({message:"Not allowed."},{status:403,headers})}
}
