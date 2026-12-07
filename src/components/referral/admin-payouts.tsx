"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { shortAddress } from "@/lib/format";
import { payoutStatusText } from "@/lib/goodcash/cashout";

type Payout = { id: string; wallet: string; amountG: number; status: string; createdAt: string; paidAt: string | null; reason: string | null; overdue?: boolean };
type Ambassador = { userId: string; wallet: string; qualified: number; earnedG: number };
type Friend = { id: string; wallet?: string; joinedAt: string; qualifiedAt: string | null; amountG: number | null; voteHash?: string };
type Data = { queue: Payout[]; recent: Payout[]; ambassadors: Ambassador[] };
const money = (n: number) => `${n.toLocaleString("en-US")} G$`;
const when = (s: string) => new Date(s).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const primary = "rounded-full bg-violet px-5 py-2 text-sm font-medium text-white disabled:opacity-50";
const secondary = "rounded-full bg-surface px-5 py-2 text-sm font-medium shadow-card disabled:opacity-50";
const field = "w-full rounded-block border border-grey-200 bg-surface px-3 py-2 text-sm";

async function call(url: string, body?: unknown) {
  const res = await fetch(url, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.message ?? "That didn't work. Please try again.");
  return data;
}

function Wallet({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);
  return <p className="text-sm">Wallet: <span className="font-mono">{shortAddress(address)}</span>{" "}
    <button className="text-violet underline" onClick={() => { void navigator.clipboard.writeText(address).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }); }}>{copied ? "Copied" : "Copy full wallet"}</button></p>;
}

function Request({ p, busy, act }: { p: Payout; busy: boolean; act: (body: unknown) => Promise<void> }) {
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [link, setLink] = useState("");
  const hash = link.match(/0x[0-9a-fA-F]{64}/)?.[0];
  const accepted = p.status === "processing";
  return <article className="rounded-card bg-surface p-5 shadow-card">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="display text-2xl font-bold">{money(p.amountG)}</h3>
      <span className={p.overdue ? "text-sm font-medium text-danger" : "text-sm text-grey-600"}>{p.overdue ? "Late. " : ""}Asked {when(p.createdAt)}</span>
    </div>
    <Wallet address={p.wallet} />
    {!accepted && <div className="mt-4">
      {declining ? <div className="space-y-3">
        <input className={field} aria-label="Why you are declining" placeholder="Tell them why" value={reason} onChange={e => setReason(e.target.value)} />
        <div className="flex gap-3"><button className={primary} disabled={busy || !reason.trim()} onClick={() => void act({ id: p.id, action: "reject", reason })}>Decline</button><button className="text-sm text-grey-600" onClick={() => setDeclining(false)}>Cancel</button></div>
      </div> : <div className="flex gap-3"><button className={primary} disabled={busy} onClick={() => void act({ id: p.id, action: "process" })}>Accept</button><button className={secondary} disabled={busy} onClick={() => setDeclining(true)}>Decline</button></div>}
    </div>}
    {accepted && <div className="mt-4 space-y-3">
      <p className="rounded-block bg-tint p-3 text-sm">You accepted this. Send {money(p.amountG)} to the wallet above, then tap the button.</p>
      <button className={primary} disabled={busy} onClick={() => void act({ id: p.id, action: "confirm", ...(hash ? { hash } : {}) })}>I&apos;ve sent it</button>
      <details className="text-sm"><summary className="cursor-pointer text-grey-600">Have the transaction link? Add it and we&apos;ll check it</summary>
        <input className={`${field} mt-2`} aria-label="Transaction link" placeholder="Paste the link or the long code" value={link} onChange={e => setLink(e.target.value)} />
        {link && !hash && <p className="mt-1 text-xs text-danger">That doesn&apos;t look like a transaction link.</p>}
      </details>
      <button className="text-sm text-grey-600 underline" disabled={busy} onClick={() => void act({ id: p.id, action: "reconcile" })}>Not sent yet? Move it back</button>
    </div>}
  </article>;
}

function Friends({ userId }: { userId: string }) {
  const [rows, setRows] = useState<Friend[] | null>(null);
  useEffect(() => { void call(`/api/ambassador/admin?userId=${userId}`).then(d => setRows(d.detail.referrals)).catch(() => setRows([])); }, [userId]);
  if (!rows) return <p className="text-sm text-grey-600">Loading…</p>;
  return <ul className="space-y-2 text-sm">{rows.length === 0 && <li>No friends yet.</li>}{rows.map(r => <li key={r.id} className="rounded-block bg-tint p-3">
    <span className="font-mono">{shortAddress(r.wallet ?? r.id)}</span> · joined {when(r.joinedAt)} · {r.qualifiedAt ? `earned ${money(r.amountG ?? 0)}` : "hasn't earned yet"}
    {r.voteHash && <> · <Link className="text-violet underline" href={`https://celoscan.io/tx/${r.voteHash}`} target="_blank" rel="noreferrer">See their vote</Link></>}
  </li>)}</ul>;
}

export function AdminPayouts() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [people, setPeople] = useState<Ambassador[] | null>(null);
  const [open, setOpen] = useState("");
  const [swept, setSwept] = useState("");
  const load = useCallback(async () => {
    try { const d = await call("/api/ambassador/admin"); setData({ queue: d.queue, recent: d.recent ?? [], ambassadors: d.ambassadors }); setError(""); }
    catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  async function act(body: unknown) {
    setBusy(true); setError("");
    try { await call("/api/ambassador/admin", body); await load(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function payWaiting() {
    setBusy(true); setError(""); setSwept("");
    try {
      const r = await call("/api/ambassador/admin", { action: "pay_waiting" }) as { paid: number; waiting: number; reason?: string };
      const why: Record<string, string> = { rewards_off: "G$ rewards are paused.", no_price: "the G$ price isn't available.", day_cap: "today's reward limit is reached.", referral_day_total: "today's referral limit is reached.", referral_budget: "the referral budget is used up.", no_rewards_key: "the rewards wallet isn't set up." };
      setSwept(`Paid ${r.paid} ${r.paid === 1 ? "friend" : "friends"}.${r.reason && why[r.reason] ? ` The rest wait because ${why[r.reason]}` : ""}`);
      await load();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function find(e: React.FormEvent) {
    e.preventDefault();
    try { const d = await call(`/api/ambassador/admin?wallet=${encodeURIComponent(search.trim())}`); setPeople(d.ambassadors); setOpen(""); }
    catch (err) { setError((err as Error).message); }
  }
  return <div className="mt-6 space-y-8">
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    <section className="rounded-card bg-surface p-5 shadow-card">
      <h2 className="text-lg font-bold">Referral pay is automatic</h2>
      <p className="my-2 text-sm">Each friend who finishes the steps pays their inviter in G$ from the rewards wallet. Don&apos;t send G$ by hand for new requests. Accepted requests below still need you to finish them.</p>
      <button className={primary} disabled={busy} onClick={() => void payWaiting()}>Pay waiting referrals</button>
      {swept && <p role="status" className="mt-2 text-sm">{swept}</p>}
    </section>
    <section>
      <h2 className="mb-3 text-lg font-bold">Waiting for you</h2>
      {!data ? <div className="skeleton h-32 rounded-card motion-reduce:animate-none" /> : data.queue.length === 0 ? <p className="rounded-card bg-tint p-5 text-sm">Nobody is waiting. New requests show up here, and you also get a Telegram message.</p>
        : <div className="space-y-4">{data.queue.map(p => <Request key={p.id} p={p} busy={busy} act={act} />)}</div>}
    </section>
    {data && data.recent.length > 0 && <section>
      <h2 className="mb-3 text-lg font-bold">Done recently</h2>
      <ul className="space-y-2 text-sm">{data.recent.map(p => <li key={p.id} className="flex flex-wrap justify-between gap-2 rounded-block bg-surface p-3 shadow-card">
        <span><span className="font-semibold">{money(p.amountG)}</span> to <span className="font-mono">{shortAddress(p.wallet)}</span></span>
        <span className={p.status === "paid" ? "text-success" : "text-grey-600"}>{p.status === "paid" ? "Sent" : payoutStatusText(p.status)}{p.status === "rejected" && p.reason ? ` · ${p.reason}` : ""}</span>
      </li>)}</ul>
    </section>}
    <details className="rounded-card bg-surface p-5 shadow-card">
      <summary className="cursor-pointer font-semibold">Check someone&apos;s friends</summary>
      <form className="mt-3 flex gap-3" onSubmit={e => void find(e)}><input className={field} aria-label="Wallet to look up" placeholder="Paste their wallet" value={search} onChange={e => setSearch(e.target.value)} /><button className={primary}>Find</button></form>
      {people && <div className="mt-3 space-y-2">{people.length === 0 && <p className="text-sm">Nobody found.</p>}{people.map(a => <div key={a.userId}>
        <button className="w-full rounded-block bg-tint p-3 text-left text-sm" onClick={() => setOpen(open === a.userId ? "" : a.userId)}><span className="font-mono">{shortAddress(a.wallet)}</span> · {a.qualified} friends earned · {money(a.earnedG)}</button>
        {open === a.userId && <div className="mt-2"><Friends userId={a.userId} /></div>}
      </div>)}</div>}
    </details>
  </div>;
}
