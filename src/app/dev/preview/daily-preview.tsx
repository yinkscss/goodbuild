"use client";

import { SendGateProvider } from "@/components/auth/send-gate";
import { DailyHome } from "@/components/daily/daily-home";
import { TodayBuildCard } from "@/components/daily/today-card";
import type { DailyJson } from "@/components/daily/use-daily";
import { HomeTopBar } from "@/components/home/top-bar";
import { AuthContextProvider, unconfiguredAuth } from "@/lib/auth/context";
import type { AuthApi } from "@/lib/auth/types";

const wallet = { address: "0x7a3f9b21e44d0c6a58f2e9d17b3a0c8e5f21c91e" as const, kind: "embedded" as const, label: "Email wallet" };
const auth: AuthApi = { ...unconfiguredAuth, configured: true, ready: true, user: { id: "u1", wallet: wallet.address, walletKind: "embedded", verified: true }, wallet: { ...wallet, chainId: 42220 } };

/** Example data only (marked as such): the two pilot products, three days done. */
export const DATA: DailyJson = {
  status: {
    enabled: true,
    verified: true,
    rewardsOn: true,
    streak: 2,
    nextDay: 3,
    doneToday: false,
    todayNaira: 350,
    earnedGd: 3_142,
    cashOutMinNaira: 1000,
    completed: [
      { day: 1, projectId: null, gdDay: "2026-12-02", deployed: null },
      { day: 2, projectId: null, gdDay: "2026-12-03", deployed: null },
    ],
  },
  products: [
    { id: "class-poll", day: 3, kind: "app", name: "Class Poll", tagline: "Settle the class group chat in one ballot.", image: "/daily/class-poll.png", sentence: "A poll called {name} that asks {question} with the choices {options}, in {accent}.", slots: [
      { key: "name", label: "Poll name", default: "Class Poll" },
      { key: "question", label: "Question", default: "Where should we hold Saturday’s group read?" },
      { key: "options", label: "Three choices", default: "Main library · Faculty common room · Central courtyard" },
      { key: "accent", label: "Accent colour", default: "#20604b" },
    ] },
    { id: "brick-breaker", day: 4, kind: "game", name: "After the Bell", tagline: "Clear the desk before the next paper lands.", image: "/daily/brick-breaker.png", sentence: "A brick breaker called {name} where you break {papers}, in {accent}.", slots: [
      { key: "name", label: "Game name", default: "After the Bell" },
      { key: "papers", label: "What to break", default: "Exam papers" },
      { key: "accent", label: "Accent colour", default: "#f6a65f" },
    ] },
  ],
};

/** D197: the 28-day build screens for design review, with example data and no database. */
export function DailyPreview({ state }: { state: string }) {
  const body =
    state === "home" ? (
      <div className="mx-auto w-full max-w-[920px]">
        <h1 className="display mt-8 text-[36px] font-extrabold">What are we building today?</h1>
        <TodayBuildCard initial={DATA} />
      </div>
    ) : (
      <div className="mx-auto mt-8 w-full max-w-[1100px]">
        <DailyHome
          initial={DATA}
          preview={state === "day" ? { open: 3 } : state === "reward" ? { open: 3, result: { projectId: "00000000-0000-0000-0000-000000000000", streak: 3, naira: 350, url: "https://class-poll-7k2q.goodbuildit.xyz", reward: { status: "confirmed", amountGd: 2161 } } } : undefined}
        />
      </div>
    );
  return (
    <AuthContextProvider value={auth}>
      <SendGateProvider>
        <main className="flex min-h-dvh flex-col px-4 py-5 sm:px-6">
          <HomeTopBar active="daily" daily={{ streak: 2 }} balanceGd={null} usdPerGd={null} balanceMicro={1_200_000} />
          <p className="mx-auto mt-3 w-full max-w-[1100px] text-[11px] text-grey-400">Example data for design review.</p>
          {body}
        </main>
      </SendGateProvider>
    </AuthContextProvider>
  );
}
