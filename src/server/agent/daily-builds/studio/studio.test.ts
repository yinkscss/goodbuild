// @vitest-environment node
// The 50 quest apps (D265), each in a real browser. STUDIO_ONLY=ajo-ring,safe-trade runs just those, and STUDIO_PART=1/3 the
// first of three equal parts, which is how CI runs them side by side (`pnpm test:quests`).
import { mkdir } from "node:fs/promises";
import type { Page } from "playwright-core";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { pointerCreationCode, POINTER_SETUP } from "@/server/daily-build/pointer";

import { formatFlowResults, type Flow } from "../../acceptance";
import { checkApp, checkContracts } from "../../checks";
import { runContractTests } from "../../contract-tests";
import { pickBrowserWallet } from "../../game-check";
import { runCheck } from "../../run-check";
import { PLATFORM_DIR, contractModule, contractsIndex, starterFiles } from "../../template";
import { typeCheck } from "../../type-check";
import { appChain, GUEST, MEMBER, THIRD, UNIT } from "../apps-fixture";
import { browserWithPageHooks, launchPilotBrowser, PILOT_CHAIN_ID } from "../browser-fixture";
import type { DailyBuild } from "../types";

import { STUDIO_BUILDS } from "./index";
import { easy, FOURTH, studioScenarios } from "./scenarios";

const only = process.env.STUDIO_ONLY?.split(",");
const [part, parts] = (process.env.STUDIO_PART ?? "1/1").split("/").map(Number);
const builds = only ? STUDIO_BUILDS.filter((b) => only.includes(b.id)) : STUDIO_BUILDS.filter((_, i) => i % parts === part - 1);
const SCREENS = "/private/tmp/claude-501/daily-screens";
const project = (build: DailyBuild) => ({ ...starterFiles(PILOT_CHAIN_ID), ...build.files });

const compiled = new Map<string, ReturnType<typeof checkContracts>>();
function contractsOf(build: DailyBuild) {
  if (!compiled.has(build.id)) compiled.set(build.id, checkContracts(project(build), { mainnet: true }));
  return compiled.get(build.id)!;
}

function wire(files: Record<string, string>, contracts: Awaited<ReturnType<typeof checkContracts>>["contracts"], deployed: Record<string, string> = {}) {
  for (const item of contracts) files[PLATFORM_DIR + item.name + ".ts"] = contractModule(item.name, item.abi, deployed[item.name] ? { [PILOT_CHAIN_ID]: deployed[item.name] } : {});
  files[PLATFORM_DIR + "index.ts"] = contractsIndex(contracts.map(({ name }) => name));
}

const flowsOf = (build: DailyBuild): Flow[] => build.acceptance.filter((f) => f.needs === "deployed").map((f) => ({ ...f, needs: "wallet" }));

/** The example a person sees before their app is live: this is also the challenge card's picture. */
async function sampleShots(page: Page, build: DailyBuild) {
  await mkdir(SCREENS, { recursive: true });
  await page.getByText("Example data.").waitFor({ timeout: 8000 });
  for (const width of [360, 390, 1280]) {
    await page.setViewportSize({ width, height: width === 1280 ? 800 : 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${build.id} fits ${width}px`).toBe(true);
    await page.screenshot({ path: `${SCREENS}/${build.id}-${width}.png`, animations: "disabled", fullPage: width === 390 });
  }
}

async function screenshots(page: Page, build: DailyBuild) {
  await mkdir(SCREENS, { recursive: true });
  await page.getByTestId("live-metric").waitFor({ timeout: 8000 });
  await page.getByRole("button", { name: "Connect wallet", exact: true }).click();
  await pickBrowserWallet(page);
  await page.waitForTimeout(400);
  for (const width of [1280, 390, 360]) {
    await page.setViewportSize({ width, height: width === 1280 ? 800 : 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${build.id} fits ${width}px`).toBe(true);
    if (width !== 360) await page.screenshot({ path: `${SCREENS}/${build.id}-${width}-live.png`, animations: "disabled" });
  }
}

describe.each(builds)("$day $id", (build) => {
  it("passes the app, contract, exploit and type checks", { timeout: 180_000 }, async () => {
    const files = project(build);
    expect(checkApp(files).errors).toEqual([]);
    const report = await contractsOf(build);
    expect(report.errors).toEqual([]);
    expect(report.contracts).toHaveLength(1);
    wire(files, report.contracts);
    const [types, tests] = await Promise.all([typeCheck(files), runContractTests(report)]);
    expect(types.ran, types.note).toBe(true);
    expect(types.issues).toEqual([]);
    expect(tests.issues).toEqual([]);
    expect(tests.results.length).toBeGreaterThanOrEqual(3);
  });

  // Through a pointer to a shared master, the way most people's days go on Celo; the browser flow uses the whole contract.
  it("works from start to finish on a local chain, and always holds what it owes", { timeout: 120_000 }, async () => {
    const chain = easy(await appChain(project(build), (master) => pointerCreationCode(master, POINTER_SETUP[build.id].data(MEMBER))));
    expect(String(await chain.read("publisher")).toLowerCase()).toBe(MEMBER);
    await expect(chain.call({ ...chain.main, address: chain.master! }, "setUp", [GUEST], GUEST)).rejects.toThrow();
    await chain.call(chain.gd, "mint", [FOURTH, BigInt(50_000) * UNIT]);
    for (const who of [MEMBER, GUEST, THIRD, FOURTH]) await chain.approve(BigInt(50_000) * UNIT, who);
    await studioScenarios[build.id](chain);
    const app = chain.main.address;
    expect(await chain.balance(app)).toBe(await chain.read("held"));
    // G$ sent by mistake never turns into someone's share.
    await chain.call(chain.gd, "transfer", [app, UNIT], GUEST);
    expect(await chain.balance(app)).toBe((await chain.read("held") as bigint) + UNIT);
    await expect(chain.write("setUp", [GUEST], GUEST)).rejects.toThrow();
  });

  it("opens, connects and lands its first tap in the published bundle", { timeout: 180_000 }, async () => {
    const files = project(build);
    const { contracts } = await contractsOf(build);
    wire(files, contracts);
    const preview = await launchPilotBrowser();
    try {
      const local = build.acceptance.filter((f) => f.needs === "local");
      const checked = await runCheck(files, { chainId: PILOT_CHAIN_ID, browser: preview, acceptance: { flows: local } });
      expect(checked.ran, checked.note).toBe(true);
      expect(checked.issues).toEqual([]);
      expect(checked.acceptance?.map((r) => r.status), formatFlowResults(checked.acceptance ?? [])).toEqual(local.map(() => "pass"));
    } finally { await preview.close(); }
    const chain = await appChain(files);
    const fixture = await chain.browser();
    try {
      wire(files, contracts, chain.deployed);
      const flows = flowsOf(build);
      const checked = await runCheck(files, { chainId: PILOT_CHAIN_ID, browser: fixture.browser, acceptance: { flows } });
      expect(checked.issues).toEqual([]);
      expect(checked.acceptance?.map((r) => r.status), formatFlowResults(checked.acceptance ?? [])).toEqual(flows.map(() => "pass"));
    } finally { await fixture.close(); }
  });

  it.skipIf(process.env.DAILY_SCREENS !== "1")("takes pictures on a laptop and two phones", { timeout: 120_000 }, async () => {
    const files = project(build);
    const { contracts } = await contractsOf(build);
    wire(files, contracts);
    let failed: unknown;
    const shoot = (take: typeof screenshots) => async (page: Page) => { try { await take(page, build); } catch (e) { failed ??= e; } };
    const native = await launchPilotBrowser();
    try { await runCheck(files, { chainId: PILOT_CHAIN_ID, browser: browserWithPageHooks(native, async () => {}, shoot(sampleShots)) }); } finally { await native.close(); }
    const chain = await appChain(files);
    const fixture = await chain.browser(shoot(screenshots));
    try {
      wire(files, contracts, chain.deployed);
      await runCheck(files, { chainId: PILOT_CHAIN_ID, browser: fixture.browser });
    } finally { await fixture.close(); }
    if (failed) throw failed;
  });
});

function luminance(hex: string) {
  const [r, g, b] = hex.slice(1).match(/.{2}/g)!.map((c) => parseInt(c, 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

it("keeps text readable: accents reach 4.5:1 on white, canvas and tint, and dark text reads on the spark colour", () => {
  for (const build of STUDIO_BUILDS) {
    const css = build.files["src/styles.css"];
    const token = (name: string) => luminance(new RegExp(`--${name}: (#[0-9a-f]{6})`, "i").exec(css)![1]);
    const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    for (const bg of [1, token("canvas"), token("tint")]) expect(ratio(token("accent"), bg), build.id).toBeGreaterThanOrEqual(4.5);
    expect(ratio(token("spark"), token("ink")), `${build.id} spark`).toBeGreaterThanOrEqual(4.5);
  }
});

it("gives every app its own number, id, contract, name and mission", () => {
  const picks: ((b: DailyBuild) => unknown)[] = [(b) => b.day, (b) => b.id, (b) => b.name, (b) => b.mission, (b) => Object.keys(b.files).find((f) => /^contracts\/\w+\.sol$/.test(f))];
  for (const pick of picks) {
    expect(new Set(STUDIO_BUILDS.map(pick)).size).toBe(STUDIO_BUILDS.length);
  }
  for (const b of STUDIO_BUILDS) {
    expect(b.quest, b.id).toBeTruthy();
    expect(b.level, b.id).toBeTruthy();
    expect(JSON.stringify([b.name, b.tagline, b.mission])).not.toMatch(/—|contract|wallet address|blockchain/i);
  }
});
