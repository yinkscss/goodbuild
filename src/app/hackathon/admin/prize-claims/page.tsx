import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/home/app-shell";
import { PrizeAdmin } from "@/components/hackathon/prize-admin";
import { loadSession } from "@/server/home-data";
import { isAdminWallet } from "@/server/settings/mainnet-access";
import { getDb } from "@/server/db/client";
import { configuredPrizeSender, prizeAdminList } from "@/server/hackathon/prize-claims";
export const metadata={title:"Prize claims · GoodBuild",robots:{index:false}};
export default function PrizeAdminPage(){
  return <AppShell active="settings" width="max-w-[1100px]"><Suspense fallback={<p role="status">Loading prize claims…</p>}><Authorized /></Suspense></AppShell>;
}
async function Authorized(){
  const session=await loadSession();
  if(!isAdminWallet(session.user.wallet)) notFound();
  return <PrizeAdmin initial={await prizeAdminList(await getDb())} senderConfigured={Boolean(configuredPrizeSender())}/>;
}
