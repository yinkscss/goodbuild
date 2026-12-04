// @vitest-environment node
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";

import { formatFlowResults, type Flow } from "../acceptance";
import { pickBrowserWallet } from "../game-check";
import { runCheck } from "../run-check";

import { checkApp, checkContracts } from "../checks";
import { templateById, templateFiles } from "../contract-templates";
import { PLATFORM_DIR, contractModule, contractsIndex, starterFiles } from "../template";
import { typeCheck } from "../type-check";
import { runContractTests } from "../contract-tests";
import { scenarios } from "./apps-scenarios";

import { APP_BUILDS } from "./apps";
import { appChain, GUEST, MEMBER, THIRD, UNIT } from "./apps-fixture";
import { PILOT_CHAIN_ID, POLL_FACTORY, launchPilotBrowser, pollBrowser } from "./browser-fixture";
import { POLL_QUESTION } from "./class-poll";
import type { DailyBuild } from "./types";

function project(build: DailyBuild) {
  const template = templateById(build.contract!);
  if (!template) throw new Error("No contract template for " + build.id);
  return { ...starterFiles(PILOT_CHAIN_ID), ...templateFiles(template), ...build.files };
}

const compileChecks = new Map<string, ReturnType<typeof checkContracts>>();
function mainnetCheck(id: string, files: Record<string, string>) {
  let result = compileChecks.get(id);
  if (!result) {
    result = checkContracts(files, { mainnet: true });
    compileChecks.set(id, result);
  }
  return result;
}

function wire(files: Record<string, string>, contracts: Awaited<ReturnType<typeof checkContracts>>["contracts"], deployed: Record<string, string> = {}) {
  for (const item of contracts) {
    const addresses: Record<number, string> = deployed[item.name] ? { [PILOT_CHAIN_ID]: deployed[item.name] } : {};
    files[PLATFORM_DIR + item.name + ".ts"] = contractModule(item.name, item.abi, addresses);
  }
  files[PLATFORM_DIR + "index.ts"] = contractsIndex(contracts.map(({ name }) => name));
}

it("registers all fourteen apps with project-file-scoped slots", () => {
  expect(APP_BUILDS.map(({ id, day }) => [id, day])).toEqual([
    ["tip-jar", 1], ["class-poll", 3], ["event-tickets", 5], ["savings-circle", 7],
    ["crowdfund", 9], ["member-badges", 11], ["bounty-board", 13], ["raffle", 15],
    ["marketplace", 17], ["escrow-deal", 19], ["club-treasury", 21],
    ["membership-pass", 23], ["staking", 25], ["community-vote", 27],
  ]);
  for (const build of APP_BUILDS) {
    expect(build.kind).toBe("app");
    expect(build.contract).toBeTruthy();
    expect(build.slots.length).toBeGreaterThanOrEqual(3);
    expect(build.slots.length).toBeLessThanOrEqual(4);
    expect(new Set(build.slots.map(({ key }) => key)).size).toBe(build.slots.length);
    expect(build.slots.some(({ key }) => key === "accent")).toBe(true);
    for (const slot of build.slots) {
      expect(slot.prompt).toBeTruthy();
      expect(slot.files.every((file) => Object.hasOwn(build.files, file))).toBe(true);
    }
  }
});

describe.each(APP_BUILDS)("$id", (build) => {
  it("passes app, mainnet contract and generated type checks", { timeout: 180_000 }, async () => {
    const files = project(build);
    expect(checkApp(files).errors).toEqual([]);
    const contracts = await mainnetCheck(build.id, files);
    expect(contracts.errors).toEqual([]);
    wire(files, contracts.contracts);
    const types = await typeCheck(files);
    expect(types.ran, types.note).toBe(true);
    expect(types.issues).toEqual([]);
    if (contracts.tests?.length) {
      const result = await runContractTests(contracts);
      expect(result.issues).toEqual([]);
      expect(result.results.length).toBeGreaterThan(0);
    }
  });

  it("settles the product flow and enforces its guards in a local EVM", { timeout: 120_000 }, async () => {
    await scenarios[build.id](await appChain(project(build)));
  });
});

const screenshotDir = "/private/tmp/claude-501/daily-screens";
const phone = { width: 390, height: 844 };
const desktop = { width: 1280, height: 800 };

async function save(page: Page, id: string) {
  await page.evaluate(() => {
    const badge = document.querySelector<HTMLInputElement>("#gb-bar-off");
    if (badge) badge.checked = true;
  });
  await page.screenshot({ path: join(screenshotDir, id + ".png"), animations: "disabled" });
}

async function capture(page: Page, build: DailyBuild) {
  await mkdir(screenshotDir, { recursive: true });
  const poll = build.id === "class-poll";
  const ready = poll ? page.getByText("No ballots in the box yet.") : page.getByTestId("live-metric");
  await ready.waitFor({ timeout: 8000 });
  for (const size of [desktop, phone]) {
    await page.setViewportSize(size);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), build.id + " has horizontal overflow").toBe(true);
    await save(page, build.id + "-" + size.width);
  }
  const before = poll ? "" : await page.locator(".metrics dl").innerText();
  await page.getByRole("button", { name: "Connect wallet", exact: true }).click();
  await pickBrowserWallet(page);
  if (poll) {
    await page.getByRole("radio", { name: "Main library" }).click();
    await page.getByRole("button", { name: "Review vote" }).click();
    await page.getByRole("button", { name: "Confirm vote" }).click();
  } else {
    const deployed = build.acceptance.find(({ needs }) => needs === "deployed")!;
    for (const step of deployed.steps) {
      if ("fill" in step && "label" in step.fill) await page.getByLabel(step.fill.label, { exact: true }).fill(step.value, { timeout: 5000 });
      if ("click" in step && "role" in step.click && step.click.role === "button") {
        await page.getByRole("button", { name: step.click.name, exact: true }).click({ timeout: 5000 });
      }
    }
  }
  await page.getByRole("link", { name: /View receipt/ }).waitFor({ timeout: 8000 });
  if (poll) await page.getByText("1 vote recorded", { exact: true }).waitFor();
  else await expect.poll(() => page.locator(".metrics dl").innerText(), { timeout: 10_000 }).not.toBe(before);
  await page.getByRole("link", { name: /View receipt/ }).scrollIntoViewIfNeeded();
  await save(page, build.id + "-390-done");
}

async function deployedFixture(build: DailyBuild, files: Record<string, string>, capturePage?: (page: Page) => Promise<void>) {
  if (build.id === "class-poll") {
    const instance = await pollBrowser(POLL_QUESTION, capturePage);
    return { ...instance, deployed: { ClassPoll: POLL_FACTORY } };
  }
  const chain = await appChain(files);
  if (build.id === "savings-circle") {
    for (const wallet of [MEMBER, GUEST, THIRD]) await chain.write("join", [], wallet);
  }
  if (build.id === "staking") {
    await chain.approve(BigInt(12_000) * UNIT);
    await chain.write("startRewards", [BigInt(12_000) * UNIT]);
  }
  return { ...await chain.browser(capturePage), deployed: chain.deployed };
}

function expectFlows(checked: Awaited<ReturnType<typeof runCheck>>, flows: Flow[], deployed: boolean) {
  expect(checked.ran, checked.note).toBe(true);
  expect(checked.issues).toEqual([]);
  expect(checked.acceptance?.map(({ name, status }) => ({ name, status })), formatFlowResults(checked.acceptance ?? []))
    .toEqual(flows.map(({ name, needs }) => ({ name, status: !deployed && needs === "deployed" ? "skipped" : "pass" })));
}

describe.each(APP_BUILDS)("$id browser", (build) => {
  it("passes preview and deployed acceptance in the published bundle", { timeout: 180_000 }, async () => {
    const files = project(build);
    const contracts = await mainnetCheck(build.id, files);
    wire(files, contracts.contracts);
    const preview = await launchPilotBrowser();
    try {
      const checked = await runCheck(files, { chainId: PILOT_CHAIN_ID, browser: preview, acceptance: { flows: build.acceptance } });
      expectFlows(checked, build.acceptance, false);
    } finally {
      await preview.close();
    }

    const fixture = await deployedFixture(build, files);
    try {
      wire(files, contracts.contracts, fixture.deployed);
      const flows: Flow[] = build.acceptance.filter(({ needs }) => needs === "deployed").map((flow) => ({
        ...flow, needs: flow.steps.some((step) => "connectWallet" in step) ? "wallet" : "local",
      }));
      const checked = await runCheck(files, { chainId: PILOT_CHAIN_ID, browser: fixture.browser, acceptance: { flows } });
      expectFlows(checked, flows, true);
    } finally {
      await fixture.close();
    }
  });

  it.skipIf(process.env.DAILY_SCREENS !== "1")("captures desktop, phone and confirmed phone screenshots", { timeout: 180_000 }, async () => {
    const files = project(build);
    const contracts = await mainnetCheck(build.id, files);
    let captureError: unknown;
    const fixture = await deployedFixture(build, files, async (page) => {
      try { await capture(page, build); } catch (error) { captureError = error; }
    });
    try {
      wire(files, contracts.contracts, fixture.deployed);
      const checked = await runCheck(files, { chainId: PILOT_CHAIN_ID, browser: fixture.browser });
      if (captureError) throw captureError;
      expect(checked.ran, checked.note).toBe(true);
      expect(checked.issues).toEqual([]);
    } finally {
      await fixture.close();
    }
  });
});

it("keeps live data and gives a way back from read, network and wallet errors", { timeout: 120_000 }, async () => {
  const build = APP_BUILDS[0];
  const files = project(build);
  const contracts = await mainnetCheck(build.id, files);
  const chain = await appChain(files);
  wire(files, contracts.contracts, chain.deployed);
  let release = () => {};
  chain.holdReads(new Promise<void>((resolve) => { release = resolve; }));
  let browserError: unknown;
  const fixture = await chain.browser(async (page) => {
    try {
      await page.getByText("Reading live figures…").waitFor();
      chain.failReads(true);
      release();
      await page.getByText("The live record couldn’t load.", { exact: false }).waitFor();
      chain.failReads(false);
      await page.getByRole("button", { name: "Refresh live record" }).click();
      await page.getByText("The wall is empty.", { exact: false }).waitFor();
      await page.keyboard.press("Tab");
      await page.getByRole("button", { name: "Connect wallet", exact: true }).click();
      await pickBrowserWallet(page);
      await page.getByRole("button", { name: "Send tip", exact: true }).waitFor();

      await page.evaluate(() => {
        const switchChain = (window as Window & { fixtureSwitchChain?: (id: string) => void }).fixtureSwitchChain;
        if (!switchChain) throw new Error("The stand-in wallet did not expose its network control.");
        switchChain("0x1");
      });
      await page.getByText("Your wallet is on another network.").waitFor();
      await page.getByRole("button", { name: "Switch to Celo", exact: true }).click();
      await page.getByLabel("Amount (G$)", { exact: true }).fill("80");
      await page.getByLabel("Thank-you note", { exact: true }).fill("Thanks for the extra class");
      const send = page.getByRole("button", { name: "Send tip", exact: true });
      await send.click();
      await expect.poll(async () => page.getByRole("button", { name: "Go back" }).evaluate((el) => el === document.activeElement)).toBe(true);
      await page.keyboard.press("Escape");
      await expect.poll(async () => send.evaluate((el) => el === document.activeElement)).toBe(true);

      chain.declineNextSend();
      await send.click();
      await page.getByRole("button", { name: "Confirm in wallet" }).click();
      await page.getByRole("alert").waitFor();
      expect(await chain.read("tipped")).toBe(BigInt(0));

      await chain.approve(BigInt(25) * UNIT, GUEST);
      await chain.write("leaveTip", [BigInt(25) * UNIT, "Another wallet joined in"], GUEST);
      await page.getByText("Another wallet joined in", { exact: true }).waitFor({ timeout: 27_000 });
      expect(await page.getByTestId("live-metric").innerText()).toBe("25 G$");
    } catch (error) { browserError = error; }
  });
  try {
    const checked = await runCheck(files, { chainId: PILOT_CHAIN_ID, browser: fixture.browser, timeoutMs: 65_000 });
    if (browserError) throw browserError;
    expect(checked.ran, checked.note).toBe(true);
    expect(checked.issues).toEqual([]);
  } finally {
    release();
    await fixture.close();
  }
});

function luminance(hex: string) {
  const channels = hex.slice(1).match(/.{2}/g)!.map((channel) => {
    const value = parseInt(channel, 16) / 255;
    return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
  });
  return .2126 * channels[0] + .7152 * channels[1] + .0722 * channels[2];
}

it("keeps the default text and action colours above 4.5:1", () => {
  for (const build of APP_BUILDS) {
    const css = build.files["src/styles.css"];
    const token = (name: string) => new RegExp("--" + name + ": (#[0-9a-f]{6})", "i").exec(css)?.[1];
    const accent = token("accent")!;
    const foreground = [accent, token("ink")!, token("muted")!];
    const backgrounds = build.id === "class-poll" ? ["#ffffff", "#e8eee7", "#fbfcf5", "#e1eee3"] :
      ["#ffffff", token("canvas")!, token("tint")!];
    for (const fg of foreground) {
      for (const bg of backgrounds) {
        const [dark, light] = [luminance(fg), luminance(bg)].sort((a, b) => a - b);
        expect((light + .05) / (dark + .05), build.id + " " + fg + " on " + bg).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
});
