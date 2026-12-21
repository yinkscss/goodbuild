"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";

import { useSendGate } from "@/components/auth/send-gate";
import { useGoodIdVerify } from "@/components/auth/use-goodid-verify";
import { useClaimTap } from "@/components/credits/use-claim-checkin";
import { FlowstateVote } from "@/components/hackathon/flowstate-vote";
import { useAuth } from "@/lib/auth/context";
import type { VoteStatus } from "@/lib/hackathon-vote";

const BTN = "rounded-full bg-violet px-4 py-2 text-sm font-medium text-white outline-none focus-visible:shadow-focus disabled:opacity-50";
const BTN_SECONDARY = "rounded-full bg-surface px-4 py-2 text-sm font-medium text-violet outline-none focus-visible:shadow-focus disabled:opacity-50";
const EMPTY: VoteStatus = { max: 0, used: 0, entryIds: [], signedIn: false, verified: false, voted: false };

type FriendInfo = { own: boolean; counted: boolean };

/**
 * D259, the friend page's steps: sign in, verify with GoodDollar, support GoodBuild on FlowState, then one tap from the
 * friend's own wallet (`claim("friend")` on GoodBuild's Claims contract) that counts them as the builder's friend for
 * the Grow quest. The fee is covered if their wallet is short. One card, one button at a time.
 */
export function FriendSteps({ slug, appName, builder }: { slug: string; appName: string; builder: string }) {
  const { user, ready } = useAuth();
  const { openConnect } = useSendGate();
  const tap = useClaimTap();
  const [status, setStatus] = React.useState<VoteStatus>(EMPTY);
  const [info, setInfo] = React.useState<FriendInfo | null>(null);
  const [state, setState] = React.useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = React.useState("");
  // A tap that landed on Celo but wasn't saved yet: sent again instead of asking for a new tap. Per wallet and app.
  const savedTap = React.useRef<{ scope: string; hash: string } | null>(null);
  const scope = `${user?.id ?? ""}:${slug}`;
  const scopeRef = React.useRef(scope);
  // Declared before the loading effect, so a load after a sign-in already sees the new visitor.
  React.useEffect(() => {
    scopeRef.current = scope;
  }, [scope]);

  const refresh = React.useCallback(async (): Promise<VoteStatus> => {
    const asked = scopeRef.current;
    try {
      const [votes, friend] = await Promise.all([
        fetch("/api/hackathon/votes", { cache: "no-store" }).then((r) => (r.ok ? r.json() : EMPTY)),
        fetch(`/api/friends/${slug}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
      ]);
      // A reply for someone who has since signed out or switched accounts is dropped.
      if (asked !== scopeRef.current) return votes as VoteStatus;
      setStatus(votes as VoteStatus);
      setInfo(friend as FriendInfo | null);
      setState((now) => ((friend as FriendInfo | null)?.counted ? "done" : now === "done" ? "idle" : now));
      return votes as VoteStatus;
    } catch {
      setError("This page couldn’t load. Reload to try again.");
      return EMPTY;
    }
  }, [slug]);

  React.useEffect(() => {
    if (!ready) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data after sign-in
    void refresh();
  }, [ready, user, refresh]);

  const verify = useGoodIdVerify(
    () => void refresh(),
    () => `/f/${slug}`,
    async () => {
      const next = await refresh();
      if (next.checkFailed) throw new Error("We couldn’t reach Celo to check your verification. Press Verify to try again.");
      return next.verified;
    },
  );

  async function sayHi() {
    setState("busy");
    setError("");
    let hash = savedTap.current?.scope === scope ? savedTap.current.hash : null;
    if (!hash) {
      const result = await tap("friend");
      if (!result.ok) {
        setState("idle");
        setError(result.refused ? "Your wallet said no. Tap again and confirm it." : "That didn’t go through. Please try again in a minute.");
        return;
      }
      hash = result.hash;
      savedTap.current = { scope, hash };
    }
    const res = await fetch(`/api/friends/${slug}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ txHash: hash }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => ({}))) as { message?: string } | undefined;
    if (!res?.ok) {
      // A refusal (not verified, already helped 3 builders) won't change with the same tap; anything else is retried with it.
      if (res && res.status !== 400 && res.status < 500) savedTap.current = null;
      setState("idle");
      setError(data?.message ?? "We couldn’t save that. Please try again.");
      return;
    }
    savedTap.current = null;
    setState("done");
  }

  if (!ready) return <p role="status" className="text-sm text-grey-600">Loading…</p>;
  if (info?.own) {
    return <p className="rounded-block bg-tint p-4 text-sm">This is your own app. Send this page&apos;s link to your friends: each verified friend who finishes these steps counts for your Grow quest.</p>;
  }
  if (state === "done") {
    return (
      <div role="status" className="rounded-block bg-tint p-5">
        <p className="text-lg font-semibold text-success">Thank you! You helped {builder}.</p>
        <p className="mt-1 text-sm text-grey-600">You now count as a real user of {appName}. Want to build your own app? It takes one sentence on GoodBuild.</p>
        <a href="/home" className={`${BTN} mt-3 inline-block`}>Build my own app</a>
      </div>
    );
  }

  const ready_ = status.signedIn && status.verified && status.voted;
  return (
    <div>
      <ol className="m-0 grid list-none gap-3 p-0">
        <Step n={1} done={status.signedIn} title="Sign in" note="With your email (we make a wallet for you) or your own wallet.">
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BTN} onClick={() => openConnect("invite")}>Continue with email</button>
            <button type="button" className={BTN_SECONDARY} onClick={() => openConnect("invite")}>Connect a wallet</button>
          </div>
        </Step>
        <Step n={2} done={status.verified} title="Verify with GoodDollar" note="A free face check that proves you’re one real person. You can then claim free G$ every day.">
          <button type="button" className={BTN} disabled={!status.signedIn || verify.busy} onClick={() => void verify.verify()}>
            {verify.busy ? "Checking…" : "Verify"}
          </button>
          {verify.note && <p role="alert" className="mt-2 text-xs text-danger">{verify.note}</p>}
        </Step>
        <Step n={3} done={status.voted} title="Support GoodBuild" note="One tap on FlowState. It helps GoodBuild keep paying builders.">
          {status.signedIn && status.verified ? <FlowstateVote label="Support" goodBuildOnly verifyHref={`/f/${slug}`} onConfirmed={() => void refresh()} /> : <p className="text-xs text-grey-600">Finish the steps above first.</p>}
        </Step>
      </ol>
      <button
        type="button"
        className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-full bg-ink px-5 py-3 text-sm font-medium text-white outline-none focus-visible:shadow-focus disabled:opacity-40"
        disabled={!ready_ || state === "busy"}
        onClick={() => void sayHi()}
      >
        {state === "busy" && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />}
        {state === "busy" ? "Confirm in your wallet…" : ready_ ? `Count me as a friend of ${appName}` : "Finish the steps, then count me in"}
      </button>
      {ready_ && <p className="mt-2 text-center text-xs text-grey-600">One tap in your wallet. The fee is tiny, and we cover it if your wallet is short.</p>}
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
    </div>
  );
}

function Step({ n, done, title, note, children }: { n: number; done: boolean; title: string; note?: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3 rounded-block bg-tint p-4">
      <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold ${done ? "bg-success text-white" : "bg-surface text-violet"}`}>{done ? "✓" : n}</span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{title}</p>
        {note ? <p className="mb-2 text-xs text-grey-600">{note}</p> : <div className="mb-2" />}
        {!done && children}
      </div>
    </li>
  );
}
