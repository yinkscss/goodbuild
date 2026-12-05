"use client";

import * as React from "react";
import { createPublicClient, http, type Hex } from "viem";
import { celo } from "viem/chains";

import { useClaimUbi } from "@/components/credits/use-claim-ubi";
import { useAuth } from "@/lib/auth/context";

export type StepState = "pending" | "run" | "ok" | "skipped" | "failed";
export interface RunStep {
  key: "edit" | "check" | "live" | "pay";
  title: string;
  detail: string;
  state: StepState;
}
export interface RunResult {
  projectId: string;
  streak: number;
  naira: number;
  url: string | null;
  /** The person's own name for it (D202). */
  name?: string;
  reward: { status: string; amountGd: number; reason?: string; txHash?: string };
}

/** The FlowState vote the server planned for this wallet to sign (D208). */
interface DailyVotePlan {
  id: string;
  to: `0x${string}`;
  data: Hex;
  chainId: number;
}

const STEPS: RunStep[] = [
  { key: "edit", title: "Making your changes", detail: "Your name, colour and words go straight in", state: "pending" },
  { key: "check", title: "Quick check", detail: "The finished product with your changes", state: "pending" },
  { key: "live", title: "Put it live on Celo", detail: "One transaction from your wallet", state: "pending" },
  { key: "pay", title: "Send your G$", detail: "From the GoodBuild rewards wallet", state: "pending" },
];

/** The transaction sent today but not yet counted, so a retry counts the same one and never sends a second. */
const KEY = "gb:daily-tx";
const saved = (projectId: string): Hex | null => {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as { projectId: string; hash: Hex } | null;
    return v?.projectId === projectId ? v.hash : null;
  } catch {
    return null;
  }
};
const save = (projectId: string, hash: Hex | null) => {
  try {
    if (hash) sessionStorage.setItem(KEY, JSON.stringify({ projectId, hash }));
    else sessionStorage.removeItem(KEY);
  } catch {
    /* private window */
  }
};

const post = async <T,>(url: string, body: unknown, method = "POST"): Promise<{ ok: boolean; status: number; json: T & { error?: string; message?: string } }> => {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify(body) });
  return { ok: res.ok, status: res.status, json: (await res.json().catch(() => ({}))) as T & { error?: string; message?: string } };
};
/** Shown when the server gives no reason. Nothing was sent from the wallet, and the same project is picked up again (D206). */
const DEPLOY_RETRY = "We couldn't put today's build on Celo just now. Nothing was sent from your wallet and you haven't been charged. Tap Try again.";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const slugFor = (name: string) => `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "build"}-${Math.random().toString(36).slice(2, 6)}`;

/**
 * One tap (D196, D197): start the product (and the AI edit if anything changed), wait for the checks, claim today's UBI
 * when it is due (it counts toward the day), send the one `GoodBuildDaily.complete` transaction, have the server count
 * the day and pay it, then publish the product so there is a link to share.
 */
export function useDailyRun() {
  const auth = useAuth();
  const claimUbi = useClaimUbi();
  const [steps, setSteps] = React.useState<RunStep[]>(STEPS);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<RunResult | null>(null);
  const [running, setRunning] = React.useState(false);
  const project = React.useRef<string | null>(null);
  /** The address the server made for this person's name (D202). */
  const slug = React.useRef<string | null>(null);
  const appName = React.useRef<string | null>(null);

  const mark = (key: RunStep["key"], state: StepState, detail?: string) => setSteps((s) => s.map((x) => (x.key === key ? { ...x, state, ...(detail ? { detail } : {}) } : x)));

  /** Sign the planned FlowState vote with the person's own wallet. Silent on every failure: it is never part of the day. */
  const castVote = React.useCallback(
    async (vote: DailyVotePlan) => {
      try {
        const wallet = (auth.wallet?.address ?? auth.user?.wallet) as `0x${string}`;
        if (auth.wallet?.chainId !== celo.id) await auth.switchChain(celo.id);
        const client = await auth.getWalletClient();
        const hash = await client.sendTransaction({ account: wallet, chain: celo, to: vote.to, data: vote.data });
        await createPublicClient({ chain: celo, transport: http() }).waitForTransactionReceipt({ hash, timeout: 120_000 });
        await post("/api/daily/vote", { id: vote.id, txHash: hash });
      } catch (e) {
        console.warn("[daily] vote not sent", (e as Error).message);
      }
    },
    [auth],
  );

  const run = React.useCallback(
    async (input: { day: number; name: string; changes: Record<string, string> }) => {
      setRunning(true);
      setError(null);
      setResult(null);
      setSteps(STEPS);
      try {
        // 1. Start (or resume the project this tab already started).
        mark("edit", "run");
        let projectId = project.current;
        let jobId: string | null = null;
        let edited = false;
        if (!projectId) {
          const started = await post<{ projectId: string; jobId: string | null; note: string | null; slug?: string; name?: string; edits?: Array<{ how: string }> }>("/api/daily/start", { day: input.day, changes: input.changes });
          if (!started.ok) throw new Error(started.json.message ?? "We couldn't start today's build.");
          projectId = started.json.projectId;
          slug.current = started.json.slug ?? null;
          appName.current = started.json.name ?? null;
          project.current = projectId;
          jobId = started.json.jobId;
          edited = Boolean(started.json.edits?.some((e) => e.how !== "kept")) || Boolean(jobId);
          if (started.json.note) mark("edit", "skipped", started.json.note);
        }
        if (jobId) {
          // Older servers queued a builder turn; this server applies the changes before it answers (D206).
          for (let i = 0; i < 240; i++) {
            const res = await fetch(`/api/daily/job?jobId=${jobId}`, { cache: "no-store", credentials: "same-origin" });
            const status = ((await res.json().catch(() => ({}))) as { status?: string }).status;
            if (status === "done") break;
            if (status && ["error", "stopped", "cancelled"].includes(status)) {
              mark("edit", "skipped", "Your changes didn't pass the checks, so the finished version goes live.");
              break;
            }
            await wait(3000);
          }
        }
        setSteps((s) => s.map((x) => (x.key === "edit" && x.state === "run" ? { ...x, state: edited ? "ok" : "skipped", detail: edited ? "Done" : "Nothing changed: the finished version goes live" } : x)));
        mark("check", "ok");

        // 2. Today's UBI, when it's due: it counts toward the day. Never blocks the build.
        await claimUbi().catch(() => undefined);

        // 3. The one transaction.
        mark("live", "run");
        let hash = saved(projectId);
        if (!hash) {
          const prepared = await post<{ to: `0x${string}`; data: Hex; chainId: number }>("/api/daily/prepare", { projectId });
          if (!prepared.ok) throw new Error(prepared.json.message ?? DEPLOY_RETRY);
          const wallet = (auth.wallet?.address ?? auth.user?.wallet) as `0x${string}`;
          if (auth.wallet?.chainId !== celo.id) await auth.switchChain(celo.id);
          const client = await auth.getWalletClient();
          hash = await client.sendTransaction({ account: wallet, chain: celo, to: prepared.json.to, data: prepared.json.data });
          save(projectId, hash);
          await createPublicClient({ chain: celo, transport: http() }).waitForTransactionReceipt({ hash, timeout: 180_000 });
        }
        mark("live", "ok");

        // 4. The server counts it (once it is a few blocks deep) and pays.
        mark("pay", "run");
        let done: { streak: number; naira: number; reward: RunResult["reward"]; url?: string | null; vote?: DailyVotePlan | null } | null = null;
        for (let i = 0; i < 40 && !done; i++) {
          const r = await post<{ streak: number; naira: number; reward: RunResult["reward"]; url?: string | null; vote?: DailyVotePlan | null }>("/api/daily/complete", { projectId, txHash: hash });
          // 202 is "still confirming": res.ok is true for it, so it must be checked first.
          if (r.status === 202) await wait(3000);
          else if (r.ok && r.json.reward) done = r.json;
          else throw new Error(r.json.message ?? "We couldn't count today's build.");
        }
        if (!done) throw new Error("Your build is on Celo but still confirming. Tap Build today again in a minute.");
        save(projectId, null);
        mark("pay", done.reward.status === "confirmed" ? "ok" : "skipped", done.reward.status === "confirmed" ? `${Math.round(done.reward.amountGd).toLocaleString("en-US")} G$ sent to your wallet` : "Your day counts. The G$ reward is paused right now.");

        // 5. The server already published the app with the count (D208). Only if that didn't happen (an older server, or the
        // publish failed there) is it tried from here. A failure never undoes the day.
        let url: string | null = done.url ?? null;
        if (!url) {
          let pub = await post<{ url?: string }>(`/api/projects/${projectId}/publish`, { slug: slug.current ?? slugFor(input.name), confirmed: true });
          // Someone else already holds that address: try once more with a random ending.
          if (!pub.ok && slug.current) pub = await post<{ url?: string }>(`/api/projects/${projectId}/publish`, { slug: slugFor(input.name), confirmed: true });
          if (pub.ok && pub.json.url) url = pub.json.url;
        }
        setResult({ projectId, streak: done.streak, naira: done.naira, url, name: appName.current ?? input.name, reward: done.reward });
        project.current = null;

        // 6. The FlowState vote rides along (D208). Best effort and not awaited: it can't delay the result or fail the day.
        if (done.vote) void castVote(done.vote);
      } catch (e) {
        const text = (e as Error).message ?? "";
        setError(/user rejected|denied|rejected the request/i.test(text) ? "You cancelled it in your wallet. Nothing was sent." : /insufficient funds|gas required/i.test(text) ? "You need a little CELO on Celo for the network fee." : text || "Something went wrong. Try again.");
        setSteps((s) => s.map((x) => (x.state === "run" ? { ...x, state: "failed" } : x)));
      } finally {
        setRunning(false);
      }
    },
    [auth, claimUbi, castVote],
  );

  return { steps, error, result, running, run };
}
