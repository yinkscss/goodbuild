import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AppShell } from "@/components/home/app-shell";
import { XPosts } from "@/components/hackathon/x-posts";
import { getDb } from "@/server/db/client";
import { loadSession } from "@/server/home-data";
import { isAdminWallet } from "@/server/settings/mainnet-access";
import { xPostsOverview } from "@/server/x-posts/run";

export const metadata: Metadata = { title: "Daily X posts · GoodBuild", robots: { index: false } };

type Search = Promise<{ x?: string | string[] }>;

/** The daily X posts (D278): connect, start or stop, and see what goes out next. Only wallets in ADMIN_WALLETS see it; everyone else gets a 404. */
export default function XPostsPage({ searchParams }: { searchParams: Search }) {
  return (
    <AppShell active="settings" width="max-w-[1100px]">
      <h1 className="display text-[32px] font-extrabold sm:text-[44px]">Daily X posts</h1>
      <Suspense fallback={<div className="skeleton mt-8 h-[320px] rounded-card motion-reduce:animate-none" />}>
        <Posts searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}

async function Posts({ searchParams }: { searchParams: Search }) {
  const session = await loadSession();
  if (!isAdminWallet(session.user.wallet)) notFound();
  const { x } = await searchParams;
  return <XPosts data={await xPostsOverview(await getDb())} result={typeof x === "string" ? x : null} />;
}
