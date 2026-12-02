import { NextResponse, connection } from "next/server";

import { creditsClient } from "@/server/credits/chain-client";
import { CREDITS_ABI, creditsContract } from "@/server/credits/onchain";

const NO_STORE = { "Cache-Control": "no-store" };
const CHAIN_IDS = [42220, 11142220];
/** The free-credit check-in contract (D192) for a chain, from CLAIMS_CONTRACT_<chainId>; null when not set. */
const claimsContract = (chainId: number) => {
  const raw = process.env[`CLAIMS_CONTRACT_${chainId}`]?.trim();
  return raw && /^0x[0-9a-fA-F]{40}$/.test(raw) ? raw : null;
};

/**
 * Where GoodBuild Credits live, which token pays for them and how many are left, for the "Add credits" screen. Public: it is the
 * same information anyone can read from the contract. A chain with no contract set shows as not live.
 */
export async function GET() {
  await connection();
  const chains = await Promise.all(
    CHAIN_IDS.map(async (chainId) => {
      const contract = creditsContract(chainId);
      if (!contract) return { chainId, live: false as const };
      try {
        const client = creditsClient(chainId);
        const [goodDollar, maxPerQuote, remaining, paused] = await Promise.all([
          client.readContract({ address: contract, abi: CREDITS_ABI, functionName: "goodDollar" }),
          client.readContract({ address: contract, abi: CREDITS_ABI, functionName: "maxPerQuote" }),
          client.readContract({ address: contract, abi: CREDITS_ABI, functionName: "remaining" }),
          client.readContract({ address: contract, abi: CREDITS_ABI, functionName: "paused" }),
        ]);
        const ready = Boolean(process.env.CREDITS_QUOTE_SIGNER_KEY?.trim());
        return { chainId, live: !paused && ready, contract, goodDollar, maxPerQuoteMicro: maxPerQuote.toString(), remainingMicro: remaining.toString(), paused };
      } catch (error) {
        console.error("credits contract read failed", chainId, error);
        return { chainId, live: false as const, contract };
      }
    }),
  );
  const withClaims = chains.map((c) => ({ ...c, claims: claimsContract(c.chainId) }));
  return NextResponse.json({ chains: withClaims, onramp: { provider: process.env.ONRAMP_PROVIDER?.trim() || null } }, { headers: NO_STORE });
}
