import { Suspense } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { ArrowUpRight } from "lucide-react";

import { FriendSteps } from "@/components/grow/friend-steps";
import { SiteFooter } from "@/components/landing/site-footer";
import { SiteNav } from "@/components/landing/site-nav";
import { publishedAppUrl, publishedAppsDomain } from "@/lib/published-host";
import { getDb } from "@/server/db/client";
import { appForFriends } from "@/server/daily-build/grow";

type Params = { params: Promise<{ slug: string }> };

/** The WhatsApp / X / Telegram preview names the app and the builder who asked. */
export async function generateMetadata({ params }: Params): Promise<Metadata> {
  await connection();
  const app = await appForFriends(await getDb(), (await params).slug).catch(() => null);
  const title = app ? `Help ${app.builderName ?? "a builder"} grow ${app.name}` : "Help a GoodBuild builder";
  const description = "Open the app, verify with GoodDollar and count as a real user. It takes two minutes.";
  return { title, description, robots: { index: false }, openGraph: { title, description, type: "website", siteName: "GoodBuild" }, twitter: { card: "summary", title, description } };
}

/** D258: the page a builder shares for the Grow quest. Try the app, then three steps and one tap to count as their friend. */
export default function FriendPage({ params }: Params) {
  return (
    <>
      <SiteNav />
      <main className="mx-auto max-w-[1100px] px-4 sm:px-8">
        <Suspense fallback={<div className="skeleton h-[560px] rounded-card motion-reduce:animate-none" aria-busy="true" aria-label="Loading" />}>
          <Friend params={params} />
        </Suspense>
        <SiteFooter />
      </main>
    </>
  );
}

async function Friend({ params }: Params) {
  await connection();
  const { slug } = await params;
  const app = await appForFriends(await getDb(), slug);
  if (!app) notFound();
  const liveUrl = publishedAppUrl(app.slug, (await headers()).get("host"), publishedAppsDomain());
  const builder = app.builderName ?? "A GoodBuild builder";
  return (
    <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_420px]">
      <section className="flex flex-col items-start gap-6 self-start rounded-card bg-surface p-6 shadow-card sm:p-8">
        <div>
          <p className="eyebrow">A friend asked for your help</p>
          <h1 className="display mt-3 text-[28px] leading-[.95] font-extrabold break-words text-violet-ink sm:text-[40px]">{app.name}</h1>
          <p className="mt-4 text-sm text-grey-600">{builder} built this app on GoodBuild and is growing it. Try it, then count as one of its real users.</p>
        </div>
        <a href={liveUrl} target="_blank" rel="noreferrer" className="inline-flex w-fit items-center gap-2 rounded-full bg-violet px-5 py-3 text-sm font-medium text-white outline-none focus-visible:shadow-focus">
          Open {app.name} <ArrowUpRight className="size-4" aria-hidden />
        </a>
      </section>
      <section aria-label="Count as a friend" className="rounded-card bg-surface p-6 shadow-card sm:p-8">
        <h2 className="text-lg font-semibold">Help {builder} in two minutes</h2>
        <div className="mt-4">
          <FriendSteps slug={app.slug} appName={app.name} builder={builder} />
        </div>
      </section>
    </div>
  );
}
