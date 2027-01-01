import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/home/app-shell";
import { loadSession } from "@/server/home-data";
import { getDb } from "@/server/db/client";
import { isAdminWallet } from "@/server/settings/mainnet-access";
import { BATCH_SEND_BLOCKER, batchForecast, previewPrizeBatches, readPrizeFunding } from "@/server/hackathon/prize-batches";
import { PrizeError } from "@/server/hackathon/prize-claims";

export const metadata={title:"Prize batch preparation · GoodBuild",robots:{index:false}};
const fmt=(n:number)=>n.toLocaleString("en-NG",{maximumFractionDigits:3});
export default function PrizeBatchesPage(){
  return <AppShell active="settings" width="max-w-[1100px]"><Suspense fallback={<p role="status">Checking final awards and reserves…</p>}><Authorized/></Suspense></AppShell>;
}
async function Authorized(){
  const session=await loadSession();
  if(!isAdminWallet(session.user.wallet)) notFound();
  const db=await getDb();
  let batches:Awaited<ReturnType<typeof previewPrizeBatches>>;
  try{ batches=await previewPrizeBatches(db,session.user.id); }catch(e){
    if(e instanceof PrizeError) return <p role="alert" className="rounded-block bg-surface p-4">{e.message}</p>;
    throw e;
  }
  const {funding,feeCelo,pending}=await readPrizeFunding(db);
    return <div className="space-y-5"><p className="eyebrow">Hackathon admin</p>
      <h1 className="display text-[32px] font-bold sm:text-[40px]">Top 10 payout preparation</h1>
      <p className="rounded-block bg-tint p-4 text-sm text-violet">{BATCH_SEND_BLOCKER} No transfer is signed or sent here. Receipt statuses are not reconciled, so gross estimates do not prove what remains unpaid.</p>
      <a href="/hackathon/admin/prize-claims" className="text-sm font-semibold text-violet underline">Ranks 11–20 claim requests</a>
      {batches.map(b=>{
        const amount=b.grossGd-b.heldGd;
        const forecast=batchForecast(funding,feeCelo,amount,b.rows.filter(a=>!a.hold).length,pending);
        return <section key={b.batch} className="space-y-3 rounded-card bg-surface p-5 shadow-card">
          <div className="flex flex-wrap justify-between gap-2"><div><p className="text-xs font-semibold text-violet">Batch {b.batch} · ranks {b.rows[0].rank}–{b.rows.at(-1)?.rank}</p><h2 className="display mt-1 text-2xl font-bold">{fmt(b.grossGd)} G$ gross</h2></div><p className="text-sm text-grey-600">{b.stage}</p></div>
          {b.heldGd>0&&<p className="text-sm font-semibold">{fmt(b.heldGd)} G$ held for review; {fmt(amount)} G$ not under that hold.</p>}
          {forecast?<div className="rounded-block bg-tint p-3 text-sm"><p className="font-semibold">Dry run, current wallet only (not a payment approval)</p><p>G$ estimated wallet: {fmt(forecast.walletGd)} · daily obligations: {fmt(forecast.reserveGd)} · extra funding for this batch alone: {fmt(forecast.topupGd)} G$</p><p>CELO balance: {fmt(forecast.walletCelo)} · conservative additional funding: {fmt(forecast.conservativeTopupCelo)} CELO · pending transactions: {forecast.pendingNonceCount}</p><p className="text-xs">Refresh before each batch. The second estimate is not cumulative and assumes the current balance, not batch 1 completion.</p></div>:<p className="text-sm text-grey-600">Current funding estimate is unavailable. No payment can be prepared safely.</p>}
          <ul className="divide-y divide-hairline">{b.rows.map(a=><li key={a.rank} className="py-3"><div className="flex justify-between gap-2"><div><p className="text-xs text-violet">Rank {a.rank} · {a.hold?"Held for review":"Receipt not reconciled"}</p><p className="font-semibold">{a.title} · {a.alias}</p></div><p className="font-bold">{fmt(a.totalGd)} G$</p></div><p className="mt-1 break-all font-mono text-xs">{a.wallet}</p><p className="text-xs text-grey-600">Registered wallet and identity verified · {fmt(a.rankGd)} rank + {fmt(a.approvalGd)} approval</p>{a.hold&&<p className="mt-2 rounded-block bg-tint p-2 text-xs">{a.hold}</p>}</li>)}</ul>
          <button disabled className="rounded-full bg-violet px-5 py-3 text-sm font-semibold text-white opacity-50">Pay batch {b.batch} (unavailable)</button>
        </section>;
      })}
    </div>;
}
