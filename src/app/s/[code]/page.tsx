import { Suspense } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { ArrowUpRight } from "lucide-react";

import { SiteFooter } from "@/components/landing/site-footer";
import { SiteNav } from "@/components/landing/site-nav";
import { RemixAction, SharePreview } from "@/components/share/share-actions";
import { publishedAppUrl, publishedAppsDomain } from "@/lib/published-host";
import { sharePath, shareCardText } from "@/lib/share";
import { currentSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { loadShared } from "@/server/share";
import { cachedShareCard } from "@/server/share-card";

/**
 * The link preview in WhatsApp, X and Telegram names the app and its creator (D243). Chat-app crawlers get it in
 * the <head> (next.config's htmlLimitedBots); browsers get it streamed. A stopped link falls back to a generic card.
 */
export async function generateMetadata({ params }: { params: Promise<{ code: string }> }): Promise<Metadata> {
  const { code } = await params;
  const { title, description } = shareCardText(await cachedShareCard(code));
  return {
    title,
    description,
    robots: { index: false },
    openGraph: { title, description, url: sharePath(code), type: "website", siteName: "GoodBuild" },
    twitter: { card: "summary_large_image", title, description },
  };
}

/** A shared project (D238): what it is, who made it, try it, and one button to remix it. Works signed out. */
export default function SharedProjectPage({ params }: { params: Promise<{ code: string }> }) {
  return (
    <>
      <SiteNav />
      <main className="mx-auto max-w-[1360px] px-4 sm:px-8">
        <Suspense fallback={<div className="skeleton h-[560px] rounded-card motion-reduce:animate-none" aria-busy="true" aria-label="Loading" />}>
          <Shared params={params} />
        </Suspense>
        <SiteFooter />
      </main>
    </>
  );
}

async function Shared({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const session = await currentSession();
  const shared = await loadShared(await getDb(), code, session?.user.id ?? null);
  if (!shared) notFound();
  const host = (await headers()).get("host");
  const liveUrl = shared.publishedSlug ? publishedAppUrl(shared.publishedSlug, host, publishedAppsDomain()) : null;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
      <section aria-label="Preview" className="order-2 rounded-card bg-surface p-4 shadow-card sm:p-6 lg:order-1">
        <SharePreview code={shared.code} name={shared.name} />
      </section>
      <section className="order-1 flex flex-col justify-between gap-8 rounded-card bg-surface p-6 shadow-card sm:p-8 lg:order-2">
        <div>
          <p className="eyebrow">{shared.isGame ? "Shared game" : "Shared app"}</p>
          <h1 className="display mt-3 text-[28px] leading-[.95] font-extrabold break-words text-violet-ink sm:text-[40px]">{shared.name}</h1>
          <p className="mt-4 text-sm text-grey-600">{shared.creator ? `Built by ${shared.creator} on GoodBuild.` : "Built on GoodBuild."}</p>
          {shared.remixOf && (
            <p className="mt-3 inline-flex rounded-full bg-tint px-3.5 py-1.5 text-[13px] font-medium text-violet">
              {shared.remixOf.code ? (
                <a href={sharePath(shared.remixOf.code)} className="underline-offset-4 hover:underline">
                  Remixed from {shared.remixOf.name}
                </a>
              ) : (
                <>Remixed from {shared.remixOf.name}</>
              )}
              {shared.remixOf.creator ? ` by ${shared.remixOf.creator}` : ""}
            </p>
          )}
          {shared.remixCount > 0 && (
            <p className="mt-6">
              <span className="display text-[40px] leading-none font-extrabold text-violet">{shared.remixCount}</span>
              <span className="ml-2 text-sm text-grey-600">{shared.remixCount === 1 ? "remix so far" : "remixes so far"}</span>
            </p>
          )}
        </div>
        <div className="space-y-5">
          <RemixAction code={shared.code} ownProjectId={shared.ownProjectId} />
          {liveUrl && (
            <a href={liveUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm font-medium text-violet underline-offset-4 hover:underline">
              Open the live app <ArrowUpRight className="size-4" aria-hidden />
            </a>
          )}
          <p className="text-xs text-grey-600">Each app is made by its builder, not by GoodBuild. 18+ · Not open to US persons.</p>
        </div>
      </section>
    </div>
  );
}
