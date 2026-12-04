// @vitest-environment node
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";

import { gameCheckScript, pickBrowserWallet, probeReport, standInWalletScript } from "../game-check";
import { runCheck } from "../run-check";

import { browserWithPageHooks, launchPilotBrowser, PILOT_CHAIN_ID, pollBrowser } from "./browser-fixture";
import { buildPilot } from "./build-fixture";
import { POLL_QUESTION } from "./class-poll";
import { DAILY_BUILDS } from "./index";
import { sampleFrames, scoreInGame, steerWithTouch } from "./gameplay-fixture";

const OUTPUT = process.env.DAILY_SCREENS_DIR ?? "/private/tmp/claude-501/daily-screens";
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };

async function save(page: Page, filename: string) {
  // The platform badge can be closed by visitors. Keep the review focused on the product.
  await page.evaluate(() => {
    const badge = document.querySelector<HTMLInputElement>("#gb-bar-off");
    if (badge) badge.checked = true;
  });
  await page.screenshot({ path: join(OUTPUT, filename + ".png"), animations: "disabled" });
}

// Screenshots for review only: DAILY_SCREENS=1 pnpm vitest run src/server/agent/daily-builds/screens.test.ts
describe.skipIf(!process.env.DAILY_SCREENS)("daily-build screenshots", { timeout: 120_000 }, () => {
  for (const build of DAILY_BUILDS.filter(({ kind, id }) => kind === "game" || id === "class-poll")) {
    it(`captures ${build.name} at both requested viewports and in its signature state`, async () => {
      await mkdir(OUTPUT, { recursive: true });
      const { files } = await buildPilot(build, true);

      async function capture(page: Page) {
        const ready = build.kind === "game"
          ? page.getByRole("button", { name: "Play", exact: true })
          : page.getByText("No ballots in the box yet.", { exact: true });
        await ready.waitFor({ timeout: 8_000 });
        for (const size of [DESKTOP, PHONE]) {
          await page.setViewportSize(size);
          if (build.kind === "game") {
            const play = await ready.boundingBox();
            expect(play && play.y + play.height <= size.height, build.id + " Play fits at " + size.width).toBe(true);
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), build.id + " fits width").toBe(true);
          }
          await save(page, build.id + "-" + size.width);
        }
        if (build.kind === "game") {
          await ready.click();
          await page.getByRole("button", { name: "Pause", exact: true }).waitFor();
          if (build.id === "brick-breaker") {
            await scoreInGame(page, build.id);
          } else if (build.id === "stack-tower") {
            // The first crate is already moving. Wait through the release debounce, then drop.
            await page.waitForTimeout(220);
            await scoreInGame(page, build.id);
          } else if (!await page.locator("canvas[data-game-canvas]").count()) {
            await scoreInGame(page, build.id);
          } else {
            if (build.id !== "snake") await steerWithTouch(page, build.id);
            const openingSeconds = build.id === "snake" || build.id === "platform-hop" ? 0.65 : 1.3;
            await expect.poll(async () => (await probeReport(page))?.time ?? 0, {
              timeout: 4_000, message: build.id + " did not advance to its gameplay capture",
            }).toBeGreaterThan(openingSeconds);
          }
          await save(page, build.id + "-390-playing");
          await page.setViewportSize(DESKTOP);
          await save(page, build.id + "-1280-playing");
          await page.setViewportSize(PHONE);
          const activeRound = (await probeReport(page))?.rounds.length;
          const pace = await sampleFrames(page);
          const sampled = (await probeReport(page))?.rounds;
          expect(sampled?.length, build.id + " frame sample stayed in one round").toBe(activeRound);
          expect(sampled?.at(-1)?.end, build.id + " frame sample stayed active").toBeUndefined();
          await page.getByRole("button", { name: "Pause", exact: true }).waitFor();
          console.info(build.id + " frame sample", pace);
          expect(pace.fps, build.id + " phone frame sample").toBeGreaterThanOrEqual(58);

          if (build.id !== "brick-breaker") {
            if (await page.locator("canvas[data-game-canvas]").count() && build.id !== "stack-tower") {
              await scoreInGame(page, build.id);
              if (build.id === "snake") await steerWithTouch(page, build.id);
            }
            await page.keyboard.press("Escape");
            await page.getByRole("button", { name: build.id === "chess" ? "Resign" : "End session", exact: true }).tap();
            await page.getByText("New best!", { exact: true }).waitFor();
            await page.getByRole("textbox", { name: "Your name on the board" }).fill("Screen reviewer");
            await page.getByRole("button", { name: "Post score", exact: true }).tap();
            await pickBrowserWallet(page);
            await page.getByText("You're on the board!", { exact: true }).waitFor({ timeout: 5_000 });
            await page.getByRole("listitem").filter({ hasText: "Screen reviewer" }).waitFor();
            await save(page, build.id + "-390-over");
            await page.setViewportSize(DESKTOP);
            await save(page, build.id + "-1280-over");
          }
        } else {
          await page.getByRole("button", { name: "Connect wallet", exact: true }).click();
          await pickBrowserWallet(page);
          await page.getByRole("radio", { name: "Main library" }).click();
          await page.getByRole("button", { name: "Review vote" }).click();
          await page.getByRole("button", { name: "Confirm vote" }).click();
          await page.getByRole("link", { name: "View receipt" }).waitFor();
          await page.getByText("1 vote recorded", { exact: true }).waitFor();
          await save(page, build.id + "-390-voted");
          poll!.voteFromOutside();
          // The D159 live read picks up another wallet’s vote without manual refresh.
          await page.getByText("2 votes recorded", { exact: true }).waitFor({ timeout: 25_000 });
        }
      }

      const poll = build.kind === "app" ? await pollBrowser(POLL_QUESTION, capture) : undefined;
      const game = build.kind === "game" ? await launchPilotBrowser() : undefined;
      try {
        const checked = await runCheck(files, {
          // Capture steps run in the same published bundle, without starting a second bot on the screenshot page.
          game: false,
          game2d: false,
          board: false,
          chainId: PILOT_CHAIN_ID,
          timeoutMs: 45_000,
          initScript: game ? gameCheckScript(1) + standInWalletScript({ miniPay: false, chainId: PILOT_CHAIN_ID }) : undefined,
          browser: poll?.browser ?? browserWithPageHooks(game!, async () => {}, capture, { hasTouch: true, deviceScaleFactor: 1 }),
        });
        expect(checked.ran, checked.note).toBe(true);
        expect(checked.issues).toEqual([]);
      } finally {
        await poll?.close();
        await game?.close();
      }
    });
  }
});
