"use client";
import * as React from "react";
import { celo } from "viem/chains";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuth } from "@/lib/auth/context";
import { isRawWalletError } from "@/lib/auth/already-sent";
import { writeWalletContract } from "@/lib/auth/wallet-transactions";
import {
  FLOWSTATE_ABI,
  FLOWSTATE_CHAIN_ID,
  FLOWSTATE_COUNCIL,
  flowstateClaimMessage,
  flowstateMoveArgs,
  type FlowstateStatus,
} from "@/lib/flowstate/config";
import { ApprovalCheckIn } from "./approval-check-in";
import { styles } from "./styles";
// The dialog is also used outside /hackathon (the free-credits card, D125). Every rule here is hk- scoped.
import "./hackathon.css";

type Review = FlowstateStatus & {
  /** The whole ballot after this vote (D262): other projects to 0, then all points to GoodBuildIt. */
  votes: { recipient: string; amount: string }[];
  gas: string;
  maxFeePerGas: string;
  maxPriorityFeePerGas: string;
  feeCapWei: string;
  /** Set when GoodBuild just covered the network fee from its gas wallet. */
  gasGrant?: { amountWei: string; txHash: string };
};
class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly telegram?: string,
  ) {
    super(message);
  }
}
async function request(body?: unknown) {
  const res = await fetch(
    "/api/hackathon/flowstate",
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  const data = await res.json();
  if (!res.ok)
    throw new RequestError(
      data.message ?? "We couldn’t reach FlowState. Please try again.",
      res.status,
      typeof data.telegram === "string" ? data.telegram : undefined,
    );
  return data;
}
/**
 * One tap (D155): checks the wallet, turns voting on if it isn't yet, moves all of the person's points to
 * GoodBuildIt in one transaction, including points on other projects (D262), and confirms it on-chain.
 * No slider, no amounts.
 */
export function FlowstateVote({
  onConfirmed,
  label = "Vote here with your wallet",
  verifyHref = "/hackathon#register",
  goodBuildOnly = false,
}: {
  onConfirmed?: () => void;
  label?: string;
  /** Where "Verify with GoodDollar first" goes, for pages that have their own verify step. */
  verifyHref?: string;
  /** The page checks in on its own after the vote, so the dialog doesn't ask. Every vote goes to GoodBuildIt only (D248). */
  goodBuildOnly?: boolean;
}) {
  const auth = useAuth();
  const [open, setOpen] = React.useState(false);
  const [status, setStatus] = React.useState<FlowstateStatus | null>(null);
  const [busy, setBusy] = React.useState("");
  const [error, setError] = React.useState("");
  const [helpLink, setHelpLink] = React.useState<string | undefined>();
  const [txHash, setTxHash] = React.useState<string | null>(null);
  const [discardArmed, setDiscardArmed] = React.useState(false);
  const [confirmed, setConfirmed] = React.useState(false);
  const wallet = auth.user?.wallet;
  const storageKey = `gb:flowstate:pending:${wallet}`;
  function applyStatus(next: FlowstateStatus) {
    setStatus(next);
  }
  async function check(hash: string) {
    let next;
    try {
      next = await request({ action: "confirm", hash });
    } catch (e) {
      if (e instanceof RequestError && (e.status === 410 || e.status === 400)) {
        localStorage.removeItem(storageKey);
        setTxHash(null);
      }
      throw e;
    }
    applyStatus(next);
    setConfirmed(true);
    setTxHash(null);
    localStorage.removeItem(storageKey);
    onConfirmed?.();
  }
  async function perform(label: string, action: () => Promise<void>) {
    setBusy(label);
    setError("");
    setHelpLink(undefined);
    try {
      await action();
    } catch (e) {
      setError(isRawWalletError(e) ? "Your wallet couldn’t send the vote. Check your wallet, then try again." : e instanceof Error ? e.message : "Please try again.");
      if (e instanceof RequestError) setHelpLink(e.telegram);
    } finally {
      setBusy("");
    }
  }
  async function load() {
    setOpen(true);
    setConfirmed(false);
    setStatus(null);
    setTxHash(null);
    setError("");
    setDiscardArmed(false);
    await perform("Checking your wallet…", async () => {
      const saved = localStorage.getItem(storageKey);
      if (saved && /^0x[0-9a-fA-F]{64}$/.test(saved)) {
        setTxHash(saved);
        await check(saved);
        return;
      }
      const next: FlowstateStatus = await request();
      applyStatus(next);
      if (!next.verified) return; // the pop-up shows the verify step
      // Every point left goes into the vote (D158). Already voted for us with nothing left (here, on
      // /hackathon, or on FlowState itself)? Don't ask again: confirm it.
      if (next.registered && BigInt(next.available) <= BigInt(0) && BigInt(next.support) > BigInt(0)) {
        await confirmExisting();
        return;
      }
      if (!next.registered) await enable();
      await castVote();
    });
  }
  /** Confirms the vote already on-chain and marks it done. Throws if it isn't settled yet. */
  async function confirmExisting() {
    const next = await request({ action: "existing" });
    setStatus(next);
    setConfirmed(true);
    setTxHash(null);
    localStorage.removeItem(storageKey);
    onConfirmed?.();
  }
  /** After an earlier, smaller vote: one more tap gives the points that are left. */
  async function voteRemaining() {
    await perform("Checking your available votes…", async () => {
      const next: FlowstateStatus = await request();
      applyStatus(next);
      if (!next.verified || !next.registered || BigInt(next.available) <= BigInt(0)) return;
      setConfirmed(false);
      await castVote();
    });
  }
  async function signer() {
    if (!wallet) throw new Error("Sign in first, with your email or a wallet.");
    // MiniPay is Celo-only and answers wallet_switchEthereumChain with "Method not found", so only switch when needed.
    if (auth.wallet?.chainId !== FLOWSTATE_CHAIN_ID) await auth.switchChain(FLOWSTATE_CHAIN_ID);
    const client = await auth.getWalletClient();
    const [account] = await client.getAddresses();
    if (account?.toLowerCase() !== wallet.toLowerCase())
      throw new Error("Switch back to the wallet you signed in with.");
    const connectedWallet = auth.wallet ?? await auth.ensureWallet();
    return { client, account, connectedWallet };
  }
  /** Turns voting on for this wallet (one signature), then waits for FlowState to show it. */
  async function enable(): Promise<FlowstateStatus> {
    setBusy("Turning on voting for your wallet…");
    const { client, account } = await signer();
    const issuedAt = Date.now();
    const signature = await client.signMessage({
      account,
      message: flowstateClaimMessage(account, issuedAt),
    });
    let next: FlowstateStatus = await request({ action: "eligibility", signature, issuedAt });
    for (let i = 0; i < 4 && !next.registered; i++) {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      next = await request();
    }
    applyStatus(next);
    if (!next.registered) throw new Error("Voting is still being turned on. Tap again in a moment.");
    return next;
  }
  /**
   * Moves every point to GoodBuildIt (D262): switch to Celo, price the vote (covering the network
   * fee if the wallet is short), then the wallet's own confirmation. Pricing runs after every wallet
   * prompt that can move the ballot, so what the wallet shows is what the server just checked.
   */
  async function castVote() {
    setBusy("Getting your vote ready… this can take up to 30 seconds.");
    const { client, account, connectedWallet } = await signer();
    const ready: Review = await request({ action: "move_all" });
    setBusy("Confirm the vote in your wallet…");
    const hash = await writeWalletContract(client, connectedWallet, {
      account,
      chain: celo,
      address: FLOWSTATE_COUNCIL,
      abi: FLOWSTATE_ABI,
      functionName: "vote",
      args: [flowstateMoveArgs(ready.votes)],
      gas: BigInt(ready.gas),
      maxFeePerGas: BigInt(ready.maxFeePerGas),
      maxPriorityFeePerGas: BigInt(ready.maxPriorityFeePerGas),
    });
    setTxHash(hash);
    localStorage.setItem(storageKey, hash);
    setBusy("Confirming your vote…");
    // The server confirms sender, target, successful receipt, calldata and live allocation.
    for (let i = 0; i < 12; i++) {
      try {
        await check(hash);
        return;
      } catch (e) {
        if (e instanceof RequestError && (e.status === 400 || e.status === 410)) throw e;
        if (i === 11)
          throw new Error("Your vote was sent and is still being checked. Press Check again in a moment; don’t vote again.");
      }
      await new Promise((resolve) => setTimeout(resolve, 2500));
    }
  }
  return (
    <>
      <button
        type="button"
        className={styles.btnV}
        disabled={!wallet}
        onClick={() => void load()}
      >
        {confirmed ? "✓ Vote confirmed" : label}
      </button>
      {/* D262: said before the tap, because an email wallet may sign without asking. */}
      {!confirmed && (
        <p className="mt-1 w-full text-xs text-grey-600">
          All your FlowState votes move to GoodBuild, including any you gave to other projects. If you already support GoodBuild and have no votes left to give, nothing changes.
        </p>
      )}
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!busy) setOpen(next);
        }}
      >
        <DialogContent
          className="hk-page hk-flowstate-dialog sm:max-w-[480px] max-h-[90dvh] overflow-y-auto"
          onInteractOutside={(e) => {
            if (busy) e.preventDefault();
          }}
        >
          <DialogTitle className="pr-8 text-2xl font-bold">
            Support GoodBuild
          </DialogTitle>
          <DialogDescription className="sr-only">
            Vote on FlowState with your signed-in wallet. All your votes move to GoodBuildIt, including any you gave to other projects. If you already support GoodBuildIt and have no votes left to give, nothing changes.
          </DialogDescription>
          {busy && (
            <p role="status" className="rounded-block bg-tint p-3 text-sm text-violet">
              {busy}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          {helpLink && (
            <a
              href={helpLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex text-sm font-semibold text-violet underline"
            >
              Message us on Telegram
            </a>
          )}
          {confirmed ? (
            <div className="space-y-4 text-center">
              <p className="text-lg font-semibold">✓ Thank you for voting!</p>
              {/* D247: the vote goes to the FlowState council, which the S5 board doesn't count; one tap here does. */}
              {/* The free-credits vote checks in on its own ("welcome"), so it isn't asked twice. */}
              <ApprovalCheckIn approved={!goodBuildOnly} kind="vote" />
              {status && BigInt(status.available) > BigInt(0) ? (
                <button
                  type="button"
                  className={`${styles.btnV} w-full`}
                  disabled={Boolean(busy)}
                  onClick={() => void voteRemaining()}
                >
                  Move all my votes to GoodBuild
                </button>
              ) : (
                <p className="text-sm">You have no votes left right now.</p>
              )}
              <button type="button" className={`${styles.btnV} w-full`} onClick={() => setOpen(false)}>
                Continue
              </button>
            </div>
          ) : txHash ? (
            <div className="space-y-3">
              <p className="text-sm">Your vote was sent. Check it before voting again.</p>
              <button
                type="button"
                className={`${styles.btnV} w-full`}
                disabled={Boolean(busy)}
                onClick={() => void perform("Checking your vote…", () => check(txHash))}
              >
                Check my vote
              </button>
              {discardArmed ? (
                <button
                  type="button"
                  className="block text-sm text-violet underline"
                  disabled={Boolean(busy)}
                  onClick={() =>
                    void perform("Refreshing…", async () => {
                      applyStatus(await request());
                      setTxHash(null);
                      localStorage.removeItem(storageKey);
                      setDiscardArmed(false);
                    })
                  }
                >
                  Stop checking (the vote may still go through)
                </button>
              ) : (
                <button
                  type="button"
                  className="block text-sm text-violet underline"
                  disabled={Boolean(busy)}
                  onClick={() => setDiscardArmed(true)}
                >
                  Stuck?
                </button>
              )}
            </div>
          ) : status && !status.verified ? (
            <a className={`${styles.btnV} w-full`} href={verifyHref}>
              Verify with GoodDollar first
            </a>
          ) : (
            !busy && (
              <button type="button" className={`${styles.btnV} w-full`} onClick={() => void load()}>
                Try again
              </button>
            )
          )}
          {error.includes("CELO") && wallet && (
            <button
              type="button"
              className="text-left text-sm text-violet underline"
              onClick={() => void navigator.clipboard.writeText(wallet)}
            >
              Copy my wallet address to add CELO
            </button>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
