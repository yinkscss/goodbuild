// @vitest-environment node
import { createHmac } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

vi.mock("server-only", () => ({}));

import { MIGRATIONS, testBackends, type TestDatabase } from "@/server/credits/test-backends";
import type { Db } from "@/server/db/client";
import { cashOuts } from "@/server/db/daily-build-schema";
import { users } from "@/server/db/schema";
import { applyPaycrestEvent, createCashOut, verifyPaycrestSignature } from "./paycrest";

const order = { amountNaira: 1500, institution: "GTBINGLA", accountIdentifier: "0123456789", accountName: "Ada Obi", refundAddress: "0x7a3f9b21e44d0c6a58f2e9d17b3a0c8e5f21c91e" };

describe("Paycrest signature", () => {
  it("accepts only the HMAC of the raw body with the secret", () => {
    const body = '{"event":"payment_order.validated"}';
    const sig = createHmac("sha256", "s3cret").update(body).digest("hex");
    expect(verifyPaycrestSignature(body, sig, "s3cret")).toBe(true);
    expect(verifyPaycrestSignature(body + " ", sig, "s3cret")).toBe(false);
    expect(verifyPaycrestSignature(body, sig, "other")).toBe(false);
    expect(verifyPaycrestSignature(body, null, "s3cret")).toBe(false);
    expect(verifyPaycrestSignature(body, sig, undefined)).toBe(false);
  });
});

describe.each(testBackends())("Paycrest cash out on $name", (backend) => {
  let database: TestDatabase;
  let db: Db;
  let userId: string;
  beforeAll(async () => {
    database = await backend.open();
    db = database.db;
    await database.migrate(MIGRATIONS);
    [{ id: userId }] = await db.insert(users).values({ wallet: order.refundAddress }).returning({ id: users.id });
  }, 120_000);
  afterAll(async () => {
    await database?.close();
  });

  it("is off without the API key, and refuses under ₦1,000 or a bad account number", async () => {
    await expect(createCashOut(db, userId, order, { env: {} })).rejects.toMatchObject({ code: "off" });
    await expect(createCashOut(db, userId, { ...order, amountNaira: 500 }, { env: { PAYCREST_API_KEY: "k" } })).rejects.toMatchObject({ code: "too_small" });
    await expect(createCashOut(db, userId, { ...order, accountIdentifier: "12345" }, { env: { PAYCREST_API_KEY: "k" } })).rejects.toMatchObject({ code: "bad_account" });
  });

  it("creates a naira-denominated USDC order on Celo with the key server side, refunds to the person's wallet, and tracks it", async () => {
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect((init?.headers as Record<string, string>)["API-Key"]).toBe("k");
      expect(body).toMatchObject({ amount: "1500", amountIn: "fiat", source: { currency: "USDC", network: "celo", refundAddress: order.refundAddress }, destination: { currency: "NGN", recipient: { institution: "GTBINGLA", accountIdentifier: "0123456789" } } });
      return new Response(JSON.stringify({ status: "success", data: { id: "ord_1", status: "initiated", providerAccount: { network: "celo", receiveAddress: "0x00000000000000000000000000000000000000ff", amountToTransfer: "1.12", currency: "USDC", validUntil: "2026-12-04T13:00:00Z" } } }), { status: 201 });
    });
    const o = await createCashOut(db, userId, order, { env: { PAYCREST_API_KEY: "k" }, fetch: fetch as unknown as typeof globalThis.fetch });
    expect(o).toMatchObject({ id: "ord_1", amountToTransfer: "1.12" });
    const [row] = await db.select().from(cashOuts).where(eq(cashOuts.paycrestId, "ord_1"));
    expect(row).toMatchObject({ accountLast4: "6789", status: "initiated" });
    expect(await applyPaycrestEvent(db, { event: "payment_order.validated", data: { id: "ord_1", status: "validated" } })).toBe(true);
    expect((await db.select().from(cashOuts).where(eq(cashOuts.paycrestId, "ord_1")))[0].status).toBe("validated");
    expect(await applyPaycrestEvent(db, { data: { id: "ord_1", status: "made_up" } })).toBe(false);
  });
});
