import { describe, expect, it } from "vitest";

import { miniAppChecks } from "./minipay-checklist";

describe("MiniPay transaction checks", () => {
  it("flags direct EIP-1559 or unspecified contract writes in an app file", () => {
    const issues = miniAppChecks({ "src/App.tsx": "await client.writeContract({ address, abi, functionName: 'claim' });" });

    expect(issues.some((issue) => issue.source === "guardrail" && /type: \"legacy\"/.test(issue.message))).toBe(true);
  });

  it("allows an explicitly legacy direct write", () => {
    const issues = miniAppChecks({ "src/App.tsx": "await client.writeContract({ address, abi, functionName: 'claim', type: \"legacy\", feeCurrency });" });

    expect(issues.some((issue) => issue.source === "guardrail" && /supported feeCurrency/.test(issue.message))).toBe(false);
  });
});
