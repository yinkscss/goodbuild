// @vitest-environment node
import { expect, it, vi } from "vitest";
import { BaseError, encodeErrorResult, type Address, type Hex } from "viem";

vi.mock("server-only", () => ({}));

import { checkDailyCall } from "./runtime";
import { DailyError } from "./service";

// D214: a day's transaction that would revert is caught before MiniPay is opened, in plain words.
const account = "0x1111111111111111111111111111111111111111" as Address;
const to = "0x2222222222222222222222222222222222222222" as Address;
const data = "0x1234" as Hex;
const revertWith = (name: "IsPaused" | "DeployFailed") => {
  const raw = encodeErrorResult({ abi: [{ type: "error", name, inputs: [] }], errorName: name });
  const inner = Object.assign(new BaseError("execution reverted"), { data: raw });
  return new BaseError("Execution reverted", { cause: inner });
};

it("passes when the call succeeds", async () => {
  await expect(checkDailyCall({ call: async () => ({}) }, account, to, data)).resolves.toBeUndefined();
});

it("names a paused contract and a refused deploy in plain words", async () => {
  await expect(checkDailyCall({ call: async () => { throw revertWith("IsPaused"); } }, account, to, data)).rejects.toThrow(/paused/);
  const e = await checkDailyCall({ call: async () => { throw revertWith("DeployFailed"); } }, account, to, data).catch((x) => x);
  expect(e).toBeInstanceOf(DailyError);
  expect(e.message).toMatch(/Nothing was sent|nothing was sent/);
});

it("doesn't block the day when the node can't be reached", async () => {
  await expect(checkDailyCall({ call: async () => { throw new Error("fetch failed"); } }, account, to, data)).resolves.toBeUndefined();
});
