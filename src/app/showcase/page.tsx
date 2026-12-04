import { Suspense } from "react";
import { connection } from "next/server";

import { Logo } from "@/components/brand/logo";
import { shortAddress } from "@/lib/format";
import { getDb } from "@/server/db/client";
import { latestShowcase } from "@/server/daily-build/showcase";

export const metadata = { title: "28-day showcase · GoodBuild", description: "Apps and games people shipped on Celo, one a day, in GoodBuild's 28-day build." };

/** The 28-day showcase: what builders chose to show after a day (D197). Public. */
export default function ShowcasePage() {
  return (
    <main className="mx-auto min-h-dvh max-w-[1100px] px-4 py-6 sm:px-8">
      <header className="flex items-center justify-between">
        <Logo href="/" />
      </header>
      <section className="mt-10">
        <p className="eyebrow">28-day showcase</p>
        <h1 className="display mt-2 text-[32px] leading-[.95] font-extrabold text-violet-ink sm:text-[48px]">Shipped on Celo, one a day.</h1>
        <p className="mt-3 max-w-[60ch] text-sm text-grey-600">Every app and game here went live from its builder&apos;s own wallet as part of GoodBuild&apos;s 28-day build.</p>
      </section>
      <Suspense fallback={<div className="mt-8 h-40 animate-pulse rounded-card bg-tint" />}>
        <ShowcaseList />
      </Suspense>
    </main>
  );
}

/** The entries are read per request, inside Suspense, so the page shell still prerenders. */
async function ShowcaseList() {
  await connection();
  const entries = await latestShowcase(await getDb()).catch(() => []);
  return (
    <>
      {entries.length === 0 ? (
        <div className="mt-8 rounded-card bg-surface p-8 text-center shadow-card">
          <p className="font-semibold">Nothing here yet</p>
          <p className="mt-1 text-sm text-grey-600">The first builds show up as soon as people add them.</p>
        </div>
      ) : (
        <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {entries.map((e) => (
            <li key={e.id} className="flex flex-col rounded-card bg-surface p-5 shadow-card">
              <p className="eyebrow">Day {e.day}</p>
              <h2 className="mt-2 text-base font-semibold">{e.name}</h2>
              <p className="mt-1 line-clamp-2 text-sm text-grey-600">{e.description}</p>
              <div className="mt-auto flex items-center justify-between pt-4 text-xs">
                <span className="font-mono text-grey-600">{shortAddress(e.wallet)}</span>
                <a href={e.url} target="_blank" rel="noreferrer" className="rounded-full bg-tint px-3 py-1.5 font-semibold text-violet">
                  Open
                </a>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
