// @vitest-environment node
// The 50 quest apps (D265), each in a real browser. STUDIO_ONLY=ajo-ring,safe-trade runs just those, and STUDIO_PART=1/3 the
// first of three equal parts, which is how CI runs them side by side (`pnpm test:quests`).
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
import type { Look } from "./looks";
import { layoutOf, PARTS } from "./parts";
import { easy, FOURTH, longLists, studioScenarios } from "./scenarios";
import { LOOKS } from "./studio-app";

const only = process.env.STUDIO_ONLY?.split(",");
const [part, parts] = (process.env.STUDIO_PART ?? "1/1").split("/").map(Number);
const builds = only ? STUDIO_BUILDS.filter((b) => only.includes(b.id)) : STUDIO_BUILDS.filter((_, i) => i % parts === part - 1);
const SCREENS = process.env.DAILY_SCREENS_DIR ?? join(tmpdir(), "daily-screens");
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

/** The check's browser can't reach the internet, so pictures get the app's fonts handed to them. */
async function withFonts(page: Page, build: DailyBuild) {
  const faces = [...build.files["src/styles.css"].matchAll(/@font-face \{[^}]*url\(([^)]+)\)[^}]*\}/g)];
  await mkdir(join(SCREENS, "fonts"), { recursive: true });
  const css = await Promise.all(faces.map(async ([face, url]) => {
    const file = join(SCREENS, "fonts", url.split("/").at(-1)!);
    const bytes = await readFile(file).catch(async () => {
      const answer = await fetch(url);
      if (!answer.ok) throw new Error(`${url} answered ${answer.status}`);
      const data = Buffer.from(await answer.arrayBuffer());
      await writeFile(file, data);
      return data;
    });
    return face.replace(url, `data:font/woff2;base64,${bytes.toString("base64")}`);
  }));
  await page.addStyleTag({ content: css.join("\n") });
  await page.evaluate(async () => { await Promise.all([...document.fonts].map((f) => f.load().catch(() => undefined))); });
}

/** The example a person sees before their app is live: this is also the challenge card's picture. */
async function sampleShots(page: Page, build: DailyBuild) {
  await mkdir(SCREENS, { recursive: true });
  await page.getByText("Example data.").waitFor({ timeout: 8000 });
  await withFonts(page, build);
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
  await withFonts(page, build);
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

  it.runIf(longLists[build.id])("can reach every record, not just the newest", { timeout: 120_000 }, async () => {
    const c = easy(await appChain(project(build)));
    for (const w of [MEMBER, GUEST]) await c.approve(BigInt(40_000) * UNIT, w);
    const { count, list, add, before } = longLists[build.id];
    await before?.(c);
    for (let i = 0; i < count; i++) await add(c, i);
    const { pages } = await c.look() as unknown as { pages: bigint };
    expect(Number(pages)).toBeGreaterThan(1);
    const seen: bigint[] = [];
    for (let at = 0; at < Number(pages); at++) seen.push(...((await c.look(MEMBER, at))[list] as { id: bigint }[]).map((x) => x.id));
    expect(new Set(seen).size, "each record once").toBe(seen.length);
    expect(seen).toHaveLength(count);
    expect(seen).toEqual([...seen].sort((a, b) => Number(b - a)));
    expect((await c.look(MEMBER, Number(pages) + 5))[list]).toHaveLength(0);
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

  it.runIf(build.id === "four-up")("lets a player move in any of their games, not only the first one waiting", { timeout: 120_000 }, async () => {
    const files = project(build);
    const { contracts } = await contractsOf(build);
    const chain = await appChain(files);
    for (const w of [MEMBER, GUEST, THIRD]) await chain.approve(BigInt(100) * UNIT, w);
    for (const id of [0, 1]) {
      await chain.write("startGame", [BigInt(id + 1) * UNIT], GUEST);
      await chain.write("joinGame", [BigInt(id), BigInt(id + 1) * UNIT]);
    }
    // Enough newer games to fill a second page.
    for (const w of [...Array(4).fill(GUEST), ...Array(6).fill(THIRD), MEMBER]) await chain.write("startGame", [UNIT], w);
    let failed: unknown;
    let finished = false;
    const moved: number[][] = [];
    const moves = async () => ((await chain.read("look", [MEMBER, BigInt(0)])) as { yours: { moves: bigint }[] }).yours.map((x) => Number(x.moves));
    const fixture = await chain.browser(async (page) => {
      try {
        await page.getByRole("button", { name: "Connect wallet", exact: true }).click();
        await pickBrowserWallet(page);
        const games = page.getByRole("region", { name: "Your games" }).getByRole("button");
        await games.nth(1).click({ timeout: 8000 });
        expect(await games.nth(1).getAttribute("aria-pressed")).toBe("true");
        expect(await games.nth(0).textContent()).toContain("your move");
        await page.getByRole("button", { name: "Column 4, empty" }).first().click();
        await page.getByRole("heading", { name: "Dropped" }).waitFor({ timeout: 15000 });
        moved.push(await moves());
        await page.getByRole("button", { name: "Done", exact: true }).click();
        await page.getByRole("button", { name: "Older", exact: true }).click();
        await page.getByText("0 moves").first().waitFor({ timeout: 8000 });
        expect(await games.nth(1).getAttribute("aria-pressed")).toBe("true");
        finished = true;
      } catch (e) { failed = e; }
    });
    try {
      wire(files, contracts, chain.deployed);
      const checked = await runCheck(files, { chainId: PILOT_CHAIN_ID, browser: fixture.browser });
      if (failed) throw failed;
      expect(checked.ran, checked.note).toBe(true);
      expect(checked.issues).toEqual([]);
    } finally { await fixture.close(); }
    expect(finished).toBe(true);
    expect(moved.at(-1)).toEqual([0, 1, 0]);
  });

  it.runIf(build.id === "next-up")("stops offering to call the next person while 30 are still called", { timeout: 120_000 }, async () => {
    const files = project(build);
    const { contracts } = await contractsOf(build);
    const chain = await appChain(files);
    await chain.write("openLine", ["Salon", UNIT, BigInt(15)]);
    for (let i = 1; i <= 31; i++) {
      const who = ("0x" + (0xa000 + i).toString(16).padStart(40, "0")) as `0x${string}`;
      await chain.call(chain.gd, "mint", [who, UNIT]);
      await chain.approve(UNIT, who);
      await chain.write("joinLine", ["Ada", UNIT], who);
      if (i <= 30) await chain.write("callNext");
    }
    let failed: unknown;
    let finished = false;
    const fixture = await chain.browser(async (page) => {
      try {
        await page.getByRole("button", { name: "Connect wallet", exact: true }).click();
        await pickBrowserWallet(page);
        await page.getByText("You’ve called 30 people.").first().waitFor({ timeout: 8000 });
        const call = page.getByRole("button", { name: "Call the next person" });
        expect(await call.count()).toBe(0);
        await page.getByRole("button", { name: "Served", exact: true }).first().click();
        await page.getByRole("button", { name: "Confirm in wallet" }).click();
        await page.getByRole("heading", { name: "Deposit sent back" }).waitFor({ timeout: 15000 });
        await page.getByRole("button", { name: "Done", exact: true }).click();
        await call.first().waitFor({ timeout: 8000 });
        finished = true;
      } catch (e) { failed = e; }
    });
    try {
      wire(files, contracts, chain.deployed);
      const checked = await runCheck(files, { chainId: PILOT_CHAIN_ID, browser: fixture.browser });
      if (failed) throw failed;
      expect(checked.ran, checked.note).toBe(true);
      expect(checked.issues).toEqual([]);
    } finally { await fixture.close(); }
    expect(finished).toBe(true);
  });

  // DAILY_SCREENS=1 takes every picture; DAILY_SCREENS=example only the example page, without building a contract.
  it.skipIf(!process.env.DAILY_SCREENS)("takes pictures on a laptop and two phones", { timeout: 120_000 }, async () => {
    const example = process.env.DAILY_SCREENS === "example";
    const files = project(build);
    const contracts = example ? [{ name: /contracts\/(\w+)\.sol$/m.exec(Object.keys(build.files).find((f) => /^contracts\/\w+\.sol$/.test(f))!)![1], abi: [], bytecode: "0x" }] : (await contractsOf(build)).contracts;
    wire(files, contracts as Awaited<ReturnType<typeof contractsOf>>["contracts"]);
    const taken: string[] = [];
    let failed: unknown;
    const shoot = (name: string, take: typeof screenshots) => async (page: Page) => { try { await take(page, build); taken.push(name); } catch (e) { failed ??= e; } };
    const native = await launchPilotBrowser();
    try {
      const checked = await runCheck(files, { chainId: PILOT_CHAIN_ID, browser: browserWithPageHooks(native, async () => {}, shoot("example", sampleShots)) });
      if (failed) throw failed;
      expect(checked.ran, checked.note).toBe(true);
      expect(checked.issues).toEqual([]);
    } finally { await native.close(); }
    if (!example) {
      const chain = await appChain(files);
      const fixture = await chain.browser(shoot("live", screenshots));
      try {
        wire(files, contracts as Awaited<ReturnType<typeof contractsOf>>["contracts"], chain.deployed);
        const checked = await runCheck(files, { chainId: PILOT_CHAIN_ID, browser: fixture.browser });
        if (failed) throw failed;
        expect(checked.ran, checked.note).toBe(true);
        expect(checked.issues).toEqual([]);
      } finally { await fixture.close(); }
    }
    expect(taken).toEqual(example ? ["example"] : ["example", "live"]);
  });
});

function luminance(hex: string) {
  const [r, g, b] = hex.slice(1).match(/.{2}/g)!.map((c) => parseInt(c, 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

it("keeps text readable: every ink reaches 4.5:1 on the ground it's written on", () => {
  const ratio = (a: string, b: string) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
  for (const [id, look] of Object.entries(LOOKS)) {
    const link = look.link ?? look.accent;
    const pairs: [string, string, string][] = [
      ...[look.canvas, look.panel].flatMap((back): [string, string, string][] => [["ink", look.ink, back], ["muted", look.muted, back], ["link", link, back]]),
      ["ink on tint", look.ink, look.tint], ["button", look.on, look.accent], ["dark on spark", "#17151c", look.spark],
    ];
    // A part of the page with its own ground names its own inks, so check those against it too.
    for (const [, where, rule] of look.css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const back = /(?:^|[ ;])background: (?:[^;]*, )?(#[0-9a-f]{6})\s*(?:;|$)/.exec(rule)?.[1];
      if (!back) continue;
      for (const [, name, ink] of rule.matchAll(/(?:^|[ ;])(color|--ink|--muted|--link): (#[0-9a-f]{6})/g)) pairs.push([where.trim() + " " + name, ink, back]);
    }
    for (const [what, ink, back] of pairs) expect(ratio(ink, back), `${id}: ${what}, ${ink} on ${back}`).toBeGreaterThanOrEqual(4.5);
  }
});

it("gives every app a page of its own: no two share a layout, a font or a ground, and none drops a part", () => {
  const looks = Object.values(LOOKS);
  expect(Object.keys(LOOKS).sort()).toEqual(STUDIO_BUILDS.map((b) => b.id).sort());
  for (const pick of [(l: Look) => l.layout, (l: Look) => l.font, (l: Look) => l.css, (l: Look) => /\.app \{[^}]*background: ([^;]+);/.exec(l.css)?.[1] ?? l.canvas]) {
    expect(new Set(looks.map(pick)).size).toBe(looks.length);
  }
  for (const [id, { layout }] of Object.entries(LOOKS)) {
    const parts = layoutOf(layout).flatMap(([, names]) => names).filter((name) => name !== "picture");
    expect(parts.sort(), id).toEqual([...PARTS].sort());
  }
});

it("keeps state out of every app's view, which runs a second time when the list turns a page", () => {
  for (const b of STUDIO_BUILDS) expect(b.files["src/product/app.tsx"].split("function view(")[1], b.id).not.toMatch(/\buse[A-Z]\w*\(/);
});

it("gives every app a picture of its own, with words for people who can't see it", () => {
  const pictures = STUDIO_BUILDS.map((b) => {
    const code = Object.values(b.files).find((file) => file.includes("export const templateImage = "))!;
    const image = JSON.parse(/templateImage = (\{.*\});/.exec(code)![1]) as { src: string; alt: string; width: number; height: number };
    expect(image.src, b.id).toMatch(/^data:image\/webp;base64,.{1000}/);
    expect(image.alt, b.id).toBeTruthy();
    expect(Math.min(image.width, image.height), b.id).toBeGreaterThan(200);
    return image.src;
  });
  expect(new Set(pictures).size).toBe(STUDIO_BUILDS.length);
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
