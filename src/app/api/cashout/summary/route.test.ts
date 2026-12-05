// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/http", async (original) => ({ ...(await original<typeof import("@/server/auth/http")>()), requireSession: async () => ({ user: { id: "u1", wallet: "0x0000000000000000000000000000000000000001" } }) }));
vi.mock("@/server/db/client", () => ({ getDb: async () => ({}) }));
vi.mock("@/server/cashout/one-tap", () => ({ savedAccount: async () => null, viemCashoutReader: () => ({ gdBalance: async () => BigInt(52_000) * BigInt(10) ** BigInt(18) }) }));
vi.mock("@/server/cashout/goodcash", () => ({ summary: async () => ({ provider: "goodcash", open: true, minimumG: 5050 }) }));
vi.mock("@/server/daily-build/price", () => ({ ngnPerGd: async () => 0.1535 }));

import { GET } from "./route";

afterEach(() => vi.unstubAllEnvs());

describe("GET /api/cashout/summary: the airtime switch (Paycrest fallback)", () => {
  beforeEach(() => vi.stubEnv("CASHOUT_PROVIDER", "paycrest"));

  it("offers airtime as soon as the server has Jara's key, read at runtime", async () => {
    vi.stubEnv("JARA_PARTNER_KEY", "");
    expect(((await (await GET()).json()) as { airtime: boolean }).airtime).toBe(false);
    vi.stubEnv("JARA_PARTNER_KEY", "k_live");
    const body = (await (await GET()).json()) as { airtime: boolean; ngnPerGd: number; balanceGd: number };
    expect(body).toMatchObject({ airtime: true, ngnPerGd: 0.1535, balanceGd: 52_000 });
  });

  it("hides it again with JARA_PARTNER=off, keeping the key", async () => {
    vi.stubEnv("JARA_PARTNER_KEY", "k_live");
    vi.stubEnv("JARA_PARTNER", "off");
    expect(((await (await GET()).json()) as { airtime: boolean }).airtime).toBe(false);
  });
});

describe("GET /api/cashout/summary: the provider switch (D210)", () => {
  it("answers from GoodCash by default, with the airtime flag, and from Paycrest only when switched back", async () => {
    vi.stubEnv("JARA_PARTNER_KEY", "k_live");
    expect(await (await GET()).json()).toMatchObject({ provider: "goodcash", minimumG: 5050, airtime: true });
    vi.stubEnv("CASHOUT_PROVIDER", "paycrest");
    expect(await (await GET()).json()).toMatchObject({ provider: "paycrest", balanceGd: 52_000 });
  });
});
