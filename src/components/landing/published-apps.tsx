import { connection } from "next/server";
import { headers } from "next/headers";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, Gamepad2, Globe, Grid2X2, Palette, Search, Store, Users, Wallet, Wrench } from "lucide-react";

import { SectionHeading } from "@/components/landing/section-heading";
import { publishedAppUrl, publishedAppsDomain } from "@/lib/published-host";
import { getDb } from "@/server/db/client";
import { APP_CATEGORIES, DIRECTORY_PAGE_SIZE, browseApps, categoryLabel, directoryApp, directoryHref, parseDirectoryParams, type AppCategory, type DirectoryApp, type DirectoryParams, type DirectoryRoute } from "@/server/publish/directory";
import { allPublishedApps, latestPublishedApps } from "@/server/publish/showcase";

type ShowcaseApps = Awaited<ReturnType<typeof latestPublishedApps>>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const number = (n: number) => n.toLocaleString("en-NG");
const categoryIcons = {
  games: Gamepad2, money: Wallet, community: Users, shops: Store, tools: Wrench, creative: Palette, websites: Globe, other: Grid2X2,
} satisfies Record<AppCategory, typeof Gamepad2>;
const mobileCategoryNames: Record<AppCategory, string> = { games: "Games", money: "Money", community: "Community", shops: "Shops", tools: "Tools & study", creative: "Creative", websites: "Websites", other: "Other apps" };

async function loadShowcaseData(all = false): Promise<{ apps: ShowcaseApps; requestHost: string | null } | null> {
  try {
    const db = await getDb();
    const [apps, requestHeaders] = await Promise.all([all ? allPublishedApps(db) : latestPublishedApps(db), headers()]);
    return { apps, requestHost: requestHeaders.get("host") };
  } catch (error) {
    console.error("published app showcase unavailable", error);
    return null;
  }
}

function AppCards({ apps, requestHost }: { apps: DirectoryApp[]; requestHost: string | null }) {
  const domain = publishedAppsDomain();
  return (
    <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3" aria-label="Published apps">
      {apps.map(app => {
        const href = publishedAppUrl(app.slug, requestHost, domain);
        const address = new URL(href).host;
        const Icon = categoryIcons[app.category];
        return (
          <li key={app.slug} className="min-w-0">
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              aria-label={`Open ${app.name}, opens in a new tab`}
              className="group flex min-h-[88px] items-center gap-3 rounded-block border border-hairline bg-surface p-3 shadow-card transition-colors hover:border-violet-mist focus-visible:outline-none focus-visible:shadow-focus sm:px-4"
            >
              <span className="flex size-11 shrink-0 items-center justify-center rounded-tip bg-violet-soft text-violet">
                <Icon aria-hidden="true" className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-semibold leading-snug text-violet">{categoryLabel(app.category)}</span>
                <span className="mt-0.5 block line-clamp-2 break-words text-base font-semibold leading-tight">{app.name}</span>
                <span className="mt-0.5 block truncate text-xs text-grey-600" title={address}>{address}</span>
              </span>
              <ArrowUpRight className="size-4 shrink-0 text-grey-600 group-hover:text-violet" aria-hidden="true" />
            </a>
          </li>
        );
      })}
    </ul>
  );
}

function EmptyApps() {
  return (
    <div className="rounded-card bg-surface p-6 shadow-card sm:p-8">
      <h3 className="text-xl font-semibold">No live apps just yet</h3>
      <p className="mt-2 max-w-xl text-sm text-grey-600">Build something useful, then publish it here for people to try.</p>
      <Link href="/#build" className="mt-5 inline-flex rounded-full bg-ink px-5 py-3 text-sm font-medium text-white focus-visible:outline-none focus-visible:shadow-focus">Build the first app</Link>
    </div>
  );
}

function AppDisclaimer() {
  return (
    <p className="mt-4 text-xs text-grey-600">
      Apps are made by users and aren&apos;t reviewed or endorsed by GoodBuild. <Link href="/report" className="text-violet underline-offset-4 hover:underline">Report an app</Link> that looks harmful or breaks the terms.
    </p>
  );
}

function CategoryChips({ params, counts, total, route = "/apps" }: { params?: DirectoryParams; counts?: Record<AppCategory, number>; total?: number; route?: DirectoryRoute }) {
  const categories = [{ id: "all", label: "All apps" } as const, ...APP_CATEGORIES];
  return (
    <nav aria-label="App categories" className="flex flex-wrap gap-2">
      {categories.map(({ id, label }) => {
        const active = params?.category === id;
        const count = id === "all" ? total : counts?.[id];
        // In the directory, don't clutter the category strip with empty types.
        if (params && !active && id !== "all" && count === 0) return null;
        return (
          <Link key={id} href={directoryHref({ ...params, category: id, page: 1 }, route)} prefetch={false}
            aria-current={active ? "page" : undefined}
            className={`inline-flex min-h-10 items-center gap-2 rounded-full border px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:shadow-focus ${active ? "border-violet bg-violet text-white" : "border-hairline bg-surface text-ink hover:bg-violet-soft"}`}
          >
            {label}{count !== undefined && <span className={`text-xs font-medium ${active ? "text-white" : "text-grey-600"}`}>{number(count)}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

function DirectoryPager({ params, pages, label, route }: { params: DirectoryParams; pages: number; label: string; route: DirectoryRoute }) {
  if (pages < 2) return null;
  const control = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-full border border-hairline bg-surface px-3 text-sm font-semibold text-violet hover:bg-tint focus-visible:outline-none focus-visible:shadow-focus";
  return (
    <nav aria-label={label} className="flex shrink-0 flex-wrap items-center gap-2">
      {params.page > 1 ? <Link className={control} aria-label="Previous page" href={directoryHref({ ...params, page: params.page - 1 }, route)} prefetch={false}><ChevronLeft className="size-4" aria-hidden="true" /> <span className="hidden sm:inline">Previous</span></Link> : <span aria-disabled="true" className="flex size-11 items-center justify-center rounded-full bg-tint text-grey-600"><ChevronLeft className="size-4" aria-hidden="true" /></span>}
      <span aria-current="page" className="text-xs font-semibold text-grey-600">Page {number(params.page)} of {number(pages)}</span>
      {params.page < pages ? <Link className={control} aria-label="Next page" href={directoryHref({ ...params, page: params.page + 1 }, route)} prefetch={false}><span className="hidden sm:inline">Next</span> <ChevronRight className="size-4" aria-hidden="true" /></Link> : <span aria-disabled="true" className="flex size-11 items-center justify-center rounded-full bg-tint text-grey-600"><ChevronRight className="size-4" aria-hidden="true" /></span>}
    </nav>
  );
}

/** Request-time read, streamed separately so the landing hero doesn't wait on the database. */
export async function PublishedApps() {
  await connection();
  const data = await loadShowcaseData();
  if (!data) return <ShowcaseUnavailable />;
  const apps = data.apps.map(directoryApp);
  return (
    <section id="apps" aria-labelledby="apps-heading" className="mt-24 scroll-mt-24">
      <SectionHeading id="apps-heading" eyebrow="Made by builders" title="Live apps, built with GoodBuild">
        Try real projects published by the community. Find something useful, fun or inspiring.
      </SectionHeading>
      {apps.length ? (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-semibold text-ink">Recently published</p>
            <Link href="/apps" className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold text-violet hover:bg-tint focus-visible:outline-none focus-visible:shadow-focus">
              Browse all live apps <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
          <AppCards apps={apps} requestHost={data.requestHost} />
          <div className="mt-4 hidden lg:block"><CategoryChips /></div>
        </>
      ) : <EmptyApps />}
      <AppDisclaimer />
    </section>
  );
}

/** Full directory. Only one page of app links is rendered; searches and categories work over the whole live catalogue. */
export async function PublishedAppsDirectory({ searchParams, embedded = false }: { searchParams: SearchParams; embedded?: boolean }) {
  await connection();
  const input = parseDirectoryParams(await searchParams);
  const data = await loadShowcaseData(true);
  if (!data) return <ShowcaseUnavailable fullPage embedded={embedded} />;
  const result = browseApps(data.apps, input);
  const { apps, total, pages, params, counts } = result;
  const offset = (params.page - 1) * DIRECTORY_PAGE_SIZE;
  const route = embedded ? "/stats" : "/apps";
  const sectionId = embedded ? "live-apps" : "apps";
  const Heading = embedded ? "h2" : "h1";
  return (
    <section id={sectionId} aria-labelledby="apps-heading" className={embedded ? "scroll-mt-24 rounded-card bg-surface p-4 shadow-card sm:p-6" : ""}>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2 sm:mb-6 sm:gap-4">
        <div>
          <p className="eyebrow">Made by builders · {number(result.catalogTotal)} live apps</p>
          <Heading id="apps-heading" className={`display mt-2 text-[27px] leading-tight font-bold ${embedded ? "sm:text-[28px]" : "sm:text-[44px]"}`}>Explore live apps.</Heading>
          <p className="mt-2 max-w-xl text-sm text-grey-600 sm:text-base">Find games, tools and other community-made projects.</p>
        </div>
      </div>
      {result.catalogTotal === 0 ? <EmptyApps /> : (
        <>
          <search className="mb-4 rounded-card border border-hairline bg-surface p-3 shadow-card sm:p-5">
            <form key={`${params.q}:${params.category}:${params.sort}:${params.page}`} action={directoryHref({}, route)} method="get" className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,10rem)_minmax(0,10rem)_auto] sm:gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,12rem)_auto]">
              <div className="col-span-2 min-w-0 sm:col-span-1">
                <label htmlFor="app-search" className="mb-1 block text-xs font-semibold text-ink">Search apps</label>
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-grey-600" aria-hidden="true" />
                  <input id="app-search" name="q" type="search" maxLength={100} defaultValue={params.q} placeholder="Name or app link" className="h-11 w-full min-w-0 rounded-tip border border-hairline bg-canvas py-2 pr-3 pl-9 text-sm focus:outline-none focus:shadow-focus" />
                </div>
              </div>
              <div className="min-w-0 lg:hidden">
                <label htmlFor="app-category" className="mb-1 block text-xs font-semibold text-ink">Category</label>
                <select id="app-category" name="category" defaultValue={params.category} className="h-11 w-full rounded-tip border border-hairline bg-canvas px-2 text-sm font-medium focus:outline-none focus:shadow-focus">
                  <option value="all">All apps</option>
                  {APP_CATEGORIES.map(c => <option key={c.id} value={c.id}>{mobileCategoryNames[c.id]}</option>)}
                </select>
              </div>
              <div className="min-w-0">
                <label htmlFor="app-sort" className="mb-1 block text-xs font-semibold text-ink">Sort by</label>
                <select id="app-sort" name="sort" defaultValue={params.sort} className="h-11 w-full rounded-tip border border-hairline bg-canvas px-3 text-sm font-medium focus:outline-none focus:shadow-focus">
                  <option value="newest">Newest</option>
                  <option value="name">A–Z</option>
                </select>
              </div>
              <button type="submit" className="col-span-2 h-11 min-w-[92px] rounded-full bg-violet px-4 text-sm font-semibold text-white hover:bg-violet-ink focus-visible:outline-none focus-visible:shadow-focus sm:col-span-1">Search</button>
            </form>
            <div className="mt-4 hidden lg:block"><CategoryChips params={params} counts={counts} total={result.searchTotal} route={route} /></div>
            <p className="mt-3 text-xs text-grey-600">Categories use starting templates. Unclassified apps are under Other apps.</p>
          </search>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-ink" role="status">{total ? `${number(offset + 1)}–${number(offset + apps.length)} of ${number(total)} apps` : "No matching apps"}{params.category !== "all" ? ` · ${categoryLabel(params.category)}` : ""}</p>
              {params.q && <p className="mt-1 text-xs text-grey-600 break-all">Search: {params.q}</p>}
            </div>
            <DirectoryPager params={params} pages={pages} label="App pages, top" route={route} />
          </div>
          {apps.length ? (
            <>
              <AppCards apps={apps} requestHost={data.requestHost} />
              <div className="mt-4 flex justify-center"><DirectoryPager params={params} pages={pages} label="App pages, bottom" route={route} /></div>
            </>
          ) : (
            <div className="rounded-card bg-surface p-6 text-center shadow-card">
              <p className="font-semibold">No apps match these filters.</p>
              <p className="mt-1 text-sm text-grey-600">Try a different name or choose another category.</p>
              <Link href={directoryHref({}, route)} prefetch={false} className="mt-4 inline-flex rounded-full bg-violet px-4 py-2.5 text-sm font-semibold text-white focus-visible:outline-none focus-visible:shadow-focus">Clear filters</Link>
            </div>
          )}
        </>
      )}
      <AppDisclaimer />
    </section>
  );
}

function ShowcaseUnavailable({ fullPage = false, embedded = false }: { fullPage?: boolean; embedded?: boolean }) {
  return (
    <section id={embedded ? "live-apps" : "apps"} aria-labelledby="apps-heading" className={embedded ? "scroll-mt-24 rounded-card bg-surface p-6 shadow-card" : fullPage ? "" : "mt-24 scroll-mt-24"}>
      <SectionHeading id="apps-heading" eyebrow="Made by builders" title="Live apps, built with GoodBuild">
        The community app list is temporarily unavailable. Please try again later.
      </SectionHeading>
    </section>
  );
}

export function PublishedAppsSkeleton({ fullPage = false, embedded = false }: { fullPage?: boolean; embedded?: boolean }) {
  return (
    <section id={embedded ? "live-apps" : "apps"} aria-labelledby="apps-loading-heading" aria-busy="true" className={embedded ? "scroll-mt-24 rounded-card bg-surface p-6 shadow-card" : fullPage ? "" : "mt-24 scroll-mt-24"}>
      <SectionHeading id="apps-loading-heading" eyebrow="Made by builders" title="Live apps, built with GoodBuild">Loading community apps.</SectionHeading>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" aria-label="Loading published apps">
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i} className="flex min-h-[88px] items-center gap-3 rounded-block bg-surface p-3 shadow-card">
            <div className="size-11 rounded-tip bg-tint" />
            <div className="flex-1 space-y-2"><div className="h-3 w-1/3 rounded-full bg-tint" /><div className="h-4 w-2/3 rounded-full bg-tint" /></div>
          </li>
        ))}
      </ul>
    </section>
  );
}
