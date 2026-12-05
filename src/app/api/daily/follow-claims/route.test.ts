// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { session, list, decide } = vi.hoisted(() => ({ session: { user: { id: "u1", wallet: "0xabc" } }, list: vi.fn(async () => []), decide: vi.fn(async (..._a: unknown[]) => ({ status: "confirmed" })) }));
vi.mock("@/server/auth/http", () => ({
  requireSession: vi.fn(async () => session),
  errorResponse: (e: unknown) => new Response(String(e), { status: 500 }),
}));
vi.mock("@/server/db/client", () => ({ getDb: async () => ({}) }));
vi.mock("@/server/settings/mainnet-access", () => ({ isAdminWallet: (w: string) => w === "0xadmin" }));
vi.mock("@/server/daily-build/follow", () => ({ listFollowClaims: list, decideFollowClaim: decide, followClaimImage: vi.fn(async () => null) }));
vi.mock("@/server/daily-build/runtime", () => ({ dailyErrorResponse: () => null, payDeps: () => ({}), readIdentity: vi.fn() }));

import { GET, POST } from "./route";
import { GET as IMAGE } from "./[id]/image/route";

const post = (body: unknown) => new Request("http://x/api/daily/follow-claims", { method: "POST", body: JSON.stringify(body) });
const ID = "6f1c7a4e-1b2c-4d3e-8f90-123456789abc";

beforeEach(() => {
  list.mockClear();
  decide.mockClear();
  session.user.wallet = "0xabc";
});

describe("follow claims admin routes", () => {
  it("answer 403 to anyone who is not an admin, and do nothing", async () => {
    expect((await GET()).status).toBe(403);
    expect((await POST(post({ id: ID, action: "approve" }))).status).toBe(403);
    expect((await IMAGE(new Request("http://x"), { params: Promise.resolve({ id: ID }) } as never)).status).toBe(403);
    expect(list).not.toHaveBeenCalled();
    expect(decide).not.toHaveBeenCalled();
  });

  it("let an admin list and decide", async () => {
    session.user.wallet = "0xadmin";
    expect((await GET()).status).toBe(200);
    expect((await POST(post({ id: ID, action: "approve" }))).status).toBe(200);
    expect(decide).toHaveBeenCalledWith({}, ID, "approve", "0xadmin", expect.anything());
    expect((await POST(post({ id: "nope", action: "approve" }))).status).toBe(400);
  });
});
