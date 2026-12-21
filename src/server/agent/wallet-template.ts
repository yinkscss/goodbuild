/**
 * The wallet layer every generated app gets (D36). GoodBuild owns these files: the builder can't
 * edit them (checks.ts pathProblem), and every turn and every publish writes the current copy
 * (withCurrentWalletHelpers), like the data helpers (D34).
 *
 * - src/lib/goodbuild/wallet.ts: EIP-6963 discovery (plus the old window.ethereum as a fallback),
 *   MiniPay detection, connect, restore, disconnect and chain switching.
 * - src/lib/goodbuild/walletChooser.tsx: the small "Connect a wallet" dialog.
 * - src/lib/goodbuild/walletConnect.tsx: a stand-in in the project. Publishing swaps in the real
 *   WalletConnect module (src/server/publish/walletconnect-module.ts) as a lazily loaded chunk, so the
 *   Sandpack preview never bundles WalletConnect and published apps only download it when a visitor
 *   picks it.
 *
 * Sources are String.raw so regexes keep their backslashes; they must not contain backticks or "${".
 */

import { createHash } from "node:crypto";

import { goodDollarAddress } from "@/config/gooddollar";
import { STABLECOINS } from "@/config/stablecoins";
import { LIVE, LIVE_PATH } from "./live-template";

export const WALLET_DIR = "src/lib/goodbuild/";

const WALLET = String.raw`/**
 * Written by GoodBuild: how this app finds and connects wallets. Don't edit it, and don't read
 * window.ethereum yourself: use connectWallet / writeContract (src/lib/chain.ts), useWallet
 * (src/lib/useWallet.ts) and ConnectButton.
 *
 * Browser wallets are found with EIP-6963, so several extensions can live side by side and the
 * visitor picks one. MiniPay connects on its own, with no list. Phone wallets (MetaMask, Valora and
 * others) connect with WalletConnect once the app is published: a QR code on a computer, a button per
 * wallet on a phone. The preview offers browser wallets only.
 */
import type { Address, EIP1193Provider } from "viem";
import { celo, celoSepolia } from "viem/chains";
import { markChanged } from "./live";
import { openWalletChooser } from "./walletChooser";

/** Written by GoodBuild for this project's target network. */
export const appChain = celoSepolia;

export interface WalletInfo {
  /** "minipay", "walletconnect", "injected", or the wallet's EIP-6963 rdns such as "io.metamask". */
  id: string;
  name: string;
  /** A data:image/ or https: URL, or null. */
  icon: string | null;
  kind: "injected" | "walletconnect";
}

export interface WalletState {
  account: Address | null;
  wallet: WalletInfo | null;
  connecting: boolean;
  /** The network the wallet is on (a chain id), once it is known. */
  chainId: number | null;
}

export class WalletError extends Error {
  code: string | number;
  constructor(code: string | number, message: string) {
    super(message);
    this.code = code;
  }
}

type Handler = (...args: never[]) => void;
type Provider = EIP1193Provider & {
  isMiniPay?: boolean;
  isMetaMask?: boolean;
  isOkxWallet?: boolean;
  isOKExWallet?: boolean;
  accounts?: string[];
  on?: (event: string, handler: Handler) => void;
  removeListener?: (event: string, handler: Handler) => void;
  disconnect?: () => Promise<void>;
};
type Announced = { info: WalletInfo; provider: Provider };

const STORAGE_KEY = "goodbuild-wallet";
const MINIPAY: WalletInfo = { id: "minipay", name: "MiniPay", icon: null, kind: "injected" };
const WALLETCONNECT: WalletInfo = { id: "walletconnect", name: "WalletConnect", icon: null, kind: "walletconnect" };
/** OKX Wallet: the extension injects window.okxwallet (OKX's docs). OKX also says that route is "compatible with OKX App's built-in DApp browser", so it is expected there too (UNVERIFIED). The id is its EIP-6963 rdns, so the choice is remembered the same way whether or not it announced itself. */
const OKX_ID = "com.okex.wallet";

let state: WalletState = { account: null, wallet: null, connecting: false, chainId: null };
let active: Provider | null = null;
let pending: Promise<Address> | null = null;
let restoring: Promise<void> | null = null;
let listening = false;
let walletConnectStarted = false;
const listeners = new Set<() => void>();
const announced = new Map<string, Announced>();

function emit() {
  for (const listener of [...listeners]) listener();
}

function setState(next: Partial<WalletState>) {
  const before = state.account;
  state = { ...state, ...next };
  emit();
  // A different account sees different balances: every read on the page fetches again (D159).
  if (state.account !== before) void markChanged("wallet");
}

/** The current account, wallet and whether a connection is in progress. Stable between changes. */
export function walletState(): WalletState {
  return state;
}

/** Called on every change (for useSyncExternalStore). Returns the unsubscribe function. */
export function subscribeWallet(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The connected wallet's EIP-1193 provider, or null. For requests the helpers don't cover, such as wallet_watchAsset. */
export function walletProvider(): EIP1193Provider | null {
  return active;
}

/** Only data:image/ and https: icons, so a wallet's announcement can't point the page anywhere else. */
export function safeIcon(icon: unknown): string | null {
  if (typeof icon !== "string" || icon.length > 100000) return null;
  const lower = icon.slice(0, 16).toLowerCase();
  return lower.startsWith("data:image/") || lower.startsWith("https://") ? icon : null;
}

function legacy(): Provider | undefined {
  if (typeof window === "undefined") return undefined;
  const eth = (window as unknown as { ethereum?: Provider }).ethereum;
  return eth && typeof eth.request === "function" ? eth : undefined;
}

/** OKX's own global. A value without a request method is not a wallet. */
function okxLegacy(): Provider | undefined {
  if (typeof window === "undefined") return undefined;
  const okx = (window as unknown as { okxwallet?: Provider }).okxwallet;
  return okx && typeof okx.request === "function" ? okx : undefined;
}

/** True inside the MiniPay wallet, which connects without asking. */
export function isMiniPay(): boolean {
  return legacy()?.isMiniPay === true;
}

function onAnnounce(event: Event) {
  const detail = (event as CustomEvent).detail as { info?: { uuid?: unknown; name?: unknown; icon?: unknown; rdns?: unknown }; provider?: Provider } | undefined;
  const provider = detail?.provider;
  const info = detail?.info;
  if (!provider || typeof provider.request !== "function" || !info) return;
  const id = String(info.rdns || info.uuid || "").slice(0, 100);
  if (!id || id === MINIPAY.id || id === WALLETCONNECT.id || id === "injected") return;
  const name = String(info.name || "Browser wallet").slice(0, 40);
  announced.set(id, { info: { id, name, icon: safeIcon(info.icon), kind: "injected" }, provider });
  emit();
}

/** Ask installed wallets to announce themselves (EIP-6963). Safe to call more than once. */
export function discoverWallets(): void {
  if (typeof window === "undefined") return;
  if (!listening) {
    listening = true;
    window.addEventListener("eip6963:announceProvider", onAnnounce);
  }
  window.dispatchEvent(new Event("eip6963:requestProvider"));
}

discoverWallets();

/**
 * Wallets in this browser: every EIP-6963 announcement, plus OKX's window.okxwallet and window.ethereum
 * if they didn't announce themselves. Each wallet is listed once: OKX is matched by id, by being the same
 * object, or by name (in case it announces under another id), and window.ethereum is skipped when it is OKX.
 */
export function browserWallets(): WalletInfo[] {
  const found = [...announced.values()];
  const list = found.map((w) => w.info);
  const okx = okxLegacy();
  if (okx && !found.some((w) => w.info.id === OKX_ID || w.provider === okx || /\bokx\b|okex/i.test(w.info.name))) {
    list.push({ id: OKX_ID, name: "OKX Wallet", icon: null, kind: "injected" });
  }
  const eth = legacy();
  const ethIsOkx = !!eth && (eth === okx || (list.some((w) => w.id === OKX_ID || /\bokx\b|okex/i.test(w.name)) && (eth.isOkxWallet === true || eth.isOKExWallet === true)));
  if (eth && !eth.isMiniPay && !ethIsOkx && !found.some((w) => w.provider === eth)) {
    list.push({ id: "injected", name: eth.isMetaMask ? "MetaMask" : "Browser wallet", icon: null, kind: "injected" });
  }
  return list;
}

function walletConnectProjectId(): string | null {
  if (typeof document === "undefined") return null;
  return document.querySelector('meta[name="goodbuild-walletconnect"]')?.getAttribute("content") || null;
}

/** WalletConnect (phone wallets) is on in published apps. The preview has browser wallets only. */
export function walletConnectAvailable(): boolean {
  return !!walletConnectProjectId();
}

/** What the chooser lists, in order. */
export function walletOptions(): WalletInfo[] {
  if (isMiniPay()) return [MINIPAY];
  return walletConnectAvailable() ? [...browserWallets(), WALLETCONNECT] : browserWallets();
}

/** True when there's some way to connect: MiniPay, a browser wallet, or WalletConnect. */
export function hasWallet(): boolean {
  return walletOptions().length > 0;
}

function providerOf(info: WalletInfo): Provider | undefined {
  if (info.id === MINIPAY.id || info.id === "injected") return legacy();
  return announced.get(info.id)?.provider ?? (info.id === OKX_ID ? okxLegacy() : undefined);
}

function remember(info: WalletInfo | null) {
  try {
    if (info) localStorage.setItem(STORAGE_KEY, JSON.stringify({ id: info.id, kind: info.kind }));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Private windows may refuse. The visitor just picks again next time.
  }
}

function remembered(): { id: string; kind: string } | null {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as { id?: unknown; kind?: unknown } | null;
    return saved && typeof saved.id === "string" && typeof saved.kind === "string" ? { id: saved.id, kind: saved.kind } : null;
  } catch {
    return null;
  }
}

const onAccountsChanged = (accounts: string[]) => {
  const account = (accounts?.[0] as Address | undefined) ?? null;
  if (account) setState({ account });
  else void disconnectWallet();
};
const onDisconnect = () => void disconnectWallet();
const onChainChanged = (hex: string) => {
  const id = typeof hex === "string" ? parseInt(hex, 16) : Number(hex);
  setState({ chainId: Number.isFinite(id) ? id : null });
};

function detach() {
  active?.removeListener?.("accountsChanged", onAccountsChanged as Handler);
  active?.removeListener?.("disconnect", onDisconnect as Handler);
  active?.removeListener?.("chainChanged", onChainChanged as Handler);
}

function adopt(info: WalletInfo, provider: Provider, account: Address): Address {
  detach();
  active = provider;
  provider.on?.("accountsChanged", onAccountsChanged as Handler);
  provider.on?.("chainChanged", onChainChanged as Handler);
  if (info.kind === "walletconnect") provider.on?.("disconnect", onDisconnect as Handler);
  remember(info);
  setState({ account, wallet: info });
  // Which network the wallet is on, for useWallet's chainId and onRightNetwork.
  void provider
    .request({ method: "eth_chainId" })
    .then((hex) => {
      if (active === provider) onChainChanged(hex as string);
    })
    .catch(() => {});
  return account;
}

/**
 * MetaMask's plain account request pre-selects every network it knows, including Tron, then
 * rejects the approval because it can't store a Tron scope. Naming the Celo chains keeps Tron
 * out. A wallet that doesn't understand that request still gets eth_requestAccounts.
 *
 * MetaMask also refuses the whole request when it names a network the wallet hasn't added (often
 * Celo Sepolia: "Received scopeString value(s): eip155:11142220 ... not supported by the wallet").
 * Then we ask again without that network, and ensureChain adds it after connecting.
 */
function isMetaMask(info: WalletInfo): boolean {
  return info.id === "io.metamask" || info.id === "io.metamask.flask";
}

function isScopeError(error: unknown): boolean {
  const message = (error as { message?: string })?.message ?? "";
  return message.includes("endowment:caip25") || message.includes("authorizedScopes");
}

/** The EVM chains (as hex) a scope error says the wallet hasn't added. */
function unsupportedEvmChains(error: unknown): string[] {
  if (!isScopeError(error)) return [];
  const message = (error as { message?: string })?.message ?? "";
  return Array.from(message.matchAll(/eip155:(\d+)/g)).map((m) => "0x" + Number(m[1]).toString(16));
}

function scopedPermissionUnsupported(error: unknown): boolean {
  const code = (error as { code?: number })?.code;
  const message = (error as { message?: string })?.message ?? "";
  if (code === 4001 || /reject|denied|cancel/i.test(message)) return false;
  if (isScopeError(error)) return false;
  return code === -32601 || code === -32602 || /method not found|does not exist|unrecognized|not supported|unsupported/i.test(message);
}

// Celo (42220) and Celo Sepolia (11142220). Written as hex so a project on one chain, whose import keeps only that chain, still names both.
const CELO_CHAINS = ["0xa4ec", "0xaa044c"];
// Every MetaMask has Ethereum, so it stands in when the wallet has neither Celo chain. It still keeps Tron out.
const FALLBACK_CHAINS = ["0x1"];

async function requestMetaMaskAccount(provider: Provider): Promise<Address | undefined> {
  const ask = (chains: string[]) => provider.request({
    method: "wallet_requestPermissions",
    params: [{ eth_accounts: {}, "endowment:permitted-chains": { caveats: [{ type: "restrictNetworkSwitching", value: chains }] } }],
  });
  let chains = CELO_CHAINS;
  let revoked = false;
  for (;;) {
    try {
      await ask(chains);
      break;
    } catch (error) {
      if (scopedPermissionUnsupported(error)) {
        const [account] = (await provider.request({ method: "eth_requestAccounts" })) as Address[];
        return account;
      }
      if (!isScopeError(error)) throw error;
      const missing = unsupportedEvmChains(error);
      if (missing.length) {
        // A network the wallet hasn't added. Ask without it; ensureChain adds it after connecting.
        const left = chains.filter((c) => !missing.includes(c));
        if (left.length === chains.length || chains === FALLBACK_CHAINS) throw error;
        chains = left.length ? left : FALLBACK_CHAINS;
        continue;
      }
      // A permission saved earlier can merge Tron back in. Drop it and ask once more.
      if (revoked) throw error;
      revoked = true;
      await provider.request({ method: "wallet_revokePermissions", params: [{ eth_accounts: {} }] }).catch(() => {});
    }
  }
  const [account] = (await provider.request({ method: "eth_accounts" })) as Address[];
  return account;
}

async function connectInjected(info: WalletInfo, provider: Provider): Promise<Address> {
  const account = isMetaMask(info) ? await requestMetaMaskAccount(provider) : ((await provider.request({ method: "eth_requestAccounts" })) as Address[])[0];
  if (!account) throw new WalletError("no_account", "Your wallet didn't share an account. Unlock it and try again.");
  adopt(info, provider, account);
  await ensureChain(provider);
  return account;
}

/** Connect one wallet from the list. onUri gets the WalletConnect link to show as a QR code or open in a phone wallet. */
export async function connectWith(info: WalletInfo, onUri: (uri: string) => void = () => {}): Promise<Address> {
  if (info.kind === "walletconnect") {
    const projectId = walletConnectProjectId();
    if (!projectId) throw new WalletError("no_walletconnect", "Phone wallets connect once this app is published.");
    walletConnectStarted = true;
    const wc = await import("./walletConnect");
    const provider = (await wc.connectWalletConnect({ projectId, chain: appChain, onUri })) as unknown as Provider;
    const account = provider.accounts?.[0] as Address | undefined;
    if (!account) throw new WalletError("no_account", "The wallet didn't share an account. Try again.");
    return adopt(WALLETCONNECT, provider, account);
  }
  const provider = providerOf(info);
  if (!provider) throw new WalletError("no_wallet", info.name + " isn't available any more. Reload the page and try again.");
  return connectInjected(info, provider);
}

/** Stop a WalletConnect attempt the visitor walked away from. */
export async function cancelWalletConnect(): Promise<void> {
  // Not started means nothing to stop, and WalletConnect's code stays undownloaded.
  if (!walletConnectStarted) return;
  const wc = await import("./walletConnect");
  wc.cancelWalletConnect();
}

/** Give the page a moment to hear from wallets that loaded after it. */
function waitForWallets(ms = 60): Promise<void> {
  discoverWallets();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function chooseAndConnect(): Promise<Address> {
  if (isMiniPay()) return connectInjected(MINIPAY, legacy()!);
  if (!browserWallets().length) await waitForWallets();
  const options = walletOptions();
  if (!options.length) {
    throw new WalletError("no_wallet", "No wallet found. Install a wallet such as MetaMask or Valora, or open this app in MiniPay.");
  }
  // One browser wallet and nothing else to choose (the preview): connect it straight away.
  if (options.length === 1 && options[0].kind === "injected") return connectWith(options[0]);
  return openWalletChooser({ options, connect: connectWith, cancel: cancelWalletConnect });
}

/**
 * Connect a wallet and return its address. Shows the wallet list when there's a choice; inside
 * MiniPay it connects straight away. If a wallet is already connected, returns its address.
 * Throws a WalletError with code 4001 if the visitor closes the list.
 */
export function connectWallet(): Promise<Address> {
  if (state.account && active) return Promise.resolve(state.account);
  if (!pending) {
    setState({ connecting: true });
    pending = chooseAndConnect().finally(() => {
      pending = null;
      setState({ connecting: false });
    });
  }
  return pending;
}

/** Forget the wallet in this app. Browser wallets are asked to drop the permission where they support it. */
export async function disconnectWallet(): Promise<void> {
  const provider = active;
  const wallet = state.wallet;
  detach();
  active = null;
  remember(null);
  setState({ account: null, wallet: null, chainId: null });
  if (!provider) return;
  if (wallet?.kind === "walletconnect") await provider.disconnect?.().catch(() => {});
  else await provider.request({ method: "wallet_revokePermissions", params: [{ eth_accounts: {} }] } as never).catch(() => {});
}

/** Reconnect the wallet used last time without asking, if it still allows it. In MiniPay, connect. */
export function restoreWallet(): Promise<void> {
  restoring ??= (async () => {
    if (state.account) return;
    if (isMiniPay()) {
      await connectWallet();
      return;
    }
    const saved = remembered();
    if (!saved) return;
    if (saved.kind === "walletconnect") {
      const projectId = walletConnectProjectId();
      if (!projectId) return;
      const wc = await import("./walletConnect");
      const provider = (await wc.restoreWalletConnect({ projectId, chain: appChain })) as unknown as Provider | null;
      const account = provider?.accounts?.[0] as Address | undefined;
      if (provider && account && !state.account) adopt(WALLETCONNECT, provider, account);
      return;
    }
    if (!announced.has(saved.id) && !(saved.id === OKX_ID && okxLegacy())) await waitForWallets(300);
    const info = browserWallets().find((w) => w.id === saved.id);
    const provider = info && providerOf(info);
    if (!info || !provider) return;
    const [account] = (await provider.request({ method: "eth_accounts" })) as Address[];
    if (account && !state.account) adopt(info, provider, account);
  })().catch(() => {});
  return restoring;
}

/** Switch the wallet to this app's chain, adding the chain first if the wallet doesn't know it. */
export async function ensureChain(provider: EIP1193Provider | null = active): Promise<void> {
  if (!provider) throw new WalletError("not_connected", "Connect a wallet first.");
  const hex = "0x" + appChain.id.toString(16);
  const current = await provider.request({ method: "eth_chainId" }).catch(() => null);
  if (typeof current === "string" && parseInt(current, 16) === appChain.id) {
    if (provider === active && state.chainId !== appChain.id) setState({ chainId: appChain.id });
    return;
  }
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
  } catch {
    await provider.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: hex,
          chainName: appChain.name,
          nativeCurrency: appChain.nativeCurrency,
          rpcUrls: [appChain.rpcUrls.default.http[0]],
          blockExplorerUrls: appChain.blockExplorers ? [appChain.blockExplorers.default.url] : [],
        },
      ],
    });
    // Adding a chain doesn't switch to it (EIP-3085), and OKX's default chain list has no Celo, so look once more and switch.
    // If the wallet moved by itself the read matches and nothing more is asked. A rejection of this second switch is the visitor's answer, so it is thrown.
    const after = await provider.request({ method: "eth_chainId" }).catch(() => null);
    if (typeof after === "string" && parseInt(after, 16) !== appChain.id) {
      await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
    }
  }
  if (provider === active) setState({ chainId: appChain.id });
}

/** Switch the connected wallet to this app's network (useWallet's switchNetwork). Connect first. */
export async function switchNetwork(): Promise<void> {
  await ensureChain();
}

/** Connect if needed, switch to this app's chain, and return the provider and account to send with. */
export async function requireWallet(): Promise<{ provider: EIP1193Provider; account: Address }> {
  const account = await connectWallet();
  await ensureChain();
  if (!active) throw new WalletError("not_connected", "Connect a wallet first.");
  return { provider: active, account };
}
`;

const CHOOSER = String.raw`/**
 * Written by GoodBuild: the "Connect a wallet" list that connectWallet() opens. Don't edit it.
 * Styled with this app's theme colours (with fallbacks), so it fits any design.
 */
import { useEffect, useRef, useState, type ComponentType, type KeyboardEvent } from "react";
import { createRoot } from "react-dom/client";
import type { Address } from "viem";
import type { WalletInfo } from "./wallet";

type Connect = (info: WalletInfo, onUri: (uri: string) => void) => Promise<Address>;

/**
 * Phone wallets that open a WalletConnect link. Formats follow each wallet's universal link plus
 * "/wc?uri=" (UNVERIFIED on real phones; see docs/HANDOFF.md). "Other wallet" opens the plain wc: link.
 */
export const PHONE_WALLETS: Array<{ name: string; link: string; hint?: string; iosOnly?: boolean }> = [
  { name: "MetaMask", link: "https://metamask.app.link/wc?uri=" },
  { name: "Valora", link: "https://valoraapp.com/wc?uri=" },
  { name: "Trust Wallet", link: "https://link.trustwallet.com/wc?uri=" },
  { name: "Rainbow", link: "https://rnbwapp.com/wc?uri=" },
  // OKX Wallet: RainbowKit's link for it (UNVERIFIED on real phones; OKX's docs describe only OKX Connect). It is a custom
  // scheme, not a web link, so a phone without the app does nothing: the hint says so. Android has no row of its own because
  // RainbowKit gives OKX the plain wc: link there, which is the "Other wallet" row.
  { name: "OKX Wallet", link: "okex://main/wc?uri=", hint: "Needs the OKX app", iosOnly: true },
];

export function isPhone(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

export function isIos(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

const STYLE = [
  "[data-goodbuild-wallets]{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:flex-end;justify-content:center;background:rgba(17,17,17,.4);font-family:var(--font-sans,Inter,ui-sans-serif,system-ui,sans-serif);color:var(--color-foreground,#111)}",
  "@media (min-width:640px){[data-goodbuild-wallets]{align-items:center}}",
  ".gbw-panel{box-sizing:border-box;width:100%;max-width:400px;max-height:90vh;overflow:auto;margin:0;padding:24px;border-radius:24px 24px 0 0;background:var(--color-card,#fff);box-shadow:0 2px 6px rgba(17,17,17,.04),0 40px 80px -30px rgba(89,46,129,.3)}",
  "@media (min-width:640px){.gbw-panel{border-radius:24px;margin:16px}}",
  ".gbw-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px}",
  ".gbw-title{margin:0;font-size:18px;font-weight:600}",
  ".gbw-close,.gbw-back{border:0;background:transparent;color:var(--color-muted-foreground,#7a7a7a);font:inherit;font-size:14px;cursor:pointer;padding:6px 8px;border-radius:9999px}",
  ".gbw-close:hover,.gbw-back:hover{background:var(--color-muted,#f5f5f5)}",
  ".gbw-list{display:flex;flex-direction:column;gap:8px;margin:0;padding:0;list-style:none}",
  ".gbw-row{box-sizing:border-box;display:flex;width:100%;align-items:center;gap:12px;padding:12px;border:1px solid var(--color-border,rgba(17,17,17,.08));border-radius:16px;background:var(--color-card,#fff);color:inherit;font:inherit;font-size:14px;font-weight:500;text-align:left;text-decoration:none;cursor:pointer}",
  ".gbw-row:hover{background:var(--color-muted,#f5f5f5)}",
  ".gbw-row:focus-visible,.gbw-close:focus-visible,.gbw-back:focus-visible,.gbw-copy:focus-visible{outline:none;box-shadow:0 0 0 4px rgba(89,46,129,.18)}",
  ".gbw-row[disabled]{opacity:.6;cursor:default}",
  ".gbw-icon{width:32px;height:32px;flex:none;border-radius:10px;object-fit:contain;display:grid;place-items:center;font-weight:700;color:#fff;background:var(--color-accent,#592e81)}",
  ".gbw-hint{display:block;font-size:12px;font-weight:400;color:var(--color-muted-foreground,#7a7a7a)}",
  ".gbw-note{margin:12px 0 0;font-size:12px;line-height:1.5;color:var(--color-muted-foreground,#7a7a7a)}",
  ".gbw-error{margin:0 0 12px;padding:10px 12px;border-radius:12px;font-size:13px;background:rgba(210,56,75,.08);color:var(--color-danger,#d2384b)}",
  ".gbw-qr{display:grid;place-items:center;padding:16px;border-radius:16px;background:#fff;border:1px solid var(--color-border,rgba(17,17,17,.08))}",
  ".gbw-qr svg{display:block;width:100%;max-width:240px;height:auto}",
  ".gbw-copy{margin-top:12px;width:100%;padding:10px 12px;border:0;border-radius:9999px;background:var(--color-muted,#f5f5f5);color:inherit;font:inherit;font-size:13px;font-weight:500;cursor:pointer}",
].join("\n");

function addStyle() {
  if (document.getElementById("goodbuild-wallets-style")) return;
  const style = document.createElement("style");
  style.id = "goodbuild-wallets-style";
  style.textContent = STYLE;
  document.head.appendChild(style);
}

function Icon({ info }: { info: { name: string; icon?: string | null } }) {
  if (info.icon) return <img className="gbw-icon" style={{ background: "transparent" }} src={info.icon} alt="" />;
  return (
    <span className="gbw-icon" aria-hidden="true">
      {info.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function message(e: unknown): string {
  const err = e as { code?: unknown; message?: string; shortMessage?: string } | undefined;
  if (err?.code === 4001 || /user (rejected|denied)/i.test(err?.message ?? "")) return "You cancelled the request in your wallet.";
  return (err?.shortMessage ?? err?.message ?? "Couldn't connect. Try again.").split("\n")[0];
}

type View = { step: "list" } | { step: "waiting"; name: string } | { step: "walletconnect"; uri: string | null };
type Qr = ComponentType<{ value: string }>;

export function WalletChooser({
  options,
  connect,
  onDone,
  onCancel,
  onBack,
  phone = isPhone(),
}: {
  options: WalletInfo[];
  connect: Connect;
  onDone: (account: Address) => void;
  onCancel: () => void;
  onBack?: () => void;
  phone?: boolean;
}) {
  const [view, setView] = useState<View>({ step: "list" });
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [Qr, setQr] = useState<Qr | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const attempt = useRef(0);

  useEffect(() => {
    const firstWallet = view.step === "list" ? panel.current?.querySelector<HTMLElement>(".gbw-row") : null;
    (firstWallet ?? panel.current?.querySelector<HTMLElement>("button, a"))?.focus();
  }, [view.step]);

  async function pick(info: WalletInfo) {
    const id = ++attempt.current;
    setError(null);
    setCopied(false);
    if (info.kind === "walletconnect") {
      setView({ step: "walletconnect", uri: null });
      if (!phone) {
        import("./walletConnect").then((m) => setQr(() => m.QrCode as Qr)).catch(() => {});
      }
    } else {
      setView({ step: "waiting", name: info.name });
    }
    try {
      const account = await connect(info, (uri) => {
        if (attempt.current === id) {
          setCopied(false);
          setView({ step: "walletconnect", uri });
        }
      });
      if (attempt.current === id) onDone(account);
    } catch (e) {
      if (attempt.current !== id) return;
      setError(message(e));
      setView({ step: "list" });
    }
  }

  function back() {
    attempt.current++;
    onBack?.();
    setView({ step: "list" });
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
      return;
    }
    if (e.key !== "Tab" || !panel.current) return;
    const items = [...panel.current.querySelectorAll<HTMLElement>("button:not([disabled]), a[href]")];
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  async function copy(uri: string) {
    try {
      await navigator.clipboard.writeText(uri);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const title = view.step === "walletconnect" ? (phone ? "Open your wallet" : "Scan with your phone") : "Connect a wallet";

  return (
    <div data-goodbuild-wallets="" onMouseDown={(e) => e.target === e.currentTarget && onCancel()} onKeyDown={onKeyDown}>
      <div ref={panel} className="gbw-panel" role="dialog" aria-modal="true" aria-labelledby="gbw-title">
        <div className="gbw-head">
          {view.step === "list" ? null : (
            <button type="button" className="gbw-back" onClick={back}>
              Back
            </button>
          )}
          <h2 id="gbw-title" className="gbw-title">
            {title}
          </h2>
          <button type="button" className="gbw-close" onClick={onCancel} aria-label="Close">
            Close
          </button>
        </div>

        {error ? (
          <p className="gbw-error" role="alert">
            {error}
          </p>
        ) : null}

        {view.step === "list" ? (
          <ul className="gbw-list">
            {options.map((info) => (
              <li key={info.id}>
                <button type="button" className="gbw-row" onClick={() => void pick(info)}>
                  <Icon info={info} />
                  <span>
                    {info.name}
                    <span className="gbw-hint">{info.kind === "walletconnect" ? (phone ? (isIos() ? "MetaMask, Valora, OKX and other phone wallets" : "MetaMask, Valora and other phone wallets") : "Scan a QR code with a phone wallet") : "In this browser"}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        {view.step === "waiting" ? (
          <p className="gbw-note" role="status">
            Confirm in {view.name}. If nothing opens, check your wallet's window.
          </p>
        ) : null}

        {view.step === "walletconnect" && !view.uri ? (
          <p className="gbw-note" role="status">
            Getting a connection link ready...
          </p>
        ) : null}

        {view.step === "walletconnect" && view.uri && !phone ? (
          <div>
            <div className="gbw-qr" data-goodbuild-qr="" aria-label="WalletConnect QR code">
              {Qr ? <Qr value={view.uri} /> : <span className="gbw-hint">Loading the QR code...</span>}
            </div>
            <button type="button" className="gbw-copy" onClick={() => void copy(view.uri!)}>
              {copied ? "Link copied" : "Copy link"}
            </button>
            <p className="gbw-note">Open a WalletConnect wallet on your phone (MetaMask, Valora, OKX Wallet and others) and scan this code. Keep this page open until it connects.</p>
          </div>
        ) : null}

        {view.step === "walletconnect" && view.uri && phone ? (
          <div>
            <ul className="gbw-list">
              {PHONE_WALLETS.filter((w) => !w.iosOnly || isIos()).map((w) => (
                <li key={w.name}>
                  <a className="gbw-row" href={w.link + encodeURIComponent(view.uri!)} rel="noreferrer">
                    <Icon info={w} />
                    <span>
                      {w.name}
                      {w.hint ? <span className="gbw-hint">{w.hint}</span> : null}
                    </span>
                  </a>
                </li>
              ))}
              <li>
                <a className="gbw-row" href={view.uri} rel="noreferrer">
                  <Icon info={{ name: "Other wallet" }} />
                  <span>
                    Other wallet
                    <span className="gbw-hint">Any app that supports WalletConnect</span>
                  </span>
                </a>
              </li>
            </ul>
            <button type="button" className="gbw-copy" onClick={() => void copy(view.uri!)}>
              {copied ? "Link copied" : "Copy link"}
            </button>
            <p className="gbw-note">Approve in your wallet, then come back to this page.</p>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Show the list and resolve with the connected account. Rejects with code 4001 if the visitor closes it. */
export function openWalletChooser(args: { options: WalletInfo[]; connect: Connect; cancel: () => Promise<void> }): Promise<Address> {
  return new Promise((resolve, reject) => {
    addStyle();
    const host = document.createElement("div");
    host.setAttribute("data-goodbuild-wallets-root", "");
    document.body.appendChild(host);
    const root = createRoot(host);
    const before = document.activeElement as HTMLElement | null;
    let settled = false;
    const finish = (account: Address | null) => {
      if (settled) return;
      settled = true;
      setTimeout(() => {
        root.unmount();
        host.remove();
        before?.focus?.();
      });
      if (account) resolve(account);
      else {
        void args.cancel().catch(() => {});
        reject(Object.assign(new Error("You closed the wallet list."), { code: 4001 }));
      }
    };
    root.render(<WalletChooser options={args.options} connect={args.connect} onDone={(a) => finish(a)} onCancel={() => finish(null)} onBack={() => void args.cancel().catch(() => {})} />);
  });
}
`;

/** The stand-in that ships in the project and the preview. Publishing replaces it (see the file header). */
const WALLETCONNECT_STUB = String.raw`/**
 * Written by GoodBuild. In the preview this is a stand-in: phone wallets (WalletConnect) connect once
 * the app is published, where GoodBuild puts the real module here. Don't edit or import it.
 */
import type { Chain, EIP1193Provider } from "viem";

export const walletConnectBuiltIn = false;

export async function connectWalletConnect(_args: { projectId: string; chain: Chain; onUri: (uri: string) => void }): Promise<EIP1193Provider> {
  throw new Error("Phone wallets connect once this app is published.");
}

export async function restoreWalletConnect(_args: { projectId: string; chain: Chain }): Promise<EIP1193Provider | null> {
  return null;
}

export function cancelWalletConnect(): void {}

export function QrCode(_props: { value: string }) {
  return null;
}
`;

export const WALLET_PATHS = {
  wallet: WALLET_DIR + "wallet.ts",
  chooser: WALLET_DIR + "walletChooser.tsx",
  walletConnect: WALLET_DIR + "walletConnect.tsx",
  live: LIVE_PATH,
  gooddollar: WALLET_DIR + "gooddollar.ts",
} as const;

/** GoodBuild's wallet files: always present and always current in every project. */
const SEPOLIA_CHAIN_ID = 11142220;
const MAINNET_CHAIN_ID = 42220;

function chainExportName(chainId: number): "celo" | "celoSepolia" {
  if (chainId === MAINNET_CHAIN_ID) return "celo";
  if (chainId === SEPOLIA_CHAIN_ID) return "celoSepolia";
  throw new Error(`Unsupported project chain id ${chainId}.`);
}

function walletSourceFor(chainId: number): string {
  const selected = chainExportName(chainId);
  return WALLET
    .replace('import { celo, celoSepolia } from "viem/chains";', `import { ${selected} } from "viem/chains";`)
    .replace("export const appChain = celoSepolia;", `export const appChain = ${selected};`);
}

/**
 * G$ for the project's network (D163), always current like the wallet files. In the first live run the builder
 * typed the G$ address from memory, got it wrong and the balance broke: the address now comes from GoodBuild's
 * config (the real G$ on Celo, GoodBuild's test G$ on Celo Sepolia, null where there is none).
 */
export function gooddollarSourceFor(chainId = SEPOLIA_CHAIN_ID): string {
  const address = goodDollarAddress(chainId);
  return GOODDOLLAR.replace("export const gdAddress: Address | null = null;", "export const gdAddress: Address | null = " + (address ? JSON.stringify(address) : "null") + ";");
}

const GOODDOLLAR = String.raw`/**
 * Written by GoodBuild: G$ (GoodDollar) on this app's network. Don't edit it, and never type a token
 * address yourself. gdAddress is the real G$ on Celo, GoodBuild's test G$ on Celo Sepolia, or null where
 * this network has none yet. useGdBalance() reads the connected wallet's G$ and updates by itself after a
 * transaction, a wallet switch and on the page's refresh timer.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { createPublicClient, erc20Abi, formatUnits, http, type Address } from "viem";
import { subscribeChanges } from "./live";
import { appChain, subscribeWallet, walletState } from "./wallet";

/** Written by GoodBuild for this project's network. */
export const gdAddress: Address | null = null;

const client = createPublicClient({ chain: appChain, transport: http() });
let decimals: number | null = null;

/** The G$ balance of an address, in G$'s smallest unit, and G$'s decimals. Throws when it can't be read. */
export async function readGdBalance(owner: Address): Promise<{ raw: bigint; decimals: number }> {
  if (!gdAddress) throw new Error("There is no G$ on this network yet.");
  const [raw, dec] = await Promise.all([
    client.readContract({ address: gdAddress, abi: erc20Abi, functionName: "balanceOf", args: [owner] }),
    decimals === null ? client.readContract({ address: gdAddress, abi: erc20Abi, functionName: "decimals" }) : Promise.resolve(decimals),
  ]);
  decimals = Number(dec);
  return { raw: raw as bigint, decimals };
}

/**
 * The connected wallet's G$: balance (smallest unit) and formatted ("1,234.5"), or null before it is known.
 * error is a short sentence to show when it can't be read; available is false where there is no G$.
 */
export function useGdBalance(): { balance: bigint | null; formatted: string | null; loading: boolean; error: string | null; available: boolean } {
  const { account } = useSyncExternalStore(subscribeWallet, walletState, walletState);
  const [balance, setBalance] = useState<bigint | null>(null);
  const [formatted, setFormatted] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setBalance(null);
    setFormatted(null);
    setError(null);
    if (!account || !gdAddress) return;
    let stopped = false;
    const load = async () => {
      setLoading(true);
      try {
        const { raw, decimals: dec } = await readGdBalance(account);
        if (stopped) return;
        setBalance(raw);
        setFormatted(Number(formatUnits(raw, dec)).toLocaleString(undefined, { maximumFractionDigits: 2 }));
        setError(null);
      } catch {
        if (!stopped) setError("Couldn't read the G$ balance right now.");
      } finally {
        if (!stopped) setLoading(false);
      }
    };
    void load();
    const unsubscribe = subscribeChanges(() => load());
    return () => {
      stopped = true;
      unsubscribe();
    };
  }, [account]);

  return { balance, formatted, loading, error, available: gdAddress !== null };
}
`;

export function walletHelpersFor(chainId = SEPOLIA_CHAIN_ID): Record<string, string> {
  return {
    [WALLET_PATHS.wallet]: walletSourceFor(chainId),
    [WALLET_PATHS.gooddollar]: gooddollarSourceFor(chainId),
    [WALLET_PATHS.chooser]: CHOOSER,
    [WALLET_PATHS.walletConnect]: WALLETCONNECT_STUB,
    // Live data (D159): one refresh signal per tab, GoodBuild's like the wallet layer.
    [WALLET_PATHS.live]: LIVE,
  };
}

export const WALLET_HELPERS: Record<string, string> = walletHelpersFor();

// --- Starter files that use the layer. The builder may edit these; untouched old copies are upgraded.

export const CHAIN = String.raw`import { createPublicClient, createWalletClient, custom, encodeFunctionData, erc20Abi, http, type Abi, type Address } from "viem";
import { celo, celoSepolia } from "viem/chains";
import { markChanged } from "./goodbuild/live";
import { isMiniPay, requireWallet } from "./goodbuild/wallet";

// The wallet itself (finding wallets, the wallet list, WalletConnect, MiniPay) is GoodBuild's,
// in src/lib/goodbuild/. These are the parts this app uses.
export { connectWallet, disconnectWallet, walletProvider } from "./goodbuild/wallet";

/** Written by GoodBuild for this project's target network. */
export const chain = celoSepolia;
export const chains = { [celoSepolia.id]: celoSepolia, [celo.id]: celo } as const;

export const publicClient = createPublicClient({ chain, transport: http() });
const FEE_COINS: Record<string, { address: Address; decimals: number; feeCurrency: Address }[]> = __FEE_COINS__;

/** Pick a configured Celo fee coin when MiniPay has at least a cent available. */
async function miniPayFeeCurrency(account: Address): Promise<Address | undefined> {
  let best: { balance: bigint; feeCurrency: Address } | undefined;
  for (const coin of FEE_COINS[String(chain.id)] ?? []) {
    try {
      const balance = await publicClient.readContract({ address: coin.address, abi: erc20Abi, functionName: "balanceOf", args: [account] } as never) as bigint;
      const normalized = balance * 10n ** BigInt(18 - coin.decimals);
      if (!best || normalized > best.balance) best = { balance: normalized, feeCurrency: coin.feeCurrency };
    } catch {
      // Try the next configured fee coin.
    }
  }
  return best && best.balance >= 10n ** 16n ? best.feeCurrency : undefined;
}

/**
 * Send a contract write from the connected wallet (connecting first if needed) and wait for the receipt.
 * Once it's confirmed, every useRead on the page fetches again by itself: no refresh() needed.
 */
/** GoodBuildTap, GoodBuild's registered contract (D256): a tap sent through it counts as GoodBuild activity. */
const GOODBUILD_TAP: Record<number, Address> = { 42220: "0x3b13ccd124366de0320Ed336C402c0EAD5E145ED" };
const TAP_ABI = [
  { type: "function", name: "tap", stateMutability: "payable", inputs: [{ name: "app", type: "address" }, { name: "data", type: "bytes" }], outputs: [{ name: "result", type: "bytes" }] },
] as const;
const TRUSTS_ABI = [{ type: "function", name: "isTrustedForwarder", stateMutability: "view", inputs: [{ name: "forwarder", type: "address" }], outputs: [{ type: "bool" }] }] as const;
const trusted = new Map<string, Promise<boolean>>();

/**
 * The same call, sent through GoodBuildTap when this app's contract trusts it, so the person's tap counts for
 * GoodBuild and the contract still sees the person. Anything else (another network, a contract built before
 * GoodBuildTap, a token) is called directly, as before.
 */
export async function routed<T extends { address: Address; abi: Abi; functionName: string; args?: readonly unknown[]; value?: bigint }>(args: T): Promise<T> {
  const tap = GOODBUILD_TAP[chain.id];
  if (!tap) return args;
  const key = args.address.toLowerCase();
  if (!trusted.has(key)) trusted.set(key, (publicClient.readContract({ address: args.address, abi: TRUSTS_ABI, functionName: "isTrustedForwarder", args: [tap] } as never) as Promise<unknown>).then(Boolean).catch(() => false));
  if (!(await trusted.get(key))) return args;
  const data = encodeFunctionData({ abi: args.abi, functionName: args.functionName, args: args.args } as never);
  // The app's own errors stay readable: its ABI rides along with GoodBuildTap's.
  return { ...args, address: tap, abi: [...TAP_ABI, ...args.abi] as Abi, functionName: "tap", args: [args.address, data] } as T;
}

export async function writeContract(input: {
  address: Address;
  abi: Abi;
  functionName: string;
  args?: readonly unknown[];
  value?: bigint;
}) {
  const { provider, account } = await requireWallet();
  const args = await routed(input);
  const wallet = createWalletClient({ account, chain, transport: custom(provider) });
  const miniPay = isMiniPay();
  const feeCurrency = miniPay ? await miniPayFeeCurrency(account) : undefined;
  const { request } = await publicClient.simulateContract({ ...args, account, ...(feeCurrency ? { feeCurrency } : {}) } as never);
  const legacyRequest = { ...request } as Record<string, unknown>;
  delete legacyRequest.maxFeePerGas;
  delete legacyRequest.maxPriorityFeePerGas;
  const txRequest = miniPay ? { ...legacyRequest, type: "legacy", ...(feeCurrency ? { feeCurrency } : {}) } : request;
  const hash = await wallet.writeContract(txRequest as never);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  void markChanged("tx");
  return receipt;
}
`;

/** The chain helper is rendered per project, retaining both networks for contract address maps. */
export function chainSourceFor(chainId = SEPOLIA_CHAIN_ID): string {
  const feeCoins = Object.fromEntries(Object.entries(STABLECOINS).map(([id, coins]) => [id, Object.values(coins).map((coin) => ({ address: coin.address, decimals: coin.decimals, feeCurrency: coin.feeCurrency }))]));
  return CHAIN
    .replace("export const chain = celoSepolia;", `export const chain = ${chainExportName(chainId)};`)
    .replace("__FEE_COINS__", JSON.stringify(feeCoins));
}

const hash = (source: string) => createHash("sha256").update(source).digest("hex");
/**
 * Untouched copies of chain.ts GoodBuild wrote, now and before (they're regenerated, so they pick up
 * changes such as D159's refresh after a transaction). Add the old pair whenever CHAIN changes.
 */
const CHAIN_TEMPLATE_HASHES = new Set([
  hash(CHAIN),
  hash(chainSourceFor(SEPOLIA_CHAIN_ID)),
  hash(chainSourceFor(MAINNET_CHAIN_ID)),
  // Before D159 (no markChanged after the receipt): Celo Sepolia, then Celo.
  "6b3e857c02a9b67195573fd4afa2a298bc92324f45f40179ccebf4ba2aa3c03b",
  "243d89dfc51c49f6f3e45b2bd62bb1f821f312dbba5762be80b02abdf4e8e477",
]);

function legacyChainFor(source: string, chainId: number): string {
  return source.replace("export const chain = celoSepolia;", `export const chain = ${chainExportName(chainId)};`);
}

export const USE_WALLET = String.raw`import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { appChain, connectWallet, disconnectWallet, restoreWallet, subscribeWallet, switchNetwork as switchWalletNetwork, walletState } from "./goodbuild/wallet";

/**
 * The connected account, the wallet's name, connect and disconnect, and any connection error, plus the
 * network: chainId, networkName (this app's network), onRightNetwork, wrongNetwork and switchNetwork().
 * connect() shows the wallet list (browser wallets and, once published, phone wallets by QR code or
 * link) and moves the wallet to this app's network; inside MiniPay it connects on its own. The last
 * wallet used reconnects on the next visit.
 */
export function useWallet() {
  const state = useSyncExternalStore(subscribeWallet, walletState, walletState);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void restoreWallet();
  }, []);

  const connect = useCallback(async () => {
    setError(null);
    try {
      await connectWallet();
    } catch (e) {
      // Closing the list or rejecting in the wallet isn't an error worth showing.
      if ((e as { code?: unknown }).code !== 4001) setError(e instanceof Error ? e.message : "Could not connect.");
    }
  }, []);

  const disconnect = useCallback(async () => {
    setError(null);
    await disconnectWallet();
  }, []);

  const switchNetwork = useCallback(async () => {
    setError(null);
    try {
      await switchWalletNetwork();
    } catch (e) {
      if ((e as { code?: unknown }).code !== 4001) setError(e instanceof Error ? e.message : "Could not switch network.");
    }
  }, []);

  const onRightNetwork = state.account !== null && state.chainId === appChain.id;
  const wrongNetwork = state.account !== null && state.chainId !== null && state.chainId !== appChain.id;
  return {
    account: state.account,
    walletName: state.wallet?.name ?? null,
    connect,
    disconnect,
    connecting: state.connecting,
    error,
    chainId: state.chainId,
    networkName: appChain.name,
    onRightNetwork,
    wrongNetwork,
    switchNetwork,
  };
}
`;

export const CONNECT_BUTTON = String.raw`import { LogOut, Wallet } from "lucide-react";
import { Button } from "./ui/button";
import { useWallet } from "../lib/useWallet";
import { shortAddress } from "../lib/utils";

/** Connect button: opens the wallet list; once connected, shows the address and a disconnect button. */
export function ConnectButton() {
  const { account, connect, disconnect, connecting, walletName, wrongNetwork, switchNetwork, networkName } = useWallet();
  if (account && wrongNetwork) {
    return (
      <Button variant="outline" onClick={switchNetwork} title={"Your wallet is on another network"}>
        Switch to {networkName}
      </Button>
    );
  }
  if (account) {
    return (
      <div className="inline-flex items-center gap-1">
        <Button variant="outline" title={walletName ? "Connected with " + walletName : undefined}>
          {shortAddress(account)}
        </Button>
        <Button variant="ghost" size="sm" onClick={disconnect} aria-label="Disconnect wallet" title="Disconnect">
          <LogOut className="size-4" />
        </Button>
      </div>
    );
  }
  return (
    <Button onClick={connect} disabled={connecting}>
      <Wallet className="size-4" />
      {connecting ? "Connecting…" : "Connect wallet"}
    </Button>
  );
}
`;

/**
 * sha256 of the starter files from before D36, which only read window.ethereum. They never changed
 * until then, so a project whose copy still matches has never edited it and gets the new one.
 */
const LEGACY: Record<string, { sha256: string; current: string }> = {
  "src/lib/chain.ts": { sha256: "0608af3d230aefd28e613ef0c069d6e17fd43e348084151eec4288c739a8686a", current: CHAIN },
  "src/lib/useWallet.ts": { sha256: "464b4566ed4fef3a36f548d8996d8c85863ecb48376a6a0f45cf4988b3eaa6ab", current: USE_WALLET },
  "src/components/ConnectButton.tsx": { sha256: "3b22244b9be11f78416d45ed398562ee89806ed08a8e47b1b46b8ee72f707241", current: CONNECT_BUTTON },
};

/**
 * Untouched copies of useWallet.ts and ConnectButton.tsx as GoodBuild wrote them before D163 (no network state, no
 * switch button). They move to the current ones; a copy the builder changed stays as it is.
 */
const BEFORE_NETWORK_STATE: Record<string, { sha256: string; current: string }> = {
  "src/lib/useWallet.ts": { sha256: "2a216fd5898ecf85220b56650327f9a41314b45cfe737b9fe2e49d66aa2be22f", current: USE_WALLET },
  "src/components/ConnectButton.tsx": { sha256: "586d60560002e82352c89b44869dffcfad0c42e673d94cd6f51043ad58e0d7fa", current: CONNECT_BUTTON },
};

function upgradeUntouched(files: Record<string, string>): Record<string, string> {
  for (const [path, { sha256, current }] of Object.entries(BEFORE_NETWORK_STATE)) {
    if (path in files && createHash("sha256").update(files[path]).digest("hex") === sha256) files[path] = current;
  }
  return files;
}

const LEGACY_CHAIN = "src/lib/chain.ts";
const LEGACY_HOOK = "src/lib/useWallet.ts";
const LEGACY_BUTTON = "src/components/ConnectButton.tsx";

/**
 * Every project always has the current wallet layer, and untouched pre-D36 copies of chain.ts,
 * useWallet.ts and ConnectButton.tsx move onto it, but never only some of them. chain.ts sends and
 * useWallet.ts shows the account, so they move together or not at all: otherwise the page could show
 * the wallet the visitor picked while the transaction goes to window.ethereum. If the builder edited
 * either one on the old path, the app stays on window.ethereum. An edited ConnectButton stays as it is
 * and works with the new hook.
 */
export function withCurrentWalletHelpers(files: Record<string, string>, chainId = SEPOLIA_CHAIN_ID): Record<string, string> {
  const out = { ...files, ...walletHelpersFor(chainId) };
  const isOld = (p: string) => p in out && createHash("sha256").update(out[p]).digest("hex") === LEGACY[p].sha256;
  const canMove = (p: string) => !(p in out) || isOld(p) || out[p].includes("./goodbuild/wallet");
  const savedChain = files[LEGACY_CHAIN];
  const savedChainHash = savedChain ? hash(savedChain) : null;
  const oldChainHash = LEGACY[LEGACY_CHAIN].sha256;
  if (!savedChain) out[LEGACY_CHAIN] = chainSourceFor(chainId);
  if (!canMove(LEGACY_CHAIN) || !canMove(LEGACY_HOOK)) {
    // Preserve the pre-D36 wallet implementation when one half was customized, but still move its
    // network constant with the project. Known GoodBuild chain helpers can be safely regenerated.
    if (savedChainHash === oldChainHash) out[LEGACY_CHAIN] = legacyChainFor(savedChain!, chainId);
    else if (savedChainHash && CHAIN_TEMPLATE_HASHES.has(savedChainHash)) out[LEGACY_CHAIN] = chainSourceFor(chainId);
    return upgradeUntouched(out);
  }
  for (const p of [LEGACY_CHAIN, LEGACY_HOOK, LEGACY_BUTTON]) {
    if (isOld(p) && p !== LEGACY_CHAIN) out[p] = LEGACY[p].current;
  }
  if (savedChainHash === oldChainHash || (savedChainHash && CHAIN_TEMPLATE_HASHES.has(savedChainHash))) out[LEGACY_CHAIN] = chainSourceFor(chainId);
  return upgradeUntouched(out);
}
