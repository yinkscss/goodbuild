// @vitest-environment node
import { describe, expect, it } from "vitest";

import { checkContracts } from "./checks";
import { runContractTests } from "./contract-tests";
import { exploitTests } from "./kits/dao-vault";
import { pickMutants, strengthMessage, testStrength, weakSpots } from "./test-strength";

const HEAD = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
`;

/** Savings with a lock: G$ in, G$ out after 30 days, and an owner who can pause it. */
const LOCKER = `${HEAD}
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
contract Locker is Ownable {
    using SafeERC20 for IERC20;
    IERC20 public immutable gd;
    bool public paused;
    mapping(address => uint256) public saved;
    mapping(address => uint256) public unlocksAt;
    error Locked();
    error Paused();
    error Nothing();
    // “curly” quotes: solc counts bytes, so a mistake must still land in the right place.
    constructor(IERC20 token) Ownable(msg.sender) { gd = token; }
    function setPaused(bool on) external onlyOwner { paused = on; }
    function save(uint256 amount) external {
        if (paused) revert Paused();
        saved[msg.sender] += amount;
        unlocksAt[msg.sender] = block.timestamp + 30 days;
        gd.safeTransferFrom(msg.sender, address(this), amount);
    }
    function take() external {
        uint256 amount = saved[msg.sender];
        if (amount == 0) revert Nothing();
        if (block.timestamp < unlocksAt[msg.sender]) revert Locked();
        saved[msg.sender] = 0;
        gd.safeTransfer(msg.sender, amount);
    }
}
`;

const lockerTest = (body: string) => `${HEAD}
import {Test, Actor} from "@goodbuild/Test.sol";
import {MockGoodDollar} from "@goodbuild/MockGoodDollar.sol";
import {Locker} from "../Locker.sol";
contract LockerTest is Test {
    MockGoodDollar gd;
    Locker locker;
    Actor alice;
    function setUp() public {
        gd = new MockGoodDollar();
        locker = new Locker(gd);
        alice = newActor();
        gd.mint(address(alice), 1_000e18);
        alice.exec(address(gd), abi.encodeCall(gd.approve, (address(locker), type(uint256).max)));
    }
    function save(uint256 amount) internal { alice.exec(address(locker), abi.encodeCall(locker.save, (amount))); }
${body}
}
`;

const WEAK = lockerTest(`
    function testSave() public { save(5e18); assertGt(gd.balanceOf(address(locker)), 0, "saved"); }
`);

const STRONG = lockerTest(`
    function testSavesAnyAmount(uint256 amount) public {
        amount = bound(amount, 1, 1_000e18);
        save(amount);
        assertEq(locker.saved(address(alice)), amount, "recorded");
    }
    function testTakeAfterTheLock() public {
        save(5e18);
        expectRevert(alice, address(locker), abi.encodeCall(locker.take, ()), "locked at first");
        warp(30 days);
        alice.exec(address(locker), abi.encodeCall(locker.take, ()));
        assertEq(gd.balanceOf(address(alice)), 1_000e18, "all of it back");
        expectRevertNothing();
    }
    function expectRevertNothing() internal {
        (bool ok, bytes memory why) = address(alice).call(abi.encodeCall(alice.exec, (address(locker), abi.encodeCall(locker.take, ()))));
        assertTrue(!ok && bytes4(why) == Locker.Nothing.selector, "nothing left");
    }
    function testOnlyTheOwnerPauses() public {
        expectRevert(alice, address(locker), abi.encodeCall(locker.setPaused, (true)), "a stranger can't pause");
        locker.setPaused(true);
        expectRevert(alice, address(locker), abi.encodeCall(locker.save, (1)), "paused");
    }
`);

const project = (test: string) => ({ "contracts/Locker.sol": LOCKER, "contracts/test/Locker.t.sol": test });

async function run(test: string, name = "Extra") {
  const report = await checkContracts({ [`contracts/test/${name}.t.sol`]: `${HEAD}import {Test} from "@goodbuild/Test.sol";\ncontract ${name}Test is Test {${test}}` });
  expect(report.errors).toEqual([]);
  return runContractTests(report);
}

describe("fuzz tests and the clock (D280)", { timeout: 60_000 }, () => {
  it("run a test with parameters many times, and say which value broke it, the same way every time", async () => {
    const body = `function testSmall(uint256 amount, address who) public pure { who; assertTrue(amount < 1000, "too big"); }`;
    const [a, b] = await Promise.all([run(body), run(body)]);
    expect(a.results).toEqual(b.results);
    expect(a.results[0]).toMatchObject({ test: "testSmall", ok: false });
    expect(a.results[0].runs).toBeLessThan(24);
    expect(a.results[0].reason).toMatch(/AssertionFailed\(too big\) \(with amount = \d+, who = "0x/);
  });

  it("make values of every kind", async () => {
    const { results } = await run(`
      struct Item { uint8 kind; string name; int16 delta; }
      function testKinds(bool a, bytes32 b, bytes calldata c, string calldata d, int256 e, uint8[] calldata f, Item calldata g, address[2] calldata h) public pure { a; b; c; d; e; f; g; h; }`);
    expect(results).toEqual([expect.objectContaining({ ok: true, runs: 24 })]);
  });

  it("only pass an enum its real choices, wherever it sits", async () => {
    const { results } = await run(`
      enum Mode { A, B, C }
      struct Move { Mode mode; uint8 n; }
      uint256 constant TOP = 255;
      function testMode(Mode m, Mode[] calldata many, Move calldata move) public pure { many; assertTrue(uint8(m) < 3 && uint8(move.mode) < 3, "a real choice"); }
      function testPlainNumber(uint8 n) public pure { assertTrue(n < TOP, "255 is still tried"); }`);
    expect(results).toEqual([expect.objectContaining({ test: "testMode", ok: true, runs: 24 }), expect.objectContaining({ test: "testPlainNumber", ok: false, runs: 3 })]);
  });

  it("try the smallest negative number too", async () => {
    const { results } = await run(`function testNegate(int256 n) public pure { assertTrue(-n <= type(int256).max, "x"); }`);
    expect(results[0]).toMatchObject({ ok: false, runs: 4 });
  });

  it("say plainly when an input can't be made up", async () => {
    const { results } = await run(`function testCallback(function(uint256) external returns (uint256) f) public pure { f; }`);
    expect(results[0]).toMatchObject({ ok: false, runs: 0, reason: expect.stringMatching(/never ran: GoodBuild can't make up a function/) });
  });

  it("bound keeps a value in range, and warp moves the time for that test only", async () => {
    const { results, issues } = await run(`
      function testBound(uint256 v, uint256 max) public pure { uint256 b = bound(v, 5, bound(max, 5, type(uint256).max)); assertGe(b, 5, "low"); }
      function testAWarp() public { uint256 t = block.timestamp; uint256 n = block.number; warp(3 days); assertEq(block.timestamp, t + 3 days, "time"); assertEq(block.number, n + 3 days, "blocks"); }
      function testClockIsBack() public view { assertEq(block.timestamp, 1_750_000_000, "reset"); }`);
    expect(issues).toEqual([]);
    // In this order, so the reset is checked after a test that moved the clock.
    expect(results.map((r) => [r.test, r.ok])).toEqual([["testAWarp", true], ["testBound", true], ["testClockIsBack", true]]);
  });

  it("an exploit test may take parameters", () => {
    const body = "contract T { function testExploitUnauthorized(address who) public { assertEq(a, who, \"x\"); } }";
    expect(exploitTests({ "contracts/test/A.t.sol": body }).map((t) => t.name)).toEqual(["testExploitUnauthorized"]);
    const spaced = body.replace("function testExploit", "function\n\t testExploit");
    expect(exploitTests({ "contracts/test/A.t.sol": spaced }).map((t) => t.name)).toEqual(["testExploitUnauthorized"]);
  });
});

describe("how good the tests are (D280)", { timeout: 120_000 }, () => {
  it("weak tests: names the functions nothing calls and the mistakes nothing notices", async () => {
    const s = await testStrength(project(WEAK));
    expect(s.measured).toBe(true);
    expect(s.untested).toEqual([{ contract: "Locker", file: "contracts/Locker.sol", functions: ["setPaused", "take"] }]);
    expect(s.tried).toBeGreaterThan(3);
    expect(s.survived.map((m) => m.what)).toContain("the check `onlyOwner` was removed");
    expect(weakSpots(s)).toBe(2 + s.survived.length);
    expect(strengthMessage(s)).toMatch(/Locker\.sol:\d+ in setPaused: GoodBuild made a deliberate mistake/);
  });

  it("strong tests: nothing to say", async () => {
    const s = await testStrength(project(STRONG));
    expect(s).toMatchObject({ measured: true, untested: [], survived: [] });
    expect(s.tried).toBeGreaterThan(3);
  });

  it("says nothing when a test fails: the ordinary fix comes first", async () => {
    const s = await testStrength(project(WEAK.replace('(address(locker)), 0, "saved")', '(address(locker)), 9e18, "saved")')));
    expect(s).toMatchObject({ measured: false, survived: [] });
  });

  it("tells two contracts of the same name apart", async () => {
    const counter = (n: number) => `${HEAD}contract Counter { uint256 public count; function add() external { count += ${n}; } }`;
    const s = await testStrength({
      "contracts/A.sol": counter(1),
      "contracts/B.sol": counter(2),
      "contracts/test/A.t.sol": `${HEAD}import {Test} from "@goodbuild/Test.sol";\nimport {Counter} from "../A.sol";\ncontract ATest is Test { function testAdd() public { Counter c = new Counter(); c.add(); assertEq(c.count(), 1, "one"); } }`,
    });
    expect(s.untested).toEqual([{ contract: "Counter", file: "contracts/B.sol", functions: ["add"] }]);
  });

  it("starts nothing more once the person pressed stop", async () => {
    let runs = 0;
    const run: typeof runContractTests = (report) => { runs++; return runContractTests(report); };
    const stop = () => { if (runs) throw new Error("stopped"); };
    await expect(testStrength(project(WEAK), {}, { run, stop })).rejects.toThrow("stopped");
    expect(runs).toBe(1);
  });

  it("doesn't count a mistake as caught when the tests couldn't run on it", async () => {
    let first = true;
    const once: typeof runContractTests = (report) => {
      if (first) { first = false; return runContractTests(report); }
      return Promise.resolve({ results: [], issues: [{ file: "contracts/test/Locker.t.sol", message: "The contract tests didn't finish", source: "test" }] });
    };
    expect(await testStrength(project(WEAK), {}, { run: once })).toMatchObject({ measured: true, tried: 0, survived: [] });
  });

  it("puts each mistake where the code is, and picks the same ones every time", async () => {
    const { runSolc } = await import("./checks");
    const files = project(WEAK);
    const { output } = await runSolc(files);
    const picked = pickMutants(files, output.sources ?? {});
    expect(picked).toEqual(pickMutants(files, output.sources ?? {}));
    expect(picked[0].content).toContain("function setPaused(bool on) external  { paused = on; }");
    expect(picked.some((m) => m.content.includes("saved[msg.sender] -= amount;"))).toBe(true);
    expect(picked.every((m) => m.content.includes("Ownable(msg.sender) { gd = token; }"))).toBe(true);
  });
});
