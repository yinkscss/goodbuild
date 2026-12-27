// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const WALLET = "0xAbCDEF0000000000000000000000000000000001";
const GD = "0x62B8B11039FcfE5aB0C56E502b1C372A3d2a9c7A";
const TREASURY = "0x00000000000000000000000000000000000000aa";
const TX = `0x${"ab".repeat(32)}`;
const PAY = "0xc454fB9fe5Cb627b7970a93E8BDE58A5461CB378";
// keccak256("pa_1"), as Jara's orderRefOf computes it.
const REF = orderRefOf("pa_1");
const RAW = "Provider X rejected the bill: balance too low for SECRET-RAW-TEXT";

const mocks = vi.hoisted(() => ({ quote: vi.fn(), confirm: vi.fn(), status: vi.fn(), balance: vi.fn(), price: vi.fn(), sponsor: vi.fn(), record: vi.fn() }));
let session: { user: { id: string; wallet: string } } | null;

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/http", async (original) => {
  const real = await original<typeof import("@/server/auth/http")>();
  const { AuthError } = await import("@/server/auth/errors");
  return {
    ...real,
    requireSession: async () => {
      if (!session) throw new AuthError("unauthenticated");
      return session;
    },
  };
});
vi.mock("@/server/partners/jara", async (original) => ({
  ...(await original<typeof import("@/server/partners/jara")>()),
  quoteAirtime: mocks.quote,
  confirmAirtime: mocks.confirm,
  airtimeStatus: mocks.status,
}));
vi.mock("@/server/cashout/one-tap", () => ({ viemCashoutReader: () => ({ gdBalance: mocks.balance }) }));
vi.mock("@/server/daily-build/price", () => ({ ngnPerGd: mocks.price }));
vi.mock("@/server/db/client", () => ({ getDb: async () => ({}) }));
vi.mock("@/server/partners/airtime-orders", () => ({ recordAirtimeOrder: mocks.record }));
vi.mock("@/server/gas-grant/payment-grant", () => ({ PaymentFeeError: class PaymentFeeError extends Error {}, sponsorPaymentFee: mocks.sponsor }));

import { orderRefOf } from "@/lib/airtime";
import { JaraError, type JaraOrder } from "@/server/partners/jara";
import { resetAirtimeLimits } from "./_shared";
import { POST as confirmRoute } from "./confirm/route";
import { POST as quoteRoute } from "./quote/route";
import { GET as statusRoute } from "./status/route";

const order = (over: Partial<JaraOrder> = {}): JaraOrder => ({
  id: "pa_1", status: "quoted", network: "mtn", phone: "0803•••567", amountNgn: 500, gd: "3260", gdWei: "3260000000000000000000",
  payTo: TREASURY, payer: WALLET as `0x${string}`, token: GD, payContract: PAY, orderRef: REF, expiresAt: "2026-12-04T10:15:00.000Z", txHash: null, refundHash: null,
  explorerUrl: null, message: RAW, ...over,
});
const post = (url: string, body: unknown) => new Request(`http://t/api/airtime/${url}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const get = (id: string) => new Request(`http://t/api/airtime/status?id=${id}`);
const json = async (res: Response) => (await res.json()) as Record<string, unknown>;

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("JARA_PARTNER_KEY", "k_test");
  vi.stubEnv("JARA_PARTNER", "");
  Object.values(mocks).forEach((m) => m.mockReset());
  mocks.balance.mockResolvedValue(BigInt("52000") * BigInt(10) ** BigInt(18));
  mocks.price.mockResolvedValue(0.1535);
  resetAirtimeLimits();
  session = { user: { id: "u1", wallet: WALLET.toLowerCase() } };
});

describe("POST /api/airtime/quote", () => {
  it("quotes for the session's wallet and returns only what the wallet needs", async () => {
    mocks.quote.mockResolvedValue(order());
    const res = await quoteRoute(post("quote", { phone: "0803 123 4567", amountNgn: 500, network: "mtn", payer: "0x0000000000000000000000000000000000000bad" }));
    expect(res.status).toBe(201);
    expect(mocks.quote).toHaveBeenCalledWith({ phone: "08031234567", amountNgn: 500, payer: WALLET.toLowerCase(), network: "mtn" });
    const body = await json(res);
    expect(body.quote).toEqual({ id: "pa_1", network: "mtn", phone: "0803•••567", amountNgn: 500, gd: "3260", gdWei: "3260000000000000000000", payContract: PAY, orderRef: REF, expiresAt: "2026-12-04T10:15:00.000Z" });
    // Fees are covered for both calls: approve on G$ (estimated), then pay on JaraPartnerPay (fixed gas).
    const calls = mocks.sponsor.mock.calls[0][4] as { to: string; data: string; gas?: bigint }[];
    expect(calls.map((c) => c.to)).toEqual([GD, PAY]);
    expect(calls[0].data.startsWith("0x095ea7b3")).toBe(true); // approve(address,uint256)
    expect(calls[0].gas).toBeUndefined();
    expect(calls[1].gas).toBeGreaterThan(BigInt(0));
    expect(JSON.stringify(body)).not.toContain("SECRET-RAW-TEXT");
  });

  it("refuses a quote that isn't paid through the pinned JaraPartnerPay, or whose order reference doesn't match", async () => {
    for (const bad of [{ payContract: null }, { payContract: undefined }, { payContract: TREASURY as `0x${string}` }, { orderRef: orderRefOf("pa_2") }]) {
      mocks.quote.mockResolvedValueOnce(order(bad));
      const res = await quoteRoute(post("quote", { phone: "08031234567", amountNgn: 500 }));
      expect(res.status).toBe(502);
    }
    expect(mocks.sponsor).not.toHaveBeenCalled();
  });

  it("saves the order before the wallet can pay, and stops with nothing paid when it can't be saved (D271)", async () => {
    mocks.quote.mockResolvedValue(order());
    expect((await quoteRoute(post("quote", { phone: "08031234567", amountNgn: 500 }))).status).toBe(201);
    expect(mocks.record).toHaveBeenCalledWith(expect.anything(), "u1", expect.objectContaining({ id: "pa_1" }));
    mocks.sponsor.mockClear();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.record.mockRejectedValueOnce(new Error("db down"));
    const res = await quoteRoute(post("quote", { phone: "08031234567", amountNgn: 500 }));
    expect(res.status).toBe(500);
    expect((await json(res)).quote).toBeUndefined();
    expect(mocks.sponsor).not.toHaveBeenCalled();
  });

  it("needs a session, and says plainly when airtime is off", async () => {
    session = null;
    expect((await quoteRoute(post("quote", { phone: "08031234567", amountNgn: 500 }))).status).toBe(401);
    session = { user: { id: "u1", wallet: WALLET } };
    vi.stubEnv("JARA_PARTNER_KEY", "");
    const res = await quoteRoute(post("quote", { phone: "08031234567", amountNgn: 500 }));
    expect(res.status).toBe(503);
    expect(mocks.quote).not.toHaveBeenCalled();
    vi.stubEnv("JARA_PARTNER_KEY", "k");
    vi.stubEnv("JARA_PARTNER", "off");
    expect((await quoteRoute(post("quote", { phone: "08031234567", amountNgn: 500 }))).status).toBe(503);
  });

  it("turns the switch on at runtime, with no rebuild", async () => {
    mocks.quote.mockResolvedValue(order());
    vi.stubEnv("JARA_PARTNER_KEY", "");
    expect((await quoteRoute(post("quote", { phone: "08031234567", amountNgn: 500 }))).status).toBe(503);
    vi.stubEnv("JARA_PARTNER_KEY", "k_now");
    expect((await quoteRoute(post("quote", { phone: "08031234567", amountNgn: 500 }))).status).toBe(201);
  });

  it("refuses a bad number, a tiny amount and a missing body before calling Jara", async () => {
    expect((await quoteRoute(post("quote", { phone: "12345", amountNgn: 500 }))).status).toBe(422);
    expect((await quoteRoute(post("quote", { phone: "08031234567", amountNgn: 50 }))).status).toBe(400);
    expect((await quoteRoute(post("quote", {}))).status).toBe(400);
    expect(mocks.quote).not.toHaveBeenCalled();
  });

  it("says how much more G$ is needed when the wallet is short", async () => {
    mocks.quote.mockResolvedValue(order());
    mocks.balance.mockResolvedValue(BigInt("1200") * BigInt(10) ** BigInt(18));
    const res = await quoteRoute(post("quote", { phone: "08031234567", amountNgn: 500 }));
    expect(res.status).toBe(422);
    const body = await json(res);
    expect(body.error).toBe("not_enough_gd");
    expect(body.message).toBe("You need about 3,260 G$ for this airtime; you have 1,200 G$.");
    expect(body.missingGd).toBe(2060);
  });

  it("refuses a quote for another payer, another token or a price far above the market", async () => {
    for (const bad of [order({ payer: "0x0000000000000000000000000000000000000bad" }), order({ token: "0x0000000000000000000000000000000000000bad" }), order({ gdWei: "9000000000000000000000", gd: "9000" })]) {
      mocks.quote.mockResolvedValueOnce(bad);
      const res = await quoteRoute(post("quote", { phone: "08031234567", amountNgn: 500 }));
      expect(res.status).toBe(502);
    }
  });

  it("never passes Jara's own words on, and maps its failures to plain ones", async () => {
    const cases: Array<[JaraError, number, string]> = [
      [new JaraError("bad_request", RAW, 400), 422, "invalid"],
      [new JaraError("bad_request", RAW, 429), 429, "busy"],
      [new JaraError("not_configured", RAW, 503), 503, "off"],
      [new JaraError("unavailable", RAW, 502), 502, "unavailable"],
    ];
    for (const [err, status, code] of cases) {
      mocks.quote.mockRejectedValueOnce(err);
      const res = await quoteRoute(post("quote", { phone: "08031234567", amountNgn: 500 }));
      const text = JSON.stringify(await json(res));
      expect(res.status).toBe(status);
      expect(text).toContain(`"error":"${code}"`);
      expect(text).not.toContain("SECRET-RAW-TEXT");
      expect(text).not.toMatch(/jara/i);
    }
  });

  it("limits how often one person can ask", async () => {
    mocks.quote.mockResolvedValue(order());
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await quoteRoute(post("quote", { phone: "08031234567", amountNgn: 500 }))).status);
    expect(codes).toEqual([201, 201, 201, 201, 201, 429]);
    session = { user: { id: "u2", wallet: WALLET } };
    expect((await quoteRoute(post("quote", { phone: "08031234567", amountNgn: 500 }))).status).toBe(201);
  });
});

describe("POST /api/airtime/confirm", () => {
  it("checks the order is theirs, then confirms the transaction", async () => {
    mocks.status.mockResolvedValue(order());
    mocks.confirm.mockResolvedValue(order({ status: "paid", txHash: TX }));
    const res = await confirmRoute(post("confirm", { id: "pa_1", txHash: TX }));
    expect(res.status).toBe(200);
    expect(mocks.confirm).toHaveBeenCalledWith("pa_1", TX);
    const body = await json(res);
    expect(body.order).toEqual({ id: "pa_1", status: "paid", network: "mtn", phone: "0803•••567", amountNgn: 500, gd: "3260", txHash: TX });
    expect(JSON.stringify(body)).not.toContain("SECRET-RAW-TEXT");
  });

  it("saves what Jara says, and a database problem never blocks a payment already made (D271)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.record.mockRejectedValue(new Error("db down"));
    mocks.status.mockResolvedValue(order());
    mocks.confirm.mockResolvedValue(order({ status: "paid", txHash: TX }));
    expect((await confirmRoute(post("confirm", { id: "pa_1", txHash: TX }))).status).toBe(200);
    expect(mocks.record.mock.calls.map((c) => (c[2] as JaraOrder).status)).toEqual(["quoted", "paid"]);
    expect((await statusRoute(get("pa_1"))).status).toBe(200);
  });

  it("won't touch someone else's order", async () => {
    mocks.status.mockResolvedValue(order({ payer: "0x0000000000000000000000000000000000000bad" }));
    expect((await confirmRoute(post("confirm", { id: "pa_1", txHash: TX }))).status).toBe(404);
    expect(mocks.confirm).not.toHaveBeenCalled();
  });

  it("doesn't confirm twice once Jara already has the payment", async () => {
    mocks.status.mockResolvedValue(order({ status: "submitted" }));
    const res = await confirmRoute(post("confirm", { id: "pa_1", txHash: TX }));
    expect(res.status).toBe(200);
    expect(mocks.confirm).not.toHaveBeenCalled();
  });

  it("still tells Jara about a payment that landed after the price expired, so it can refund it", async () => {
    mocks.status.mockResolvedValue(order({ status: "expired" }));
    mocks.confirm.mockResolvedValue(order({ status: "refund_pending", txHash: TX }));
    const res = await confirmRoute(post("confirm", { id: "pa_1", txHash: TX }));
    expect(res.status).toBe(200);
    expect(mocks.confirm).toHaveBeenCalledWith("pa_1", TX);
    expect(((await json(res)).order as { status: string }).status).toBe("refund_pending");
  });

  it("answers 202 while the payment isn't on Celo yet, and gives recovery-safe copy for Jara rejections", async () => {
    mocks.status.mockResolvedValue(order());
    mocks.confirm.mockRejectedValueOnce(new JaraError("retry", RAW, 409));
    const wait = await confirmRoute(post("confirm", { id: "pa_1", txHash: TX }));
    expect(wait.status).toBe(202);
    expect(await json(wait)).toEqual({ pending: true });
    mocks.confirm.mockRejectedValueOnce(new JaraError("bad_request", RAW, 410));
    const gone = await confirmRoute(post("confirm", { id: "pa_1", txHash: TX }));
    expect(gone.status).toBe(422);
    const goneBody = await json(gone);
    expect(JSON.stringify(goneBody)).toContain("Jara still needs to resolve your G$ payment");
    expect(JSON.stringify(goneBody)).not.toContain("SECRET-RAW-TEXT");
    mocks.confirm.mockRejectedValueOnce(new JaraError("bad_request", RAW, 400));
    const rejected = await confirmRoute(post("confirm", { id: "pa_1", txHash: TX }));
    const rejectedBody = await json(rejected);
    expect(rejected.status).toBe(422);
    expect(rejectedBody.message).toContain("Don't send G$ again");
    expect(rejectedBody.message).not.toContain("number and amount");
    expect(JSON.stringify(rejectedBody)).not.toContain("SECRET-RAW-TEXT");

    mocks.confirm.mockRejectedValueOnce(new JaraError("bad_request", "That transaction did not pay G$ 680 for this order.", 400));
    const unmatched = await confirmRoute(post("confirm", { id: "pa_1", txHash: TX }));
    expect((await json(unmatched)).message).toContain("Jara hasn't matched this payment to your order yet");
  });

  it("does not turn a status rejection during recovery into an invalid-number message", async () => {
    mocks.status.mockRejectedValueOnce(new JaraError("bad_request", RAW, 400));
    const res = await confirmRoute(post("confirm", { id: "pa_1", txHash: TX }));
    const body = await json(res);
    expect(res.status).toBe(422);
    expect(body.message).toContain("Jara couldn't verify this G$ payment yet");
    expect(body.message).not.toContain("number and amount");
    expect(JSON.stringify(body)).not.toContain("SECRET-RAW-TEXT");
    expect(mocks.confirm).not.toHaveBeenCalled();
  });

  it("refuses a malformed hash", async () => {
    expect((await confirmRoute(post("confirm", { id: "pa_1", txHash: "0x12" }))).status).toBe(400);
    expect(mocks.status).not.toHaveBeenCalled();
  });
});

describe("GET /api/airtime/status", () => {
  it("returns the order for its own wallet, without Jara's message", async () => {
    mocks.status.mockResolvedValue(order({ status: "done", txHash: TX }));
    const res = await statusRoute(get("pa_1"));
    expect(res.status).toBe(200);
    const body = await json(res);
    expect((body.order as { status: string }).status).toBe("done");
    expect(JSON.stringify(body)).not.toContain("SECRET-RAW-TEXT");
  });

  it("hides other people's orders, and Jara's errors", async () => {
    mocks.status.mockResolvedValueOnce(order({ payer: "0x0000000000000000000000000000000000000bad" }));
    expect((await statusRoute(get("pa_1"))).status).toBe(404);
    mocks.status.mockRejectedValueOnce(new JaraError("not_found", RAW, 404));
    const res = await statusRoute(get("nope"));
    expect(res.status).toBe(404);
    expect(JSON.stringify(await json(res))).not.toContain("SECRET-RAW-TEXT");
    session = null;
    expect((await statusRoute(get("pa_1"))).status).toBe(401);
  });
});
