"use client";

import dynamic from "next/dynamic";

import { useAuth } from "@/lib/auth/context";

const QuietCheckIn = dynamic(() => import("./quiet-check-in").then((m) => m.QuietCheckIn), { ssr: false });

/** On every page, but downloaded only by verified people with an email wallet, the only ones it is for (D276). */
export function QuietCheckInSlot() {
  const { user } = useAuth();
  return user?.verified && user.walletKind === "embedded" ? <QuietCheckIn /> : null;
}
