"use client";
import { useState } from "react";
import type { PrizeView } from "./prize-claim-card";
type Award=PrizeView&{id:string;paidLogIndex:number|null};
const fmt=(n:number)=>n.toLocaleString("en-NG");
export function PrizeAdmin({initial,senderConfigured:initialSender}:{initial:Award[];senderConfigured:boolean}){
  const [awards,setAwards]=useState(initial),[senderConfigured,setSender]=useState(initialSender);
  const [confirm,setConfirm]=useState(false),[busy,setBusy]=useState<string|null>(null),[error,setError]=useState("");
  const [hashes,setHashes]=useState<Record<string,string>>({});
  async function act(body:Record<string,unknown>,id:string){
    if(busy) return;
    setBusy(id);setError("");
    try{
      const r=await fetch("/api/hackathon/prize-admin",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const data=await r.json();if(!r.ok) throw new Error(data.message??"Action could not be completed.");
      setAwards(data.awards);setSender(data.senderConfigured);
    }catch(e){setError(e instanceof Error?e.message:"Action failed.");}finally{setBusy(null)}
  }
  const requested=awards.filter(a=>a.status==="requested");
  const paid=awards.filter(a=>a.status==="paid");
  return <div className="space-y-5"><p className="eyebrow">Hackathon admin</p><h1 className="display text-[32px] font-bold sm:text-[40px]">Prize claims: ranks 11–20</h1>
    <p className="text-sm text-grey-600">Frozen final awards only. Requests do not transfer money. Record a receipt after a separately approved payment.</p>
    {!awards.length?<section className="rounded-card bg-surface p-6 shadow-card"><h2 className="text-lg font-semibold">Claim requests are closed</h2><p className="mt-2 text-sm">10 winners · 214,955 G$ total (rank prizes and earned approval bonuses).</p><p className="mt-2 text-sm text-grey-600">Opening claims freezes the verified results and lets these winners request payment. It does not fund the awards or send G$.</p>
      <label className="mt-4 flex items-start gap-2 text-sm"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)} className="mt-1 size-4 accent-violet"/>I confirm the final results and want to open claim requests.</label>
      <button disabled={!confirm||Boolean(busy)} onClick={()=>void act({action:"open",confirm:true},"open")} className="mt-4 rounded-full bg-violet px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">{busy?"Checking final results…":"Open claim requests"}</button></section>:
      <>
        <section className="grid gap-3 sm:grid-cols-3">{[["Total award",awards],["Requested",requested],["Paid",paid]].map(([label,rows])=>{const list=rows as Award[];return <div key={label as string} className="rounded-card bg-surface p-5 shadow-card"><p className="text-sm text-grey-600">{label as string} · {list.length}</p><p className="display mt-2 text-xl font-bold">{fmt(list.reduce((n,a)=>n+a.totalGd,0))} G$</p></div>})}</section>
        {!senderConfigured&&<p role="status" className="rounded-block bg-tint p-4 text-sm text-violet">The payout sender is not configured. Receipt recording is disabled until the approved sender is configured.</p>}
        <a href="/api/hackathon/prize-admin/export" className="inline-flex rounded-full bg-ink px-5 py-3 text-sm font-semibold text-white">Export requested and paid claims (CSV)</a>
        <ul className="grid gap-3">{awards.map(a=><li key={a.id} className="rounded-card bg-surface p-5 shadow-card"><div className="flex flex-wrap justify-between gap-2"><div><p className="text-xs font-semibold text-violet">Rank {a.rank} · {a.status==="available"?"Not requested":a.status==="requested"?"Requested":"Paid"}</p><h2 className="mt-1 font-semibold">{a.title} · {a.alias}</h2></div><p className="display text-lg font-bold">{fmt(a.totalGd)} G$</p></div><p className="mt-3 break-all font-mono text-xs">{a.wallet}</p><p className="mt-1 text-sm text-grey-600">Rank {fmt(a.rankGd)} + approvals {fmt(a.approvalGd)} G$</p>
        {a.status==="requested"&&<div className="mt-4"><label htmlFor={`receipt-${a.id}`} className="block text-xs font-semibold">Confirmed Celo transaction hash</label><div className="mt-2 flex flex-wrap gap-2"><input type="text" id={`receipt-${a.id}`} value={hashes[a.id]??""} onChange={e=>setHashes({...hashes,[a.id]:e.target.value})} placeholder="0x…" className="h-11 min-w-0 flex-1 rounded-tip border border-hairline px-3 font-mono text-sm" /><button disabled={!senderConfigured||Boolean(busy)||!/^0x[0-9a-fA-F]{64}$/.test(hashes[a.id]??"")} onClick={()=>void act({action:"receipt",awardId:a.id,txHash:hashes[a.id]},a.id)} className="rounded-full bg-violet px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy===a.id?"Verifying…":"Verify receipt"}</button></div></div>}
        {a.status==="paid"&&a.txHash&&<a href={`https://celoscan.io/tx/${a.txHash}`} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm text-violet underline">Confirmed Celo receipt</a>}</li>)}</ul>
      </>}
    {error&&<p role="alert" className="rounded-block bg-surface p-4 text-sm text-danger">{error}</p>}
  </div>;
}
