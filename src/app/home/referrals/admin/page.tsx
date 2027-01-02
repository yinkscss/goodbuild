import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/home/app-shell";
import { AdminPayouts } from "@/components/referral/admin-payouts";
import { requireSession } from "@/server/auth/http";
import { GOODDROPS_INBOUND_URL } from "@/lib/auth/partner-referrals";
import { PARTNERS } from "@/lib/auth/partners";
import { goodDropsReferralSummary } from "@/server/auth/partner-referral-summary";
import { getDb } from "@/server/db/client";
import { isAdminWallet } from "@/server/settings/mainnet-access";
export const metadata = { title: "Ambassador admin · GoodBuild" };
async function Admin() {
  const session = await requireSession();
  if (!isAdminWallet(session.user.wallet)) notFound();
  const stats = await goodDropsReferralSummary(await getDb());
  return <>
    <section aria-label="Partner referrals" className="mt-6 rounded-card bg-surface p-5 shadow-card">
      <h2 className="text-lg font-bold">GoodDrops referrals</h2>
      <p className="mt-1 text-sm text-grey-600">New GoodBuild accounts from the tagged GoodDrops link, counted from launch. Existing accounts and repeat sign-ins are not counted again.</p>
      <dl className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-block bg-canvas p-3">
          <dt className="text-xs text-grey-600">New accounts</dt>
          <dd className="display mt-1 text-2xl font-bold">{stats.signups.toLocaleString("en-US")}</dd>
        </div>
        <div className="rounded-block bg-canvas p-3">
          <dt className="text-xs text-grey-600">Distinct verified identities</dt>
          <dd className="display mt-1 text-2xl font-bold">{stats.verifiedIdentities.toLocaleString("en-US")}</dd>
        </div>
      </dl>
      <p className="mt-4 break-all text-sm">From GoodDrops: <a href={GOODDROPS_INBOUND_URL} className="text-violet underline">{GOODDROPS_INBOUND_URL}</a></p>
      <p className="mt-1 break-all text-sm">To GoodDrops: <a href={PARTNERS.gooddrops.referralUrl} target="_blank" rel="noopener noreferrer" className="text-violet underline">{PARTNERS.gooddrops.referralUrl}</a></p>
      <p className="mt-2 text-xs text-grey-600">GoodDrops reports signups on its own site. These numbers reflect a public link tag, not proof of partner membership, and do not qualify anyone for rewards.</p>
    </section>
    <AdminPayouts />
  </>;
}
export default function AdminPage() {
  return <AppShell active="home"><h1 className="display text-3xl font-bold">Ambassador payouts</h1><p className="mt-2 text-sm text-grey-600">Accept a request, send the G$, then tell us you sent it. They can then cash out.</p><Suspense fallback={<p>Loading…</p>}><Admin /></Suspense></AppShell>;
}
