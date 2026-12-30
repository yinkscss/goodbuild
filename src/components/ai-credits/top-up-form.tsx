"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { createPublicClient, encodeAbiParameters, http, parseAbi, parseEther } from "viem";
import { celo } from "viem/chains";

import { Button } from "@/components/ui/button";
import { GOODDOLLAR_MAINNET } from "@/config/gooddollar";
import { GD_AI_VAULT } from "@/lib/ai-credits";
import { AlreadySentError, isRawWalletError } from "@/lib/auth/already-sent";
import { useAuth } from "@/lib/auth/context";
import { writeWalletContract } from "@/lib/auth/wallet-transactions";
import { isUserRejection } from "@/lib/auth/session-client";
import { explorerTxUrl } from "@/lib/deploy/explorer";

export interface TopUpStatus {
  buyer: `0x${string}`;
  availableUsd: number;
  reservedUsd: number;
  usdPerGd: number;
  minGd: number;
  maxGd: number;
}

const GD_ABI = parseAbi(["function transferAndCall(address to, uint256 amount, bytes data) returns (bool)", "function balanceOf(address) view returns (uint256)"]);
const PENDING_KEY = "gb:ai-credits:pending";
const n = (v: number) => Math.round(v).toLocaleString("en-US");
const usd = (v: number) => `$${v.toFixed(2)}`;
const row = "flex min-w-0 items-baseline justify-between gap-3 text-sm";
const digits = (v: string) => v.replace(/[^\d]/g, "");

function saved(): string | null {
  try {
    const v = window.localStorage.getItem(PENDING_KEY);
    return v && /^0x[0-9a-fA-F]{64}$/.test(v) ? v : null;
  } catch {
    return null;
  }
}
function save(hash: string | null) {
  try {
    if (hash) window.localStorage.setItem(PENDING_KEY, hash);
    else window.localStorage.removeItem(PENDING_KEY);
  } catch {
    // A private window: the payment is still on the page until it closes.
  }
}

type Phase = { name: "idle" } | { name: "confirm" } | { name: "signing" } | { name: "adding"; hash: string } | { name: "waiting"; hash: string; failed?: boolean } | { name: "done"; hash: string };

/** The owner's top-up (D281): type an amount of G$, see what it buys, sign once. `pollMs` is for tests. */
export function TopUpForm({ setUp, status: first, gateway, pollMs = 4_000 }: { setUp: boolean; status: TopUpStatus | null; gateway: "ready" | "off" | "down"; pollMs?: number }) {
  const auth = useAuth();
  const [status, setStatus] = React.useState(first);
  const [text, setText] = React.useState("");
  const [phase, setPhase] = React.useState<Phase>({ name: "idle" });
  const [error, setError] = React.useState<string | null>(null);
  const amount = Number(digits(text));
  const live = React.useRef(true);

  const refresh = React.useCallback(async () => {
    const next = await fetch("/api/ai-credits", { cache: "no-store" }).then((r) => (r.ok ? (r.json() as Promise<TopUpStatus>) : null), () => null);
    if (next && live.current) setStatus(next);
  }, []);

  /** Ask GoodDollar to add a payment until it says it has. Asking again never adds it twice. */
  const add = React.useCallback(
    async (hash: string) => {
      setPhase({ name: "adding", hash });
      // A payment Celo refused moved no G$: forget it. When Celo can't be read, ask GoodDollar anyway.
      const receipt = await createPublicClient({ chain: celo, transport: http() }).waitForTransactionReceipt({ hash: hash as `0x${string}`, timeout: 60_000 }).catch(() => null);
      if (receipt?.status === "reverted") {
        save(null);
        if (live.current) {
          setPhase({ name: "idle" });
          setError("The payment didn't go through on Celo. Your G$ is still in your wallet.");
        }
        return;
      }
      let failed = false;
      for (let i = 0; i < 20 && live.current; i++) {
        const out = await fetch("/api/ai-credits", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ txHash: hash }) }).then((r) => (r.ok ? (r.json() as Promise<{ status?: string }>) : null), () => null);
        if (out?.status === "added") {
          save(null);
          if (live.current) setPhase({ name: "done", hash });
          await refresh();
          return;
        }
        failed = out?.status === "failed";
        if (failed) break;
        await new Promise((t) => setTimeout(t, pollMs));
      }
      if (live.current) setPhase({ name: "waiting", hash, failed });
    },
    [pollMs, refresh],
  );

  // A payment whose page was closed before the credits arrived.
  React.useEffect(() => {
    live.current = true;
    const hash = saved();
    if (hash) void Promise.resolve().then(() => add(hash));
    return () => {
      live.current = false;
    };
  }, [add]);

  function review() {
    setError(null);
    if (!status) return;
    if (!amount) return setError("Type how much G$ to spend first.");
    if (amount < status.minGd) return setError(`The smallest top-up is ${n(status.minGd)} G$.`);
    if (amount > status.maxGd) return setError(`The most the credits can take right now is ${n(status.maxGd)} G$.`);
    setPhase({ name: "confirm" });
  }

  async function pay() {
    if (!status) return;
    setPhase({ name: "signing" });
    setError(null);
    let sent: string | null = null;
    try {
      const wallet = await auth.ensureWallet();
      if (wallet.chainId !== celo.id) await auth.switchChain(celo.id);
      const reader = createPublicClient({ chain: celo, transport: http() });
      const wei = parseEther(String(amount));
      const account = wallet.address as `0x${string}`;
      const have = await reader.readContract({ address: GOODDOLLAR_MAINNET, abi: GD_ABI, functionName: "balanceOf", args: [account] });
      if (have < wei) throw new Error(`This wallet has ${n(Number(have / BigInt(10) ** BigInt(18)))} G$. Nothing was sent.`);
      const request = { account, address: GOODDOLLAR_MAINNET, abi: GD_ABI, functionName: "transferAndCall", args: [GD_AI_VAULT, wei, encodeAbiParameters([{ type: "address" }], [status.buyer])] } as const;
      // Try it first, so a payment the vault would refuse never reaches the wallet.
      await reader.simulateContract(request).catch(() => {
        throw new Error("GoodDollar isn't taking this payment right now. Nothing was sent. Try another amount, or try again later.");
      });
      sent = await writeWalletContract(await auth.getWalletClient(), wallet, { ...request, chain: celo });
      save(sent);
      await add(sent);
    } catch (e) {
      if (sent) return setPhase({ name: "waiting", hash: sent });
      const message = (e as Error).message ?? "";
      setPhase({ name: "idle" });
      setError(e instanceof AlreadySentError ? message : isUserRejection(e) ? "You cancelled it in your wallet. Nothing was sent." : isRawWalletError(e) ? "Your wallet couldn't send this. Check it, then try again." : message.slice(0, 200) || "Something went wrong.");
    }
  }

  if (!setUp) return <p className="mt-8 rounded-card bg-surface p-5 text-sm text-grey-600 shadow-card">AI credits aren&apos;t set up on the server yet. The steps are in docs/DEPLOY.md, under AI credits.</p>;

  const hash = "hash" in phase ? phase.hash : null;
  const busy = phase.name === "signing" || phase.name === "adding";
  return (
    <div className="mt-8 grid min-w-0 gap-4 rounded-card bg-surface p-5 shadow-card">
      <p className="text-sm text-grey-600">Pay for the AI that builds people&apos;s apps with G$. When the credits run out, builds carry on with DeepSeek.</p>
      <dl className="grid gap-2">
        <div className={row}><dt className="text-grey-600">Ready to spend</dt><dd className="font-semibold">{status ? usd(status.availableUsd) : "Couldn't read it"}</dd></div>
        {status && status.reservedUsd > 0 && <div className={row}><dt className="text-grey-600">Set aside with AI sellers</dt><dd className="font-semibold">{usd(status.reservedUsd)}</dd></div>}
        <div className={row}><dt className="text-grey-600">Builds use them</dt><dd className={gateway === "ready" ? "font-semibold text-success" : "font-semibold text-danger"}>{gateway === "ready" ? "Yes" : gateway === "off" ? "Not switched on" : "Not right now, using DeepSeek"}</dd></div>
      </dl>
      {status && status.maxGd > 0 && (
        <label className="grid gap-2 text-sm font-semibold">
          G$ to spend
          <input
            inputMode="numeric"
            value={text}
            disabled={phase.name !== "idle" && phase.name !== "done"}
            placeholder="Type an amount"
            onChange={(e) => { setError(null); setText(digits(e.target.value) ? n(Number(digits(e.target.value))) : ""); }}
            className="min-h-14 w-full min-w-0 rounded-[16px] bg-tint px-4 font-display text-[24px] text-violet outline-none placeholder:font-sans placeholder:text-base placeholder:text-grey-600 focus-visible:shadow-focus"
          />
          <span className="text-xs font-normal text-grey-600">{amount > 0 ? `Buys about ${usd(amount * status.usdPerGd)} of AI.` : `From ${n(status.minGd)} to ${n(status.maxGd)} G$ right now.`}</span>
        </label>
      )}
      {status && status.maxGd === 0 && <p className="text-sm text-grey-600">The credits are full. You can add more once builds have used some.</p>}
      {!status && <p className="text-sm text-grey-600">We couldn&apos;t read the credits just now. Reload the page to try again.</p>}
      {phase.name === "confirm" && status ? (
        <div className="grid gap-3 rounded-block bg-tint p-4 text-sm">
          <p>You are about to pay <strong>{n(amount)} G$</strong> for about <strong>{usd(amount * status.usdPerGd)}</strong> of AI credits. This can&apos;t be undone here.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void pay()}>Pay with G$</Button>
            <Button size="sm" variant="secondary" onClick={() => setPhase({ name: "idle" })}>Cancel</Button>
          </div>
        </div>
      ) : (
        status && status.maxGd > 0 && phase.name !== "waiting" && (
          <button type="button" disabled={busy} onClick={review} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-violet px-5 text-sm font-semibold text-white outline-none focus-visible:shadow-focus disabled:opacity-45">
            {busy && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />}
            {phase.name === "signing" ? "Check your wallet" : phase.name === "adding" ? "Adding your credits" : "Buy AI credits"}
          </button>
        )
      )}
      {phase.name === "waiting" && (
        <div className="grid gap-3 text-sm" role="status">
          <p className="text-grey-600">{phase.failed ? "GoodDollar has your G$ but couldn't add the credits. Don't pay again. Check again later, and if it stays like this, send GoodDollar the payment below." : "Your G$ was sent. GoodDollar hasn't added the credits yet. Don't pay again: check again in a few minutes."}</p>
          <Button size="sm" variant="secondary" className="justify-self-start" onClick={() => void add(phase.hash)}>Check again</Button>
        </div>
      )}
      {phase.name === "done" && <p role="status" className="text-sm text-success">Your AI credits were added.</p>}
      {hash && <a href={explorerTxUrl(celo.id, hash)} target="_blank" rel="noreferrer" className="text-sm text-violet hover:underline">See the payment</a>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  );
}
