import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AppShell } from "@/components/home/app-shell";
import { FollowClaimActions } from "@/components/hackathon/follow-claim-actions";
import { shortAddress } from "@/lib/format";
import { getDb } from "@/server/db/client";
import { listFollowClaims } from "@/server/daily-build/follow";
import { loadSession } from "@/server/home-data";
import { isAdminWallet } from "@/server/settings/mainnet-access";

export const metadata: Metadata = { title: "X claims · GoodBuild", robots: { index: false } };

const when = (d: Date) => d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" });

/** The owner's review of X screenshots the model couldn't settle: follows (D209) and daily share posts (D216). Only wallets in ADMIN_WALLETS see it; everyone else gets a 404. */
export default function FollowClaimsPage() {
  return (
    <AppShell active="settings" width="max-w-[900px]">
      <p className="eyebrow">Daily build admin</p>
      <h1 className="display mt-3 text-[32px] font-extrabold sm:text-[44px]">X claims</h1>
      <Suspense fallback={<div className="skeleton mt-8 h-[320px] rounded-card motion-reduce:animate-none" />}>
        <Claims />
      </Suspense>
    </AppShell>
  );
}

async function Claims() {
  const session = await loadSession();
  if (!isAdminWallet(session.user.wallet)) notFound();
  const claims = await listFollowClaims(await getDb());
  if (claims.length === 0) return <p className="mt-8 text-sm text-grey-600">Nothing waiting, nothing rejected.</p>;
  return (
    <ul className="mt-8 grid grid-cols-1 gap-3">
      {claims.map((c) => (
        <li key={c.id} className="min-w-0 rounded-card bg-surface p-4 shadow-card">
          <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <p className="min-w-0 truncate text-sm font-semibold">
              <span className="text-violet">{c.kind === "share_x" ? "Shared a post" : "Followed"}</span> · {c.name ?? "No name"} <span className="font-normal text-grey-600">· {shortAddress(c.wallet)}</span>
            </p>
            <p className="text-xs text-grey-600">
              {c.status === "pending" ? "Waiting" : "Rejected"} · {when(c.createdAt)} · {c.attemptsToday} of 3 tries today
            </p>
          </div>
          <p className="mt-2 break-words text-xs text-grey-600">Model said: {c.verdict ?? "nothing"}</p>
          {c.status === "pending" && (
            <div className="mt-3 grid gap-3">
              {c.hasImage ? (
                // eslint-disable-next-line @next/next/no-img-element -- a private, admin-only route; next/image can't fetch it
                <img src={`/api/daily/follow-claims/${c.id}/image`} alt="Their screenshot" className="max-h-[420px] w-full rounded-[16px] bg-canvas object-contain" />
              ) : (
                <p className="text-xs text-grey-600">The picture has been deleted (14 days).</p>
              )}
              <FollowClaimActions id={c.id} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
