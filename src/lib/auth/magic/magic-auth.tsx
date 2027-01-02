"use client";

import * as React from "react";
import { createWalletClient, custom, numberToHex, type EIP1193Provider } from "viem";
import { base, celo, celoSepolia } from "viem/chains";

import { shortAddress } from "../../format";
import { AuthContextProvider } from "../context";
import { detectInstalled, missingWalletMessage, pickInjected as pickInjectedFrom, walletLabel, type Announced, type Injected, type WalletWindow } from "../injected";
import { isCaip25ScopeError, requestMetaMaskAccount, walletConnectMetadata } from "../metamask";
import { emailWalletLabel, isPartner, PARTNER_IDS, PARTNERS, partnerSignInLabel, rememberMagicApp, type MagicApp, type PartnerId, type PartnerKeys } from "../partners";
import { installSessionWatch } from "../session-expiry";
import { capturePartnerReferral, clearPartnerReferral } from "../partner-referrals";
import { SignInError, endSession, fetchSession, parseChainId, signInWithEthereum } from "../session-client";
import type { Attestation, AuthApi, AuthPhase, ExternalWalletId, SessionUser, WalletState } from "../types";
import { switchWalletChain, switchWalletTo, walletClientFor } from "../wallet-client";

/**
 * Auth with Magic (D22): email OTP creates an embedded wallet on Celo; MetaMask and MiniPay (injected),
 * and WalletConnect (Valora and other wallets) are external wallets. Every wallet, embedded or not, is reduced
 * to one EIP-1193 provider, so `getWalletClient()` hands deploy code the same viem client.
 * The session is ours (SIWE, P9); for email wallets the server also checks a Magic DID token.
 */

type Listener = (...args: unknown[]) => void;
/** The slice of Magic's PromiEvent we use. */
interface Handle<T = unknown> extends Promise<T> {
  on(event: string, cb: Listener): Handle<T>;
  emit(event: string, ...args: unknown[]): unknown;
}
interface MagicInstance {
  auth: { loginWithEmailOTP(c: { email: string; showUI: false }): Handle<string | null> };
  user: {
    isLoggedIn(): Promise<boolean>;
    logout(): Promise<boolean>;
    generateIdToken(c: { attachment: string; lifespan: number }): Promise<string>;
    revealEVMPrivateKey(): Promise<boolean>;
  };
  evm: { switchChain(chainId: number): Promise<unknown> };
  rpcProvider: EIP1193Provider;
}

interface Connected {
  provider: EIP1193Provider;
  address: `0x${string}`;
  chainId: number | null;
  kind: "embedded" | "external";
  externalId?: ExternalWalletId;
  label: string;
  /** For an email wallet: the Magic app (and so the Magic instance) it lives in (D234). */
  magicApp?: MagicApp;
}

const LAST_WALLET_KEY = "gb:wallet";
/** How long to wait, once Magic has loaded, before telling the person it is slow. It never cancels the attempt. */
const OTP_SEND_TIMEOUT_MS = 60_000;

/** What the page has heard from wallets (EIP-6963). Finding a wallet in it lives in ../injected.ts. */
const announced = new Map<string, Announced>();
const subscribers = new Set<() => void>();

function listenForWallets() {
  if (typeof window === "undefined") return;
  window.addEventListener("eip6963:announceProvider", (e) => {
    const detail = (e as CustomEvent<Announced>).detail;
    if (!detail?.info?.rdns || !detail.provider) return;
    announced.set(detail.info.rdns, detail);
    subscribers.forEach((f) => f());
  });
  window.dispatchEvent(new Event("eip6963:requestProvider"));
}
if (typeof window !== "undefined") listenForWallets();

const pageWindow = (): WalletWindow | undefined => (typeof window === "undefined" ? undefined : (window as unknown as WalletWindow));

function detectWallets(): AuthApi["detected"] {
  return detectInstalled(announced, pageWindow());
}

async function readAccount(provider: EIP1193Provider, method: "eth_accounts" | "eth_requestAccounts"): Promise<`0x${string}` | null> {
  const accounts = (await provider.request({ method })) as string[] | undefined;
  return (accounts?.[0] as `0x${string}` | undefined) ?? null;
}

async function readChainId(provider: EIP1193Provider): Promise<number | null> {
  try {
    return parseChainId((await provider.request({ method: "eth_chainId" })) as string);
  } catch {
    return null;
  }
}

/** The Magic app a session's email wallet came from. A partner we know counts even when its row is switched off. */
const appOf = (u: SessionUser | null | undefined): MagicApp => (isPartner(u?.magicApp) ? u.magicApp : "own");

/**
 * Celo mainnet is the default network; Celo Sepolia is selectable for testing. Base is only ever used for one
 * signature, the GoodCash top-up permit (D122), and the wallet goes straight back to Celo. Each RPC host must be
 * allowed in the content security policy of the Magic dashboard the key belongs to.
 */
async function createMagic(key: string, withBase: boolean): Promise<MagicInstance> {
  const [{ Magic }, { EVMExtension }] = await Promise.all([import("magic-sdk"), import("@magic-ext/evm")]);
  const evm = new EVMExtension([
    { rpcUrl: celo.rpcUrls.default.http[0], chainId: celo.id, default: true },
    { rpcUrl: celoSepolia.rpcUrls.default.http[0], chainId: celoSepolia.id },
    ...(withBase ? [{ rpcUrl: base.rpcUrls.default.http[0], chainId: base.id }] : []),
  ]);
  return new Magic(key, { extensions: [evm] }) as unknown as MagicInstance;
}

function MagicBridge({ publishableKey, partnerKeys, children }: { publishableKey: string; partnerKeys: PartnerKeys; children: React.ReactNode }) {
  const [user, setUser] = React.useState<SessionUser | null>(null);
  React.useEffect(() => {
    capturePartnerReferral(window.location.search);
  }, []);
  const [sessionChecked, setSessionChecked] = React.useState(false);
  const [phase, setPhase] = React.useState<AuthPhase>("idle");
  const [error, setError] = React.useState<string | null>(null);
  const [conn, setConn] = React.useState<Connected | null>(null);
  /** D236: the server session ended while the page was open. Opens the sign-in sheet, with the email filled in. */
  const [sessionEnded, setSessionEnded] = React.useState<{ email: string | null } | null>(null);
  const [detected, setDetected] = React.useState<AuthApi["detected"]>(() => detectWallets());
  React.useEffect(() => {
    const update = () => setDetected(detectWallets());
    subscribers.add(update);
    // Older injected wallets may become available after mount without an EIP-6963 announcement.
    window.addEventListener("ethereum#initialized", update);
    window.addEventListener("load", update);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    update();
    return () => {
      subscribers.delete(update);
      window.removeEventListener("ethereum#initialized", update);
      window.removeEventListener("load", update);
    };
  }, []);

  /** One Magic instance per app, each made on first use, so normal visitors never load a partner's frame (D234). */
  const magicRef = React.useRef<Partial<Record<MagicApp, Promise<MagicInstance>>>>({});
  /** The Magic app the current email attempt runs against. */
  const otpAppRef = React.useRef<MagicApp>("own");
  const otpRef = React.useRef<Handle<string | null> | null>(null);
  /** Bumped by each email attempt and by reset, so events from an abandoned attempt are ignored. */
  const otpAttemptRef = React.useRef(0);
  const verifyRef = React.useRef<{ resolve: () => void; reject: (e: unknown) => void } | null>(null);
  const wcRef = React.useRef<{ disconnect(): Promise<void> } | null>(null);
  /** The WalletConnect client made to find the session's wallet, kept so it is made once per page. */
  const wcClientRef = React.useRef<(Awaited<ReturnType<typeof initWalletConnect>> & { withQr?: boolean }) | null>(null);
  const connRef = React.useRef<Connected | null>(null);
  React.useEffect(() => {
    connRef.current = conn;
  }, [conn]);

  const getMagic = React.useCallback((app: MagicApp = "own"): Promise<MagicInstance> => {
    if (app === "own") return (magicRef.current.own ??= createMagic(publishableKey, true));
    const key = partnerKeys[app];
    if (!key) return Promise.reject(new SignInError("partner_off", `Signing in with ${PARTNERS[app].name} is switched off right now. Use your email or a wallet.`));
    return (magicRef.current[app] ??= createMagic(key, PARTNERS[app].base));
  }, [publishableKey, partnerKeys]);

  const fail = React.useCallback((e: unknown) => {
    setPhase("error");
    setError(e instanceof SignInError ? e.message : e instanceof Error && e.message ? e.message : "Something went wrong. Try again.");
  }, []);

  /** Follow account and network changes in external wallets. */
  const watch = React.useCallback((provider: EIP1193Provider) => {
    const p = provider as EIP1193Provider & { on?: (e: string, cb: Listener) => void };
    p.on?.("chainChanged", (id) => setConn((c) => (c && c.provider === provider ? { ...c, chainId: parseChainId(id as string) } : c)));
    p.on?.("accountsChanged", (accounts) => {
      const next = (accounts as string[])[0] as `0x${string}` | undefined;
      setConn((c) => (c && c.provider === provider && next ? { ...c, address: next } : c));
    });
  }, []);

  const userRef = React.useRef<SessionUser | null>(null);
  React.useEffect(() => {
    userRef.current = user;
  }, [user]);

  /** The page forgets the ended session and asks to sign in again. The wallet stays connected, so "Continue as" works. */
  const endForSignIn = React.useCallback((u: SessionUser) => {
    userRef.current = null;
    setUser(null);
    setSessionEnded({ email: u.email ?? null });
  }, []);


  /**
   * Find the wallet that signed session `u`. Without `prompt` nothing is shown and a miss returns null (page load).
   * With `prompt` the wallet may open, and a miss throws a plain message (someone pressed Pay or Deploy).
   * A wallet showing a different account than the session's is never used: the server signed quotes for that address.
   */
  const findSessionWallet = React.useCallback(
    async (u: SessionUser, prompt: boolean): Promise<Connected | null> => {
      let found: Connected | null = null;
      if (u.walletKind === "embedded") {
        const app = appOf(u);
        const magic = await getMagic(app);
        if (!(await magic.user.isLoggedIn())) {
          if (prompt)
            throw new SignInError(
              "email_wallet_expired",
              app === "own"
                ? EMAIL_AGAIN
                : `Your ${PARTNERS[app].name} sign-in has timed out. Choose ${partnerSignInLabel(app)} again to carry on. Your account and apps stay the same.`,
            );
          return null;
        }
        const address = await readAccount(magic.rpcProvider, "eth_accounts");
        if (address) found = { provider: magic.rpcProvider, address, chainId: await readChainId(magic.rpcProvider), kind: "embedded", label: emailWalletLabel(app), magicApp: app };
      } else {
        const last = readLastWallet();
        if (last === "walletconnect") {
          // One WalletConnect client per page: making it again on every check upsets its relay. Only a client made
          // with its QR window can show one, so a prompt with no live session makes that one.
          let wc = wcClientRef.current ?? (await initWalletConnect(prompt));
          if (!wc.session && prompt) {
            if (!wcClientRef.current?.withQr) wc = await initWalletConnect(true);
            await wc.connect();
          }
          wcClientRef.current = Object.assign(wc, { withQr: wcClientRef.current?.withQr || prompt });
          const address = wc.accounts?.[0] as `0x${string}` | undefined;
          if (wc.session && address) found = { provider: wc as unknown as EIP1193Provider, address, chainId: wc.chainId ?? null, kind: "external", externalId: "walletconnect", label: "WalletConnect" };
        } else {
          // No remembered wallet (cleared storage, another browser): when asked, try the one wallet that is here.
          const id = last ?? (prompt ? (["minipay", "okx", "metamask"] as const).find((w) => pickInjected(w)) : undefined);
          const injected = id ? pickInjected(id) : undefined;
          const address = injected ? await readAccount(injected, prompt ? "eth_requestAccounts" : "eth_accounts") : null;
          if (id && injected && address) found = { provider: injected, address, chainId: await readChainId(injected), kind: "external", externalId: id, label: walletLabel(id) };
        }
      }
      if (found && !sameAddress(found.address, u.wallet)) {
        if (prompt) throw wrongWalletError(u);
        return null;
      }
      if (found?.label === "WalletConnect") wcRef.current = found.provider as unknown as { disconnect(): Promise<void> };
      if (!found && prompt) throw new SignInError("wallet_unreachable", "We couldn't reach your wallet. Open or unlock it, then try again.");
      return found;
    },
    [getMagic],
  );

  // Restore the session.
  React.useEffect(() => {
    let alive = true;
    fetchSession()
      .catch(() => null)
      .then((u) => {
        if (!alive) return;
        if (u) clearPartnerReferral();
        setUser(u);
        setSessionChecked(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  // Then, quietly, the wallet that signed it. Runs again when a wallet announces itself late (EIP-6963), so a slow
  // extension doesn't leave the page signed in with no wallet.
  const silentRef = React.useRef(false);
  const triedOnceRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!user || connRef.current || silentRef.current) return;
    // Announcements matter only for browser wallets; a WalletConnect or email session is tried once.
    const once = user.walletKind === "embedded" || readLastWallet() === "walletconnect";
    if (once && triedOnceRef.current === user.wallet) return;
    triedOnceRef.current = user.wallet;
    silentRef.current = true;
    findSessionWallet(user, false)
      .then((found) => {
        // Kept even if this effect re-ran meanwhile, unless the person signed out or someone else signed in.
        const now = userRef.current;
        if (!found || connRef.current || !now || !sameAddress(now.wallet, user.wallet)) return;
        watch(found.provider);
        connRef.current = found;
        setConn(found);
      })
      .catch(() => undefined) // reconnected when the person next pays or deploys (ensureWallet)
      .finally(() => {
        silentRef.current = false;
      });
  }, [user, detected, findSessionWallet, watch]);

  /** The session's wallet, ready to sign: the live one, or reconnected now. */
  const restoringRef = React.useRef<Promise<Connected> | null>(null);
  const ensureConnected = React.useCallback(async (): Promise<Connected> => {
    const u = userRef.current;
    const c = connRef.current;
    if (!u) {
      if (c) return c;
      throw new SignInError("no_session", "Connect your wallet first.");
    }
    if (c) {
      if (sameAddress(c.address, u.wallet)) return c;
      throw wrongWalletError(u);
    }
    restoringRef.current ??= findSessionWallet(u, true)
      .catch((e: unknown) => {
        // D236: the email wallet's own sign-in ran out. Ask for the email code again, over the page, instead of
        // sending the person to Disconnect. Their account, apps and credits are untouched.
        // Only while the session is still this wallet's: a newer sign-in must not be ended by an old attempt.
        if (e instanceof SignInError && e.code === "email_wallet_expired" && userRef.current && sameAddress(userRef.current.wallet, u.wallet)) endForSignIn(u);
        throw e;
      })
      .then((found) => {
        const wallet = found as Connected; // with prompt, a miss throws
        watch(wallet.provider);
        connRef.current = wallet;
        setConn(wallet);
        return wallet;
      })
      .finally(() => {
        restoringRef.current = null;
      });
    return restoringRef.current;
  }, [findSessionWallet, watch, endForSignIn]);

  /** SIWE round trip with whatever wallet is connected. */
  const signInWith = React.useCallback(
    async (wallet: Connected, attestation: Attestation) => {
      setPhase("signing");
      const client = walletClientFor(wallet.provider, wallet.address, wallet.chainId);
      // Only our own Magic app can mint a DID token our server checks; a partner's wallet signs SIWE alone (D234).
      const app = wallet.kind === "embedded" ? (wallet.magicApp ?? "own") : undefined;
      const magic = app === "own" ? await getMagic() : null;
      const signed = await signInWithEthereum({
        address: wallet.address,
        walletChainId: wallet.chainId,
        walletKind: wallet.kind,
        magicApp: app,
        attestation,
        sign: (message) => client.signMessage({ account: wallet.address, message }),
        didToken: magic ? (attachment) => magic.user.generateIdToken({ attachment, lifespan: 120 }) : undefined,
      });
      setUser(signed);
      setSessionEnded(null);
      setPhase("idle");
      setError(null);
    },
    [getMagic],
  );

  /**
   * D236: get a session back without asking, when that is possible: an email wallet whose Magic sign-in is still live
   * signs a new sign-in message by itself (the attestation is remembered on the server). Browser wallets would pop up
   * a signature, so they get the sign-in sheet instead. Resolves true when the person is signed in again.
   */
  const resumeSession = React.useCallback(async (): Promise<boolean> => {
    const u = userRef.current;
    if (!u) return false;
    try {
      if (u.walletKind === "embedded") {
        // The Magic app the session's wallet came from: ours (with a DID token) or a partner's (SIWE alone, D234).
        const app = appOf(u);
        const magic = await getMagic(app);
        if (await magic.user.isLoggedIn()) {
          const address = await readAccount(magic.rpcProvider, "eth_accounts");
          if (address && sameAddress(address, u.wallet)) {
            const chainId = await readChainId(magic.rpcProvider);
            const client = walletClientFor(magic.rpcProvider, address, chainId);
            const signed = await signInWithEthereum({
              address,
              walletChainId: chainId,
              walletKind: "embedded",
              magicApp: app,
              attestation: { ageOk: false, notUsPerson: false },
              sign: (message) => client.signMessage({ account: address, message }),
              didToken: app === "own" ? (attachment) => magic.user.generateIdToken({ attachment, lifespan: 120 }) : undefined,
            });
            if (userRef.current && sameAddress(userRef.current.wallet, u.wallet) && sameAddress(signed.wallet, u.wallet)) {
              userRef.current = { ...userRef.current, ...signed };
              setUser((cur) => (cur ? { ...cur, ...signed } : signed));
              return true;
            }
          }
        }
      }
    } catch (error) {
      console.warn("[auth] quiet sign-in didn't work:", (error as Error)?.message);
    }
    if (userRef.current && sameAddress(userRef.current.wallet, u.wallet)) endForSignIn(u);
    return false;
  }, [getMagic, endForSignIn]);

  // D236: one watch for the whole page. A call that finds the session gone gets it back quietly and is retried, or
  // the sign-in sheet opens. A tab left open for days also checks when the person comes back to it.
  // One recovery at a time for the whole page: the API watch and the tab check share it, so two sign-in nonces never
  // race and a failed duplicate can't undo a successful one.
  const recoveringRef = React.useRef<Promise<boolean> | null>(null);
  const recoverOnce = React.useCallback((): Promise<boolean> => {
    recoveringRef.current ??= resumeSession().finally(() => {
      recoveringRef.current = null;
    });
    return recoveringRef.current;
  }, [resumeSession]);
  React.useEffect(() => installSessionWatch({ onExpired: recoverOnce }), [recoverOnce]);
  React.useEffect(() => {
    let last = Date.now();
    const onVisible = () => {
      if (document.visibilityState !== "visible" || !userRef.current || Date.now() - last < 60_000) return;
      last = Date.now();
      // Only a clear "signed out" counts; a network blip or a server error is not the end of a session.
      fetch("/api/auth/session", { cache: "no-store", credentials: "same-origin" })
        .then((res) => (res.status === 401 ? recoverOnce() : undefined))
        .catch(() => undefined);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [recoverOnce]);

  const api: AuthApi = React.useMemo(() => {
    const walletState: WalletState | null = conn ? { address: conn.address, chainId: conn.chainId, kind: conn.kind, externalId: conn.externalId, label: conn.label } : null;
    return {
      configured: true,
      partners: PARTNER_IDS.filter((id) => partnerKeys[id]),
      ready: sessionChecked,
      user,
      wallet: walletState,
      phase,
      error,
      detected,
      sessionEnded,

      async sendEmailCode(email: string, via?: PartnerId) {
        setError(null);
        setPhase("sending-code");
        const attempt = ++otpAttemptRef.current;
        const app: MagicApp = via ?? "own";
        otpAppRef.current = app;
        const current = () => otpAttemptRef.current === attempt;
        // Magic answers with an event or not at all (its sign-in frame blocked or never loaded). So the button doesn't
        // spin forever, say so after a minute, but keep listening: a slow phone may still get there, and a late code
        // must still work (D171). The clock starts once Magic has loaded, and stops while the person approves the device.
        let timer: ReturnType<typeof setTimeout> | undefined;
        const heard = () => clearTimeout(timer);
        /** Ends this attempt with a message, unless it was already replaced or cancelled. */
        const stop = (e: SignInError) => {
          heard();
          if (!current()) return;
          otpAttemptRef.current++;
          otpRef.current?.emit("cancel");
          otpRef.current = null;
          // Someone typing the code is waiting on this; let them go.
          verifyRef.current?.reject(e);
          verifyRef.current = null;
          fail(e);
        };
        const arm = () => {
          heard();
          timer = setTimeout(() => {
            if (!current()) return;
            // A hint, not a cancel: the attempt stays live, and a late answer from Magic still moves on.
            setPhase("error");
            setError("This is taking longer than usual. Keep this open: we'll move on as soon as the code is sent. Or check your connection and try again.");
          }, OTP_SEND_TIMEOUT_MS);
        };
        try {
          const magic = await getMagic(app);
          if (!current()) return;
          const handle = magic.auth.loginWithEmailOTP({ email, showUI: false });
          otpRef.current = handle;
          arm();
          handle.on("email-otp-sent", () => {
            heard();
            if (!current()) return;
            setError(null);
            setPhase("awaiting-code");
          });
          // A known email on a new browser or phone: Magic emails a link to approve this device first, then sends the code.
          const needsApproval = () => {
            heard();
            if (!current()) return;
            setError(null);
            setPhase("awaiting-device");
          };
          handle.on("device-needs-approval", needsApproval);
          handle.on("device-verification-email-sent", needsApproval);
          handle.on("device-approved", () => {
            if (!current()) return;
            setPhase("sending-code");
            arm();
          });
          handle.on("device-verification-link-expired", () =>
            stop(new SignInError("device_link_expired", "The approval link expired. Try again and we'll send a new one.")),
          );
          handle.on("invalid-email-otp", () => verifyRef.current?.reject(new SignInError("otp_invalid", "That code didn't work. Check it and try again.")));
          handle.on("expired-email-otp", () => verifyRef.current?.reject(new SignInError("otp_expired", "That code expired. Go back and request a new one.")));
          handle.on("login-throttled", () => stop(new SignInError("otp_throttled", "Too many attempts. Wait a minute and try again.")));
          handle.on("max-attempts-reached", () => stop(new SignInError("otp_throttled", "Too many attempts. Wait a few minutes and try again.")));
          handle.on("mfa-sent-handle", () =>
            stop(new SignInError("otp_mfa", "This email has an extra sign-in step we can't show here yet. Sign in with a wallet instead, or ask us on the Support page.")),
          );
          handle.then(
            () => verifyRef.current?.resolve(),
            (e: unknown) => {
              heard();
              if (!current()) return;
              verifyRef.current?.reject(e);
              if (!verifyRef.current) fail(new SignInError("otp_send_failed", "We couldn't send the code. Check the address and try again."));
            },
          );
        } catch (e) {
          heard();
          if (current()) fail(e instanceof SignInError ? e : new SignInError("otp_send_failed", "We couldn't send the code. Check the address and try again."));
        }
      },

      async verifyEmailCode(code: string, attestation: Attestation) {
        const handle = otpRef.current;
        if (!handle) return fail(new SignInError("otp_invalid", "Request a new code first."));
        setError(null);
        setPhase("verifying-code");
        try {
          await new Promise<void>((resolve, reject) => {
            verifyRef.current = { resolve, reject };
            handle.emit("verify-email-otp", code);
          });
          verifyRef.current = null;
          const app = otpAppRef.current;
          const magic = await getMagic(app);
          const address = await readAccount(magic.rpcProvider, "eth_accounts");
          if (!address) throw new SignInError("connect_failed", `We couldn't open your ${app === "own" ? "email" : PARTNERS[app].name} wallet. Try again.`);
          const wallet: Connected = { provider: magic.rpcProvider, address, chainId: await readChainId(magic.rpcProvider), kind: "embedded", label: emailWalletLabel(app), magicApp: app };
          setConn(wallet);
          await signInWith(wallet, attestation);
          rememberMagicApp(app);
        } catch (e) {
          verifyRef.current = null;
          // A wrong code can be retried in place; anything else restarts the form.
          if (e instanceof SignInError && e.code === "otp_invalid") {
            setPhase("awaiting-code");
            setError(e.message);
          } else fail(e);
        }
      },

      async connectWallet(id: ExternalWalletId, attestation: Attestation) {
        setError(null);
        setPhase("connecting");
        try {
          let provider: EIP1193Provider | undefined;
          let label = "WalletConnect";
          if (id === "walletconnect") {
            const wc = await initWalletConnect(true);
            await wc.connect();
            wcRef.current = wc;
            provider = wc as unknown as EIP1193Provider;
          } else {
            provider = pickInjected(id);
            label = walletLabel(id);
            if (!provider) throw new SignInError("wallet_missing", missingWalletMessage(id));
          }
          const address = id === "metamask" ? await requestMetaMaskAccount(provider) : await readAccount(provider, "eth_requestAccounts");
          if (!address) throw new SignInError("connect_failed", "The wallet didn't connect. Try again.");
          watch(provider);
          try {
            localStorage.setItem(LAST_WALLET_KEY, id);
          } catch {
            /* private mode */
          }
          const wallet: Connected = { provider, address, chainId: await readChainId(provider), kind: "external", externalId: id, label };
          setConn(wallet);
          await signInWith(wallet, attestation);
        } catch (e) {
          const rejected = (e as { code?: number })?.code === 4001 || /reject|denied|closed|cancel/i.test((e as Error)?.message ?? "");
          const message = isCaip25ScopeError(e)
            ? "MetaMask couldn't finish connecting. Disconnect this site in MetaMask and try again."
            : "The wallet didn't connect. Try again.";
          fail(e instanceof SignInError ? e : new SignInError(rejected ? "user_rejected" : "connect_failed", message));
        }
      },

      async signInWithConnectedWallet(attestation: Attestation) {
        if (!conn) return;
        setError(null);
        try {
          await signInWith(conn, attestation);
        } catch (e) {
          fail(e);
        }
      },

      reset() {
        setError(null);
        setPhase("idle");
        otpAttemptRef.current++;
        otpRef.current?.emit("cancel"); // or Magic keeps waiting on the old email, and the next one queues behind it
        otpRef.current = null;
        verifyRef.current = null;
      },

      async signOut() {
        const embedded = connRef.current?.kind === "embedded" || userRef.current?.walletKind === "embedded";
        const app: MagicApp = connRef.current?.magicApp ?? appOf(userRef.current);
        await endSession();
        setSessionEnded(null);
        setUser(null);
        userRef.current = null;
        connRef.current = null;
        setConn(null);
        try {
          localStorage.removeItem(LAST_WALLET_KEY);
        } catch {
          /* private mode */
        }
        // Logged out of Magic even when the page never got the email wallet back, so the next email starts clean.
        // A partner that is switched off has no Magic to log out of; signing out of GoodBuild still finishes.
        if (embedded) await getMagic(app).then((magic) => magic.user.logout()).catch(() => undefined);
        // Any other Magic frame this page opened is logged out too, so the next sign-in starts clean (D234).
        for (const other of ["own", ...PARTNER_IDS] as const)
          if (other !== app && magicRef.current[other]) await (await magicRef.current[other]).user.logout().catch(() => undefined);
        await wcRef.current?.disconnect().catch(() => undefined);
        wcRef.current = null;
        wcClientRef.current = null;
        triedOnceRef.current = null;
      },

      async switchChain(chainId: number) {
        const c = await ensureConnected();
        if (c.kind === "embedded") await (await getMagic(c.magicApp)).evm.switchChain(chainId);
        else await switchWalletChain(walletClientFor(c.provider, c.address, c.chainId), chainId);
        if (connRef.current === c) connRef.current = { ...c, chainId };
        setConn((cur) => (cur && cur.provider === c.provider ? { ...cur, chainId } : cur));
      },

      async ensureWallet() {
        const c = await ensureConnected();
        return { address: c.address, chainId: c.chainId, kind: c.kind, externalId: c.externalId, label: c.label };
      },

      async getWalletClient() {
        const c = await ensureConnected();
        // Read the live chain so a switch made inside the wallet is respected.
        const chainId = (await readChainId(c.provider)) ?? c.chainId;
        return walletClientFor(c.provider, c.address, chainId);
      },

      async signTypedDataOn(chain, typedData) {
        // The session's own wallet, reconnected if the page lost it (D120); never a different account.
        const conn = await ensureConnected();
        const magic = conn.kind === "embedded" ? await getMagic(conn.magicApp) : null;
        const before = (await readChainId(conn.provider)) ?? conn.chainId;
        let moved = false;
        // Only switch when we know where to come back to.
        if (before !== null && before !== chain.id) {
          try {
            if (magic) await magic.evm.switchChain(chain.id);
            else await switchWalletTo(walletClientFor(conn.provider, conn.address, before), chain);
            moved = true;
          } catch {
            /* a wallet that can't switch signs without switching; if it refuses, the error below says so */
          }
        }
        try {
          const client = createWalletClient({ account: conn.address, chain, transport: custom(conn.provider) });
          const signature = await client.signTypedData({ account: conn.address, ...typedData });
          if (!/^0x[0-9a-fA-F]{130}$/.test(signature)) throw new Error("The wallet didn't return a signature.");
          return signature;
        } finally {
          if (moved && before !== null) {
            // Always back to the chain it was on (Celo), so deploys and balances never run on Base.
            if (magic) await magic.evm.switchChain(before).catch(() => undefined);
            else await conn.provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: numberToHex(before) }] }).catch(() => undefined);
            if (connRef.current === conn) connRef.current = { ...conn, chainId: before };
            setConn((c) => (c && c.provider === conn.provider ? { ...c, chainId: before } : c));
          }
        }
      },

      updateProfile(patch) {
        setUser((u) => (u ? { ...u, ...patch } : u));
        if (userRef.current) userRef.current = { ...userRef.current, ...patch };
      },

      // Only for our own email wallets: a partner's wallet belongs to their Magic app (D234).
      exportKey: conn?.kind === "embedded" && !isPartner(conn.magicApp) ? async () => void (await (await getMagic()).user.revealEVMPrivateKey()) : undefined,
    };
  }, [conn, sessionChecked, user, phase, error, detected, sessionEnded, getMagic, fail, signInWith, watch, ensureConnected, partnerKeys]);

  return <AuthContextProvider value={api}>{children}</AuthContextProvider>;
}

const sameAddress = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const EMAIL_AGAIN = "Your email sign-in has timed out. Sign in with your email again to carry on. Your account and apps stay the same.";

/** An email wallet has no accounts to switch between: another email is signed in to Magic in this browser. */
const wrongWalletError = (u: SessionUser) =>
  u.walletKind === "embedded"
    ? new SignInError("wrong_wallet", "This browser is signed in to a different " + (isPartner(u.magicApp) ? PARTNERS[u.magicApp].name : "email") + " wallet. Choose Disconnect in the top bar, then sign in with your email again. Your account and apps stay the same.")
    : new SignInError("wrong_wallet", `Your wallet has a different account selected. Switch to ${shortAddress(u.wallet)}, the one you signed in with, then try again.`);

function readLastWallet(): ExternalWalletId | null {
  try {
    return localStorage.getItem(LAST_WALLET_KEY) as ExternalWalletId | null;
  } catch {
    return null; // private mode
  }
}

function pickInjected(id: ExternalWalletId | string): Injected | undefined {
  return pickInjectedFrom(id, announced, pageWindow());
}

async function initWalletConnect(showQrModal: boolean) {
  const projectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID;
  if (!projectId) throw new SignInError("wallet_missing", "WalletConnect isn't set up on this deployment (no project id).");
  const { EthereumProvider } = await import("@walletconnect/ethereum-provider");
  const icon = document.querySelector<HTMLLinkElement>('link[rel~="icon"]')?.href;
  return EthereumProvider.init({
    projectId,
    chains: [celo.id],
    // Celo Sepolia only when someone picks the testnet; Base only for the GoodCash top-up permit (D122).
    optionalChains: [celoSepolia.id, base.id],
    rpcMap: { [celoSepolia.id]: celoSepolia.rpcUrls.default.http[0], [celo.id]: celo.rpcUrls.default.http[0], [base.id]: base.rpcUrls.default.http[0] },
    metadata: walletConnectMetadata(window.location.origin, icon),
    showQrModal,
  });
}

/** One object for every render, so the sign-in functions stay the same between renders. */
const NO_PARTNERS: PartnerKeys = {};

/** Magic + external wallets on Celo (default) and Celo Sepolia. */
export function MagicAuthProvider({ publishableKey, partnerKeys = NO_PARTNERS, children }: { publishableKey: string; partnerKeys?: PartnerKeys; children: React.ReactNode }) {
  return (
    <MagicBridge publishableKey={publishableKey} partnerKeys={partnerKeys}>
      {children}
    </MagicBridge>
  );
}
