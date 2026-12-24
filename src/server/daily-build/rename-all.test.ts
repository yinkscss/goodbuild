// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { parseManifest, planManifest } from "@/lib/deploy/manifest";
import { checkContracts } from "@/server/agent/checks";
import { runContractTests } from "@/server/agent/contract-tests";
import { DAILY_BUILDS } from "@/server/agent/daily-builds";

import { nameCandidate } from "./names";
import { manifestContracts, personalise } from "./rename";
import { assembleProduct } from "./service";

/** Every contract product under a generated name. In its own file, and one test each, because there are over 60 (D265). */
describe("every contract product compiles under a generated name and deploys that one contract", () => {
  it.each(DAILY_BUILDS.filter((b) => manifestContracts(assembleProduct(b)).length).map((b) => [b.day, b.id, b] as const))("%i %s", async (_day, _id, build) => {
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
  }, 120_000);
});
