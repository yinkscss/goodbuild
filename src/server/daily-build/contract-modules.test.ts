// @vitest-environment node
// D212: a started 28-day project has every ABI module its front end imports, the same ones the builder would write.
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import path from "node:path";

import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getAddress } from "viem";

vi.mock("server-only", () => ({}));

import { DAILY_BUILDS } from "@/server/agent/daily-builds";
import { checkContracts } from "@/server/agent/checks";
import { loadFiles } from "@/server/agent/store";
import { contractModule, contractsIndex } from "@/server/agent/template";
import { signInUser } from "@/server/auth/service";
import { createTestDb, type Db } from "@/server/db/client";
import { dailyDraws } from "@/server/db/daily-build-schema";
import { users } from "@/server/db/schema";
import { setMainnetMode } from "@/server/settings/mainnet-access";

import { compileModuleContracts, dailyAbiSnapshot, dailyModuleFiles, pristineModuleContracts, renameModuleContracts } from "./contract-modules";
import { gdDayKey } from "@/server/credits/free-grants";
import { personalise } from "./rename";
import { assembleProduct, startDay } from "./service";
import { contractHash } from "./source";

const WITH_CONTRACTS = DAILY_BUILDS.filter((b) => Object.keys(assembleProduct(b)).some((p) => p.startsWith("contracts/") && p.endsWith(".sol")));
const NOW = new Date(Date.UTC(2026, 11, 8, 13, 0, 0));
const DAILY = getAddress("0x00000000000000000000000000000000000da11e");
const ENV = { DAILY_BUILD: "on", DAILY_CONTRACT_42220: DAILY, DAILY_QUESTS: "on" };

/** Regenerate the snapshot: UPDATE_DAILY_ABIS=1 npx vitest run src/server/daily-build/contract-modules.test.ts */
describe("the ABI snapshot", () => {
  it.skipIf(!process.env.UPDATE_DAILY_ABIS)("regenerates contract-abis.json", async () => {
    const out: Record<string, { hash: string; contracts: Awaited<ReturnType<typeof compileModuleContracts>> }> = {};
    for (const b of WITH_CONTRACTS) {
      const pristine = assembleProduct(b);
      out[b.id] = { hash: contractHash(pristine), contracts: await compileModuleContracts(pristine) };
    }
    writeFileSync(path.join(__dirname, "contract-abis.json"), `${JSON.stringify(out)}\n`);
  }, 600_000);

  it.skipIf(Boolean(process.env.UPDATE_DAILY_ABIS))("is current for every product with contracts (regenerate with UPDATE_DAILY_ABIS=1 if a contract changed)", () => {
    expect(WITH_CONTRACTS.length).toBeGreaterThan(5);
    for (const b of WITH_CONTRACTS) expect(dailyAbiSnapshot[b.id]?.hash, b.id).toBe(contractHash(assembleProduct(b)));
  });
});

describe("the modules match what the builder writes", () => {
  it.each(WITH_CONTRACTS.map((b) => [b.id, b] as const))("%s: renamed ABI equals a real compile of the renamed contract", async (_id, build) => {
    const pristine = assembleProduct(build);
    const mine = personalise(build, pristine, { name: "Bell Jar 683", contractName: "BellJara683" });
    expect(mine.contract).not.toBeNull();
    const modules = await dailyModuleFiles(build, pristine, mine.contract);
    const real = await checkContracts(mine.files);
    expect(real.errors.filter((e) => e.source === "solc")).toEqual([]);
    expect(real.contracts.length).toBeGreaterThan(0);
    // Exactly the files the builder's compile writes after a turn (runner.ts writeContractModules), byte for byte.
    const expected: Record<string, string> = { "src/contracts/index.ts": contractsIndex(real.contracts.map((c) => c.name)) };
    for (const c of real.contracts) expected[`src/contracts/${c.name}.ts`] = contractModule(c.name, c.abi, {});
    expect(modules).toEqual(expected);
    expect(modules["src/contracts/BellJara683.ts"]).toContain("export const BellJara683Abi =");
    // And the same through the snapshot-free path.
    expect(await pristineModuleContracts(build, pristine)).toEqual(await compileModuleContracts(pristine));
  }, 120_000);

  it("a product with no contracts gets no modules and keeps the starter's empty index", async () => {
    const game = DAILY_BUILDS.find((b) => !WITH_CONTRACTS.includes(b))!;
    expect(game).toBeTruthy();
    expect(await dailyModuleFiles(game, assembleProduct(game), null)).toEqual({});
  });

  it("renaming leaves other contracts alone", () => {
    const out = renameModuleContracts(
      [
        { name: "TipJar", abi: [{ type: "function", name: "pot", outputs: [{ internalType: "contract TipJarPot", name: "", type: "address" }] }, { type: "function", name: "x", outputs: [{ internalType: "contract TipJar", name: "", type: "address" }] }] },
        { name: "TipJarPot", abi: [] },
      ],
      { from: "TipJar", to: "BellJara683" },
    );
    expect(out.map((c) => c.name)).toEqual(["BellJara683", "TipJarPot"]);
    expect(JSON.stringify(out[0].abi)).toContain("contract TipJarPot");
    expect(JSON.stringify(out[0].abi)).toContain("contract BellJara683");
  });
});

// ---------------------------------------------------------------- every product, started for real

let db: Db;
beforeAll(async () => {
  vi.stubEnv("MAINNET_DEFAULT_MODE", "everyone");
  db = await createTestDb();
  await setMainnetMode(db, "everyone", null);
}, 120_000);

/** Every `import { A, B } from "<relative>/contracts"` in the project's source, as the names it asks for. */
function contractImports(files: Record<string, string>): Array<{ file: string; names: string[] }> {
  const out: Array<{ file: string; names: string[] }> = [];
  for (const [file, text] of Object.entries(files)) {
    if (!/^src\/.*\.tsx?$/.test(file) || file.startsWith("src/contracts/")) continue;
    for (const m of text.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["']((?:\.{1,2}\/)+contracts(?:\/index)?)["']/g)) {
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file), m[2]));
      if (resolved !== "src/contracts" && resolved !== "src/contracts/index") continue;
      out.push({ file, names: m[1].split(",").map((n) => n.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]).filter(Boolean) });
    }
  }
  return out;
}

/** The names the contracts index exports, read from the index and the modules it re-exports. */
function contractExports(files: Record<string, string>): Set<string> {
  const names = new Set<string>();
  const index = files["src/contracts/index.ts"] ?? "";
  for (const m of index.matchAll(/export \* from "\.\/([A-Za-z0-9_]+)"/g)) {
    for (const e of (files[`src/contracts/${m[1]}.ts`] ?? "").matchAll(/export const ([A-Za-z0-9_]+)/g)) names.add(e[1]);
  }
  return names;
}

describe("every daily product, started through startDay", () => {
  it.each(DAILY_BUILDS.map((b) => [b.day, b.id, b] as const))("day %i %s: every name its front end imports from the contracts folder exists", async (day, _id, build) => {
    const u = await signInUser(db, { wallet: `0x${(0x7a30 + day).toString(16).padStart(4, "0")}${"0".repeat(35)}${day.toString(16).padStart(1, "0")}`.slice(0, 42), walletKind: "external", attestation: { ageOk: true, notUsPerson: true } });
    await db.update(users).set({ displayName: "Tobi" }).where(eq(users.id, u.id));
    const root = getAddress(`0x${randomUUID().replaceAll("-", "").padEnd(40, "1").slice(0, 40)}`);
    // The draw picks the product, so today's is written down first, as the page does when it is opened.
    await db.insert(dailyDraws).values({ root: root.toLowerCase(), gdDay: gdDayKey(NOW), position: 1, questType: "ship", questId: build.id, productId: build.id });
    await db.update(users).set({ goodidRoot: root.toLowerCase() }).where(eq(users.id, u.id));
    const started = await startDay(db, { id: u.id, wallet: u.wallet }, { day, changes: {} }, { readIdentity: async () => ({ root, expiresAt: null }), env: ENV, now: NOW, model: null, check: async () => ({ ran: false, issues: [] }) });
    const files = await loadFiles(db, started.projectId);
    const have = contractExports(files);
    const imports = contractImports(files);
    const wants = imports.flatMap((i) => i.names);
    for (const i of imports) for (const n of i.names) expect(have.has(n), `${build.id}: ${i.file} imports ${n} from the contracts folder`).toBe(true);
    if (Object.keys(assembleProduct(build)).some((p) => p.startsWith("contracts/") && p.endsWith(".sol"))) {
      expect(started.contractName, build.id).toBeTruthy();
      expect(have.has(`${started.contractName}Abi`), `${build.id}: ${started.contractName}Abi`).toBe(true);
      expect(have.has(`${started.contractName}Address`)).toBe(true);
      expect(wants.length, `${build.id} imports its contract`).toBeGreaterThan(0);
    }
  }, 120_000);
});
