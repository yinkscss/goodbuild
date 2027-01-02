import type { Chain, TypedDataDefinition, WalletClient } from "viem";

import type { PartnerId } from "./partners";

/**
 * Provider-agnostic auth contract. UI code only talks to this (via useAuth / useWallet);
 * the Magic implementation lives in ./magic (D22), so swapping providers touches one folder.
 */

export type WalletKind = "embedded" | "external";

/** The external wallets offered in the connect modal (mockup a, plus OKX Wallet, D92). */
export type ExternalWalletId = "metamask" | "minipay" | "okx" | "walletconnect";
/** Valora can be identified in-app, but connects through WalletConnect, not a separate injected rail. */
export type WalletDetectionId = ExternalWalletId | "valora";

export interface Attestation {
  ageOk: boolean;
  notUsPerson: boolean;
}

export interface SessionUser {
  email?: string | null;
  id: string;
  wallet: string;
  walletKind: WalletKind;
  /** For an email wallet: the partner whose Magic app made it (D234). Absent means ours. */
  magicApp?: PartnerId;
  verified: boolean;
  /** What the person asked to be called (D204). Never the email or wallet. Null until they set it. */
  displayName?: string | null;
  /** One of avatar-1..8 (D204), or null for the wallet default picture. */
  avatar?: string | null;
}

export interface WalletState {
  address: `0x${string}`;
  /** Numeric chain id, or null if the wallet didn't report one. */
  chainId: number | null;
  kind: WalletKind;
  /** Stable identifier for the connected external wallet; fee handling must not depend on its display label. */
  externalId?: ExternalWalletId;
  /** e.g. "MetaMask", "Email wallet". */
  label: string;
}

export type AuthPhase =
  | "idle"
  | "sending-code"
  /** Magic emailed a link to approve this browser or phone before it sends the code (device verification). */
  | "awaiting-device"
  | "awaiting-code"
  | "verifying-code"
  | "connecting"
  | "signing"
  | "error";

export interface AuthApi {
  /** False when no auth provider is configured (no Magic publishable key). */
  configured: boolean;
  /** True once the provider and the server session check have settled. */
  ready: boolean;
  /** The server session user. Signed in means this is non-null. */
  user: SessionUser | null;
  /** The wallet currently connected in the browser (may exist without a session). */
  wallet: WalletState | null;
  phase: AuthPhase;
  error: string | null;
  /** Which external wallets appear to be installed (for the "Detected" chip). */
  detected: Partial<Record<WalletDetectionId, boolean>>;
  /**
   * D236: set when the server session ended while the page was open and couldn't be renewed quietly. The sign-in
   * sheet opens by itself, with this email filled in. Cleared on sign-in and sign-out.
   */
  sessionEnded?: { email: string | null } | null;

  /** Emails a one-time code. `via` signs in with the person's wallet from that partner's Magic app instead (D234). */
  sendEmailCode(email: string, via?: PartnerId): Promise<void>;
  /** The partners whose "Continue with ..." row is offered on this deployment (D234, D279). */
  partners?: PartnerId[];
  /** Verifies the OTP; once the embedded wallet exists, signs in with SIWE. */
  verifyEmailCode(code: string, attestation: Attestation): Promise<void>;
  /** Connects an external wallet, then signs in with SIWE. */
  connectWallet(id: ExternalWalletId, attestation: Attestation): Promise<void>;
  /** Sign in with the already-connected wallet. */
  signInWithConnectedWallet(attestation: Attestation): Promise<void>;
  /** Back to the start of the modal (clears errors and OTP state). */
  reset(): void;
  signOut(): Promise<void>;
  /** Merges a saved or optimistic name or picture into the session user, so every screen updates with no refetch (D204). */
  updateProfile(patch: { displayName?: string | null; avatar?: string | null }): void;
  switchChain(chainId: number): Promise<void>;
  /**
   * The wallet the session was signed with, reconnected if the browser lost it (a wallet that loaded late,
   * was locked, or an expired WalletConnect link). May open the wallet. Throws a SignInError with a plain
   * message when it can't: no session, a different account selected, or an email wallet that timed out.
   */
  ensureWallet(): Promise<WalletState>;
  /**
   * A viem wallet client for the connected wallet, the same type for the Magic wallet and
   * every external wallet (D22). Deploy signing goes through this. Throws if no wallet is connected.
   */
  getWalletClient(): Promise<WalletClient>;
  /**
   * Signs one EIP-712 message for another chain (the GoodCash top-up permit on Base, D122): moves the wallet to
   * `chain` if it can, signs, and always moves it back to the chain it was on. A wallet that can't switch signs
   * without switching. Throws if no wallet is connected, the wallet refuses, or the answer isn't a signature.
   */
  signTypedDataOn(chain: Chain, typedData: TypedDataDefinition): Promise<`0x${string}`>;
  /** Only for embedded wallets: opens Magic's key reveal. */
  exportKey?: () => Promise<void>;
}
