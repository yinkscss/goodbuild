// Draws the graphics for the daily X posts. Each design/posts/<id>.html becomes docs/updates/<id>/graphic.png (1080 by 1350),
// or docs/posts/<id>.png when it isn't in the daily queue.
//   node design/posts/render.mjs                 every poster
//   node design/posts/render.mjs reward-bank     only these
// Fails if any words are cut off or run outside the picture.
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { chromium } from "playwright-core";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "../../docs/updates");
const only = process.argv.slice(2);
const ids = readdirSync(here).filter((f) => f.endsWith(".html")).map((f) => f.slice(0, -5)).filter((id) => !only.length || only.includes(id));
const browser = await chromium.launch();
let bad = 0;
for (const id of ids) {
  const page = await browser.newPage({ viewport: { width: 1080, height: 1350 } });
  await page.goto(pathToFileURL(path.join(here, `${id}.html`)).href);
  await page.evaluate(() => document.fonts.ready);
  const problems = await page.evaluate(() => {
    const found = [...document.images].filter((i) => !i.naturalWidth).map((i) => `missing picture ${i.getAttribute("src")}`);
    const boxes = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const text = walk.currentNode.textContent.trim();
      if (!text) continue;
      const range = document.createRange();
      range.selectNodeContents(walk.currentNode);
      boxes.push({ text, r: range.getBoundingClientRect() });
      for (const r of range.getClientRects()) if (r.left < 40 || r.right > 1040 || r.top < 40 || r.bottom > 1320) found.push(`"${text.slice(0, 40)}" is too close to the edge`);
    }
    // A headline's line box is taller than its letters, so a small overlap is fine.
    for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) if (Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 4 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 45) found.push(`"${a.text.slice(0, 30)}" runs into "${b.text.slice(0, 30)}"`);
    return found;
  });
  for (const p of problems) console.error(`${id}: ${p}`);
  bad += problems.length;
  // Without a post.md it isn't in the daily queue: a one-off for someone to post by hand.
  const queued = existsSync(path.join(out, id, "post.md"));
  await page.screenshot({ path: queued ? path.join(out, id, "graphic.png") : path.join(here, "../../docs/posts", `${id}.png`) });
  await page.close();
}
await browser.close();
console.log(`${ids.length} drawn, ${bad} problem(s)`);
process.exit(bad ? 1 : 0);
