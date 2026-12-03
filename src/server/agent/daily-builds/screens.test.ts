// @vitest-environment node
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";

import { gameCheckScript, pickBrowserWallet, probeReport } from "../game-check";
import { runCheck } from "../run-check";

import { browserWithPageHooks, launchPilotBrowser, PILOT_CHAIN_ID, pollBrowser } from "./browser-fixture";
import { buildPilot } from "./build-fixture";
import { POLL_QUESTION } from "./class-poll";
import { DAILY_BUILDS } from "./index";

const OUTPUT = "/private/tmp/claude-501/daily-screens";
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
  for (const build of DAILY_BUILDS) {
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
          await save(page, build.id + "-" + size.width);
        }
        if (build.kind === "game") {
          await ready.click();
          await page.getByRole("button", { name: "Pause", exact: true }).waitFor();
          await expect.poll(async () => (await probeReport(page))?.rounds.at(-1)?.scoreMax ?? 0).toBeGreaterThan(0);
          await save(page, build.id + "-390-playing");
          const pace = await page.evaluate(() => new Promise<{ fps: number; p95Ms: number }>((resolve) => {
            const intervals: number[] = [];
            let start = 0;
            let last = 0;
            function sample(now: number) {
              if (!start) start = now;
              if (last) intervals.push(now - last);
              last = now;
              if (now - start < 1000) requestAnimationFrame(sample);
              else {
                intervals.sort((a, b) => a - b);
                resolve({ fps: Math.round(intervals.length * 1000 / (now - start)), p95Ms: intervals[Math.floor(intervals.length * 0.95)] });
              }
            }
            requestAnimationFrame(sample);
          }));
          expect(await page.getByRole("button", { name: "Pause", exact: true }).isVisible()).toBe(true);
          console.info("After the Bell frame sample", pace);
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
          initScript: game ? gameCheckScript(1) : undefined,
          browser: poll?.browser ?? browserWithPageHooks(game!, async () => {}, capture),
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
