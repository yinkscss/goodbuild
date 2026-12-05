"use client";

import { SendGateProvider } from "@/components/auth/send-gate";
import { DailyHome } from "@/components/daily/daily-home";
import { HomeTopBar } from "@/components/home/top-bar";
import type { AuthApi, SessionUser } from "@/lib/auth/types";
import { DATA } from "./daily-preview";
import { PreviewAuth, useFakeProfileApi } from "./header-preview";

const wallet = { address: "0x7a3f9b21e44d0c6a58f2e9d17b3a0c8e5f21c91e" as const, kind: "embedded" as const, label: "Email wallet" };
const user: SessionUser = { id: "u1", wallet: wallet.address, walletKind: "embedded", verified: true };
const START: Record<string, Partial<AuthApi>> = {
  arrive: { user, wallet: { ...wallet, chainId: 42220 } },
  day: { user, wallet: { ...wallet, chainId: 42220 } },
  named: { user: { ...user, displayName: "Tobi", avatar: "avatar-3" }, wallet: { ...wallet, chainId: 42220 } },
  fails: { user, wallet: { ...wallet, chainId: 42220 } },
};

/** D204: the "What should we call you?" question on the 28-day build. ?onboard=arrive | day | named | fails. */
export function OnboardPreview({ state }: { state: string }) {
  const start = START[state] ?? START.arrive;
  useFakeProfileApi(state === "fails");
  return (
    <PreviewAuth start={start}>
      <SendGateProvider>
        <main className="flex min-h-dvh flex-col px-4 py-5 sm:px-6">
          <HomeTopBar active="daily" daily={{ streak: 2 }} balanceGd={null} usdPerGd={null} balanceMicro={1_200_000} />
          <p className="mx-auto mt-3 w-full max-w-[1100px] text-[11px] text-grey-400">Example data for design review.</p>
          <div className="mx-auto mt-8 w-full max-w-[1100px]">
            <DailyHome initial={DATA} preview={state === "day" ? { open: 3 } : undefined} />
          </div>
        </main>
      </SendGateProvider>
    </PreviewAuth>
  );
}
