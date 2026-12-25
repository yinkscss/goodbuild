import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BankForm } from "@/components/hackathon/bank-form";
import { AppShell } from "@/components/home/app-shell";
import { bankFunding } from "@/server/daily-build/bank";
import { bankSettings, lastLevelCounts } from "@/server/daily-build/bank-store";
import { ngnPerGd } from "@/server/daily-build/price";
import { dailySettings } from "@/server/daily-build/rules";
import { payDeps } from "@/server/daily-build/runtime";
import { getDb } from "@/server/db/client";
import { loadSession } from "@/server/home-data";
import { isAdminWallet } from "@/server/settings/mainnet-access";

export const metadata: Metadata = { title: "Reward bank · GoodBuild", robots: { index: false } };

/** The owner's bank and Level 5 and up pot (D261, D267). Only wallets in ADMIN_WALLETS see it; everyone else gets a 404. */
export default function RewardBankPage() {
  return (
    <AppShell active="settings" width="max-w-[560px]">
      <p className="eyebrow">Daily build admin</p>
      <h1 className="display mt-3 text-[32px] font-extrabold sm:text-[44px]">Reward bank</h1>
      <Suspense fallback={<div className="skeleton mt-8 h-[320px] rounded-card motion-reduce:animate-none" />}>
        <Bank />
      </Suspense>
    </AppShell>
  );
}

async function Bank() {
  const session = await loadSession();
  if (!isAdminWallet(session.user.wallet)) notFound();
  const db = await getDb();
  const s = dailySettings();
  const [settings, funding, price, levelCounts] = await Promise.all([bankSettings(db), bankFunding(db, payDeps(), new Date()).catch(() => null), ngnPerGd(s), lastLevelCounts(db, s)]);
  return <BankForm started={Boolean(settings?.startDay)} bankGd={settings?.bankGd ?? 100_000} potGd={settings?.potGd ?? 0} funding={funding} price={price} capNaira={s.capNaira} levelCounts={levelCounts} />;
}
