"use client";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth/context";

export type PrizeView = { rank:number; title:string; alias:string; approvals:number; rankGd:number; approvalGd:number; totalGd:number; wallet:string; status:"available"|"requested"|"paid"; requestedAt:string|null; paidAt:string|null; txHash:string|null };
const fmt=(n:number)=>n.toLocaleString("en-NG");
export function PrizeClaimCard() {
  const {user,ready}=useAuth();
  return ready && user ? <SignedPrizeClaim key={user.id} /> : null;
}
function SignedPrizeClaim() {
  const [award,setAward]=useState<PrizeView|null>(null);
  const [confirmed,setConfirmed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [loadError,setLoadError]=useState("");
  const [loadAttempt,setLoadAttempt]=useState(0);
  useEffect(()=>{
    let current=true;
    fetch("/api/hackathon/prize-claim",{cache:"no-store"}).then(async r=>{
      if (!current) return;
      if (r.status===403) {
        const data=await r.json().catch(()=>null);
        if(current) setLoadError(typeof data?.message==="string"?data.message:"Your prize account needs review.");
        return;
      }
      if (!r.ok) throw new Error("Prize check failed");
      const data=await r.json();
      if(current) setAward(data);
    }).catch(()=>{
      if(current) setLoadError("Could not check for your hackathon prize. Please try again.");
    });
    return ()=>{current=false};
  },[loadAttempt]);
  async function claim() {
    if(!award || !confirmed || busy || award.status!=="available") return;
    setBusy(true);setError("");
    try {
      const r=await fetch("/api/hackathon/prize-claim",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({confirmWallet:award.wallet})});
      const data=await r.json();
      if(!r.ok) throw new Error(data.message ?? "Could not request your prize. Please try again.");
      setAward(data);
    } catch(e) {setError(e instanceof Error?e.message:"Could not request your prize.");} finally{setBusy(false)}
  }
  if(!award) return loadError ? <section className="mt-4 rounded-block bg-surface p-4">
    <p role="alert" className="text-sm text-danger">{loadError}</p>
    <button type="button" onClick={()=>{setLoadError("");setLoadAttempt(n=>n+1)}} className="mt-3 min-h-11 rounded-full bg-violet px-5 py-2 text-sm font-semibold text-white">Retry prize check</button>
  </section> : null;
  return <section aria-labelledby="prize-claim-title" className="mb-5 rounded-card bg-surface p-5 shadow-card sm:p-7">
    <p className="eyebrow">Final hackathon award · Rank {award.rank}</p>
    <h2 id="prize-claim-title" className="display mt-2 text-[24px] font-bold">{award.title}</h2>
    <p className="display mt-3 text-[32px] font-extrabold text-violet">{fmt(award.totalGd)} G$</p>
    <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2"><div className="flex justify-between gap-2 rounded-block bg-tint p-3"><dt>Rank prize</dt><dd className="font-semibold">{fmt(award.rankGd)} G$</dd></div><div className="flex justify-between gap-2 rounded-block bg-tint p-3"><dt>Approval bonus</dt><dd className="font-semibold">{fmt(award.approvalGd)} G$</dd></div></dl>
    <p className="mt-4 text-xs font-semibold text-grey-600">Registered payout wallet on Celo</p>
    <p className="mt-1 break-all font-mono text-sm">{award.wallet}</p>
    {award.status==="available" ? <>
      <p className="mt-3 text-sm text-grey-600">Claiming requests your payout. It does not send money yet. The team will review and pay when funds are ready.</p>
      <label className="mt-4 flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1 size-4 accent-violet" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} /> <span>I confirm this is my registered wallet.</span></label>
      <button type="button" disabled={!confirmed||busy} onClick={()=>void claim()} className="mt-4 min-h-11 rounded-full bg-violet px-6 py-3 text-sm font-semibold text-white disabled:opacity-50">{busy?"Requesting…":"Claim prize"}</button>
    </> : award.status==="requested" ? <p role="status" className="mt-4 rounded-block bg-tint p-4 text-sm font-medium text-violet">Claim requested. Your payout is awaiting review and funding. No need to claim again.</p> :
      <p role="status" className="mt-4 rounded-block bg-tint p-4 text-sm font-semibold text-success">Paid. {award.txHash&&<a href={`https://celoscan.io/tx/${award.txHash}`} target="_blank" rel="noreferrer" className="text-violet underline">See confirmed Celo receipt.</a>}</p>}
    {error&&<p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
    <p className="mt-3 text-xs text-grey-600">This is your final award, not build credits. No fee or wallet transaction is required to request it.</p>
  </section>;
}
