import * as React from "react";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { base } from "viem/chains";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuth } from "../context";
import * as sessionClient from "../session-client";
import type { AuthApi } from "../types";
import { MagicAuthProvider } from "./magic-auth";

vi.mock("../session-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../session-client")>();
  return { ...actual, fetchSession: vi.fn(), signInWithEthereum: vi.fn(), endSession: vi.fn(async () => {}) };
});

/** Magic, only for the email-wallet tests: logged in as `magicAccount`, or logged out when it is null. */
const magicState: { account: string | null; otp: FakeOtp | null } = { account: null, otp: null };
/** Stands in for Magic's PromiEvent from loginWithEmailOTP: the test fires its events by hand. */
class FakeOtp {
  listeners = new Map<string, Array<(...a: unknown[]) => void>>();
  emitted: string[] = [];
  promise = new Promise<string | null>(() => undefined);
  on(event: string, cb: (...a: unknown[]) => void) {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), cb]);
    return this;
  }
  emit(event: string) {
    this.emitted.push(event);
  }
  fire(event: string) {
    this.listeners.get(event)?.forEach((cb) => cb());
  }
  then(a?: (v: string | null) => unknown, b?: (e: unknown) => unknown) {
    return this.promise.then(a, b);
  }
}
vi.mock("@magic-ext/evm", () => ({ EVMExtension: class {} }));
vi.mock("magic-sdk", () => ({
  Magic: class {
    auth = { loginWithEmailOTP: () => (magicState.otp = new FakeOtp()) };
    user = { isLoggedIn: async () => magicState.account !== null, logout: vi.fn(async () => true) };
    evm = { switchChain: vi.fn() };
    rpcProvider = {
      request: async ({ method }: { method: string }) => (method === "eth_chainId" ? SEPOLIA_HEX : magicState.account ? [magicState.account] : []),
      on: () => undefined,
    };
  },
}));

/**
 * The sign-in wiring for OKX Wallet (D92): what magic-auth.tsx does with the wallet finders in ./injected.ts.
 * Magic itself is never loaded here: it is imported only for email sign-ins.
 */
const ACCOUNT = "0x00000000000000000000000000000000000000c1" as const;
const ATTESTATION = { ageOk: true, notUsPerson: true };
const SEPOLIA_HEX = "0xaa044c";
const user = { id: "u1", wallet: ACCOUNT, walletKind: "external" as const, verified: false };

let auth: AuthApi;
/** Hands the latest auth API to the test. It is copied in an effect, not during render. */
function Probe() {
  const api = useAuth();
  React.useEffect(() => {
    auth = api;
  });
  return null;
}

function provider(extra: Record<string, unknown> = {}) {
  return {
    request: vi.fn(async ({ method }: { method: string }) => {
      if (method === "eth_requestAccounts" || method === "eth_accounts") return [ACCOUNT];
      if (method === "eth_chainId") return SEPOLIA_HEX;
      return null;
    }),
    on: vi.fn(),
    removeListener: vi.fn(),
    ...extra,
  };
}

const win = window as unknown as { okxwallet?: unknown; ethereum?: unknown };
async function mount() {
  render(
    <MagicAuthProvider publishableKey="pk_test">
      <Probe />
    </MagicAuthProvider>,
  );
  await waitFor(() => expect(auth.ready).toBe(true));
}

beforeEach(() => {
  vi.mocked(sessionClient.fetchSession).mockResolvedValue(null);
  vi.mocked(sessionClient.signInWithEthereum).mockResolvedValue(user);
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  delete win.okxwallet;
  delete win.ethereum;
  vi.clearAllMocks();
});

describe("app-specific wallet detection", () => {
  it("refreshes an injected wallet marker that becomes available after the page mounted", async () => {
    await mount();
    expect(auth.detected).toMatchObject({ minipay: false, valora: false });
    win.ethereum = provider({ isMiniPay: true });
    act(() => { window.dispatchEvent(new Event("ethereum#initialized")); });
    await waitFor(() => expect(auth.detected).toMatchObject({ minipay: true, valora: false }));
    win.ethereum = provider({ isValora: true });
    act(() => { window.dispatchEvent(new Event("ethereum#initialized")); });
    await waitFor(() => expect(auth.detected).toMatchObject({ minipay: false, valora: true }));
  });
});

describe("OKX Wallet in sign-in (D92)", () => {
  it("shows it as detected when window.okxwallet exists, and not otherwise", async () => {
    win.okxwallet = provider();
    await mount();
    expect(auth.detected).toMatchObject({ okx: true, metamask: false, minipay: false });
    cleanup();
    delete win.okxwallet;
    await mount();
    expect(auth.detected.okx).toBe(false);
  });

  it("connects with a plain eth_requestAccounts, labels the wallet and remembers the choice", async () => {
    const okx = provider();
    win.okxwallet = okx;
    await mount();
    await act(async () => {
      await auth.connectWallet("okx", ATTESTATION);
    });
    expect(okx.request).toHaveBeenCalledWith({ method: "eth_requestAccounts" });
    expect(okx.request).not.toHaveBeenCalledWith(expect.objectContaining({ method: "wallet_requestPermissions" }));
    expect(auth.wallet).toMatchObject({ address: ACCOUNT, label: "OKX Wallet", kind: "external", chainId: 11142220 });
    expect(auth.user).toEqual(user);
    expect(localStorage.getItem("gb:wallet")).toBe("okx");
    expect(sessionClient.signInWithEthereum).toHaveBeenCalledWith(expect.objectContaining({ address: ACCOUNT, walletKind: "external", attestation: ATTESTATION }));
  });

  it("says where to go when OKX isn't in this browser", async () => {
    await mount();
    await act(async () => {
      await auth.connectWallet("okx", ATTESTATION);
    });
    expect(auth.phase).toBe("error");
    expect(auth.error).toMatch(/OKX Wallet isn't installed.*OKX app.*WalletConnect/);
    expect(sessionClient.signInWithEthereum).not.toHaveBeenCalled();
  });

  it("reconnects the remembered wallet silently on reload, with the OKX label", async () => {
    const okx = provider();
    win.okxwallet = okx;
    localStorage.setItem("gb:wallet", "okx");
    vi.mocked(sessionClient.fetchSession).mockResolvedValue(user);
    await mount();
    await waitFor(() => expect(auth.wallet).toMatchObject({ address: ACCOUNT, label: "OKX Wallet" }));
    expect(okx.request).toHaveBeenCalledWith({ method: "eth_accounts" });
    expect(okx.request).not.toHaveBeenCalledWith({ method: "eth_requestAccounts" });
  });

  it("didn't change MetaMask: a remembered MetaMask still reconnects with its own label, and OKX is not mistaken for it", async () => {
    const metamask = provider({ isMetaMask: true });
    win.ethereum = metamask;
    localStorage.setItem("gb:wallet", "metamask");
    vi.mocked(sessionClient.fetchSession).mockResolvedValue(user);
    await mount();
    await waitFor(() => expect(auth.wallet).toMatchObject({ label: "MetaMask" }));

    cleanup();
    vi.mocked(sessionClient.fetchSession).mockResolvedValue(null);
    const okx = provider({ isMetaMask: true });
    win.ethereum = okx;
    win.okxwallet = okx;
    await mount();
    expect(auth.detected).toMatchObject({ okx: true, metamask: false });
  });
});

/**
 * Signed in, but the page lost the wallet (it loaded late, was locked, or storage was cleared): paying or deploying
 * reconnects the session's own wallet instead of saying "connect your wallet" (the credits bug, D120).
 */
describe("the signed-in wallet comes back when it's needed (D120)", () => {
  const OTHER = "0x00000000000000000000000000000000000000d2" as const;
  /** A wallet that is locked until asked: eth_accounts is empty, eth_requestAccounts returns `account`. */
  function locked(account: string = ACCOUNT, extra: Record<string, unknown> = {}) {
    return provider({
      request: vi.fn(async ({ method }: { method: string }) => {
        if (method === "eth_accounts") return [];
        if (method === "eth_requestAccounts") return [account];
        if (method === "eth_chainId") return SEPOLIA_HEX;
        return null;
      }),
      ...extra,
    });
  }

  it("restores a wallet that announces itself after the page loaded", async () => {
    localStorage.setItem("gb:wallet", "okx");
    vi.mocked(sessionClient.fetchSession).mockResolvedValue(user);
    await mount();
    expect(auth.user).toEqual(user);
    expect(auth.wallet).toBeNull();
    win.okxwallet = provider();
    act(() => {
      window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: { info: { rdns: "test.late", name: "Late" }, provider: provider() } }));
    });
    await waitFor(() => expect(auth.wallet).toMatchObject({ address: ACCOUNT, label: "OKX Wallet" }));
  });

  it("reconnects a locked wallet when a payment asks for it, and hands back a client", async () => {
    const okx = locked();
    win.okxwallet = okx;
    localStorage.setItem("gb:wallet", "okx");
    vi.mocked(sessionClient.fetchSession).mockResolvedValue(user);
    await mount();
    await waitFor(() => expect(okx.request).toHaveBeenCalledWith({ method: "eth_accounts" }));
    expect(auth.wallet).toBeNull();
    let address: string | undefined;
    await act(async () => {
      address = (await auth.getWalletClient()).account?.address;
    });
    expect(okx.request).toHaveBeenCalledWith({ method: "eth_requestAccounts" });
    expect(address?.toLowerCase()).toBe(ACCOUNT);
    expect(auth.wallet).toMatchObject({ address: ACCOUNT, label: "OKX Wallet" });
  });

  it("finds the one wallet in the browser when none was remembered", async () => {
    const okx = locked();
    win.okxwallet = okx;
    vi.mocked(sessionClient.fetchSession).mockResolvedValue(user);
    await mount();
    let wallet: Awaited<ReturnType<AuthApi["ensureWallet"]>> | undefined;
    await act(async () => {
      wallet = await auth.ensureWallet();
    });
    expect(wallet).toMatchObject({ address: ACCOUNT, label: "OKX Wallet" });
  });

  it("refuses a different account, with the address to switch to, and never uses it", async () => {
    win.okxwallet = locked(OTHER);
    localStorage.setItem("gb:wallet", "okx");
    vi.mocked(sessionClient.fetchSession).mockResolvedValue(user);
    await mount();
    let error: unknown;
    await act(async () => {
      await auth.getWalletClient().catch((e: unknown) => (error = e));
    });
    expect((error as Error).message).toMatch(/different account selected\. Switch to 0x000…00c1/);
    expect(auth.wallet).toBeNull();
  });

  it("doesn't quietly restore a wallet showing a different account", async () => {
    const okx = provider({ request: vi.fn(async ({ method }: { method: string }) => (method === "eth_chainId" ? SEPOLIA_HEX : [OTHER])) });
    win.okxwallet = okx;
    localStorage.setItem("gb:wallet", "okx");
    vi.mocked(sessionClient.fetchSession).mockResolvedValue(user);
    await mount();
    await waitFor(() => expect(okx.request).toHaveBeenCalledWith({ method: "eth_accounts" }));
    expect(auth.wallet).toBeNull();
  });

  it("says plainly when no wallet can be reached", async () => {
    vi.mocked(sessionClient.fetchSession).mockResolvedValue(user);
    await mount();
    let error: unknown;
    await act(async () => {
      await auth.switchChain(11142220).catch((e: unknown) => (error = e));
    });
    expect((error as Error).message).toMatch(/couldn't reach your wallet\. Open or unlock it/);
  });
});

describe("email wallets when the page lost them (D120)", () => {
  const emailUser = { ...user, walletKind: "embedded" as const };
  afterEach(() => {
    magicState.account = null;
  });

  it("brings the email wallet back on reload", async () => {
    magicState.account = ACCOUNT;
    vi.mocked(sessionClient.fetchSession).mockResolvedValue(emailUser);
    await mount();
    await waitFor(() => expect(auth.wallet).toMatchObject({ address: ACCOUNT, kind: "embedded", label: "Email wallet" }));
  });

  it("asks to sign in with the email again when Magic's login ended", async () => {
    vi.mocked(sessionClient.fetchSession).mockResolvedValue(emailUser);
    await mount();
    let error: unknown;
    await act(async () => {
      await auth.getWalletClient().catch((e: unknown) => (error = e));
    });
    expect((error as Error).message).toMatch(/email sign-in has timed out\. Sign in with your email again/);
    expect((error as Error).message).not.toMatch(/Disconnect/);
    // D236: the page asks for the email code again over the page, with the email filled in.
    expect(auth.user).toBeNull();
    expect(auth.sessionEnded).toEqual({ email: null });
  });

  it("never tells an email user to switch accounts: another email is signed in to Magic here", async () => {
    magicState.account = "0x00000000000000000000000000000000000000e3";
    vi.mocked(sessionClient.fetchSession).mockResolvedValue(emailUser);
    await mount();
    let error: unknown;
    await act(async () => {
      await auth.ensureWallet().catch((e: unknown) => (error = e));
    });
    expect((error as Error).message).toMatch(/signed in to a different email wallet\. Choose Disconnect/);
    expect((error as Error).message).not.toMatch(/Switch to/);
    expect(auth.wallet).toBeNull();
  });
});

describe("signing the GoodCash top-up permit on Base (D122)", () => {
  const BASE_HEX = "0x2105";
  const SIG = `0x${"11".repeat(65)}`;
  const permit = {
    domain: { name: "USD Coin", version: "2", chainId: 8453, verifyingContract: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as const },
    types: { ReceiveWithAuthorization: [{ name: "from", type: "address" }, { name: "value", type: "uint256" }] },
    primaryType: "ReceiveWithAuthorization" as const,
    message: { from: ACCOUNT, value: BigInt(1) },
  };

  /** A wallet on Celo Sepolia that can switch networks. `sign` decides what eth_signTypedData_v4 does. */
  function switching(sign: () => Promise<unknown>, switchable = true) {
    let chain = SEPOLIA_HEX;
    const calls: string[] = [];
    const p = provider();
    p.request = vi.fn(async ({ method, params }: { method: string; params?: Array<{ chainId?: string }> }) => {
      calls.push(method === "wallet_switchEthereumChain" ? `switch:${params?.[0]?.chainId}` : method);
      if (method === "eth_requestAccounts" || method === "eth_accounts") return [ACCOUNT];
      if (method === "eth_chainId") return chain;
      if (method === "wallet_switchEthereumChain") {
        if (!switchable) throw Object.assign(new Error("Unsupported"), { code: 4200 });
        chain = params![0].chainId!;
        return null;
      }
      if (method === "eth_signTypedData_v4") return sign();
      return null;
    }) as typeof p.request;
    return { p, calls, chain: () => chain };
  }

  async function connected(p: ReturnType<typeof provider>) {
    win.okxwallet = p;
    await mount();
    await act(async () => {
      await auth.connectWallet("okx", ATTESTATION);
    });
  }

  it("moves the wallet to Base, signs, and moves it back to the chain it was on", async () => {
    const w = switching(async () => SIG);
    await connected(w.p);
    let sig: string | undefined;
    await act(async () => {
      sig = await auth.signTypedDataOn(base, permit);
    });
    expect(sig).toBe(SIG);
    const switches = w.calls.filter((c) => c.startsWith("switch:") || c === "eth_signTypedData_v4");
    expect(switches).toEqual([`switch:${BASE_HEX}`, "eth_signTypedData_v4", `switch:${SEPOLIA_HEX}`]);
    expect(w.chain()).toBe(SEPOLIA_HEX);
    expect(auth.wallet?.chainId).toBe(11142220);
  });

  it("moves it back even when the person refuses to sign", async () => {
    const w = switching(async () => {
      throw Object.assign(new Error("User rejected"), { code: 4001 });
    });
    await connected(w.p);
    await act(async () => {
      await expect(auth.signTypedDataOn(base, permit)).rejects.toThrow();
    });
    expect(w.chain()).toBe(SEPOLIA_HEX);
  });

  it("signs without switching when the wallet can't switch", async () => {
    const w = switching(async () => SIG, false);
    await connected(w.p);
    await act(async () => {
      await expect(auth.signTypedDataOn(base, permit)).resolves.toBe(SIG);
    });
    expect(w.calls).toContain("eth_signTypedData_v4");
    expect(w.chain()).toBe(SEPOLIA_HEX);
  });

  /** Signed in, but the page lost the wallet: it is locked until asked, and answers with `account`. */
  function lockedSigner(account: string) {
    const calls: string[] = [];
    const p = provider({
      request: vi.fn(async ({ method }: { method: string }) => {
        calls.push(method);
        if (method === "eth_accounts") return [];
        if (method === "eth_requestAccounts") return [account];
        if (method === "eth_chainId") return "0x2105";
        if (method === "eth_signTypedData_v4") return SIG;
        return null;
      }),
    });
    return { p, calls };
  }

  it("gets the session's wallet back when the page lost it, then signs (D120)", async () => {
    const w = lockedSigner(ACCOUNT);
    win.okxwallet = w.p;
    localStorage.setItem("gb:wallet", "okx");
    vi.mocked(sessionClient.fetchSession).mockResolvedValue(user);
    await mount();
    await waitFor(() => expect(w.calls).toContain("eth_accounts"));
    await act(async () => {
      await expect(auth.signTypedDataOn(base, permit)).resolves.toBe(SIG);
    });
    expect(w.calls).toContain("eth_requestAccounts");
  });

  it("never signs with a different account than the one signed in", async () => {
    const w = lockedSigner("0x00000000000000000000000000000000000000d2");
    win.okxwallet = w.p;
    localStorage.setItem("gb:wallet", "okx");
    vi.mocked(sessionClient.fetchSession).mockResolvedValue(user);
    await mount();
    await waitFor(() => expect(w.calls).toContain("eth_accounts"));
    await act(async () => {
      await expect(auth.signTypedDataOn(base, permit)).rejects.toThrow(/different account/);
    });
    expect(w.calls).not.toContain("eth_signTypedData_v4");
  });

  it("refuses an answer that isn't a signature", async () => {
    const w = switching(async () => "0x1234");
    await connected(w.p);
    await act(async () => {
      await expect(auth.signTypedDataOn(base, permit)).rejects.toThrow(/signature/);
    });
  });
});

describe("email code: the button never spins forever", () => {
  async function send() {
    await act(async () => {
      await auth.sendEmailCode("a@example.com");
    });
    await waitFor(() => expect(magicState.otp).not.toBeNull());
    // Not returned from this async function: the fake is thenable, so awaiting it would wait on Magic forever.
    return { otp: magicState.otp as FakeOtp };
  }
  afterEach(() => {
    magicState.otp = null;
    vi.useRealTimers();
  });

  it("asks to approve the device when Magic wants that first, then waits for the code", async () => {
    await mount();
    const { otp } = await send();
    act(() => otp.fire("device-needs-approval"));
    await waitFor(() => expect(auth.phase).toBe("awaiting-device"));
    act(() => otp.fire("device-approved"));
    await waitFor(() => expect(auth.phase).toBe("sending-code"));
    act(() => otp.fire("email-otp-sent"));
    await waitFor(() => expect(auth.phase).toBe("awaiting-code"));
  });

  it("doesn't time out while the person approves the device, but does if Magic stalls after approval", async () => {
    await mount();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { otp } = await send();
    act(() => otp.fire("device-needs-approval"));
    await act(async () => {
      vi.advanceTimersByTime(120_000);
    });
    expect(auth.phase).toBe("awaiting-device");
    act(() => otp.fire("device-approved"));
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(auth.error).toMatch(/taking longer than usual/);
  });

  it("cancels Magic's request when the person starts over", async () => {
    await mount();
    const { otp } = await send();
    act(() => otp.fire("device-needs-approval"));
    act(() => auth.reset());
    expect(otp.emitted).toContain("cancel");
    expect(auth.phase).toBe("idle");
  });

  it("says so when the approval link expired", async () => {
    await mount();
    const { otp } = await send();
    act(() => otp.fire("device-verification-email-sent"));
    act(() => otp.fire("device-verification-link-expired"));
    await waitFor(() => expect(auth.phase).toBe("error"));
    expect(auth.error).toMatch(/approval link expired/);
    expect(otp.emitted).toContain("cancel");
  });

  it("explains the extra sign-in step instead of waiting on it", async () => {
    await mount();
    const { otp } = await send();
    act(() => otp.fire("mfa-sent-handle"));
    await waitFor(() => expect(auth.error).toMatch(/extra sign-in step/));
  });

  it("says it's slow after a minute but keeps the attempt alive, so a late code still works", async () => {
    await mount();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { otp } = await send();
    await act(async () => {
      vi.advanceTimersByTime(59_000);
    });
    expect(auth.phase).toBe("sending-code");
    await act(async () => {
      vi.advanceTimersByTime(1_000);
    });
    expect(auth.phase).toBe("error");
    expect(auth.error).toMatch(/taking longer than usual/);
    expect(otp.emitted).not.toContain("cancel");
    act(() => otp.fire("email-otp-sent"));
    await waitFor(() => expect(auth.phase).toBe("awaiting-code"));
    expect(auth.error).toBeNull();
  });

  it("doesn't time out once the code was sent, and ignores an attempt that was reset", async () => {
    await mount();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { otp } = await send();
    act(() => otp.fire("email-otp-sent"));
    await act(async () => {
      vi.advanceTimersByTime(61_000);
    });
    expect(auth.phase).toBe("awaiting-code");
    act(() => auth.reset());
    act(() => otp.fire("email-otp-sent"));
    expect(auth.phase).toBe("idle");
  });
});

describe("a session that ends while the page is open (D236)", () => {
  const emailUser = { ...user, walletKind: "embedded" as const, email: "builder@example.com" };
  const realFetch = window.fetch;
  let signedIn = false;
  beforeEach(() => {
    signedIn = false;
    window.fetch = vi.fn(async () =>
      signedIn ? new Response("{}", { status: 200 }) : new Response(JSON.stringify({ error: "unauthenticated" }), { status: 401 }),
    ) as unknown as typeof fetch;
  });
  afterEach(() => {
    window.fetch = realFetch;
    magicState.account = null;
  });

  it("signs an email user back in quietly and retries the call", async () => {
    magicState.account = ACCOUNT;
    vi.mocked(sessionClient.fetchSession).mockResolvedValue(emailUser);
    vi.mocked(sessionClient.signInWithEthereum).mockImplementation(async () => {
      signedIn = true;
      return emailUser;
    });
    await mount();
    let status = 0;
    await act(async () => {
      status = (await window.fetch("/api/credits")).status;
    });
    expect(status).toBe(200);
    expect(sessionClient.signInWithEthereum).toHaveBeenCalledWith(expect.objectContaining({ walletKind: "embedded", address: ACCOUNT }));
    expect(auth.user?.wallet).toBe(ACCOUNT);
    expect(auth.sessionEnded).toBeFalsy();
  });

  it("asks a browser-wallet user to sign in again instead of popping up a signature", async () => {
    vi.mocked(sessionClient.fetchSession).mockResolvedValue(user);
    await mount();
    let status = 0;
    await act(async () => {
      status = (await window.fetch("/api/credits")).status;
    });
    expect(status).toBe(401);
    expect(sessionClient.signInWithEthereum).not.toHaveBeenCalled();
    expect(auth.user).toBeNull();
    expect(auth.sessionEnded).toEqual({ email: null });
  });
});
