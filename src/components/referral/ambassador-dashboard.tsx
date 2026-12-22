"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { shortAddress } from "@/lib/format";
import { payoutStatusText } from "@/lib/goodcash/cashout";
import { CashOutButton, CashOutLine, type CashOutSummary } from "./cash-out";

type Referral = { id: string; joinedAt: string; qualifiedAt: string | null; amountG: number | null };
type Payout = { id: string; wallet: string; amountG: number; status: string; createdAt: string; paidAt: string | null; reason: string | null; txHash: string | null; cashOut?: CashOutSummary | null };
type Auto = { paused?: boolean; payNaira: number; sentGd: number; sentNaira: number; sentCount: number; waitingCount: number };
type Dashboard = { enabled: boolean; wallet: string; auto: Auto; counts: { joined: number; verified: number; qualified: number }; cashOutEnabled?: boolean; availableG: number; requestedG: number; paidG: number; referrals: Referral[]; payouts: Payout[] };
const button = "rounded-full bg-violet px-5 py-2 text-sm font-medium text-white disabled:opacity-50";
const naira = (n: number) => `₦${n.toLocaleString("en-US")}`;
const money = (n: number) => `${n.toLocaleString("en-US")} G$`;
const when = (s: string) => new Date(s).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric" });
async function json(url: string, body?: unknown) {
  const res = await fetch(url, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.message ?? "Could not load this. Please try again.");
  return data;
}
const canCashOut = (p: Payout) => p.status === "paid" && (!p.cashOut || ["failed", "refunded", "expired"].includes(p.cashOut.status));
const retryable = (p: Payout) => p.cashOut && ["awaiting_signature", "sent", "processing"].includes(p.cashOut.status);

/** One line saying where a payout is, in plain words. */
function payoutNote(p: Payout) {
  if (p.status === "rejected") return p.reason ? `Not approved: ${p.reason}` : "Not approved.";
  if (p.status === "paid") return p.cashOut && !canCashOut(p) ? "" : "Your G$ is in your wallet. You can cash out now.";
  return `We're on it. You'll be paid by ${new Date(new Date(p.createdAt).getTime() + 86400000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}.`;
}

export function AmbassadorDashboard() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try { setData(await json("/api/ambassador")); setError(""); }
    catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  if (!data) return error ? <p role="alert" className="mt-6 text-danger">{error}</p> : <div className="skeleton mt-6 h-40 rounded-card motion-reduce:animate-none" />;
  const ready = data.cashOutEnabled ? data.payouts.find(canCashOut) : undefined;
  const earned = data.referrals.filter(r => r.qualifiedAt);
  const tiles: [string, string][] = [["Friends who joined", data.counts.joined.toLocaleString("en-US")], ["Friends who earned you money", data.counts.qualified.toLocaleString("en-US")], ["Paid to your wallet", naira(data.auto.sentNaira)], [data.auto.paused ? "Waiting" : "On the way", `${data.auto.waitingCount.toLocaleString("en-US")} ${data.auto.waitingCount === 1 ? "friend" : "friends"}`]];
  return <div className="mt-6 space-y-6">
    {error && <p role="alert" className="text-danger">{error}</p>}
    {!data.enabled && <p>Ambassador rewards have not launched yet.</p>}
    {ready && <section className="rounded-card bg-tint p-5">
      <p className="text-sm font-medium text-success">Approved</p>
      <h2 className="text-2xl font-bold">{money(ready.amountG)} is ready to cash out</h2>
      <p className="my-2 text-sm">Pick your bank and confirm once in your wallet. We reconnect it for you if needed.</p>
      <CashOutButton payoutId={ready.id} amountG={ready.amountG} onChanged={() => void load()} label="Cash out now" />
    </section>}
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{tiles.map(([label, value]) => <div key={label} className="rounded-card bg-tint p-4"><p className="text-sm">{label}</p><p className="mt-2 text-2xl font-bold tabular-nums">{value}</p></div>)}</div>
    <section className="rounded-card bg-surface p-5 shadow-card">
      <h2 className="text-lg font-bold">How you get paid</h2>
      {data.auto.paused ? <p className="my-3 text-sm">Friend rewards are paused. New friends don&apos;t earn G$ for now. What you&apos;ve already earned is saved and sent a little each day.</p> : <p className="my-3 text-sm">You get {naira(data.auto.payNaira)} in G$ for every friend who finishes the steps. It goes straight to your wallet {shortAddress(data.wallet)}, usually within minutes. Nothing to ask for.</p>}
      {!data.auto.paused && data.auto.waitingCount > 0 && <p className="rounded-block bg-tint p-3 text-sm">{data.auto.waitingCount === 1 ? "1 friend's pay is" : `${data.auto.waitingCount} friends' pay is`} on the way. If it&apos;s busy, it can take a day.</p>}
      {data.auto.sentCount > 0 && <Link className={`${button} mt-3 inline-block`} href="/home/daily?cashout=1">Cash out to your bank</Link>}
    </section>
    {data.payouts.length > 0 && <section>
      <h2 className="mb-3 text-lg font-bold">Earlier payments</h2>
      <div className="space-y-3">{data.payouts.map(p => <article key={p.id} className="rounded-block border border-grey-200 p-4">
        <p className="font-semibold">{money(p.amountG)} · <span className={p.status === "paid" ? "text-success" : ""}>{payoutStatusText(p.status)}</span></p>
        <p className="text-sm text-grey-600">Asked {when(p.createdAt)}</p>
        {payoutNote(p) && <p className="mt-1 text-sm">{payoutNote(p)}</p>}
        {p.cashOut && <CashOutLine c={p.cashOut} />}
        {retryable(p) && <button className="mt-2 text-sm text-violet underline" onClick={() => void load()}>Check again</button>}
        {p.txHash && <Link className="mt-1 block text-sm text-violet underline" href={`https://celoscan.io/tx/${p.txHash}`} target="_blank" rel="noreferrer">See the payment</Link>}
      </article>)}</div>
    </section>}
    {earned.length > 0 && <section>
      <h2 className="mb-3 text-lg font-bold">Friends who earned you money</h2>
      <ul className="space-y-2 text-sm">{earned.map(r => <li key={r.id} className="flex justify-between rounded-block bg-tint p-3"><span>Joined {when(r.joinedAt)}</span><span className="font-semibold text-success">Done {when(r.qualifiedAt!)}</span></li>)}</ul>
    </section>}
  </div>;
}
