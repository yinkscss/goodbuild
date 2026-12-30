"use client";

import * as React from "react";

import { ConnectModal } from "@/components/auth/connect-modal";
import { WalletButton } from "@/components/auth/wallet-button";
import { Logo } from "@/components/brand/logo";
import { AuthContextProvider, unconfiguredAuth } from "@/lib/auth/context";
import type { AuthApi, AuthPhase } from "@/lib/auth/types";

const noop = async () => {};
const base: AuthApi = { ...unconfiguredAuth, configured: true, ready: true, detected: { metamask: true }, partners: ["gooddrops", "goodcash"], reset: () => {} };
const wallet = { address: "0x7a3c91d0b5e2f4a6c8e0d2b4f6a8c0e2d4b6e41c" as const, kind: "external" as const, label: "MetaMask" };
const user = { id: "u1", wallet: wallet.address, walletKind: "external" as const, verified: false };

const STATES: Record<string, AuthApi> = {
  modal: base,
  "one-partner": { ...base, partners: ["gooddrops"], detected: {} },
  "no-partner": { ...base, partners: [], detected: {} },
  device: { ...base, phase: "awaiting-device" },
  ended: { ...base, sessionEnded: { email: "ada@example.com" } },
  code: { ...base, phase: "awaiting-code" },
  connecting: { ...base, phase: "connecting" },
  error: { ...base, phase: "error", error: "You cancelled the signature in your wallet." },
  connected: { ...base, user, wallet: { ...wallet, chainId: 11142220 } },
  "wrong-network": { ...base, user, wallet: { ...wallet, chainId: 1 } },
};

export function AuthPreview({ state }: { state: string }) {
  const start = STATES[state] ?? base;
  const [phase, setPhase] = React.useState<AuthPhase>(start.phase);
  // Clicks through to the code step and back, without Magic.
  const auth: AuthApi = {
    ...start,
    phase,
    sendEmailCode: async () => setPhase("awaiting-code"),
    reset: () => setPhase("idle"),
    verifyEmailCode: noop,
    connectWallet: noop,
  };
  const showModal = !["connected", "wrong-network"].includes(state);
  return (
    <AuthContextProvider value={auth}>
      <header className="mx-auto flex h-20 max-w-[1360px] items-center justify-between px-8">
        <Logo />
        <WalletButton />
      </header>
      <ConnectModal open={showModal} onOpenChange={() => {}} reason="send" />
    </AuthContextProvider>
  );
}
