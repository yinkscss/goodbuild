"use client";

import * as React from "react";
import { createPublicClient, http, keccak256, toBytes } from "viem";
import { celo, celoSepolia } from "viem/chains";

import { useAuth } from "@/lib/auth/context";
import { writeWalletContract } from "@/lib/auth/wallet-transactions";
import { celoFeeCap } from "@/lib/celo-fees";

const CLAIM_ABI = [{ type: "function", name: "claim", stateMutability: "nonpayable", inputs: [{ name: "kind", type: "bytes32" }], outputs: [] }] as const;
/** Gas allowed for one check-in, as on the server (`CHECKIN_GAS`, checkin-grant.ts): room for the 30% email wallets add. */
const CHECKIN_GAS = BigInt(65_000);

export type CheckInKind = "refill" | "welcome" | "verified" | "deploy" | "hello" | "approve" | "vote" | "friend" | "github";
export type CheckInStep = "claims" | "chain" | "fee_read" | "fee_cover" | "funding" | "send" | "receipt";
export type CheckInOutcome = "shown" | "snoozed" | "confirmed" | "refused" | "skipped" | "failed";

/**
 * Tell GoodBuild how a check-in went (D244), so a week of skipped check-ins can never again pass unseen. Fire and forget: a
 * lost report changes nothing for the person.
 */
export function reportCheckIn(kind: CheckInKind, outcome: CheckInOutcome, step?: CheckInStep) {
  try {
    void fetch("/api/credits/checkin-event", {
      method: "POST",
      credentials: "same-origin",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, outcome, step: step ?? null, page: window.location.pathname }),
    }).catch(() => {});
  } catch {
    // No window (tests, server): nothing to report.
  }
}

/** One check-in at a time on a page (D276): two sends from one wallet at once can take the same place in line, and one is lost. */
let running: Promise<unknown> | null = null;
export const checkInRunning = (): boolean => running !== null;
/** Wait for a running check-in before sending something else, but never for long. */
export async function checkInSettled(before = running, ms = 30_000): Promise<void> {
  if (before) await Promise.race([before, new Promise((t) => setTimeout(t, ms))]);
}

/** Kinds that have no card of their own to report "shown": for these the check-in reports it as it starts (D246). */
const NO_CARD: readonly CheckInKind[] = ["refill", "welcome", "verified", "deploy", "github"];

/** Longest each step before the wallet prompt may take (D246). A step that hangs now ends as "failed" at that step instead of leaving no trace. */
export const CHECKIN_STEP_MS: Record<CheckInStep, number> = { claims: 15_000, chain: 60_000, fee_read: 20_000, fee_cover: 90_000, funding: 20_000, send: 180_000, receipt: 120_000 };

function within<T>(promise: Promise<T>, step: CheckInStep): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`check-in timed out at ${step}`)), CHECKIN_STEP_MS[step]);
    promise.then(
      (value) => (clearTimeout(timer), resolve(value)),
      (error) => (clearTimeout(timer), reject(error)),
    );
  });
}

/** The wallet said no (EIP-1193 4001, or viem's UserRejectedRequestError, possibly wrapped). */
function refused(error: unknown): boolean {
  for (let e = error as { code?: number; name?: string; cause?: unknown } | undefined, i = 0; e && i < 5; e = e.cause as typeof e, i++) {
    if (e.code === 4001 || e.name === "UserRejectedRequestError") return true;
  }
  return false;
}

/** Set on this device once a wallet's check-in is confirmed, so the welcome-back card (D240) stops asking. */
const CHECKED_IN_KEY = "goodbuild:checked-in:";
export function hasCheckedIn(wallet: string): boolean {
  try {
    return window.localStorage.getItem(CHECKED_IN_KEY + wallet.toLowerCase()) !== null;
  } catch {
    return false;
  }
}
function markCheckedIn(wallet: string) {
  try {
    window.localStorage.setItem(CHECKED_IN_KEY + wallet.toLowerCase(), new Date().toISOString());
  } catch {
    // Private mode: the card may ask again, which is harmless.
  }
}

/** The CELO one check-in needs in the wallet: the gas times the shared fee cap (`celoFeeCap`, D251). */
async function checkInNeed(reader: { getBlock(args: { blockTag: "latest" }): Promise<{ baseFeePerGas: bigint | null }>; estimateMaxPriorityFeePerGas(): Promise<bigint> }) {
  const [block, tip] = await Promise.all([reader.getBlock({ blockTag: "latest" }), reader.estimateMaxPriorityFeePerGas()]);
  return CHECKIN_GAS * celoFeeCap(block.baseFeePerGas, tip);
}

/** Ask GoodBuild to cover the check-in's fee (D240): once per person, mainnet only. True when the wallet now has it. */
async function coverFee(kind: CheckInKind): Promise<boolean> {
  // D250: an approval's tap says so, because each of a person's approvals may need its own fee covered.
  const res = await fetch("/api/credits/checkin-gas", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind }) }).catch(() => null);
  const body = res?.ok ? ((await res.json().catch(() => ({}))) as { result?: string }) : {};
  return body.result === "granted" || body.result === "enough";
}

/**
 * Free-credit check-in (D192). Before a free claim, the person's own wallet sends `claim(kind)` to the GoodBuild Claims
 * contract, so the claim is their own on-chain activity with GoodBuild. Also right after verifying and after a mainnet deploy
 * (D240). With too little CELO on mainnet, GoodBuild's gas wallet covers the fee once per person (D240). It never blocks
 * anything: with no contract set, no fee, a refusal or any error, it returns false and the caller goes on. Returns true when
 * the check-in was confirmed.
 */
export function useClaimCheckIn() {
  const tap = useClaimTap();
  return React.useCallback(async (kind: CheckInKind) => (await tap(kind)).ok, [tap]);
}

/**
 * How a check-in ended, for callers that need more than yes or no (D250): the confirmed transaction's hash, or whether the
 * person said no in their wallet (`refused`) or it stopped on GoodBuild's side (a fee we couldn't cover, a timeout).
 */
export type ClaimTapResult = { ok: true; hash: `0x${string}` } | { ok: false; refused: boolean; step: CheckInStep };

/** The check-in itself (D192, D240, D246), returning how it ended. `useClaimCheckIn` is the yes-or-no form. */
export function useClaimTap() {
  const latest = useAuth();
  // D246: a check-in that starts after a long wait (the end of a deploy) uses the wallet as it is now, not as it was when
  // the deploy began.
  const authRef = React.useRef(latest);
  React.useEffect(() => {
    authRef.current = latest;
  }, [latest]);
  return React.useCallback(
    async (kind: CheckInKind): Promise<ClaimTapResult> => {
      let finish = () => {};
      const mine = new Promise<void>((r) => (finish = r));
      const before = running;
      running = mine; // Taken at once, so a third one waits for this one and not only for the first.
      await checkInSettled(before);
      const auth = authRef.current;
      let step: CheckInStep = "claims";
      const stop = (at: CheckInStep): ClaimTapResult => {
        reportCheckIn(kind, "skipped", at);
        return { ok: false, refused: false, step: at };
      };
      if (NO_CARD.includes(kind)) reportCheckIn(kind, "shown");
      try {
        const wallet = (auth.wallet?.address ?? auth.user?.wallet) as `0x${string}` | undefined;
        if (!wallet) return stop("chain");
        const info = (await within(fetch("/api/credits/onchain", { cache: "no-store", credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)), "claims")) as { chains?: { chainId: number; live?: boolean; claims?: `0x${string}` | null }[] } | null;
        // D259: a friend's tap only counts on Celo mainnet, where the server checks it. D276: so does the board's.
        const preferred = kind !== "friend" && kind !== "hello" && auth.wallet?.chainId === celoSepolia.id ? celoSepolia.id : celo.id;
        const chainInfo = info?.chains?.find((c) => c.chainId === preferred && c.claims) ?? info?.chains?.find((c) => c.chainId === celo.id && c.claims);
        if (!chainInfo?.claims) return stop("claims");
        step = "chain";
        if (auth.wallet?.chainId !== chainInfo.chainId) await within(auth.switchChain(chainInfo.chainId), "chain");
        const connectedWallet = auth.wallet ?? (await within(auth.ensureWallet(), "chain"));
        const client = await within(auth.getWalletClient(), "chain");
        const chain = chainInfo.chainId === celoSepolia.id ? celoSepolia : celo;
        // D246: fees and balances are read from Celo directly, not through the wallet, as the deploy does.
        const reader = createPublicClient({ chain, transport: http(undefined, { retryCount: 1, timeout: 8_000 }) });
        step = "fee_read";
        const need = await within(checkInNeed(reader), "fee_read");
        if ((await within(reader.getBalance({ address: wallet }), "fee_read")) < need) {
          step = "fee_cover";
          if (chainInfo.chainId !== celo.id || !(await within(coverFee(kind), "fee_cover"))) return stop("fee_cover");
          // The top-up is mined before the server answers, but this wallet's node can be a block behind.
          step = "funding";
          let funded = false;
          for (let i = 0; i < 3 && !funded; i++) {
            if (i) await new Promise((t) => setTimeout(t, 2000));
            funded = (await within(reader.getBalance({ address: wallet }), "funding")) >= need;
          }
          if (!funded) return stop("funding");
        }
        step = "send";
        const hash = await within(writeWalletContract(client, connectedWallet, { account: wallet, chain, address: chainInfo.claims, abi: CLAIM_ABI, functionName: "claim", args: [keccak256(toBytes(kind))] }), "send");
        step = "receipt";
        await within(reader.waitForTransactionReceipt({ hash }), "receipt");
        markCheckedIn(wallet);
        reportCheckIn(kind, "confirmed");
        return { ok: true, hash };
      } catch (error) {
        const no = refused(error);
        reportCheckIn(kind, no ? "refused" : "failed", step);
        return { ok: false, refused: no, step };
      } finally {
        if (running === mine) running = null;
        finish();
      }
    },
    [],
  );
}
