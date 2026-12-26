"use client";

import * as React from "react";

import { CreditsHeldCard } from "@/components/workspace/credits-held";
import { FreeCreditsCard } from "@/components/credits/free-credits-card";
import type { SessionUser } from "@/lib/auth/types";
import { PreviewAuth } from "./header-preview";

const wallet = { address: "0x7a3f9b21e44d0c6a58f2e9d17b3a0c8e5f21c91e" as const, kind: "external" as const, label: "MetaMask" };
const user: SessionUser = { id: "u1", wallet: wallet.address, walletKind: "external", verified: false };

function status(verified: boolean) {
  return {
    policy: "verified",
    verified,
    welcomeDone: false,
    welcomeNeedsVote: true,
    welcomeCredits: 40,
    refillCredits: 10,
    refill: null,
    budgetFull: false,
    refillNeedsUbi: true,
    ubiClaimedToday: null,
    refillBlocked: null,
    refillBelowCredits: 10,
  };
}

/** D231: Home's "Get your free credits". ?credits=unverified | vote. ?credits=held | held-running: D269's chat card. Example data, no network. */
export function CreditsPreview({ state }: { state: string }) {
  const verified = state === "vote";
  // Installed during the first render, before the card's mount effect asks for its status.
  React.useState(() => {
    if (typeof window === "undefined") return false;
    const real = window.fetch;
    window.fetch = async (input, init) => {
      const url = String(input);
      if (url.includes("/api/credits/free")) return new Response(JSON.stringify(status(verified)), { status: 200 });
      if (url.includes("/api/account/goodid")) return new Response(JSON.stringify({ verified, needsVote: verified }), { status: 200 });
      return real(input, init);
    };
    return true;
  });
  if (state.startsWith("held")) {
    return (
      <main className="mx-auto w-full max-w-[420px] px-4 py-8">
        <p className="mb-4 text-[11px] text-grey-400">Example data for design review.</p>
        <div className="rounded-card bg-surface p-3 shadow-card sm:p-5">
          <CreditsHeldCard held={{ projects: ["Weekly Savings Circle"], paused: state === "held" }} prompt="Let members vote to skip a week, and show who voted" />
        </div>
      </main>
    );
  }
  return (
    <PreviewAuth start={{ user: { ...user, verified }, wallet: { ...wallet, chainId: 42220 } }}>
      <main className="mx-auto w-full max-w-[1100px] px-4 py-8 sm:px-6">
        <p className="mb-4 text-[11px] text-grey-400">Example data for design review.</p>
        <div className="mb-8 empty:hidden">
          <FreeCreditsCard welcomeOnly />
        </div>
        <h1 className="display text-[36px] font-extrabold">What are we building today?</h1>
      </main>
    </PreviewAuth>
  );
}
