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
  return React.useCallback(async (kind: "refill" | "welcome") => (await send(kind)) !== null, [send]);
}

/**
 * The same check-in for "Claim today" (D194), which needs the transaction hash to show the server. Returns the
 * hash once the check-in is confirmed, or null (no contract, too little CELO, a refusal, any error).
 */
export function useSendCheckIn() {
  const auth = useAuth();
  return React.useCallback(
    async (kind: "refill" | "welcome" | "daily"): Promise<`0x${string}` | null> => {
      try {
        const wallet = (auth.wallet?.address ?? auth.user?.wallet) as `0x${string}` | undefined;
        if (!wallet) return null;
        const info = (await fetch("/api/credits/onchain", { cache: "no-store", credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null))) as { chains?: { chainId: number; live?: boolean; claims?: `0x${string}` | null }[] } | null;
        const preferred = auth.wallet?.chainId === celoSepolia.id ? celoSepolia.id : celo.id;
        const chainInfo = info?.chains?.find((c) => c.chainId === preferred && c.claims) ?? info?.chains?.find((c) => c.chainId === celo.id && c.claims);
        if (!chainInfo?.claims) return null;
        if (auth.wallet?.chainId !== chainInfo.chainId) await auth.switchChain(chainInfo.chainId);
        const client = await auth.getWalletClient();
        const chain = chainInfo.chainId === celoSepolia.id ? celoSepolia : celo;
        const reader = createPublicClient({ chain, transport: custom(client.transport) });
        const balance = await reader.getBalance({ address: wallet });
        if (balance < MIN_CELO) return null;
        const hash = await client.writeContract({ account: wallet, chain, address: chainInfo.claims, abi: CLAIM_ABI, functionName: "claim", args: [keccak256(toBytes(kind))] });
        await reader.waitForTransactionReceipt({ hash });
        return hash;
      } catch {
        return null;
      }
    },
    [auth],
  );
}
