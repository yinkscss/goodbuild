import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { TopUpForm } from "@/components/ai-credits/top-up-form";
import { AppShell } from "@/components/home/app-shell";
import { buyerWallet, creditsStatus, gatewayState } from "@/server/ai-credits/topup";
import { loadSession } from "@/server/home-data";
import { isAdminWallet } from "@/server/settings/mainnet-access";

export const metadata: Metadata = { title: "AI credits · GoodBuild", robots: { index: false } };

/** Buy the AI that builds people's apps with G$ (D281). Only wallets in ADMIN_WALLETS see it; everyone else gets a 404. */
export default function AiCreditsPage() {
  return (
    <AppShell active="settings" width="max-w-[560px]">
      <p className="eyebrow">Admin</p>
      <h1 className="display mt-3 text-[32px] font-extrabold sm:text-[44px]">AI credits</h1>
      <Suspense fallback={<div className="skeleton mt-8 h-[320px] rounded-card motion-reduce:animate-none" />}>
        <Credits />
      </Suspense>
    </AppShell>
  );
}

async function Credits() {
  const session = await loadSession();
  if (!isAdminWallet(session.user.wallet)) notFound();
  const buyer = buyerWallet();
  const [status, gateway] = await Promise.all([buyer ? creditsStatus(buyer, session.user.wallet as `0x${string}`).catch(() => null) : null, gatewayState()]);
  return <TopUpForm setUp={Boolean(buyer)} status={status} gateway={gateway} />;
}
