import * as React from "react";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { base, celo, celoSepolia } from "viem/chains";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuth } from "../context";
import type { PartnerId, PartnerKeys } from "../partners";
import * as sessionClient from "../session-client";
import type { AuthApi, SessionUser } from "../types";
import { MagicAuthProvider } from "./magic-auth";

/**
 * Shared sign-in (D234, D279): a wallet lives in the Magic app that made it, so every step has to use that app's
 * instance and never another's. Magic is faked here, one record per publishable key.
 */
vi.mock("../session-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../session-client")>();
  return { ...actual, fetchSession: vi.fn(), signInWithEthereum: vi.fn(), endSession: vi.fn(async () => {}) };
});

interface FakeMagic {
  chains: number[];
  switchChain: ReturnType<typeof vi.fn>;
  logout: ReturnType<typeof vi.fn>;
  emails: string[];
  signed: string[];
}
const fake = vi.hoisted(() => ({
  /** Every Magic instance the page made, by publishable key. */
  made: {} as Record<string, FakeMagic>,
  count: 0,
  /** Which keys have someone logged in. */
  loggedIn: new Set<string>(),
  switchFails: false,
}));

const ACCOUNT = "0x00000000000000000000000000000000000000c1" as const;
const SIG = `0x${"11".repeat(65)}`;

vi.mock("@magic-ext/evm", () => ({
  EVMExtension: class {
    constructor(public chains: Array<{ chainId: number }>) {}
  },
}));
vi.mock("magic-sdk", () => ({
  Magic: class {
    auth;
    user;
    evm;
    rpcProvider;
    constructor(key: string, options: { extensions: Array<{ chains: Array<{ chainId: number }> }> }) {
      fake.count++;
      const me: FakeMagic = {
        chains: options.extensions[0].chains.map((c) => c.chainId),
        switchChain: vi.fn(async () => {
          if (fake.switchFails) throw new Error("blocked by content security policy");
        }),
        logout: vi.fn(async () => true),
        emails: [],
        signed: [],
      };
      fake.made[key] = me;
      this.auth = {
        loginWithEmailOTP: ({ email }: { email: string }) => {
          me.emails.push(email);
          const listeners = new Map<string, () => void>();
          let done: (v: string) => void = () => undefined;
          const promise = new Promise<string>((r) => (done = r));
          setTimeout(() => listeners.get("email-otp-sent")?.());
          return {
            on(event: string, cb: () => void) {
              listeners.set(event, cb);
              return this;
            },
            emit(event: string) {
              if (event !== "verify-email-otp") return;
              fake.loggedIn.add(key);
              done("did");
            },
            then: promise.then.bind(promise),
          };
        },
      };
      this.user = { isLoggedIn: async () => fake.loggedIn.has(key), logout: me.logout, generateIdToken: async () => "did-token", revealEVMPrivateKey: vi.fn() };
      this.evm = { switchChain: me.switchChain };
      this.rpcProvider = {
        request: async ({ method }: { method: string }) => {
          if (method === "eth_chainId") return "0xa4ec";
          if (method === "eth_accounts") return fake.loggedIn.has(key) ? [ACCOUNT] : [];
          me.signed.push(method);
          return SIG;
        },
        on: () => undefined,
      };
    }
  },
}));

const OWN = "pk_test_OWN";
const KEYS = { gooddrops: "pk_test_DROPS", goodcash: "pk_test_CASH" } satisfies PartnerKeys;
const NAMES = { gooddrops: "GoodDrops", goodcash: "GoodCash" };
const ATTESTATION = { ageOk: true, notUsPerson: true };
const userFrom = (app: PartnerId): SessionUser => ({ id: "u1", wallet: ACCOUNT, walletKind: "embedded", magicApp: app, verified: false });

let auth: AuthApi;
function Probe() {
  const api = useAuth();
  React.useEffect(() => {
    auth = api;
  });
  return null;
}
async function mount(partnerKeys: PartnerKeys = KEYS) {
  render(
    <MagicAuthProvider publishableKey={OWN} partnerKeys={partnerKeys}>
      <Probe />
    </MagicAuthProvider>,
  );
  await waitFor(() => expect(auth.ready).toBe(true));
}
async function signIn(via?: PartnerId) {
  await act(async () => {
    await auth.sendEmailCode("ada@example.com", via);
  });
  await waitFor(() => expect(auth.phase).toBe("awaiting-code"));
  await act(async () => {
    await auth.verifyEmailCode("123456", ATTESTATION);
  });
}

beforeEach(() => {
  fake.made = {};
  fake.count = 0;
  fake.loggedIn.clear();
  fake.switchFails = false;
  localStorage.clear();
  vi.mocked(sessionClient.fetchSession).mockResolvedValue(null);
  vi.mocked(sessionClient.signInWithEthereum).mockImplementation(async (args) => ({
    id: "u1",
    wallet: args.address,
    walletKind: args.walletKind,
    ...(args.magicApp && args.magicApp !== "own" ? { magicApp: args.magicApp } : {}),
    verified: false,
  }));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("our own email sign-in with partners switched on", () => {
  it("makes no Magic instance until someone signs in, then only ours, with a DID token", async () => {
    await mount();
    expect(auth.partners).toEqual(["gooddrops", "goodcash"]);
    expect(fake.count).toBe(0);
    await signIn();
    expect(Object.keys(fake.made)).toEqual([OWN]);
    expect(sessionClient.signInWithEthereum).toHaveBeenCalledWith(expect.objectContaining({ walletKind: "embedded", magicApp: "own", didToken: expect.any(Function) }));
    expect(auth.wallet?.label).toBe("Email wallet");
    expect(auth.exportKey).toBeDefined();
    expect(localStorage.getItem("gb:login")).toBeNull();
  });
});

describe.each(["gooddrops", "goodcash"] as const)("signing in with %s", (id) => {
  const key = KEYS[id];

  it("uses only that partner's Magic app, with no DID token and no key export", async () => {
    await mount();
    await signIn(id);
    expect(Object.keys(fake.made)).toEqual([key]);
    expect(fake.made[key].emails).toEqual(["ada@example.com"]);
    expect(sessionClient.signInWithEthereum).toHaveBeenCalledWith(expect.objectContaining({ address: ACCOUNT, walletKind: "embedded", magicApp: id, didToken: undefined }));
    expect(auth.user).toMatchObject({ walletKind: "embedded", magicApp: id });
    expect(auth.wallet).toMatchObject({ kind: "embedded", label: `${NAMES[id]} wallet` });
    expect(auth.exportKey).toBeUndefined();
    expect(localStorage.getItem("gb:login")).toBe(id);
  });

  it("restores the wallet after a reload, switches chain, signs and signs out through that app", async () => {
    fake.loggedIn.add(key);
    vi.mocked(sessionClient.fetchSession).mockResolvedValue(userFrom(id));
    await mount();
    await waitFor(() => expect(auth.wallet).toMatchObject({ address: ACCOUNT, label: `${NAMES[id]} wallet` }));
    await act(async () => {
      await auth.switchChain(celoSepolia.id);
    });
    expect(fake.made[key].switchChain).toHaveBeenCalledWith(celoSepolia.id);
    const client = await auth.getWalletClient();
    await client.signMessage({ account: ACCOUNT, message: "hello" });
    expect(fake.made[key].signed).toEqual(["personal_sign"]);
    await act(async () => {
      await auth.signOut();
    });
    expect(fake.made[key].logout).toHaveBeenCalledTimes(1);
    expect(auth.user).toBeNull();
    expect(Object.keys(fake.made)).toEqual([key]);
  });

  it("gets an ended session back quietly through that app, still with no DID token", async () => {
    fake.loggedIn.add(key);
    vi.mocked(sessionClient.fetchSession).mockResolvedValue(userFrom(id));
    const realFetch = window.fetch;
    let signedIn = false;
    window.fetch = vi.fn(async () => (signedIn ? new Response("{}") : new Response(JSON.stringify({ error: "unauthenticated" }), { status: 401 }))) as unknown as typeof fetch;
    vi.mocked(sessionClient.signInWithEthereum).mockImplementation(async () => {
      signedIn = true;
      return userFrom(id);
    });
    try {
      await mount();
      let status = 0;
      await act(async () => {
        status = (await window.fetch("/api/credits")).status;
      });
      expect(status).toBe(200);
    } finally {
      cleanup();
      window.fetch = realFetch;
    }
    expect(sessionClient.signInWithEthereum).toHaveBeenCalledWith(expect.objectContaining({ magicApp: id, didToken: undefined }));
    expect(Object.keys(fake.made)).toEqual([key]);
  });

  it("names the partner when its sign-in ran out", async () => {
    vi.mocked(sessionClient.fetchSession).mockResolvedValue(userFrom(id));
    await mount();
    let error: unknown;
    await act(async () => {
      await auth.getWalletClient().catch((e: unknown) => (error = e));
    });
    expect((error as Error).message).toContain(`Your ${NAMES[id]} sign-in has timed out. Choose ${id === "gooddrops" ? "Sign in with" : "Continue with"} ${NAMES[id]} again`);
  });

  it("keeps the label, says it is off, and still signs out when the partner is switched off", async () => {
    fake.loggedIn.add(key);
    vi.mocked(sessionClient.fetchSession).mockResolvedValue(userFrom(id));
    await mount({});
    expect(auth.partners).toEqual([]);
    expect(auth.user?.magicApp).toBe(id);
    let error: unknown;
    await act(async () => {
      await auth.ensureWallet().catch((e: unknown) => (error = e));
    });
    expect((error as Error).message).toContain(`Signing in with ${NAMES[id]} is switched off`);
    await act(async () => {
      await auth.signOut();
    });
    expect(auth.user).toBeNull();
    // Never opened in our own Magic app instead: that would be a different wallet.
    expect(fake.count).toBe(0);
  });
});

describe("Base, for the GoodCash top-up permit (D122)", () => {
  const permit = {
    domain: { name: "USD Coin", version: "2", chainId: base.id, verifyingContract: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as const },
    types: { ReceiveWithAuthorization: [{ name: "from", type: "address" }, { name: "value", type: "uint256" }] },
    primaryType: "ReceiveWithAuthorization" as const,
    message: { from: ACCOUNT, value: BigInt(1) },
  };

  it("is set up for our wallets and GoodCash's, not GoodDrops'", async () => {
    await mount();
    await signIn();
    await signIn("goodcash");
    await signIn("gooddrops");
    expect(fake.made[OWN].chains).toEqual([celo.id, celoSepolia.id, base.id]);
    expect(fake.made[KEYS.goodcash].chains).toEqual([celo.id, celoSepolia.id, base.id]);
    expect(fake.made[KEYS.gooddrops].chains).toEqual([celo.id, celoSepolia.id]);
  });

  it("moves a GoodCash wallet to Base, signs, and moves it back to Celo", async () => {
    await mount();
    await signIn("goodcash");
    await act(async () => {
      expect(await auth.signTypedDataOn(base, permit)).toBe(SIG);
    });
    expect(fake.made[KEYS.goodcash].switchChain.mock.calls).toEqual([[base.id], [celo.id]]);
  });

  it("still asks for the signature when GoodCash hasn't allowed Base", async () => {
    await mount();
    await signIn("goodcash");
    fake.switchFails = true;
    await act(async () => {
      expect(await auth.signTypedDataOn(base, permit)).toBe(SIG);
    });
    expect(fake.made[KEYS.goodcash].signed).toEqual(["eth_signTypedData_v4"]);
  });
});
