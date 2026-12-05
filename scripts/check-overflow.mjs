// Asserts no horizontal overflow on the signed-in screens that render without a database (the
// /dev/preview states) at phone widths, and names the widest offenders when there is one.
//   BASE_URL=http://localhost:3000 node scripts/check-overflow.mjs [--shots dir] [--routes a,b]
// Needs a dev server (not production: the preview states 404 there) and Playwright's Chromium.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const base = process.env.BASE_URL ?? "http://localhost:3000";
const shotsIdx = process.argv.indexOf("--shots");
const shots = shotsIdx > 0 ? path.resolve(process.argv[shotsIdx + 1]) : null;
if (shots) mkdirSync(shots, { recursive: true });
const routesIdx = process.argv.indexOf("--routes");
// --live: the real signed-in pages. Needs a dev server with DAILY_BUILD=on and GB_SESSION set to the cookie that
// `node scripts/demo-session.mjs --seed` prints (a throwaway wallet on the local embedded database).
const LIVE = ["/home", "/home/daily", "/showcase", "/credits", "/home/referrals", "/home/hackathon", "/deployments", "/templates", "/settings"];
const ROUTES = process.argv.includes("--live") ? LIVE : routesIdx > 0 ? process.argv[routesIdx + 1].split(",") : [
  "/dev/preview?daily=home", "/dev/preview?daily=home-done", "/dev/preview?daily=path", "/dev/preview?daily=done", "/dev/preview?daily=deep",
  "/dev/preview?daily=fresh", "/dev/preview?daily=unverified", "/dev/preview?daily=finished", "/dev/preview?daily=day", "/dev/preview?daily=reward",
  "/dev/preview?cashout=confirm", "/dev/preview?cashout=add-bank", "/dev/preview?cashout=ready", "/dev/preview?cashout=edit", "/dev/preview?cashout=short", "/dev/preview?cashout=not-verified", "/dev/preview?cashout=paid", "/dev/preview?cashout=refunded", "/dev/preview?airtime=form", "/dev/preview?airtime=done",
  "/dev/preview?header=signed-in",
];
const WIDTHS = [360, 390, 430, 1280];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
let bad = 0;
for (const route of ROUTES) {
  for (const width of WIDTHS) {
    const ctx = await browser.newContext({ viewport: { width, height: width > 600 ? 900 : 844 }, deviceScaleFactor: 2 });
    if (process.env.GB_SESSION) await ctx.addCookies([{ name: "gb_session", value: process.env.GB_SESSION, url: base }]);
    const page = await ctx.newPage();
    await page.goto(base + route, { waitUntil: "load" }).catch(() => {});
    await page.waitForTimeout(1200);
    // Real pages stream in: wait (up to 20 s, the first dev compile is slow) until no skeleton is left.
    await page.waitForFunction(() => !document.querySelector(".skeleton"), null, { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(500);
    const measure = () => page.evaluate(() => {
      const vw = innerWidth;
      const doc = document.documentElement.scrollWidth;
      // Content pushed off the left edge does not grow scrollWidth, so also check every element's own box.
      const skip = (e) => {
        for (let n = e; n && n !== document.body; n = n.parentElement) {
          const cs = getComputedStyle(n);
          if (n.classList.contains("sr-only") || cs.position === "fixed" || cs.visibility === "hidden" || cs.display === "none") return true;
          if (n !== e && (cs.overflowX === "auto" || cs.overflowX === "scroll")) return true;
        }
        return false;
      };
      const off = [...document.querySelectorAll("body *")]
        .filter((e) => {
          if (e instanceof SVGElement && !(e instanceof SVGSVGElement)) return false;
          const b = e.getBoundingClientRect();
          return b.width > 0 && b.height > 0 && (b.right > vw + 1 || b.left < -1) && !skip(e);
        })
        .slice(0, 6)
        .map((e) => {
          const b = e.getBoundingClientRect();
          return `${e.tagName.toLowerCase()}.${String(e.getAttribute("class") ?? "").slice(0, 70)} [${Math.round(b.left)}..${Math.round(b.right)}]`;
        });
      return { vw, doc, off };
    });
    let r;
    for (let attempt = 0; ; attempt++) {
      try { r = await measure(); break; } catch (e) { if (attempt >= 3) throw e; await page.waitForTimeout(2500); } // a dev reload mid-measure
    }
    const ok = r.doc <= r.vw && r.off.length === 0;
    if (!ok) bad++;
    console.log(`${ok ? "ok  " : "FAIL"} ${width} ${route} scrollWidth=${r.doc}${ok ? "" : "\n     " + r.off.join("\n     ")}`);
    if (shots && (width === 390 || width === 1280)) await page.screenshot({ path: path.join(shots, `${route.replace(/[^a-z0-9]+/gi, "_")}-${width}.png`), fullPage: true });
    await ctx.close();
  }
}
await browser.close();
process.exit(bad ? 1 : 0);
