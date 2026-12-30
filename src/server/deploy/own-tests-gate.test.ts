// @vitest-environment node
import { describe, expect, it } from "vitest";

import { exploitGate } from "./exploit-gate";

const HEAD = "// SPDX-License-Identifier: MIT\npragma solidity ^0.8.24;\n";
const files = (expected: number) => ({
  "contracts/Counter.sol": `${HEAD}contract Counter { uint256 public count; function add() external { count += 1; } }\n`,
  "contracts/test/Counter.t.sol": `${HEAD}import {Test} from "@goodbuild/Test.sol";\nimport {Counter} from "../Counter.sol";\ncontract CounterTest is Test { function testAdd() public { Counter c = new Counter(); c.add(); assertEq(c.count(), ${expected}, "count"); } }\n`,
});

describe("a contract that holds nobody's money still has to pass its own tests (D280)", { timeout: 60_000 }, () => {
  it("stops one whose test fails, and says which", async () => {
    const gate = await exploitGate(files(2));
    expect(gate).toMatchObject({ exploitTests: "failed", ownTests: true });
    expect(gate.problems[0]).toContain("CounterTest.testAdd failed");
  });
  it("stops it too when the contract uses require with a message, which a deploy allows", async () => {
    const f = files(2);
    f["contracts/Counter.sol"] = f["contracts/Counter.sol"].replace("{ count += 1; }", '{ require(count < 10, "full"); count += 1; }');
    expect(await exploitGate(f)).toMatchObject({ exploitTests: "failed", ownTests: true });
  });
  it("lets one through when its tests pass, or when the runner itself couldn't run", async () => {
    expect(await exploitGate(files(1))).toMatchObject({ exploitTests: "not_required", problems: [] });
    const down = async () => ({ results: [], issues: [{ file: "contracts/test/Counter.t.sol", message: "The contract tests didn't finish", source: "test" as const }] });
    expect(await exploitGate(files(2), { run: down })).toMatchObject({ exploitTests: "not_required", problems: [] });
  });
});
