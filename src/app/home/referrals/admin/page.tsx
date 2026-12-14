import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/home/app-shell";
import { AdminPayouts } from "@/components/referral/admin-payouts";
import { currentSession } from "@/server/auth/http";
import { isAdminWallet } from "@/server/settings/mainnet-access";
export const metadata = { title: "Ambassador admin · GoodBuild" };
async function Admin() {
  // A Server Component only reads the session (D231): requireSession refreshes it and writes a cookie, which can't happen here.
  const session = await currentSession();
  if (!session || !isAdminWallet(session.user.wallet)) notFound();
  return <AdminPayouts />;
}
export default function AdminPage() {
  return <AppShell active="home"><h1 className="display text-3xl font-bold">Ambassador payouts</h1><p className="mt-2 text-sm text-grey-600">Accept a request, send the G$, then tell us you sent it. They can then cash out.</p><Suspense fallback={<p>Loading…</p>}><Admin /></Suspense></AppShell>;
}
