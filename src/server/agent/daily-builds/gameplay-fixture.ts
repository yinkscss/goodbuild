import type { Page } from "playwright-core";
import { expect } from "vitest";

import { probeReport } from "../game-check";

function seededShuffle<T>(list: T[], random: () => number) {
  const result = [...list];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function fixtureRandom() {
  let seed = 18;
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** Reach a real scored move through the game's controls, with the standard check seed for dealt boards. */
export async function scoreInGame(page: Page, id: string) {
  switch (id) {
    case "four-in-a-row":
      await page.getByRole("button", { name: /Column 4,/ }).tap();
      await page.getByText("Your turn · gold counters").waitFor();
      expect(await page.locator('[data-owner="2"]').count()).toBe(1);
      break;
    case "memory-pairs": {
      const ranks = ["LOAN", "REF", "ARTS", "SCI"];
      const deck = seededShuffle([...ranks, ...ranks], fixtureRandom());
      const matches = deck.map((name, i) => name === deck[0] ? i + 1 : 0).filter(Boolean);
      for (const position of matches) await page.getByRole("button", { name: "Turn card " + position, exact: true }).tap();
      expect(await page.locator('[data-match="true"]').count()).toBe(2);
      break;
    }
    case "higher-or-lower": {
      const deck = seededShuffle(Array.from({ length: 52 }, (_, i) => Math.floor(i / 4)), fixtureRandom());
      const next = deck.findIndex((rank, i) => i > 0 && rank !== deck[0]);
      for (let i = 1; i <= next; i++) await page.keyboard.press(deck[i] > deck[i - 1] ? "ArrowUp" : "ArrowDown");
      await page.getByText(/Good call/).waitFor({ timeout: 3_000 });
      break;
    }
    case "maze-escape": {
      const map = page.getByRole("img", { name: /Campus maze,/ });
      const paths = (await map.getAttribute("aria-label"))?.split("Open paths ")[1];
      const direction = paths?.split(", ")[0];
      expect(direction).toBeTruthy();
      await page.getByRole("button", { name: direction, exact: true }).tap();
      await page.getByText(/New path/).waitFor({ timeout: 3_000 });
      break;
    }
    case "word-scramble": {
      const word = await page.getByText(/brief record/).isVisible() ? "NOTE" : "HALL";
      await page.keyboard.type(word);
      await page.getByRole("button", { name: "Check", exact: true }).tap();
      await page.getByText(/Correct!/).waitFor({ timeout: 3_000 });
      break;
    }
    case "quick-quiz":
      await page.getByRole("button", { name: /^(G\$|Ethereum|Kenneth Dike Library)$/ }).tap();
      await page.getByText(/Correct \+/).waitFor({ timeout: 3_000 });
      await page.getByRole("link", { name: "Read the source" }).waitFor({ timeout: 3_000 });
      break;
    case "chess":
      await page.getByRole("button", { name: "e2, White pawn", exact: true }).tap();
      await page.getByRole("button", { name: "e4, empty, legal target", exact: true }).tap();
      await page.getByText(/Your move$/, { exact: false }).waitFor();
      await page.getByRole("button", { name: "e4, White pawn", exact: true }).waitFor({ timeout: 3_000 });
      break;
    case "stack-tower":
      await page.keyboard.press("Space");
      break;
    default:
      // Arcade games earn progress on the way to a first pickup, clearance or landing.
      break;
  }
  await expect.poll(async () => (await probeReport(page))?.rounds.at(-1)?.scoreMax ?? 0, {
    timeout: 7_000, message: id + " did not record a positive score through its own controls",
  }).toBeGreaterThan(0);
}

export async function sampleFrames(page: Page) {
  return page.evaluate(() => new Promise<{ fps: number; p95Ms: number }>((resolve) => {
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
}

/** Hold a real touch point across animation frames so GameCanvas samples the input. */
export async function steerWithTouch(page: Page, id: string) {
  const snake = id === "snake";
  const lift = id === "cave-flyer";
  const canvas = page.locator("canvas[data-game-canvas]");
  // The snake turns toward a touch: one near the top of the plot turns it up.
  const box = await canvas.boundingBox();
  if (!box) throw new Error(id + " has no touch control in view");
  await expect.poll(async () => Boolean((await probeReport(page))?.at)).toBe(true);
  const start = (await probeReport(page))!.at!;
  const cdp = await page.context().newCDPSession(page);
  const x = box.x + box.width * (snake || lift ? 0.5 : 0.76);
  const y = box.y + box.height * (snake ? 0.15 : 0.5);
  try {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await expect.poll(async () => {
      const at = (await probeReport(page))?.at ?? start;
      return snake || lift ? start.y - at.y : at.x - start.x;
    }, { timeout: 1500, interval: 20, message: id + " did not respond to touch steering" }).toBeGreaterThan(snake ? 0 : 4);
  } finally {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await cdp.detach();
  }
}
