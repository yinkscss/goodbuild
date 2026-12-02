"use client";

import * as React from "react";
import { createPublicClient, custom, keccak256, parseEther, toBytes } from "viem";
import { celo, celoSepolia } from "viem/chains";

import { useAuth } from "@/lib/auth/context";

const CLAIM_ABI = [{ type: "function", name: "claim", stateMutability: "nonpayable", inputs: [{ name: "kind", type: "bytes32" }], outputs: [] }] as const;
/** Enough CELO for one check-in (about 30,000 gas). Below this we skip the check-in rather than ask for a fee. */
const MIN_CELO = parseEther("0.005");

/**
 * Free-credit check-in (D192). Before a free claim, the person's own wallet sends `claim(kind)` to the GoodBuild Claims
 * contract, so the claim is their own on-chain activity with GoodBuild. It never blocks the credits: with no contract set, too
 * little CELO, a refusal or any error, it returns false and the claim goes on. Returns true when the check-in was confirmed.
 */
export function useClaimCheckIn() {
  const send = useSendCheckIn();
  return React.useCallback(async (kind: "refill" | "welcome") => Boolean((await send(kind)).hash), [send]);
}

/** A wallet's "the person said no" errors, matched on plain text (not a pattern: this is an error code, not routing). */
const wasRefused = (error: unknown) => {
  const text = String((error as Error)?.message ?? "").toLowerCase();
  return ["user rejected", "denied", "rejected the request"].some((m) => text.includes(m));
};

/** Why a check-in did not go out. `low_celo`: the wallet can't pay the small network fee. `refused`: the person said no. */
export type CheckInResult = { hash: `0x${string}`; reason?: undefined } | { hash: null; reason: "no_contract" | "low_celo" | "refused" | "error" };

/**
 * The same check-in for "Claim today" (D194), which needs the transaction hash to show the server. Returns the
 * hash once the check-in is sent, or why not (no contract, too little CELO, a refusal, any error). It does not wait for
 * the receipt: the server does, and a person who closes the tab keeps the hash.
 */
export function useSendCheckIn() {
  const auth = useAuth();
  return React.useCallback(
    async (kind: "refill" | "welcome" | "daily"): Promise<CheckInResult> => {
      try {
        const wallet = (auth.wallet?.address ?? auth.user?.wallet) as `0x${string}` | undefined;
        if (!wallet) return { hash: null, reason: "error" };
        const info = (await fetch("/api/credits/onchain", { cache: "no-store", credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null))) as { chains?: { chainId: number; live?: boolean; claims?: `0x${string}` | null }[] } | null;
        const preferred = auth.wallet?.chainId === celoSepolia.id ? celoSepolia.id : celo.id;
        const chainInfo = info?.chains?.find((c) => c.chainId === preferred && c.claims) ?? info?.chains?.find((c) => c.chainId === celo.id && c.claims);
        if (!chainInfo?.claims) return { hash: null, reason: "no_contract" };
        if (auth.wallet?.chainId !== chainInfo.chainId) await auth.switchChain(chainInfo.chainId);
        const client = await auth.getWalletClient();
        const chain = chainInfo.chainId === celoSepolia.id ? celoSepolia : celo;
        const reader = createPublicClient({ chain, transport: custom(client.transport) });
        const balance = await reader.getBalance({ address: wallet });
        if (balance < MIN_CELO) return { hash: null, reason: "low_celo" };
        const hash = await client.writeContract({ account: wallet, chain, address: chainInfo.claims, abi: CLAIM_ABI, functionName: "claim", args: [keccak256(toBytes(kind))] });
        // The refill and welcome check-ins wait for the receipt; "daily" lets the server wait so the hash can be kept.
        if (kind !== "daily") await reader.waitForTransactionReceipt({ hash });
        return { hash };
      } catch (error) {
        return { hash: null, reason: wasRefused(error) ? "refused" : "error" };
      }
    },
    [auth],
  );
}
