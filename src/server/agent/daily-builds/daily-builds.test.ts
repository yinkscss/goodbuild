// @vitest-environment node
import type { Abi } from "viem";
import { describe, expect, it } from "vitest";

import { parseManifest, planManifest } from "@/lib/deploy/manifest";

import { formatFlowResults, type Flow } from "../acceptance";
import { checkContracts } from "../checks";
import { runContractTests } from "../contract-tests";
import { gameCheckScript, menuIssues, probeReport, styleOf } from "../game-check";
import { runCheck } from "../run-check";
import { typeCheck } from "../type-check";

import { launchPilotBrowser, PILOT_CHAIN_ID, pollBrowser } from "./browser-fixture";
import { buildPilot } from "./build-fixture";
import { POLL_QUESTION } from "./class-poll";
import { DAILY_BUILDS, dailyBuildById } from "./index";

const CONTRACT_TEST = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import {Test, Actor} from "@goodbuild/Test.sol";
import {ClassPoll, CampusBallot} from "../ClassPoll.sol";

contract ClassPollTest is Test {
    ClassPoll factory;
    CampusBallot ballot;

    function setUp() public {
        factory = new ClassPoll();
        ballot = factory.ballot();
    }

    function testDeploySeedsBallot() public view {
        assertEq(ballot.pollCount(), 1, "there is one ballot from deployment");
        assertEq(ballot.results(1).length, 3, "ballot has three choices");
        assertGt(ballot.getPoll(1).endsAt, block.timestamp, "ballot opens in the deploy transaction");
    }

    function testOneVotePerWallet() public {
        Actor first = newActor();
        Actor second = newActor();
        first.exec(address(ballot), abi.encodeCall(ballot.vote, (1, 0)));
        expectRevert(first, address(ballot), abi.encodeCall(ballot.vote, (1, 1)), "duplicate vote accepted");
        second.exec(address(ballot), abi.encodeCall(ballot.vote, (1, 1)));
        uint256[] memory counts = ballot.results(1);
        assertEq(counts[0], 1, "first vote counted once");
        assertEq(counts[1], 1, "different wallet can vote");
        assertEq(counts[2], 0, "unused choice stays empty");
    }
}
`;

function logFailedAttempt(id: string, run: () => Promise<void>) {
  let attempt = 0;
  return async () => {
    attempt += 1;
    try {
      await run();
    } catch (error) {
      console.warn(`${id}: run check attempt ${attempt} failed`, error instanceof Error ? error.message : error);
      throw error;
    }
  };
}

describe("daily-build pipeline", { timeout: 180_000 }, () => {
  it("lists every scheduled game and limits slot edits to their own files", () => {
    expect(DAILY_BUILDS.filter(({ kind }) => kind === "game").map(({ id, day }) => [id, day])).toEqual([
      ["catch-and-dodge", 2], ["brick-breaker", 4], ["cave-flyer", 6], ["four-in-a-row", 8],
      ["memory-pairs", 10], ["lane-racer", 12], ["snake", 14], ["platform-hop", 16],
      ["stack-tower", 18], ["higher-or-lower", 20], ["maze-escape", 22], ["word-scramble", 24],
      ["quick-quiz", 26], ["chess", 28],
    ]);
    for (const build of DAILY_BUILDS) {
      expect(dailyBuildById(build.id)).toBe(build);
      expect(build.slots.length).toBeGreaterThanOrEqual(3);
      expect(build.slots.length).toBeLessThanOrEqual(4);
      expect(new Set(build.slots.map(({ key }) => key)).size).toBe(build.slots.length);
      expect(build.slots.some(({ key }) => key === "accent")).toBe(true);
      for (const slot of build.slots) {
        expect(slot.prompt).toBeTruthy();
        expect(slot.files.length).toBeGreaterThan(0);
        expect(slot.files.every((file) => Object.hasOwn(build.files, file))).toBe(true);
      }
    }
    expect(dailyBuildById("missing")).toBeUndefined();
  });

  it("deploys one seeded ballot and enforces one vote per wallet in the local EVM", async () => {
    const { files } = await buildPilot(dailyBuildById("class-poll")!);
    const report = await checkContracts({ ...files, "contracts/test/ClassPoll.t.sol": CONTRACT_TEST }, { mainnet: true });
    expect(report.errors).toEqual([]);
    const manifest = parseManifest(files["contracts/deploy.json"]);
    expect(manifest.ok).toBe(true);
    if (!manifest.ok) return;
    const compiled = report.contracts.map(({ name, abi }) => ({ name, abi: abi as Abi }));
    const plan = planManifest(manifest.manifest, compiled);
    expect(plan.ok).toBe(true);
    if (plan.ok) expect(plan.steps.map(({ name }) => name)).toEqual(["ClassPoll"]);
    const result = await runContractTests(report);
    expect(result.issues).toEqual([]);
    expect(result.results).toHaveLength(2);
    expect(result.results.every(({ ok }) => ok)).toBe(true);
  });

  for (const build of DAILY_BUILDS.filter(({ kind, id }) => kind === "game" || id === "class-poll")) {
    it(`${build.name} passes app, mainnet contract and generated type checks`, async () => {
      const { files, app, contracts } = await buildPilot(build);
      expect(app.errors).toEqual([]);
      expect(contracts.errors).toEqual([]);
      const types = await typeCheck(files);
      expect(types.ran, types.note).toBe(true);
      expect(types.issues).toEqual([]);
    });

    // The run check plays the game with a random bot, so a rare unlucky run reports a false problem
    // (no way to post a score, speed never rose). Retry twice; each failed attempt is logged. The
    // production check is unchanged.
    it(`${build.name} passes the run check and every acceptance flow`, { retry: 2 }, logFailedAttempt(build.id, async () => {
      const { files } = await buildPilot(build, true);
      if (build.kind === "game") {
        let menu = ["The start screen was never reached."];
        const browser = await launchPilotBrowser();
        try {
          const result = await runCheck(files, {
            browser,
            chainId: PILOT_CHAIN_ID,
            initScript: gameCheckScript(build.id === "brick-breaker" ? 1 : 4),
            acceptance: { flows: build.acceptance },
            beforePlay: async (page) => {
              menu = await menuIssues(page);
              const report = await probeReport(page);
              expect(report?.declared?.controls?.length).toBeGreaterThan(0);
              if (build.id === "brick-breaker") expect(styleOf(report)).toBe("action");
            },
          });
          expect(result.ran, result.note).toBe(true);
          expect(result.issues).toEqual([]);
          expect(menu).toEqual([]);
          expect(result.note).toMatch(/played \d+ rounds?/);
          if (["brick-breaker", "catch-and-dodge", "lane-racer", "snake"].includes(build.id)) expect(result.note).toContain("a score was posted and shown on the board");
          console.info(build.id, result.note);
          expect(result.acceptance).toEqual(build.acceptance.map(({ name, needs }) => ({ name, needs, status: "pass" })));
        } finally {
          await browser.close();
        }
      } else {
        const preview = await buildPilot(build);
        const browser = await launchPilotBrowser();
        try {
          const checked = await runCheck(preview.files, {
            chainId: PILOT_CHAIN_ID, browser, acceptance: { flows: build.acceptance }, outline: {},
          });
          expect(checked.ran, checked.note).toBe(true);
          expect(checked.issues).toEqual([]);
          expect(checked.outline).toContain("This ballot opens when it’s published.");
          expect(checked.acceptance?.map(({ name, status }) => ({ name, status })), formatFlowResults(checked.acceptance ?? [])).toEqual(
            build.acceptance.map(({ name, needs }) => ({ name, status: needs === "deployed" ? "skipped" : "pass" })),
          );
        } finally {
          await browser.close();
        }

        // Run the deployed steps against the stateful RPC only in tests. Production's run check has no chain.
        const flows: Flow[] = build.acceptance.map((flow) => ({
          ...flow,
          needs: flow.steps.some((step) => "connectWallet" in step) ? "wallet" : "local",
        }));
        const fixture = await pollBrowser(POLL_QUESTION);
        try {
          const result = await runCheck(files, {
            chainId: PILOT_CHAIN_ID,
            browser: fixture.browser,
            acceptance: { flows },
          });
          expect(result.ran, result.note).toBe(true);
          expect(result.issues).toEqual([]);
          expect(result.acceptance).toEqual(flows.map(({ name, needs }) => ({ name, needs, status: "pass" })));
          expect(fixture.votes()).toEqual([1, 0, 0]);
        } finally {
          await fixture.close();
        }
      }
    }));
  }
});
