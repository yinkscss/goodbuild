import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  assertMagicLogin: vi.fn(),
  syncGoodId: vi.fn(async () => true),
  getMetadataByToken: vi.fn(async () => ({ email: "ada@example.com" })),
  signInUser: vi.fn(async (_db: unknown, input: { wallet: string; walletKind: string }) => ({ id: "u1", wallet: input.wallet, walletKind: input.walletKind, email: null, verifiedAt: null, displayName: null, avatar: null })),
}));

vi.mock("@/server/auth/siwe", () => ({ verifySignIn: vi.fn(async () => ({ address: "0x00000000000000000000000000000000000000aa", chainId: 42220 })) }));
vi.mock("@/server/auth/tokens", () => ({ readNonceToken: vi.fn(async () => "nonce") }));
vi.mock("@/server/auth/http", async (orig) => ({
  ...(await orig<typeof import("@/server/auth/http")>()),
  requestDomain: vi.fn(async () => "goodbuildit.xyz"),
  setSessionCookie: vi.fn(async () => {}),
  takeNonceCookie: vi.fn(async () => "cookie"),
}));
vi.mock("@/server/auth/magic", () => ({ assertMagicLogin: mocks.assertMagicLogin, magicAdmin: () => ({ users: { getMetadataByToken: mocks.getMetadataByToken } }) }));
vi.mock("@/server/auth/service", async (orig) => ({
  ...(await orig<typeof import("@/server/auth/service")>()),
  signInUser: mocks.signInUser,
  issueSession: vi.fn(async () => ({ token: "t", sessionId: "s" })),
}));
vi.mock("@/server/db/client", () => ({ getDb: vi.fn(async () => ({})) }));
vi.mock("@/server/credits/onchain", () => ({ creditPendingForWallet: vi.fn(async () => {}) }));
vi.mock("@/server/goodid", () => ({ syncGoodId: mocks.syncGoodId }));

import { POST } from "./route";

const post = (body: object) =>
  POST(new Request("https://goodbuildit.xyz/api/auth/verify", { method: "POST", body: JSON.stringify({ message: "m", signature: "0x1234", ...body }) }));

beforeEach(() => vi.clearAllMocks());

describe("POST /api/auth/verify", () => {
  it("checks our own email wallets with a DID token and reads their email", async () => {
    const res = await post({ walletKind: "embedded", didToken: "x".repeat(40) });
    expect(res.status).toBe(200);
    expect(mocks.assertMagicLogin).toHaveBeenCalled();
    expect(mocks.signInUser).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ walletKind: "embedded", email: "ada@example.com" }));
  });

  it("signs a GoodDrops wallet in on its SIWE signature alone, stored as a GoodDrops wallet (D234)", async () => {
    const res = await post({ walletKind: "embedded", magicApp: "gooddrops" });
    expect(res.status).toBe(200);
    expect(mocks.assertMagicLogin).not.toHaveBeenCalled();
    expect(mocks.getMetadataByToken).not.toHaveBeenCalled();
    expect(mocks.signInUser).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ walletKind: "gooddrops", email: undefined }));
    // Already face-verified on GoodDrops: shown as verified at once, with no Verify tap.
    expect((await res.json()).user).toMatchObject({ walletKind: "embedded", magicApp: "gooddrops", verified: true });
    expect(mocks.syncGoodId).toHaveBeenCalled();
  });

  it("forwards only the permitted public link tag after verifying the wallet signature", async () => {
    const res = await post({ walletKind: "external", signupReferral: "gooddrops" });
    expect(res.status).toBe(200);
    expect(mocks.signInUser).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ signupReferral: "gooddrops", walletKind: "external" }));
    mocks.signInUser.mockClear();
    const bad = await post({ walletKind: "external", signupReferral: "unknown" });
    expect(bad.status).not.toBe(200);
    expect(mocks.signInUser).not.toHaveBeenCalled();
  });

  it("never lets a failed chain read block a GoodDrops sign-in", async () => {
    mocks.syncGoodId.mockRejectedValueOnce(new Error("rpc down"));
    const res = await post({ walletKind: "embedded", magicApp: "gooddrops" });
    expect(res.status).toBe(200);
    expect((await res.json()).user).toMatchObject({ verified: false });
  });

  it("signs a GoodCash wallet in the same way, stored as a GoodCash wallet (D279)", async () => {
    const res = await post({ walletKind: "embedded", magicApp: "goodcash" });
    expect(res.status).toBe(200);
    expect(mocks.assertMagicLogin).not.toHaveBeenCalled();
    expect(mocks.getMetadataByToken).not.toHaveBeenCalled();
    expect(mocks.signInUser).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ walletKind: "goodcash", email: undefined }));
    expect((await res.json()).user).toMatchObject({ walletKind: "embedded", magicApp: "goodcash", verified: true });
  });

  it("refuses a partner it doesn't know, and our own app still needs the DID token", async () => {
    for (const magicApp of ["someoneelse", "toString", ""]) {
      const res = await post({ walletKind: "embedded", magicApp });
      expect(res.status).not.toBe(200);
    }
    expect(mocks.signInUser).not.toHaveBeenCalled();
    await post({ walletKind: "embedded", magicApp: "own", didToken: "x".repeat(40) });
    expect(mocks.assertMagicLogin).toHaveBeenCalledTimes(1);
  });

  it("ignores a partner name on a browser wallet", async () => {
    await post({ walletKind: "external", magicApp: "goodcash" });
    expect(mocks.signInUser).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ walletKind: "external" }));
  });

  it("still requires the DID token for our own email wallets", async () => {
    mocks.assertMagicLogin.mockImplementationOnce(() => {
      throw Object.assign(new Error("magic_invalid"), { code: "magic_invalid" });
    });
    const res = await post({ walletKind: "embedded" });
    expect(res.status).not.toBe(200);
    expect(mocks.signInUser).not.toHaveBeenCalled();
  });
});
