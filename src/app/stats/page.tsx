import { Suspense } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import { ArrowUpRight, Check, ExternalLink } from "lucide-react";

import { RetryButton } from "@/components/home/retry-button";
import { SiteFooter } from "@/components/landing/site-footer";
import { SiteNav } from "@/components/landing/site-nav";
import { SignupsChart } from "@/components/stats/signups-chart";
import { RowsSkeleton } from "@/components/ui/wait";
import { SITE_URL } from "@/config/site-url";
import { explorerAddressUrl, explorerTxUrl } from "@/lib/deploy/explorer";
import { shortAddress } from "@/lib/format";
import { relativeTime } from "@/lib/home";
import { publishedAppUrl, publishedAppsDomain } from "@/lib/published-host";
import { getPublicStats } from "@/server/stats/cached";
import type { PublicStats } from "@/server/stats/public-stats";

export const metadata: Metadata = {
  title: { absolute: "Open stats · GoodBuild" },
  description: "How many people use GoodBuild, what they build, and every contract deployed to Celo, with links so anyone can check.",
  alternates: { canonical: `${SITE_URL}/stats` },
};

const CONTRACTS_SHOWN = 25;
const fmt = (v: number) => v.toLocaleString("en-US");
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Public, signed-out stats page (D91): our own numbers from the database, and Celo mainnet facts anyone can check on Celoscan. */
export default function StatsPage() {
  return (
    <>
      <SiteNav />
      <main className="mx-auto max-w-[1360px] px-4 sm:px-8">
        <Suspense fallback={<StatsSkeleton />}>
          <Stats />
        </Suspense>
        <SiteFooter />
      </main>
    </>
  );
}

function StatsSkeleton() {
  return (
    <div className="space-y-4">
      <div className="rounded-card bg-surface p-8 shadow-card md:p-12">
        <p className="eyebrow">Open stats</p>
        <h1 className="display mt-3 text-[28px] font-bold sm:text-[40px]">GoodBuild in numbers</h1>
      </div>
      <RowsSkeleton rows={4} label="Loading stats" />
    </div>
  );
}

async function Stats() {
  await connection();
  let stats: PublicStats;
  let requestHost: string | null = null;
  try {
    [stats, requestHost] = await Promise.all([getPublicStats(), headers().then((h) => h.get("host"))]);
  } catch (error) {
    console.error("public stats unavailable", error);
    return (
      <div role="alert" className="flex flex-wrap items-start justify-between gap-4 rounded-card bg-surface p-6 shadow-card">
        <div className="flex items-start gap-3">
          <span className="mt-1.5 size-2 shrink-0 rounded-full bg-danger" aria-hidden />
          <div>
            <p className="text-sm font-medium">We couldn&apos;t load the stats.</p>
            <p className="text-sm text-grey-600">This is usually a brief connection problem.</p>
          </div>
        </div>
        <RetryButton />
      </div>
    );
  }

  const chainId = stats.mainnet.chainId;
  const thisWeek = stats.signupsByWeek.at(-1)?.signups ?? 0;
  const tx = stats.mainnet.transactions;
  const domain = publishedAppsDomain();

  return (
    <div className="space-y-4">
      <section className="flex flex-col justify-between gap-6 rounded-card bg-surface p-8 shadow-card md:flex-row md:items-end md:p-12">
        <div>
          <p className="eyebrow">Open stats</p>
          <h1 className="display mt-3 text-[28px] font-bold sm:text-[40px]">GoodBuild in numbers</h1>
          <p className="mt-4 max-w-xl text-base text-grey-600">
            Who uses GoodBuild and what they make. Everything on Celo is listed below with a link, so you can check it yourself.
          </p>
        </div>
        <div className="flex flex-col items-start gap-2 text-sm md:items-end">
          <span className="text-grey-600">Updated {relativeTime(new Date(stats.generatedAt))}</span>
          <a href="/stats.json" className="font-medium text-violet hover:underline">
            Download the data (JSON)
          </a>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[2.1fr_1fr]">
        <section aria-labelledby="signups-h" className="rounded-card bg-surface p-6 shadow-card md:p-8">
          <p id="signups-h" className="eyebrow">Sign-ups</p>
          <p className="display mt-3 text-[40px] font-extrabold sm:text-[58px]">{fmt(stats.users.total)}</p>
          <p className="text-sm text-grey-600">
            people have signed up · <span className="font-medium text-violet">+{fmt(thisWeek)} this week</span>
          </p>
          <SignupsChart weeks={stats.signupsByWeek} />
        </section>
        <section aria-labelledby="users-h" className="flex flex-col justify-between gap-6 rounded-card bg-surface p-6 shadow-card md:p-8">
          <p id="users-h" className="eyebrow">Our users</p>
          <dl className="grid gap-5">
            <Row label="Signed in this week" value={stats.users.signedInLast7Days} />
            <Row label="Signed in this month" value={stats.users.signedInLast30Days} />
            <Row label="New this month" value={stats.users.newLast30Days} />
            <Row label="Verified with GoodDollar" value={stats.users.goodIdVerified} />
          </dl>
        </section>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile eyebrow="Projects" value={stats.builds.projects} note="Apps people started building" />
        <Tile eyebrow="Builds" value={stats.builds.buildsFinished} note="Times the AI finished a build" />
        <Tile eyebrow="Live apps" value={stats.apps.live} note="Apps published and open to anyone" />
        <Tile eyebrow="Contracts on Celo" value={stats.mainnet.contracts} note={`${fmt(stats.mainnet.contractsSourceChecked)} with source code checked`} />
      </div>

      <section aria-labelledby="tx-h" className="grid gap-6 rounded-card bg-violet p-6 text-white shadow-card md:grid-cols-[1fr_2fr] md:p-8">
        <div>
          <p id="tx-h" className="text-[11px] font-semibold uppercase tracking-[.18em] text-white/70">Transactions on Celo</p>
          <p className="display mt-3 text-[40px] font-extrabold sm:text-[58px]">{fmt(tx.total)}</p>
          <p className="text-sm text-white/70">deploy, upgrade and credit transactions on Celo mainnet</p>
        </div>
        <div className="grid content-end gap-4">
          <dl className="grid gap-4 sm:grid-cols-3">
            <Split label="Contract deploys" value={tx.deploys} />
            <Split label="Contract upgrades" value={tx.upgrades} />
            <Split label="Credit purchases" value={tx.creditPurchases} />
          </dl>
        </div>
      </section>

      <AppUsage usage={stats.mainnet.appUsage} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Funnel funnel={stats.funnel} />
        <Retention retention={stats.retention} />
      </div>

      <section id="verify" aria-labelledby="verify-h" className="scroll-mt-24 rounded-card bg-surface p-6 shadow-card md:p-8">
        <div className="flex flex-col justify-between gap-3 md:flex-row md:items-end">
          <div>
            <p className="eyebrow">Check it yourself</p>
            <h2 id="verify-h" className="display mt-3 text-[24px] font-bold sm:text-[28px]">Every contract on Celo</h2>
          </div>
          <p className="max-w-md text-sm text-grey-600">
            Each one opens on Celoscan, Celo&apos;s public record. The newest {Math.min(CONTRACTS_SHOWN, stats.contracts.length)} are here; the full list is in{" "}
            <a href="/stats.json" className="font-medium text-violet hover:underline">
              the data file
            </a>
            .
          {stats.registry && (
              <>
                {" "}
                Activity is also written to the{" "}
                <a href={explorerAddressUrl(stats.registry.chainId, stats.registry.address)} target="_blank" rel="noreferrer" className="font-medium text-violet hover:underline">
                  GoodBuild Registry
                </a>{" "}
                on Celo, with builders and apps shown only as anonymous codes.
              </>
            )}
          </p>
        </div>
        {stats.contracts.length === 0 ? (
          <p className="mt-6 text-sm text-grey-600">No contracts on Celo mainnet yet.</p>
        ) : (
          <ul className="mt-6 divide-y divide-hairline">
            {stats.contracts.slice(0, CONTRACTS_SHOWN).map((c) => (
              <li key={c.address} className="flex flex-col gap-2 py-4 text-sm md:flex-row md:items-center md:justify-between md:gap-6 md:py-3">
                <div className="min-w-0">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="max-w-full truncate font-medium">{c.name}</span>
                    {c.sourceChecked && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success/10 px-2.5 py-0.5 text-[12px] font-medium text-success">
                        <Check className="size-3" aria-hidden /> Source code checked
                      </span>
                    )}
                  </div>
                  <span className="text-grey-600">
                    {day(c.deployedAt)}
                    {c.usedByOthers !== null && ` · ${c.usedByOthers === 0 ? "not used by others yet" : `used ${fmt(c.usedByOthers)} ${c.usedByOthers === 1 ? "time" : "times"} by others`}`}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-4">
                  <a href={explorerAddressUrl(chainId, c.address)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-[13px] text-violet hover:underline">
                    {shortAddress(c.address)} <ExternalLink className="size-3.5" aria-hidden />
                    <span className="sr-only">(opens Celoscan)</span>
                  </a>
                  <a href={explorerTxUrl(chainId, c.txHash)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[13px] text-grey-600 hover:text-violet">
                    Transaction <ExternalLink className="size-3.5" aria-hidden />
                    <span className="sr-only">(opens Celoscan)</span>
                  </a>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="apps-h" className="rounded-card bg-surface p-6 shadow-card md:p-8">
        <p className="eyebrow">Live apps</p>
        <h2 id="apps-h" className="display mt-3 text-[24px] font-bold sm:text-[28px]">Open them and see</h2>
        {stats.liveApps.length === 0 ? (
          <p className="mt-6 text-sm text-grey-600">No apps published yet.</p>
        ) : (
          <ul className="mt-6 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {stats.liveApps.map((a) => {
              const href = publishedAppUrl(a.slug, requestHost, domain);
              return (
                <li key={a.slug}>
                  <a href={href} target="_blank" rel="noreferrer" className="group flex items-center justify-between gap-3 rounded-block bg-tint px-4 py-3 text-sm transition-colors duration-200 ease-gb hover:bg-violet-soft">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{a.name}</span>
                      <span className="block truncate text-grey-600">{new URL(href).host}</span>
                    </span>
                    <ArrowUpRight className="size-4 shrink-0 text-violet" aria-hidden />
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="how-h" className="rounded-card bg-surface p-6 text-sm text-grey-600 shadow-card md:p-8">
        <p id="how-h" className="eyebrow">How we count</p>
        <ul className="mt-4 grid list-disc gap-2 pl-5 md:grid-cols-2">
          <li>We publish counts only. No names, emails, wallets or amounts.</li>
          <li>Celo figures cover Celo mainnet only, not the test network.</li>
          <li>Transactions are contract deploys (two for an upgradeable contract), upgrades (two each) and credit purchases.</li>
          <li>&quot;Signed in&quot; counts each person once, however often they came back.</li>
          <li>Contracts from projects their owners deleted aren&apos;t counted, though they stay on Celo.</li>
          <li>App use counts successful transactions sent straight to each app&apos;s contract on Celoscan, not its deploy. Calls through another contract aren&apos;t seen, so it&apos;s a floor.</li>
          <li>&quot;Came back&quot; means starting a build, deploying or finishing a 28-day day 7 or more days after signing up.</li>
          <li>Numbers refresh at most every 10 minutes; app use is re-read from Celoscan through the day.</li>
        </ul>
      </section>
    </div>
  );
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-hairline pb-3 last:border-0 last:pb-0">
      <dt className="text-sm text-grey-600">{label}</dt>
      <dd className="display text-[24px] font-bold text-violet">{fmt(value)}</dd>
    </div>
  );
}

function Tile({ eyebrow, value, note }: { eyebrow: string; value: number; note: string }) {
  return (
    <div className="flex min-h-44 flex-col justify-between gap-6 rounded-card bg-surface p-6 shadow-card">
      <p className="eyebrow">{eyebrow}</p>
      <div>
        <p className="display text-[40px] font-extrabold">{fmt(value)}</p>
        <p className="mt-1 text-sm text-grey-600">{note}</p>
      </div>
    </div>
  );
}

function Split({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-sm text-white/70">{label}</dt>
      <dd className="display text-[28px] font-bold">{fmt(value)}</dd>
    </div>
  );
}

function AppUsage({ usage }: { usage: PublicStats["mainnet"]["appUsage"] }) {
  return (
    <section aria-labelledby="usage-h" className="grid gap-6 rounded-card bg-surface p-6 shadow-card md:grid-cols-[1fr_2fr] md:p-8">
      <div>
        <p id="usage-h" className="eyebrow">People using the apps</p>
        {usage ? (
          <>
            <p className="display mt-3 text-[40px] font-extrabold sm:text-[58px]">
              {usage.atLeast && <span className="text-[28px] align-middle">at least </span>}
              {fmt(usage.byOthers.transactions)}
            </p>
            <p className="text-sm text-grey-600">transactions on Celo to apps built here, by wallets other than the builder</p>
          </>
        ) : (
          <p className="mt-3 text-sm text-grey-600">Not counted yet. The first count from Celoscan shows here within the hour.</p>
        )}
      </div>
      {usage && (
        <div className="grid content-end gap-4">
          <dl className="grid gap-4 sm:grid-cols-3">
            <UsageSplit label="Wallets, other than the builder" value={usage.byOthers.wallets} />
            <UsageSplit label="Apps used by someone else" value={usage.byOthers.contractsUsed} />
            <UsageSplit label="All transactions to the apps" value={usage.transactions} />
          </dl>
          <p className="text-xs text-grey-400">
            From {fmt(usage.contractsChecked)} contracts on Celo mainnet, read {relativeTime(new Date(usage.checkedAt))}. Wallets are counted once per app.
          </p>
        </div>
      )}
    </section>
  );
}

function UsageSplit({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-sm text-grey-600">{label}</dt>
      <dd className="display text-[28px] font-bold text-violet">{fmt(value)}</dd>
    </div>
  );
}

function Funnel({ funnel }: { funnel: PublicStats["funnel"] }) {
  const steps = [
    { label: "Signed up", value: funnel.signedUp },
    { label: "Started a project", value: funnel.startedProject },
    { label: "Got a finished build", value: funnel.finishedBuild },
    { label: "Deployed a contract", value: funnel.deployed },
    { label: "Has a live app", value: funnel.liveApp },
  ];
  const top = Math.max(1, funnel.signedUp);
  return (
    <section aria-labelledby="funnel-h" className="rounded-card bg-surface p-6 shadow-card md:p-8">
      <p id="funnel-h" className="eyebrow">From sign-up to live app</p>
      <h2 className="display mt-3 text-[24px] font-bold sm:text-[28px]">How far people get</h2>
      <ol className="mt-6 grid gap-4">
        {steps.map((step) => {
          const pct = Math.round((step.value / top) * 100);
          return (
            <li key={step.label}>
              <div className="flex items-baseline justify-between gap-4 text-sm">
                <span className="font-medium">{step.label}</span>
                <span className="text-grey-600">
                  <b className="font-semibold text-ink">{fmt(step.value)}</b> · {pct}%
                </span>
              </div>
              <div className="mt-1.5 h-2.5 rounded-full bg-tint" aria-hidden>
                <div className="h-full rounded-full bg-violet" style={{ width: `${Math.max(pct, step.value ? 2 : 0)}%` }} />
              </div>
            </li>
          );
        })}
      </ol>
      <p className="mt-4 text-xs text-grey-400">Each step counts people, as a share of everyone who signed up.</p>
    </section>
  );
}

function Retention({ retention }: { retention: PublicStats["retention"] }) {
  const pct = retention.eligible ? Math.round((retention.cameBack / retention.eligible) * 100) : 0;
  const cohorts = retention.cohorts.filter((c) => c.signups > 0);
  const label = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  return (
    <section aria-labelledby="retention-h" className="rounded-card bg-surface p-6 shadow-card md:p-8">
      <p id="retention-h" className="eyebrow">Coming back</p>
      <h2 className="display mt-3 text-[24px] font-bold sm:text-[28px]">Active again a week later</h2>
      {retention.eligible === 0 ? (
        <p className="mt-6 text-sm text-grey-600">Nobody has been signed up for a week yet.</p>
      ) : (
        <>
          <p className="display mt-4 text-[40px] font-extrabold">{pct}%</p>
          <p className="text-sm text-grey-600">
            {fmt(retention.cameBack)} of {fmt(retention.eligible)} people who joined at least a week ago built, deployed or did a 28-day day again 7+ days later.
          </p>
          {cohorts.length > 0 && (
            <table className="mt-6 w-full text-sm">
              <caption className="sr-only">Came back, by sign-up week</caption>
              <thead>
                <tr className="text-left text-grey-600">
                  <th scope="col" className="pb-2 font-medium">Joined week of</th>
                  <th scope="col" className="pb-2 text-right font-medium">Joined</th>
                  <th scope="col" className="pb-2 text-right font-medium">Came back</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {cohorts.map((c) => (
                  <tr key={c.weekStart}>
                    <th scope="row" className="py-2 text-left font-medium">
                      {label(c.weekStart)}
                      {!c.complete && <span className="ml-2 text-xs font-normal text-grey-400">still counting</span>}
                    </th>
                    <td className="py-2 text-right">{fmt(c.signups)}</td>
                    <td className="py-2 text-right">
                      {fmt(c.cameBack)} <span className="text-grey-600">({Math.round((c.cameBack / c.signups) * 100)}%)</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </section>
  );
}
