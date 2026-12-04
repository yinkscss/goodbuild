import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { JaraError, airtimeStatus, confirmAirtime, isFinal, jaraConfigured, jaraEnabled, quoteAirtime, type JaraOrder } from "./jara";

const PAYER = "0x1111111111111111111111111111111111111111" as const;
const order: JaraOrder = {
  id: "pa_1", status: "quoted", network: "mtn", phone: "0803•••567", amountNgn: 500, gd: "3260", gdWei: "3260000000000000000000",
  payTo: "0x00000000000000000000000000000000000000aa", payer: PAYER, token: "0x62B8B11039FcfE5aB0C56E502b1C372A3d2a9c7A",
  expiresAt: "2026-12-04T10:00:00.000Z", txHash: null, refundHash: null, explorerUrl: null, message: null,
};
const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("Jara airtime client", () => {
  beforeEach(() => {
    vi.stubEnv("JARA_PARTNER_KEY", "k_test");
    vi.stubEnv("JARA_BASE_URL", "https://jara.test/");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("quotes with the partner key, server to server", async () => {
    const f = reply(201, order);
    expect(await quoteAirtime({ phone: "08031234567", amountNgn: 500, payer: PAYER }, f)).toEqual(order);
    const [url, init] = (f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0];
    expect(url).toBe("https://jara.test/api/partner/airtime/quote");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer k_test");
    expect(JSON.parse(String(init.body))).toEqual({ phone: "08031234567", amountNgn: 500, payer: PAYER });
  });

  it("refuses amounts under ₦50 before calling Jara", async () => {
    const f = reply(201, order);
    await expect(quoteAirtime({ phone: "08031234567", amountNgn: 20, payer: PAYER }, f)).rejects.toMatchObject({ code: "bad_request" });
    expect(f).not.toHaveBeenCalled();
  });

  it("confirms and reads status, and maps Jara's errors", async () => {
    expect((await confirmAirtime("pa_1", `0x${"ab".repeat(32)}`, reply(200, { ...order, status: "done" }))).status).toBe("done");
    expect((await airtimeStatus("pa_1", reply(200, { ...order, status: "refunded" }))).status).toBe("refunded");
    await expect(confirmAirtime("pa_1", `0x${"ab".repeat(32)}`, reply(409, { error: "not on Celo yet" }))).rejects.toMatchObject({ code: "retry", message: "not on Celo yet" });
    await expect(airtimeStatus("nope", reply(404, { error: "No such order." }))).rejects.toMatchObject({ code: "not_found" });
    await expect(airtimeStatus("pa_1", reply(401, { error: "Unknown partner key." }))).rejects.toMatchObject({ code: "not_configured" });
    await expect(airtimeStatus("pa_1", reply(503, {}))).rejects.toMatchObject({ code: "unavailable" });
    const down = vi.fn(async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch;
    await expect(airtimeStatus("pa_1", down)).rejects.toBeInstanceOf(JaraError);
  });

  it("says when it isn't configured", async () => {
    vi.stubEnv("JARA_PARTNER_KEY", "");
    expect(jaraConfigured()).toBe(false);
    await expect(airtimeStatus("pa_1", reply(200, order))).rejects.toMatchObject({ code: "not_configured" });
  });

  it("is on at runtime when the key is set, unless JARA_PARTNER is off", () => {
    expect(jaraEnabled({})).toBe(false);
    expect(jaraEnabled({ JARA_PARTNER_KEY: "k" })).toBe(true);
    expect(jaraEnabled({ JARA_PARTNER_KEY: "k", JARA_PARTNER: "on" })).toBe(true);
    expect(jaraEnabled({ JARA_PARTNER_KEY: "k", JARA_PARTNER: " OFF " })).toBe(false);
    expect(jaraEnabled({ JARA_PARTNER_KEY: "  ", JARA_PARTNER: "on" })).toBe(false);
  });

  it("knows which statuses are final", () => {
    expect(["done", "refunded", "expired"].every((s) => isFinal(s as JaraOrder["status"]))).toBe(true);
    expect(isFinal("submitted")).toBe(false);
  });
});
