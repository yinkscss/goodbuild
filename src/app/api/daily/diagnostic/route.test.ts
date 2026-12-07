import { afterEach, expect, it, vi } from "vitest";

vi.mock("@/server/auth/http", () => ({ requireSession: vi.fn(async () => ({ user: { id: "user" } })), errorResponse: vi.fn(() => Response.json({ error: "unauthorized" }, { status: 401 })) }));

import { POST } from "./route";

afterEach(() => vi.restoreAllMocks());

it("logs only the allow-listed MiniPay failure details", async () => {
  const log = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const response = await POST(new Request("https://goodbuild.test/api/daily/diagnostic", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ reference: "A1B2C3D4", code: "MP-PREPARE", stage: "send", chainId: 42220, walletAddress: "0xprivate", calldata: "0xsecret" }),
  }));

  expect(response.status).toBe(200);
  expect(log).toHaveBeenCalledWith("[wallet-transaction]", expect.stringContaining('"code":"MP-PREPARE"'));
  expect(log.mock.calls[0].join(" ")).not.toContain("0xprivate");
  expect(log.mock.calls[0].join(" ")).not.toContain("0xsecret");
});

it("rejects unknown diagnostic categories", async () => {
  const response = await POST(new Request("https://goodbuild.test/api/daily/diagnostic", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ reference: "A1B2C3D4", code: "bad", stage: "send", chainId: 42220 }),
  }));

  expect(response.status).toBe(400);
});

it("keeps MiniPay's reason, without hex values or long numbers (D214)", async () => {
  const log = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const response = await POST(new Request("https://goodbuild.test/api/daily/diagnostic", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ reference: "A1B2C3D4", code: "MP-PREPARE", stage: "send", chainId: 42220, detail: "InternalRpcError -32603 | fee currency 0xabcdef0123 balance 99999999" }),
  }));
  expect(response.status).toBe(200);
  const line = log.mock.calls[0].join(" ");
  expect(line).toContain("InternalRpcError -32603");
  expect(line).not.toContain("0xabcdef0123");
  expect(line).not.toContain("99999999");
});
