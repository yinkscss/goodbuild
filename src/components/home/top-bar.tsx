"use client";

import Link from "next/link";
import { Banknote } from "lucide-react";

import { DEFAULT_EXPECTED_CHAIN_ID, WalletButton } from "@/components/auth/wallet-button";
import { AddCredits } from "@/components/credits/add-credits";
import { CreditsPill } from "@/components/home/credits-pill";
import { MobileTopBar } from "@/components/home/mobile-nav";
import { CASH_OUT_HREF, openCashOut, type NavKey } from "@/components/home/nav";
import { useAuth, useWallet } from "@/lib/auth/context";
import { chainName } from "@/lib/format";

/** Network badge: green dot and the open project's chain (Celo Sepolia where there is no project), never a global flag. */
export function NetworkBadge({ chainId: expected = DEFAULT_EXPECTED_CHAIN_ID }: { chainId?: number }) {
  const { wallet } = useWallet();
  const onExpected = !wallet || wallet.chainId === null || wallet.chainId === expected;
  if (!onExpected) return null; // the wallet pill shows "Switch to …" instead
  return (
    <div className="hidden items-center gap-2 rounded-full bg-surface px-3.5 py-2 text-xs font-semibold shadow-card sm:flex">
      <span className="size-2 rounded-full bg-success" aria-hidden />
      {chainName(expected)}
    </div>
  );
}

/** Home top bar: on a phone, menu, logo and your picture (D195); from `lg` up, credits pill, network badge, account pill. */
export function HomeTopBar({ balanceGd, usdPerGd, balanceMicro = null, active, daily = null }: { balanceGd: number | null; usdPerGd: number | null; balanceMicro?: number | null; active?: NavKey; daily?: { streak: number } | null }) {
  const signedIn = Boolean(useAuth().user);
  return (
    <>
      <MobileTopBar active={active} balanceMicro={balanceMicro} daily={daily} />
      <div className="hidden items-center justify-end gap-3 lg:flex">
        {daily && signedIn && (
          <Link href={CASH_OUT_HREF} onClick={openCashOut} className="inline-flex items-center gap-2 rounded-full bg-surface px-4 py-2 text-sm font-semibold text-violet shadow-card outline-none focus-visible:shadow-focus">
            <Banknote className="size-4" aria-hidden />
            Cash out
          </Link>
        )}
        <CreditsPill balanceGd={balanceGd} usdPerGd={usdPerGd} balanceMicro={balanceMicro} />
        {signedIn && <AddCredits className="!px-4 !py-2" />}
        <NetworkBadge />
        <WalletButton showNetwork={false} />
      </div>
    </>
  );
}
