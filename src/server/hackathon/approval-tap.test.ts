import { encodeFunctionData, keccak256, toBytes, type Address, type Hex } from "viem";
import { describe, expect, it } from "vitest";

import { approveTapPlanKey } from "@/server/gas-grant/checkin-grant";

import { APPROVE_KIND, CLAIM_ABI, checkApprovalTap, claimsContractFor, isTxHash, type TapReader } from "./approval-tap";

// D250: an approval is saved with its tap only when the tap is really on Celo, from this wallet, to our Claims contract.
const CLAIMS = "0x1111111111111111111111111111111111111111" as Address;
const WALLET = "0xAbCdEf0000000000000000000000000000000001" as Address;
const HASH = `0x${"ab".repeat(32)}` as Hex;
const approveInput = encodeFunctionData({ abi: CLAIM_ABI, functionName: "claim", args: [APPROVE_KIND] });

function reader(tx: { from?: Address; to?: Address | null; input?: Hex; status?: "success" | "reverted" } = {}, missing = 0): TapReader & { calls: number } {
  const r = {
    calls: 0,
    async getTransaction() {
      r.calls++;
      if (r.calls <= missing) throw new Error("not found");
      return { from: tx.from ?? WALLET, to: tx.to === undefined ? CLAIMS : tx.to, input: tx.input ?? approveInput };
    },
    async getTransactionReceipt() {
      if (r.calls <= missing) throw new Error("not found");
      return { status: tx.status ?? "success" };
    },
  };
  return r;
}

const fast = { waitMs: 0 };

describe("checkApprovalTap", () => {
  it("accepts a successful claim(approve) from the wallet, in any letter case", async () => {
    expect(await checkApprovalTap(reader(), HASH, [WALLET.toLowerCase()], CLAIMS, fast)).toEqual({ ok: true });
  });

  it("reads again when GoodBuild's node is a block behind", async () => {
    const r = reader({}, 2);
    expect(await checkApprovalTap(r, HASH, [WALLET], CLAIMS, fast)).toEqual({ ok: true });
  });

  it("gives up as not_found after the tries", async () => {
    expect(await checkApprovalTap(reader({}, 10), HASH, [WALLET], CLAIMS, { tries: 2, waitMs: 0 })).toEqual({ ok: false, reason: "not_found" });
  });

  it("refuses a reverted tap, someone else's tap, another contract, or another kind", async () => {
    expect(await checkApprovalTap(reader({ status: "reverted" }), HASH, [WALLET], CLAIMS, fast)).toMatchObject({ reason: "reverted" });
    expect(await checkApprovalTap(reader({ from: CLAIMS }), HASH, [WALLET], CLAIMS, fast)).toMatchObject({ reason: "wrong_wallet" });
    expect(await checkApprovalTap(reader({ to: WALLET }), HASH, [WALLET], CLAIMS, fast)).toMatchObject({ reason: "wrong_contract" });
    expect(await checkApprovalTap(reader({ to: null }), HASH, [WALLET], CLAIMS, fast)).toMatchObject({ reason: "wrong_contract" });
    const welcome = encodeFunctionData({ abi: CLAIM_ABI, functionName: "claim", args: [keccak256(toBytes("welcome"))] });
    expect(await checkApprovalTap(reader({ input: welcome }), HASH, [WALLET], CLAIMS, fast)).toMatchObject({ reason: "wrong_call" });
    expect(await checkApprovalTap(reader({ input: "0x1234" }), HASH, [WALLET], CLAIMS, fast)).toMatchObject({ reason: "wrong_call" });
  });
});

describe("settings", () => {
  it("reads the Claims contract only when it is a valid address", () => {
    expect(claimsContractFor(42220, { CLAIMS_CONTRACT_42220: ` ${CLAIMS} ` })).toBe(CLAIMS);
    expect(claimsContractFor(42220, { CLAIMS_CONTRACT_42220: "nope" })).toBeNull();
    expect(claimsContractFor(42220, {})).toBeNull();
  });

  it("checks hash shape", () => {
    expect(isTxHash(HASH)).toBe(true);
    expect(isTxHash("0x12")).toBe(false);
    expect(isTxHash(5)).toBe(false);
  });

  it("covers each of a person's 3 approvals with its own fee grant, then no more", () => {
    expect([1, 2, 3, 4, 0].map(approveTapPlanKey)).toEqual(["checkin:approve:1", "checkin:approve:2", "checkin:approve:3", "checkin:approve:3", "checkin:approve:1"]);
  });
});
