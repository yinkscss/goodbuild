import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { NextResponse } from "next/server";
import type { Db } from "@/server/db/client";
import { sessions } from "@/server/db/schema";
import { sessionSecret } from "@/server/auth/config";
import type { ResolvedSession } from "@/server/auth/service";
import { isAdminWallet } from "@/server/settings/mainnet-access";
import { ownerBatchReview, prepareOwnerPrizeBatch, type BatchChoice } from "./prize-batch-owner";
import { FINAL_PRIZE_SNAPSHOT } from "./prize-claims";

const headers={"Cache-Control":"no-store","Referrer-Policy":"no-referrer"};
const choice=z.coerce.number().pipe(z.union([z.literal(1),z.literal(2),z.literal(3)]));
const submission=z.object({choice:z.union([z.literal(1),z.literal(2),z.literal(3)]),digest:z.string().regex(/^[0-9a-f]{64}$/),confirm:z.literal(true),rank3Reviewed:z.literal(true).optional()}).strict();
const ticketSchema=z.object({sid:z.uuid(),owner:z.string(),choice:z.union([z.literal(1),z.literal(2),z.literal(3)]),digest:z.string().regex(/^[0-9a-f]{64}$/),iat:z.number().int(),exp:z.number().int(),nonce:z.string()}).strict();
const MAX_SESSION_AGE=5*60_000, REVIEW_TTL=2*60_000;
type Ticket=z.infer<typeof ticketSchema>;
type Session=Pick<ResolvedSession,"sessionId"|"user"|"chainId">;
type HandlerDeps={
  session:()=>Promise<Session>;db:()=>Promise<Db>;now?:()=>Date;
  expected?:typeof FINAL_PRIZE_SNAPSHOT;
  /** Injected only in isolated tests. Actual app route supplies no execution adapter. */
  staging?:Parameters<typeof prepareOwnerPrizeBatch>[3];
};
const error=(message:string,status:number)=>NextResponse.json({message},{status,headers});
function configuredOrigin(){
  const value=process.env.HACKATHON_PRIZE_OWNER_ORIGIN??(process.env.APP_DOMAIN?`https://${process.env.APP_DOMAIN}`:"");
  try{
    const url=new URL(value);
    if(url.origin!==value||url.username||url.password||url.protocol!=="https:"&&process.env.NODE_ENV==="production")return null;
    return url.origin;
  }catch{return null}
}
function originAllowed(request:Request,strict:boolean){
  const origin=configuredOrigin();
  if(!origin)return false;
  const fetchSite=request.headers.get("sec-fetch-site");
  if(fetchSite&&fetchSite!=="same-origin")return false;
  const incoming=request.headers.get("origin");
  if(strict&&incoming!==origin)return false;
  if(incoming&&incoming!==origin)return false;
  // The route URL alone is untrusted; compare to the configured canonical origin, not Host.
  return true;
}
async function freshOwner(db:Db,session:Session,now:Date){
  const owner=process.env.HACKATHON_PRIZE_OWNER_WALLET;
  if(!owner||session.user.wallet.toLowerCase()!==owner.toLowerCase()||!isAdminWallet(session.user.wallet)||session.chainId!==42220)return false;
  const [row]=await db.select().from(sessions).where(eq(sessions.id,session.sessionId));
  // Rotated sessions are not fresh authentication. A new sign-in is required; grace-revoked sessions cannot approve.
  return Boolean(row&&row.userId===session.user.id&&row.chainId===42220&&!row.rotatedFrom&&!row.revokedAt&&row.expiresAt>now&&+row.createdAt<=+now&&+now-+row.createdAt<=MAX_SESSION_AGE);
}
const mac=(payload:string)=>createHmac("sha256",sessionSecret()).update("goodbuild:prize-owner-review:v1:").update(payload).digest("base64url");
function createTicket(session:Session,choice:BatchChoice,digest:string,now:Date){
  const body:Ticket={sid:session.sessionId,owner:session.user.wallet.toLowerCase(),choice,digest,iat:+now,exp:+now+REVIEW_TTL,nonce:randomBytes(24).toString("base64url")};
  const payload=Buffer.from(JSON.stringify(body)).toString("base64url");
  return {token:`${payload}.${mac(payload)}`,expiresAt:new Date(body.exp).toISOString()};
}
function verifyTicket(token:string|null,session:Session,input:{choice:BatchChoice;digest:string},now:Date){
  if(!token||token.length>2048)return false;
  const [payload,signature,...extra]=token.split(".");
  if(!payload||!signature||extra.length)return false;
  const wanted=Buffer.from(mac(payload),"base64url"),actual=Buffer.from(signature,"base64url");
  if(wanted.length!==actual.length||!timingSafeEqual(wanted,actual))return false;
  try{
    const ticket=ticketSchema.parse(JSON.parse(Buffer.from(payload,"base64url").toString("utf8")));
    return ticket.sid===session.sessionId&&ticket.owner===session.user.wallet.toLowerCase()&&ticket.choice===input.choice&&ticket.digest===input.digest&&ticket.iat<=+now&&ticket.exp>+now&&ticket.exp-ticket.iat===REVIEW_TTL;
  }catch{return false}
}
/** Dependency-injected HTTP handler. The exported app route passes no signer/dispatcher. */
export function makePrizeOwnerHandlers(deps:HandlerDeps){
  const now=()=>deps.now?.()??new Date();
  return {
    GET:async(request:Request)=>{
      if(!originAllowed(request,false))return error("Review origin is not allowed.",403);
      try{
        const session=await deps.session(),db=await deps.db(),t=now();
        if(!await freshOwner(db,session,t))return error("Sign in again as the payout owner.",403);
        const selected=choice.safeParse(new URL(request.url).searchParams.get("choice"));
        if(!selected.success)return error("Choose a batch.",400);
        const review=await ownerBatchReview(db,session.user,selected.data,t,deps.expected);
        return NextResponse.json({...review,reviewTicket:createTicket(session,selected.data,review.digest,t)},{headers});
      }catch{return error("Owner batch review unavailable.",403)}
    },
    POST:async(request:Request)=>{
      if(!originAllowed(request,true)||request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")return error("Request origin is not allowed.",403);
      try{
        const session=await deps.session(),db=await deps.db(),t=now();
        if(!await freshOwner(db,session,t))return error("Sign in again as the payout owner.",403);
        const input=submission.safeParse(await request.json().catch(()=>null));
        if(!input.success)return error("Confirm the exact reviewed batch.",400);
        if(!verifyTicket(request.headers.get("x-goodbuild-prize-review"),session,input.data,t))return error("Review expired or does not match this request. Review again.",403);
        // The production route cannot reach a signer or send service. Even a valid owner ticket is insufficient until cutover.
        if(!deps.staging||process.env.NODE_ENV==="production")return error("Prize execution remains disabled until wallet cutover is complete and independently approved.",503);
        const results=await prepareOwnerPrizeBatch(db,session.user,input.data,deps.staging,t,deps.expected);
        return NextResponse.json({prepared:results,stagingOnly:true,transferred:false},{headers});
      }catch{return error("Batch was not prepared. Review funding and authorization.",409)}
    }
  };
}
