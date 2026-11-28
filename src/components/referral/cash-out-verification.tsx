"use client";

import * as React from "react";
import { useAuth } from "@/lib/auth/context";
import { faceVerificationLink, faceVerificationMessage, LINK_WALLET_GUIDE } from "@/lib/goodid";

const RETURN_PATH = "/goodid-complete.html";
const CHECK_INTERVAL_MS = 5000;
const MAX_CHECKS = 36;

export function CashOutVerification({ wallet, onVerified, onBack }: { wallet: string; onVerified: () => void; onBack: () => void }) {
  const auth = useAuth();
  const [link, setLink] = React.useState<string | null>(null);
  const [signing, setSigning] = React.useState(false);
  const [returned, setReturned] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [round, setRound] = React.useState(0);
  const active = React.useRef(false);
  const verified = React.useEffectEvent(onVerified);

  React.useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  React.useEffect(() => {
    if (!link) return;
    let request: AbortController;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let checks = 0;

    async function check() {
      request = new AbortController();
      const timeout = setTimeout(() => request.abort(), 10000);
      try {
        const res = await fetch("/api/account/goodid", { cache: "no-store", signal: request.signal });
        if (stopped) return;
        if (res.ok) {
          const status = (await res.json()) as { wallet: string; verified: boolean };
          if (stopped) return;
          if (status.wallet.toLowerCase() !== wallet.toLowerCase()) {
            setLink(null);
            setError("Your signed-in wallet changed. Return to cash out and try again.");
            return;
          }
          if (status.verified === true) { verified(); return; }
        }
      } catch { /* Retry if Celo or the connection is temporarily unavailable. */ }
      finally { clearTimeout(timeout); }
      if (stopped) return;
      if (++checks < MAX_CHECKS) timer = setTimeout(check, CHECK_INTERVAL_MS);
      else setError("GoodDollar hasn’t confirmed verification yet. You can check again or restart the face check.");
    }

    void check();
    return () => { stopped = true; request.abort(); clearTimeout(timer); };
  }, [link, round, wallet]);

  async function start() {
    setSigning(true);
    setLink(null);
    setReturned(false);
    setError(null);
    try {
      const { address } = await auth.ensureWallet();
      if (!active.current) return;
      if (address.toLowerCase() !== wallet.toLowerCase()) throw new Error("Switch to the wallet that received this payout and try again.");
      const client = await auth.getWalletClient();
      if (!active.current) return;
      const signature = await client.signMessage({ account: address, message: faceVerificationMessage(address) });
      if (!active.current) return;
      setLink(faceVerificationLink(address, signature, new URL(RETURN_PATH, window.location.origin).href));
    } catch (e) {
      if (active.current) setError(e instanceof Error && !/reject|denied/i.test(e.message) ? e.message : "Verification was cancelled. Try again when you’re ready.");
    } finally {
      if (active.current) setSigning(false);
    }
  }

  function handleReturn(frame: HTMLIFrameElement) {
    let location: URL;
    try {
      const href = frame.contentWindow?.location.href;
      if (!href) return;
      location = new URL(href);
    } catch { return; } // GoodDollar's page is cross-origin until it returns to GoodBuild.
    if (location.origin !== window.location.origin || location.pathname !== RETURN_PATH) return;
    setReturned(true);
    if (location.searchParams.get("isVerified") === "false") {
      setLink(null);
      setError("GoodDollar couldn’t verify this wallet. Try again, or check how to link a wallet you’ve already verified.");
    }
  }

  const button = "rounded-full bg-violet px-5 py-2 text-sm font-medium text-white disabled:opacity-50";
  return (
    <section className="space-y-3">
      {!link && <p className="text-sm text-grey-600">Confirm a message with your payout wallet, then allow camera access to complete the GoodDollar face check here.</p>}
      {link && !returned && (
        <iframe key={link} src={link} title="GoodDollar face verification" allow="camera" sandbox="allow-scripts allow-same-origin allow-forms" className="h-[min(60dvh,540px)] w-full rounded-block border-0 bg-canvas" onLoad={e => handleReturn(e.currentTarget)} />
      )}
      {link && returned && !error && <p role="status" className="text-sm">Checking your wallet’s verification on Celo…</p>}
      {error && <p role="alert" className="text-sm text-danger">{error}{!link && returned && <> <a className="underline" href={LINK_WALLET_GUIDE} target="_blank" rel="noreferrer">Wallet linking guide</a></>}</p>}
      <div className="flex flex-wrap items-center gap-3">
        {(!link || error) && <button type="button" className={button} disabled={signing} onClick={() => void start()}>{signing ? "Waiting for your wallet…" : link || error ? "Restart face check" : "Start face check"}</button>}
        {link && error && <button type="button" className="text-sm text-violet underline" onClick={() => { setError(null); setRound(r => r + 1); }}>Check verification again</button>}
        <button type="button" className="text-sm text-violet underline" onClick={onBack}>Back to cash out</button>
      </div>
    </section>
  );
}
