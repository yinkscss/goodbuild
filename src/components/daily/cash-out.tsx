"use client";

import * as React from "react";
import { Dialog as D } from "radix-ui";
import { createPublicClient, http, parseUnits } from "viem";
import { celo } from "viem/chains";
import { Check, Loader2, Smartphone } from "lucide-react";

import { useAuth } from "@/lib/auth/context";
import { naira } from "./use-daily";

const USDC = { address: "0xcebA9300f2b948710d2653dD7B07f33A8B32118C", decimals: 6 } as const;
const ERC20 = [
  { type: "function", name: "transfer", stateMutability: "nonpayable", inputs: [{ name: "to", type: "address" }, { name: "amount", type: "uint256" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ type: "uint256" }] },
] as const;

interface Order {
  id: string;
  receiveAddress: `0x${string}`;
  amountToTransfer: string;
  validUntil: string | null;
}

/**
 * Cash out to a Nigerian bank (D197, Paycrest). The server creates the order; the person's own wallet sends the USDC to
 * Paycrest. GoodBuild never holds the money. Airtime with Jara shows only when NEXT_PUBLIC_JARA_PARTNER=on.
 */
export function CashOutSheet({ open, onOpenChange, minNaira }: { open: boolean; onOpenChange: (v: boolean) => void; minNaira: number }) {
  const auth = useAuth();
  const [banks, setBanks] = React.useState<Array<{ code: string; name: string }>>([]);
  const [form, setForm] = React.useState({ institution: "", accountIdentifier: "", accountName: "", amountNaira: String(minNaira) });
  const [order, setOrder] = React.useState<Order | null>(null);
  const [phase, setPhase] = React.useState<"form" | "busy" | "sent">("form");
  const [error, setError] = React.useState<string | null>(null);
  const jara = process.env.NEXT_PUBLIC_JARA_PARTNER === "on";

  React.useEffect(() => {
    if (!open || banks.length) return;
    void fetch("/api/cashout/banks", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : { banks: [] }))
      .then((j: { banks: Array<{ code: string; name: string }> }) => setBanks(j.banks));
  }, [open, banks.length]);

  async function createOrder(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPhase("busy");
    const res = await fetch("/api/cashout/paycrest", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ ...form, amountNaira: Number(form.amountNaira) }) });
    const json = (await res.json().catch(() => ({}))) as { order?: Order; message?: string };
    setPhase("form");
    if (!res.ok || !json.order) return setError(json.message ?? "Cash out isn't available right now.");
    setOrder(json.order);
  }

  async function send() {
    if (!order) return;
    setError(null);
    setPhase("busy");
    try {
      const wallet = (auth.wallet?.address ?? auth.user?.wallet) as `0x${string}`;
      const amount = parseUnits(order.amountToTransfer, USDC.decimals);
      const reader = createPublicClient({ chain: celo, transport: http() });
      const have = await reader.readContract({ address: USDC.address, abi: ERC20, functionName: "balanceOf", args: [wallet] });
      if (have < amount) {
        setPhase("form");
        return setError(`You need ${order.amountToTransfer} USDC on Celo in this wallet. Swap some G$ to USDC first (for example in the Mento app), then send.`);
      }
      if (auth.wallet?.chainId !== celo.id) await auth.switchChain(celo.id);
      const client = await auth.getWalletClient();
      const hash = await client.writeContract({ account: wallet, chain: celo, address: USDC.address, abi: ERC20, functionName: "transfer", args: [order.receiveAddress, amount] });
      await reader.waitForTransactionReceipt({ hash, timeout: 180_000 });
      await fetch("/api/cashout/paycrest", { method: "PATCH", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ paycrestId: order.id, txHash: hash }) });
      setPhase("sent");
    } catch (e) {
      setPhase("form");
      const text = (e as Error).message ?? "";
      setError(/user rejected|denied/i.test(text) ? "You cancelled it in your wallet. Nothing was sent." : "We couldn't send it. Try again.");
    }
  }

  const field = "w-full rounded-[14px] bg-surface px-3.5 py-3 text-[15px] shadow-card outline-none focus-visible:shadow-focus";
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-violet-ink/30 data-[state=open]:animate-[gb-fade_.2s_ease-out]" />
        <D.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[90dvh] max-w-[560px] overflow-y-auto rounded-t-[28px] bg-canvas px-4 pt-2.5 pb-[max(1.75rem,env(safe-area-inset-bottom))] shadow-pop outline-none data-[state=open]:animate-[gb-slide-up_.26s_cubic-bezier(.2,.8,.2,1)] sm:bottom-6 sm:rounded-[28px]"
        >
          <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-grey-400/50" aria-hidden />
          <D.Title className="eyebrow px-1">Cash out to your bank</D.Title>
          {phase === "sent" ? (
            <div className="mt-4 rounded-[20px] bg-surface p-5 text-center shadow-card">
              <Check className="mx-auto size-8 text-success" />
              <p className="mt-2 font-semibold">Sent to Paycrest</p>
              <p className="mt-1 text-sm text-grey-600">Your naira usually lands in a few minutes. If anything goes wrong, Paycrest refunds the USDC to your wallet.</p>
            </div>
          ) : order ? (
            <div className="mt-4 grid gap-3">
              <div className="rounded-[20px] bg-surface p-4 shadow-card">
                <p className="text-sm">
                  Send <b>{order.amountToTransfer} USDC</b> on Celo from your wallet. Paycrest pays {naira(Number(form.amountNaira))} to your bank.
                </p>
                {order.validUntil && <p className="mt-1 text-xs text-grey-600">Send before {new Date(order.validUntil).toLocaleTimeString()}.</p>}
              </div>
              <button type="button" disabled={phase === "busy"} onClick={() => void send()} className="inline-flex items-center justify-center gap-2 rounded-full bg-ink py-3 text-sm font-semibold text-canvas outline-none focus-visible:shadow-focus disabled:opacity-50">
                {phase === "busy" && <Loader2 className="size-4 animate-spin" />} Send from my wallet
              </button>
            </div>
          ) : (
            <form onSubmit={createOrder} className="mt-3 grid gap-2.5">
              <label className="grid gap-1 text-xs font-medium text-grey-600">
                Bank
                <select id="cashout-bank" required value={form.institution} onChange={(e) => setForm({ ...form, institution: e.target.value })} className={field}>
                  <option value="">{banks.length ? "Choose your bank" : "Loading banks…"}</option>
                  {banks.map((b) => (
                    <option key={b.code} value={b.code}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-xs font-medium text-grey-600">
                Account number
                <input id="cashout-account" required inputMode="numeric" pattern="\d{10}" maxLength={10} value={form.accountIdentifier} onChange={(e) => setForm({ ...form, accountIdentifier: e.target.value.replace(/\D/g, "") })} className={field} />
              </label>
              <label className="grid gap-1 text-xs font-medium text-grey-600">
                Account name
                <input id="cashout-name" required value={form.accountName} onChange={(e) => setForm({ ...form, accountName: e.target.value })} className={field} />
              </label>
              <label className="grid gap-1 text-xs font-medium text-grey-600">
                Amount in naira (from {naira(minNaira)})
                <input id="cashout-amount" required type="number" min={minNaira} step={100} value={form.amountNaira} onChange={(e) => setForm({ ...form, amountNaira: e.target.value })} className={field} />
              </label>
              <button type="submit" disabled={phase === "busy"} className="mt-1 inline-flex items-center justify-center gap-2 rounded-full bg-ink py-3 text-sm font-semibold text-canvas outline-none focus-visible:shadow-focus disabled:opacity-50">
                {phase === "busy" && <Loader2 className="size-4 animate-spin" />} Get my quote
              </button>
            </form>
          )}
          {error && (
            <p role="alert" className="mt-3 flex items-start gap-2 rounded-[14px] bg-surface p-3 text-sm shadow-card">
              <span className="mt-1.5 size-2 shrink-0 rounded-full bg-danger" aria-hidden />
              {error}
            </p>
          )}
          {jara && (
            <a href="https://usejara.xyz" target="_blank" rel="noreferrer" className="mt-3 flex items-center gap-3 rounded-[20px] bg-surface p-4 text-sm shadow-card">
              <Smartphone className="size-5 text-violet" />
              <span>
                <b className="block">Buy airtime instead</b>
                <span className="text-xs text-grey-600">Any network, paid in G$, with Jara</span>
              </span>
            </a>
          )}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
