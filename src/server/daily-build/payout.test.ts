import { describe, expect, it } from "vitest";
import { parseTransaction, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { REWARD_GAS_LIMIT, signGdTransfer } from "./payout";

describe("signGdTransfer", () => {
  it("leaves room for a real G$ transfer (about 215,500 gas on Celo)", async () => {
    const account = privateKeyToAccount(`0x${"11".repeat(32)}`);
    const chain = { fees: async () => ({ maxFeePerGas: BigInt(25e9), maxPriorityFeePerGas: BigInt(1e9) }) };
    const raw = await signGdTransfer(account as never, chain as never, { token: "0x62B8B11039FcfE5aB0C56E502b1C372A3d2a9c7A", to: account.address, amountWei: BigInt(1), nonce: 0 });
    const tx = parseTransaction(raw as Hex);
    expect(tx.gas).toBe(REWARD_GAS_LIMIT);
    expect(tx.gas! >= BigInt(300_000)).toBe(true);
  });
});
