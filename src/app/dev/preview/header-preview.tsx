"use client";

import * as React from "react";

import { SendGateProvider } from "@/components/auth/send-gate";
import { HomePrompt, HomePromptProvider } from "@/components/home/home-prompt";
import { ProfileSheet } from "@/components/home/mobile-nav";
import { HomeTopBar } from "@/components/home/top-bar";
import { AuthContextProvider, unconfiguredAuth } from "@/lib/auth/context";
import type { AuthApi, SessionUser } from "@/lib/auth/types";

const wallet = { address: "0x7a3f9b21e44d0c6a58f2e9d17b3a0c8e5f21c91e" as const, kind: "embedded" as const, label: "Email wallet" };
const user: SessionUser = { id: "u1", wallet: wallet.address, walletKind: "embedded", verified: true };
const base: AuthApi = { ...unconfiguredAuth, configured: true, ready: true };
const signedIn: Partial<AuthApi> = { user, wallet: { ...wallet, chainId: 42220 } };
const STATES: Record<string, Partial<AuthApi>> = {
  "signed-out": {},
  "signed-in": signedIn,
  "wrong-network": { user, wallet: { ...wallet, chainId: 1 } },
  // D204: the name and picture. `profile-*` open the phone profile sheet.
  named: { user: { ...user, displayName: "Tobi", avatar: "avatar-3" }, wallet: signedIn.wallet },
  "profile-unnamed": signedIn,
  "profile-named": { user: { ...user, displayName: "Tobi", avatar: "avatar-3" }, wallet: signedIn.wallet },
  "profile-edit-name": { user: { ...user, displayName: "Tobi", avatar: "avatar-3" }, wallet: signedIn.wallet },
  "profile-picker": { user: { ...user, displayName: "Tobi", avatar: "avatar-3" }, wallet: signedIn.wallet },
  "profile-save-fails": { user: { ...user, displayName: "Tobi", avatar: "avatar-3" }, wallet: signedIn.wallet },
};

/** Stands in for PATCH /api/me/profile so the sheet saves (or fails) with no session or database. */
export function useFakeProfileApi(fail: boolean) {
  React.useEffect(() => {
    const real = window.fetch;
    window.fetch = async (input, init) => {
      if (String(input).includes("/api/me/profile") && init?.method === "PATCH") {
        await new Promise((r) => setTimeout(r, 400));
        if (fail) return new Response(JSON.stringify({ error: "internal_error", message: "We couldn't save that. Try again." }), { status: 500 });
        const body = JSON.parse(String(init.body)) as { displayName?: string | null; avatar?: string | null };
        return new Response(JSON.stringify({ displayName: body.displayName ?? null, avatar: body.avatar ?? null }), { status: 200 });
      }
      return real(input, init);
    };
    return () => {
      window.fetch = real;
    };
  }, [fail]);
}

/** A session user held in state, so saving in the preview changes the header like the real thing. */
export function PreviewAuth({ start, children }: { start: Partial<AuthApi>; children: React.ReactNode }) {
  const [u, setU] = React.useState<SessionUser | null>(start.user ?? null);
  const value = React.useMemo<AuthApi>(
    () => ({ ...base, ...start, user: u, updateProfile: (patch) => setU((cur) => (cur ? { ...cur, ...patch } : cur)) }),
    [start, u],
  );
  return <AuthContextProvider value={value}>{children}</AuthContextProvider>;
}

/** D195, D204: the phone header, prompt box and profile sheet, for design review without a session or database. */
export function HeaderPreview({ state }: { state: string }) {
  const start = STATES[state] ?? STATES["signed-in"];
  const sheet = state.startsWith("profile-");
  useFakeProfileApi(state === "profile-save-fails");
  return (
    <PreviewAuth start={start}>
      <SendGateProvider>
        <HomePromptProvider>
          <main className="flex min-h-dvh flex-col px-4 py-5 sm:px-6">
            <HomeTopBar active="home" balanceGd={null} usdPerGd={null} balanceMicro={1_200_000} />
            <div className="mx-auto mt-10 w-full max-w-[920px]">
              <h1 className="display text-[28px]">What will you build?</h1>
              <HomePrompt balanceGd={120} />
            </div>
          </main>
          {sheet && <ProfileSheet open onOpenChange={() => {}} balanceMicro={1_200_000} initial={state === "profile-edit-name" ? "name" : state === "profile-picker" ? "picture" : undefined} />}
        </HomePromptProvider>
      </SendGateProvider>
    </PreviewAuth>
  );
}
