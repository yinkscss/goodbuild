"use client";

import * as React from "react";
import { createPublicClient, http, type Hex } from "viem";
import { celo } from "viem/chains";

import { useClaimUbi } from "@/components/credits/use-claim-ubi";
import { useAuth } from "@/lib/auth/context";
import { AlreadySentError, isRawWalletError } from "@/lib/auth/already-sent";
import { sendWalletTransaction, walletErrorDetail, walletTransactionError } from "@/lib/auth/wallet-transactions";
import { rewardNote } from "./reward-note";
import { CountError, STILL_CONFIRMING, countDay, recoverDailyBeforeRetry, settleStart, type CountOutcome, type CountedDay, type DailyVotePlan, type Post } from "./count-day";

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

const STEPS: RunStep[] = [
  { key: "edit", title: "Making your changes", detail: "Your name, colour and words go straight in", state: "pending" },
  { key: "check", title: "Quick check", detail: "The finished product with your changes", state: "pending" },
  { key: "live", title: "Put it live on Celo", detail: "One transaction from your wallet", state: "pending" },
  { key: "pay", title: "Send your G$", detail: "From the GoodBuild rewards wallet", state: "pending" },
];

/**
 * The transaction sent today but not yet counted, so a retry, a reload or a new tab counts the same one and never sends a
 * second. In localStorage (it must survive a reload and a closed tab), keyed to the wallet and dated, so another account
 * on this browser, or yesterday's, never blocks a build.
 */
const KEY = "gb:daily-tx";
const MAX_AGE_MS = 36 * 3600_000;
interface SavedTx {
  projectId: string;
  hash: Hex;
  wallet: string;
  at: number;
}
export function readSavedTx(wallet: string | null | undefined, now = Date.now()): { projectId: string; hash: Hex } | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as SavedTx | null;
    if (!v || !wallet || v.wallet !== wallet.toLowerCase() || now - v.at > MAX_AGE_MS || !/^0x[0-9a-fA-F]{64}$/.test(v.hash)) return null;
    return { projectId: v.projectId, hash: v.hash };
  } catch {
    return null;
  }
}
const save = (wallet: string, projectId: string, hash: Hex | null) => {
  try {
    if (hash) localStorage.setItem(KEY, JSON.stringify({ projectId, hash, wallet: wallet.toLowerCase(), at: Date.now() } satisfies SavedTx));
    else localStorage.removeItem(KEY);
  } catch {
    /* private window */
  }
};

const post: Post = async (url, body) => {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify(body) });
  return { ok: res.ok, status: res.status, json: (await res.json().catch(() => ({}))) as never };
};
/** Shown when the server gives no reason. Nothing was sent from the wallet, and the same project is picked up again (D206). */
const DEPLOY_RETRY = "We couldn't put today's build on Celo just now. Nothing was sent from your wallet and you haven't been charged. Tap Try again.";
/** A wallet's own error is never shown: it is English for developers with the whole transaction in it (D272). */
const WALLET_RETRY = "Your wallet couldn't finish this step. Tap Try again: we check Celo for your build first.";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const slugFor = (name: string) => `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "build"}-${Math.random().toString(36).slice(2, 6)}`;

/**
 * Counts a transaction that was sent earlier (this tab closed or reloaded on it) and tells the page to refresh. Runs once
 * on the streak page when this browser still holds a saved transaction; the server also finds the transaction from the
 * wallet, so this works with nothing saved too.
 */
export function useSavedTxRecovery(onCounted: () => void) {
  const auth = useAuth();
  const wallet = (auth.wallet?.address ?? auth.user?.wallet) as string | undefined;
  const [recovering, setRecovering] = React.useState(false);
  const started = React.useRef(false);
  React.useEffect(() => {
    const saved = readSavedTx(wallet);
    if (!wallet || !saved || started.current) return;
    started.current = true;
    setRecovering(true);
    void (async () => {
      try {
        await countDay({ post, wait, projectId: saved.projectId, hash: saved.hash, ...(auth.wallet?.externalId === "minipay" ? { wallet: "minipay" as const } : {}) });
        save(wallet, saved.projectId, null);
        onCounted();
      } catch (e) {
        if (e instanceof CountError && e.forgetTx) save(wallet, saved.projectId, null);
      } finally {
        setRecovering(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per page load, when the wallet is known
  }, [wallet]);
  return { recovering };
}

/**
 * One tap (D196, D197): start the product (and the AI edit if anything changed), wait for the checks, claim today's UBI
 * when it is due (it counts toward the day), send the one `GoodBuildDaily.complete` transaction, have the server count
 * the day and pay it, then publish the product so there is a link to share.
 *
 * A transaction that is sent is saved at once. While one is saved, this never starts another build or sends another
 * transaction: it counts the saved one (and asks the server to find it from the wallet if the saved one doesn't match).
 * `onCounted` runs when the day turns out to be counted already, so the page refreshes its status instead.
 */
export function useDailyRun({ onCounted }: { onCounted?: () => void } = {}) {
  const auth = useAuth();
  const claimUbi = useClaimUbi();
  const [steps, setSteps] = React.useState<RunStep[]>(STEPS);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<RunResult | null>(null);
  const [running, setRunning] = React.useState(false);
  /** The GoodDollar face check is missing or has expired: the screen offers a Verify button instead of a dead end. */
  const [needsVerify, setNeedsVerify] = React.useState(false);
  const project = React.useRef<string | null>(null);
  /** The address the server made for this person's name (D202). */
  const slug = React.useRef<string | null>(null);
  const appName = React.useRef<string | null>(null);

  const mark = (key: RunStep["key"], state: StepState, detail?: string) => setSteps((s) => s.map((x) => (x.key === key ? { ...x, state, ...(detail ? { detail } : {}) } : x)));
  const walletOf = () => ((auth.wallet?.address ?? auth.user?.wallet) as `0x${string}` | undefined) ?? ("0x" as `0x${string}`);

  /** Sign the planned FlowState vote with the person's own wallet. Silent on every failure: it is never part of the day. */
  const castVote = React.useCallback(
    async (vote: DailyVotePlan) => {
      try {
        const wallet = (auth.wallet?.address ?? auth.user?.wallet) as `0x${string}`;
        if (auth.wallet?.chainId !== celo.id) await auth.switchChain(celo.id);
        const connectedWallet = auth.wallet ?? await auth.ensureWallet();
        const client = await auth.getWalletClient();
        const hash = await sendWalletTransaction(client, connectedWallet, { account: wallet, chain: celo, to: vote.to, data: vote.data, ...(vote.feeCurrency ? { feeCurrency: vote.feeCurrency } : {}) });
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
      setNeedsVerify(false);
      setResult(null);
      setSteps(STEPS);
      let walletExternalId = auth.wallet?.externalId;
      let walletSendStarted = false;
      try {
        const wallet = walletOf();
        // A transaction already sent and not counted: pick it up, never start again (this tab was reloaded, or a retry).
        const sent = readSavedTx(wallet);
        if (sent && !project.current) project.current = sent.projectId;
        let outcome: CountOutcome | null = null;

        // 1. Start (or resume the project this tab already started).
        mark("edit", "run");
        let projectId = project.current;
        let jobId: string | null = null;
        let edited = false;
        if (!projectId) {
          const first = await post("/api/daily/start", { day: input.day, changes: input.changes });
          if (first.status === 409 && (first.json.error === "already_counted" || first.json.error === "pending")) {
            // The server found this build already on Celo: count it, don't make a second one.
            mark("edit", "ok", "Your build is already on Celo");
            mark("check", "ok");
            mark("live", "ok");
            mark("pay", "run");
            outcome = await settleStart({ post, wait, first });
          } else {
            const started = first.json as { projectId: string; jobId: string | null; note: string | null; slug?: string; name?: string; edits?: Array<{ how: string }>; message?: string };
            if (!first.ok) throw new CountError(started.message ?? "We couldn't start today's build.", false, (first.json as { error?: string }).error);
            projectId = started.projectId;
            slug.current = started.slug ?? null;
            appName.current = started.name ?? null;
            project.current = projectId;
            jobId = started.jobId;
            edited = Boolean(started.edits?.some((e) => e.how !== "kept")) || Boolean(jobId);
            if (started.note) mark("edit", "skipped", started.note);
          }
        }
        if (!outcome && projectId) {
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
          setSteps((s) => s.map((x) => (x.key === "edit" && x.state === "run" ? { ...x, state: edited || sent ? "ok" : "skipped", detail: sent ? "Done" : edited ? "Done" : "Nothing changed: the finished version goes live" } : x)));
          mark("check", "ok");

          // 2. If a previous wallet request returned ambiguously, recover its on-chain completion before opening the wallet again.
          const saved = readSavedTx(wallet);
          if (!saved) {
            const recovered = await recoverDailyBeforeRetry(post);
            if (recovered === "retry") throw new CountError(STILL_CONFIRMING);
            if (recovered) {
              outcome = recovered;
              mark("live", "ok", "Your build is already on Celo");
              mark("pay", "run");
            }
          }

          if (!outcome) {
            // Today's UBI, when it's due: it counts toward the day and never blocks the build.
            // D214: in MiniPay with no dollar coin yet, the claim can't pay its fee. It is tried again after the day's
            // transaction, paid from what is left of the USDm the server covered the day with.
            let ubiRetry = false;
            if (!saved) await claimUbi().catch((e: unknown) => {
              ubiRetry = auth.wallet?.externalId === "minipay" && !/cancel/i.test((e as Error).message ?? "");
            });

            // 3. The one transaction.
            mark("live", "run");
            let hash = saved?.projectId === projectId ? saved.hash : null;
            if (!hash) {
              // D214: MiniPay pays fees only in dollar coins, so the server covers the fee in USDm for it.
              const onMiniPay = auth.wallet?.externalId === "minipay";
              const prepared = await post("/api/daily/prepare", onMiniPay ? { projectId, wallet: "minipay" } : { projectId });
              const plan = prepared.json as unknown as { to: `0x${string}`; data: Hex; chainId: number; feeCurrency?: `0x${string}` | null; message?: string };
              if (!prepared.ok) throw new Error(plan.message ?? DEPLOY_RETRY);
              if (auth.wallet?.chainId !== celo.id) await auth.switchChain(celo.id);
              const connectedWallet = auth.wallet ?? await auth.ensureWallet();
              walletExternalId = connectedWallet.externalId;
              walletSendStarted = true;
              const client = await auth.getWalletClient();
              hash = await sendWalletTransaction(client, connectedWallet, { account: wallet, chain: celo, to: plan.to, data: plan.data, ...(plan.feeCurrency ? { feeCurrency: plan.feeCurrency } : {}) }).catch((e: unknown) => {
                if (e instanceof AlreadySentError) return null;
                throw e;
              });
              walletSendStarted = false;
              if (hash) {
                // Saved the moment it is sent, before anything can fail: a reload from here on counts this one.
                save(wallet, projectId, hash);
                await createPublicClient({ chain: celo, transport: http() }).waitForTransactionReceipt({ hash, timeout: 180_000 }).catch((e) => console.warn("[daily] waiting for the receipt:", (e as Error).message));
              }
            }
            if (ubiRetry) void claimUbi().catch(() => undefined);
            mark("live", "ok");

            // 4. The server counts it (once it is a few blocks deep) and pays. The same transaction is asked about until it counts.
            mark("pay", "run");
            // D272: sent, but this phone couldn't find it yet. The server looks for it from the wallet; nothing is sent again.
            outcome = hash
              ? await countDay({ post, wait, projectId, hash, ...(auth.wallet?.externalId === "minipay" ? { wallet: "minipay" as const } : {}) })
              : await settleStart({ post, wait, first: { ok: false, status: 409, json: { error: "pending" } } });
          }
        }
        if (!outcome) throw new Error("We couldn't count today's build.");
        save(wallet, projectId ?? "", null);
        project.current = null;

        if (outcome.kind === "already") {
          // Counted by an earlier call or by recovery: refresh the page's status instead of showing a result we don't have.
          onCounted?.();
          return;
        }
        const done: CountedDay = outcome.data;
        const countedProject = done.projectId ?? projectId ?? "";
        mark("pay", done.reward.status === "confirmed" ? "ok" : "skipped", done.reward.status === "confirmed" ? `${Math.round(done.reward.amountGd).toLocaleString("en-US")} G$ sent to your wallet` : `Your day counts. ${rewardNote(done.reward)}`);

        // 5. The server already published the app with the count (D208). Only if that didn't happen (an older server, or the
        // publish failed there) is it tried from here. A failure never undoes the day.
        let url: string | null = done.url ?? null;
        if (!url && countedProject) {
          let pub = await post(`/api/projects/${countedProject}/publish`, { slug: slug.current ?? slugFor(input.name), confirmed: true });
          // Someone else already holds that address: try once more with a random ending.
          if (!pub.ok && slug.current) pub = await post(`/api/projects/${countedProject}/publish`, { slug: slugFor(input.name), confirmed: true });
          const link = (pub.json as { url?: string }).url;
          if (pub.ok && link) url = link;
        }
        setResult({ projectId: countedProject, streak: done.streak, naira: done.naira, url, name: appName.current ?? input.name, reward: done.reward });

        // 6. The FlowState vote rides along (D208). Best effort and not awaited: it can't delay the result or fail the day.
        if (done.vote) void castVote(done.vote);
      } catch (e) {
        const text = (e as Error).message ?? "";
        if (e instanceof CountError && (e.code === "expired" || e.code === "not_verified")) setNeedsVerify(true);
        // A transaction that can never count is forgotten, so the person isn't stuck; any other failure keeps it.
        if (e instanceof CountError && e.forgetTx) {
          save(walletOf(), "", null);
          project.current = null;
        }
        const safeWalletError = walletSendStarted ? walletTransactionError(e, walletExternalId) : null;
        if (safeWalletError) {
          const code = /\((MP-[A-Z]+)\)/.exec(safeWalletError)?.[1] ?? "MP-SEND";
          const reference = globalThis.crypto?.randomUUID?.().replaceAll("-", "").slice(0, 8).toUpperCase() ?? Math.random().toString(36).slice(2, 10).toUpperCase();
          setError(`${safeWalletError} Reference: ${reference}.`);
          void post("/api/daily/diagnostic", { reference, code, stage: "send", chainId: celo.id, detail: walletErrorDetail(e) }).catch(() => undefined);
        } else {
          const raw = isRawWalletError(e);
          if (raw) console.warn("[daily] wallet error:", walletErrorDetail(e));
          setError(/user rejected|denied|rejected the request/i.test(text) ? "You cancelled it in your wallet. Nothing was sent." : /insufficient funds|gas required/i.test(text) ? "You need a little CELO on Celo for the network fee." : raw ? WALLET_RETRY : text || "Something went wrong. Try again.");
        }
        setSteps((s) => s.map((x) => (x.state === "run" ? { ...x, state: "failed" } : x)));
      } finally {
        setRunning(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- walletOf only reads auth
    [auth, claimUbi, castVote, onCounted],
  );

  return { steps, error, result, running, needsVerify, run };
}
