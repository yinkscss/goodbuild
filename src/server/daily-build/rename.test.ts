// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { parseManifest, planManifest } from "@/lib/deploy/manifest";
import { checkApp, checkContracts } from "@/server/agent/checks";
import { runContractTests } from "@/server/agent/contract-tests";
import { DAILY_BUILDS, dailyBuildById } from "@/server/agent/daily-builds";
import { PLATFORM_DIR, contractModule, contractsIndex } from "@/server/agent/template";
import { typeCheck } from "@/server/agent/type-check";

import { nameCandidate, nameParts } from "./names";
import { manifestContracts, personalise, renameContract, renameInManifest, renameInSolidity } from "./rename";
import { assembleProduct } from "./service";

describe("renaming a contract", () => {
  it("renames whole identifiers only, never pieces of other names", () => {
    const sol = `import {ClassPoll, ClassPollHelper} from "../ClassPoll.sol";
// ClassPoll is the factory
contract ClassPoll is MyClassPoll { string constant LABEL = "ClassPoll"; ClassPoll2 x; ClassPollTest t; }
contract ClassPollTest is Test { ClassPoll f; }`;
    const out = renameInSolidity(sol, "ClassPoll", "LanternPoll7f3a");
    expect(out).toContain('import {LanternPoll7f3a, ClassPollHelper} from "../LanternPoll7f3a.sol";');
    expect(out).toContain("// LanternPoll7f3a is the factory");
    expect(out).toContain("contract LanternPoll7f3a is MyClassPoll");
    expect(out).toContain('"ClassPoll"');
    expect(out).toContain("ClassPoll2 x;");
    expect(out).toContain("LanternPoll7f3aTest t;");
    expect(out).toContain("contract LanternPoll7f3aTest is Test { LanternPoll7f3a f; }");
    expect(out).not.toMatch(/\bClassPoll\b(?!")/);
  });

  it("follows the generated front-end imports and the manifest's references", () => {
    const out = renameContract(
      {
        "src/App.tsx": 'import { ClassPollAbi, ClassPollAddress } from "./contracts";\nconst a = ClassPollAddress[1]; // ClassPollFactory stays',
        "contracts/ClassPoll.sol": "contract ClassPoll {}",
        "contracts/test/ClassPoll.t.sol": 'import {ClassPoll} from "../ClassPoll.sol";\ncontract ClassPollTest {}',
        "contracts/deploy.json": JSON.stringify({ contracts: [{ name: "ClassPoll", args: {} }, { name: "Other", args: { a: "${ClassPoll.address}", b: "${ClassPollX.address}" } }] }),
        "src/styles.css": ".ClassPoll { color: red }",
      },
      "ClassPoll",
      "LanternPoll7f3a",
    );
    expect(out["src/App.tsx"]).toBe('import { LanternPoll7f3aAbi, LanternPoll7f3aAddress } from "./contracts";\nconst a = LanternPoll7f3aAddress[1]; // ClassPollFactory stays');
    expect(Object.keys(out).sort()).toEqual(["contracts/LanternPoll7f3a.sol", "contracts/deploy.json", "contracts/test/LanternPoll7f3a.t.sol", "src/App.tsx", "src/styles.css"]);
    expect(out["contracts/test/LanternPoll7f3a.t.sol"]).toContain('"../LanternPoll7f3a.sol"');
    expect(out["src/styles.css"]).toBe(".ClassPoll { color: red }");
    expect(JSON.parse(out["contracts/deploy.json"]).contracts).toEqual([{ name: "LanternPoll7f3a", args: {} }, { name: "Other", args: { a: "${LanternPoll7f3a.address}", b: "${ClassPollX.address}" } }]);
    expect(renameInManifest("not json", "A", "B")).toBe("not json");
  });

  it("changes a product's name text and nothing else in its copy", () => {
    const build = dailyBuildById("class-poll")!;
    const chosen = nameParts("Lantern Poll", "person-1", 3);
    const p = personalise(build, assembleProduct(build), chosen);
    expect(p.files["src/poll/copy.ts"]).toContain('export const NAME = "Lantern Poll";');
    expect(p.files["src/poll/copy.ts"]).toContain("export const QUESTION =");
    expect(p.contract).toEqual({ from: "ClassPoll", to: chosen.contractName });
    expect(p.slotFiles["src/poll/copy.ts"]).toBe("src/poll/copy.ts");
    expect(manifestContracts(p.files)).toEqual([chosen.contractName]);
    expect(Object.keys(p.files)).toContain(`contracts/${chosen.contractName}.sol`);
    expect(Object.keys(p.files)).not.toContain("contracts/ClassPoll.sol");
  });

  it("gives an NFT product's token the person's name, as plain ASCII", () => {
    const build = dailyBuildById("event-tickets")!;
    const p = personalise(build, assembleProduct(build), nameParts("Lantern Gig", "person-1", 5));
    const sol = p.files[`contracts/${p.contract!.to}.sol`];
    expect(sol).toContain('CampusCredential("Lantern Gig", "STUDIO"');
    expect(sol).not.toContain("Studio Night Ticket");
    const accented = personalise(build, assembleProduct(build), nameParts("Ẹ̀kọ́ Night", "person-1", 5));
    expect(accented.files[`contracts/${accented.contract!.to}.sol`]).toMatch(/CampusCredential\("[ -~]+", "STUDIO"/);
  });

  it("leaves a game, which has no contract, with only its name changed", () => {
    const build = dailyBuildById("catch-and-dodge")!;
    const files = assembleProduct(build);
    const p = personalise(build, files, nameParts("Chalk Dash", "person-1", 2));
    expect(p.contract).toBeNull();
    expect(p.files["src/play/identity.ts"]).toContain('"Chalk Dash"');
    expect(p.files["src/play/identity.ts"]).not.toContain('"Tray Catch"');
    expect(Object.keys(p.files).sort()).toEqual(Object.keys(files).sort());
  });

  it("renames every product's contract with the manifest, files and front end agreeing", () => {
    for (const build of DAILY_BUILDS) {
      const files = assembleProduct(build);
      const before = manifestContracts(files);
      const chosen = nameCandidate({ seed: "person-x", day: build.day, productId: build.id, productName: build.name });
      const p = personalise(build, files, chosen);
      if (!before.length) {
        expect(p.contract, build.id).toBeNull();
        continue;
      }
      expect(before).toHaveLength(1);
      expect(manifestContracts(p.files), build.id).toEqual([chosen.contractName]);
      const old = new RegExp(`(?<![\\w$])${before[0]}(?:Abi|Address|Test)?(?![\\w$])`);
      for (const [path, text] of Object.entries(p.files)) {
        if (!/\.(sol|tsx?|json)$/.test(path) || path.startsWith("contracts/goodbuild/")) continue;
        // The old name survives only inside strings the contract shows, never as an identifier or path.
        const stripped = text.replace(/"(?:\\.|[^"\\\n])*"/g, '""');
        expect(stripped, `${build.id} ${path}`).not.toMatch(old);
        expect(path).not.toContain(before[0]);
      }
    }
  });
});

/** What the pilot's build step does: compile, then write the platform's contract modules the front end imports. */
async function compileAndCheck(files: Record<string, string>) {
  const out = { ...files };
  const app = checkApp(out);
  const contracts = await checkContracts(out, { mainnet: true });
  for (const c of contracts.contracts) out[`${PLATFORM_DIR}${c.name}.ts`] = contractModule(c.name, c.abi, {});
  if (contracts.contracts.length) out[`${PLATFORM_DIR}index.ts`] = contractsIndex(contracts.contracts.map(({ name }) => name));
  return { files: out, app, contracts };
}

const POLL_TEST = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import {Test, Actor} from "@goodbuild/Test.sol";
import {ClassPoll, CampusBallot} from "../ClassPoll.sol";

contract ClassPollTest is Test {
    ClassPoll factory;
    CampusBallot ballot;
    function setUp() public { factory = new ClassPoll(); ballot = factory.ballot(); }
    function testSeeded() public view { assertEq(ballot.pollCount(), 1, "one ballot"); }
    function testOneVote() public {
        Actor a = newActor();
        a.exec(address(ballot), abi.encodeCall(ballot.vote, (1, 0)));
        expectRevert(a, address(ballot), abi.encodeCall(ballot.vote, (1, 1)), "duplicate vote accepted");
    }
}
`;

describe("a renamed product still passes its checks", { timeout: 240_000 }, () => {
  it("a poll (one factory contract, a child contract and a front end that imports the generated module)", async () => {
    const build = dailyBuildById("class-poll")!;
    const chosen = nameParts("Lantern Poll", "person-1", 3);
    const p = personalise(build, { ...assembleProduct(build), "contracts/test/ClassPoll.t.sol": POLL_TEST }, chosen);
    expect(chosen.contractName).toMatch(/^LanternPoll[0-9a-f]{4}$/);
    const { files, app, contracts } = await compileAndCheck(p.files);
    expect(app.errors).toEqual([]);
    expect(contracts.errors).toEqual([]);
    expect(contracts.contracts.map((c) => c.name)).toContain(chosen.contractName);
    expect(contracts.contracts.map((c) => c.name)).not.toContain("ClassPoll");
    const manifest = parseManifest(files["contracts/deploy.json"]);
    expect(manifest.ok).toBe(true);
    if (manifest.ok) {
      const plan = planManifest(manifest.manifest, contracts.contracts.map(({ name, abi }) => ({ name, abi: abi as never })));
      expect(plan.ok).toBe(true);
      if (plan.ok) expect(plan.steps.map((s) => s.name)).toEqual([chosen.contractName]);
    }
    const ran = await runContractTests(contracts);
    expect(ran.issues).toEqual([]);
    expect(ran.results.length).toBeGreaterThan(0);
    expect(ran.results.every(({ ok }) => ok)).toBe(true);
    const types = await typeCheck(files);
    expect(types.ran, types.note).toBe(true);
    expect(types.issues).toEqual([]);
  });

  it("every one of the 14 contract products compiles under a generated name and deploys that one contract", async () => {
    for (const build of DAILY_BUILDS.filter((b) => manifestContracts(assembleProduct(b)).length)) {
      const chosen = nameCandidate({ seed: "person-all", day: build.day, productId: build.id, productName: build.name });
      const p = personalise(build, assembleProduct(build), chosen);
      const contracts = await checkContracts(p.files, { mainnet: true });
      expect(contracts.errors, build.id).toEqual([]);
      const manifest = parseManifest(p.files["contracts/deploy.json"]);
      expect(manifest.ok, build.id).toBe(true);
      if (manifest.ok) {
        const plan = planManifest(manifest.manifest, contracts.contracts.map(({ name, abi }) => ({ name, abi: abi as never })));
        expect(plan.ok, build.id).toBe(true);
        if (plan.ok) expect(plan.steps.map((s) => s.name), build.id).toEqual([chosen.contractName]);
      }
      const ran = await runContractTests(contracts);
      expect(ran.issues, build.id).toEqual([]);
      expect(ran.results.every(({ ok }) => ok), build.id).toBe(true);
    }
  });

  it("a game with no contract", async () => {
    const build = dailyBuildById("brick-breaker")!;
    const p = personalise(build, assembleProduct(build), nameParts("Chalk Rush", "person-2", 4));
    const { files, app, contracts } = await compileAndCheck(p.files);
    expect(app.errors).toEqual([]);
    expect(contracts.errors).toEqual([]);
    expect(contracts.contracts).toEqual([]);
    const types = await typeCheck(files);
    expect(types.ran, types.note).toBe(true);
    expect(types.issues).toEqual([]);
  });

  it("a contract-heavy app (governor, votes token, its own tests)", async () => {
    const build = dailyBuildById("club-treasury")!;
    const chosen = nameParts("Harmattan Vault", "person-3", 21);
    const p = personalise(build, assembleProduct(build), chosen);
    expect(Object.keys(p.files)).toContain(`contracts/test/${chosen.contractName}.t.sol`);
    const { files, app, contracts } = await compileAndCheck(p.files);
    expect(app.errors).toEqual([]);
    expect(contracts.errors).toEqual([]);
    expect(contracts.contracts.map((c) => c.name)).toEqual(expect.arrayContaining([chosen.contractName, "ClubSeatVotes"]));
    const ran = await runContractTests(contracts);
    expect(ran.issues).toEqual([]);
    expect(ran.results.length).toBeGreaterThan(0);
    expect(ran.results.every(({ ok }) => ok)).toBe(true);
    const types = await typeCheck(files);
    expect(types.ran, types.note).toBe(true);
    expect(types.issues).toEqual([]);
  });
});
