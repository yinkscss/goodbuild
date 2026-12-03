"use client";

import { SendGateProvider } from "@/components/auth/send-gate";
import { HomePrompt, HomePromptProvider } from "@/components/home/home-prompt";
import { HomeTopBar } from "@/components/home/top-bar";
import { AuthContextProvider, unconfiguredAuth } from "@/lib/auth/context";
import type { AuthApi } from "@/lib/auth/types";

const wallet = { address: "0x7a3f9b21e44d0c6a58f2e9d17b3a0c8e5f21c91e" as const, kind: "embedded" as const, label: "Email wallet" };
const user = { id: "u1", wallet: wallet.address, walletKind: "embedded" as const, verified: true };
const base: AuthApi = { ...unconfiguredAuth, configured: true, ready: true };
const STATES: Record<string, AuthApi> = {
  "signed-out": base,
  "signed-in": { ...base, user, wallet: { ...wallet, chainId: 42220 } },
  "wrong-network": { ...base, user, wallet: { ...wallet, chainId: 1 } },
};

/** D195: the phone header and prompt box, for design review without a session or database. */
export function HeaderPreview({ state }: { state: string }) {
  return (
    <AuthContextProvider value={STATES[state] ?? STATES["signed-in"]}>
      <SendGateProvider>
        <HomePromptProvider>
          <main className="flex min-h-dvh flex-col px-4 py-5 sm:px-6">
            <HomeTopBar active="home" balanceGd={null} usdPerGd={null} balanceMicro={1_200_000} />
            <div className="mx-auto mt-10 w-full max-w-[920px]">
              <h1 className="display text-[28px]">What will you build?</h1>
              <HomePrompt balanceGd={120} />
            </div>
          </main>
        </HomePromptProvider>
      </SendGateProvider>
    </AuthContextProvider>
  );
}
