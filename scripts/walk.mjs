// Walks GoodBuild like a person: signs in, builds and publishes an app, and goes through the main screens, on a phone
// and a laptop. After each step it checks the screen and what the server saved, and takes a picture.
//
//   pnpm walk                      build if the code changed, then walk everything (free, no keys, nothing real is touched)
//   pnpm walk --only build,daily   some paths only (ids in scripts/walk/paths.mjs; sign-in is added when it's needed)
//   pnpm walk --screen phone       one screen only
//   pnpm walk --headed             watch it
//   pnpm walk --skip-build         use the last `pnpm build` as it is
//   pnpm walk --live               after a deploy: opens the public pages of goodbuildit.xyz, signed out, changes nothing
//
// The report is .data/walk/latest/report.html. The exit code is 1 if any step failed.
// The server it starts has its own empty database and none of your keys, so it can't pay, email or message anyone.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

import { PATHS, PUBLIC_PAGES, STILL_BY_HAND } from "./walk/paths.mjs";
import { SCREENS, Walker } from "./walk/walker.mjs";

const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const option = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d);
const live = flag("live");
const fail = (message) => {
  console.error(message);
  process.exit(1);
};

const only = option("only", "")?.split(",").filter(Boolean) ?? [];
const unknown = only.filter((id) => !PATHS.some((p) => p.id === id));
if (unknown.length) fail(`No path called ${unknown.join(", ")}. There are: ${PATHS.map((p) => p.id).join(", ")}`);
const signedOut = ["public", "closed-doors"];
const wanted = (p) => !only.length || only.includes(p.id) || (p.id === "sign-in" && only.some((id) => !signedOut.includes(id)));
const paths = live ? PATHS.filter((p) => p.id === "public") : PATHS.filter(wanted);
const screens = option("screen", "") ? [option("screen", "")] : Object.keys(SCREENS);
if (screens.some((s) => !SCREENS[s])) fail(`--screen is one of: ${Object.keys(SCREENS).join(", ")}`);

const root = path.resolve(".data/walk");
const out = path.join(root, new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19));
mkdirSync(out, { recursive: true });

/**
 * Only what a program needs to run. Next.js reads .env files itself, so every name in one it would read here is set to
 * empty. Not the names in .env.example: an empty value isn't the same as none, and some limits would become 0.
 */
function cleanEnv(extra) {
  const env = {};
  for (const f of [".env", ".env.local", ".env.production", ".env.production.local"].filter((n) => existsSync(n)))
    for (const m of readFileSync(f, "utf8").matchAll(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=/gm)) env[m[1]] = "";
  for (const name of ["PATH", "HOME", "TMPDIR", "LANG", "CI", "PLAYWRIGHT_BROWSERS_PATH"]) if (process.env[name]) env[name] = process.env[name];
  return { ...env, NEXT_TELEMETRY_DISABLED: "1", ...extra };
}

const NEXT = "node_modules/next/dist/bin/next";
// Not a real key. It only has to be set, or the sign-in sheet says sign-in is off.
const BUILD_ENV = { NEXT_PUBLIC_MAGIC_PUBLISHABLE_KEY: "pk_live_goodbuild_walk" };

/** A fingerprint of the code, so an unchanged app isn't built again and a changed one is never skipped. */
function codeStamp() {
  const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 28 });
  // Everything but notes, tests of the servers and the walk itself, so a new folder can't be missed.
  const where = [".", ":!docs", ":!deploy", ":!.github", ":!scripts/walk", ":!scripts/walk.mjs"];
  const hash = createHash("sha256").update(git("ls-files", "-s", "--", ...where)).update(git("diff", "--binary", "--", ...where));
  for (const f of git("ls-files", "-o", "--exclude-standard", "-z", "--", ...where).split("\0").filter(Boolean)) hash.update(f).update(readFileSync(f));
  return hash.digest("hex");
}

function build() {
  if (flag("skip-build")) return existsSync(".next/BUILD_ID") || fail("There is no build yet. Run without --skip-build.");
  const file = ".next/walk-stamp";
  const stamp = codeStamp();
  if (existsSync(file) && existsSync(".next/BUILD_ID") && readFileSync(file, "utf8") === `${stamp} ${readFileSync(".next/BUILD_ID", "utf8")}`) return console.log("The code hasn't changed since the last walk's build, using it.");
  console.log("Building the app (a few minutes)…");
  for (const a of [["scripts/build-publish-runtime.mjs"], [NEXT, "build"]]) {
    const r = spawnSync("node", a, { env: cleanEnv(BUILD_ENV), encoding: "utf8", maxBuffer: 1 << 28 });
    if (r.status !== 0) fail(`${`${r.stdout}${r.stderr}`.trim().split("\n").slice(-40).join("\n")}\n\nThe build failed, so nothing was walked.`);
  }
  writeFileSync(file, `${stamp} ${readFileSync(".next/BUILD_ID", "utf8")}`);
}

const freePort = () =>
  new Promise((resolve, reject) => {
    const s = net.createServer().once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

let server;
let runFolder;
let log = "";
function stop() {
  // The whole group: Next.js starts helpers of its own.
  try {
    if (server) process.kill(-server.pid, "SIGKILL");
  } catch {
    /* already gone */
  }
  server = undefined;
  if (runFolder) rmSync(runFolder, { recursive: true, force: true });
  if (log) writeFileSync(path.join(out, "server.log"), log);
}
process.on("exit", stop);
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGALRM"]) process.on(signal, () => process.exit(130));

// Throwaway keys made for this run, one person per screen. They can sign in and nothing else.
const people = Object.fromEntries(screens.map((s) => [s, privateKeyToAccount(generatePrivateKey())]));

async function start() {
  const port = await freePort();
  // Its own temp folder too. The computer deletes old files from the shared one but leaves their folders, and the server
  // then takes the half-empty copy of the packages that built apps need for a whole one.
  runFolder = mkdtempSync(path.join(os.tmpdir(), "goodbuild-walk-"));
  const [database, temp] = ["db", "tmp"].map((name) => path.join(runFolder, name));
  for (const folder of [database, temp]) mkdirSync(folder);
  // By default it hangs up on a quiet connection after 5 seconds, sometimes just as a step asks it something.
  server = spawn("node", [NEXT, "start", "-p", String(port), "--keepAliveTimeout", "300000"], {
    detached: true,
    env: cleanEnv({
      ...BUILD_ENV,
      APP_DOMAIN: `localhost:${port}`,
      PUBLISHED_APPS_DOMAIN: "localhost",
      PGLITE_DIR: database,
      TMPDIR: temp,
      ALLOW_PGLITE: "true",
      SESSION_SECRET: createHash("sha256").update(String(Math.random())).digest("hex"),
      DAILY_BUILD: "on",
      // A new person has no credits until a real face check, so these two may build without any.
      UNCAPPED_WALLETS: Object.values(people).map((p) => p.address).join(","),
      // Shows the support form. The key is made up and no step sends a finished ticket.
      RESEND_API_KEY: "re_goodbuild_walk",
      SUPPORT_EMAIL: "walk@example.com",
      // The scripted builder: the same every time, and free.
      GOODBUILD_DEMO_MODEL: "1",
      GOODBUILD_DEMO_MODEL_IN_PROD: "true",
    }),
  });
  server.stdout.on("data", (d) => (log += d));
  server.stderr.on("data", (d) => (log += d));
  const base = `http://localhost:${port}`;
  for (let i = 0; i < 120; i++) {
    if (server.exitCode !== null) fail(`The server stopped:\n${log.slice(-2000)}`);
    if (await fetch(`${base}/api/auth/nonce`).then((r) => r.ok, () => false)) return base;
    await new Promise((r) => setTimeout(r, 500));
  }
  fail(`The server didn't start:\n${log.slice(-2000)}`);
}

const results = [];
async function walk(browser, base, screen) {
  const w = await Walker.start({ browser, screen, base, out, account: people[screen] });
  // What failed that later steps need. After sign-in nothing can go on; otherwise only the rest of that path is skipped.
  let broken = "";
  let stuck = false;
  for (const p of paths) {
    if (!stuck) broken = "";
    for (const [i, step] of p.steps.entries()) {
      const r = { path: p.id, title: p.name, screen, step: step.name, ok: false, problems: [], picture: null, seconds: 0 };
      results.push(r);
      if (broken) {
        r.problems.push(`not walked: "${broken}" failed`);
        continue;
      }
      const t0 = Date.now();
      w.lastPicture = null;
      try {
        await step.run(w);
      } catch (e) {
        r.problems.push(e.message.split("\n")[0].slice(0, 1500));
      }
      r.problems.push(...(await w.health().catch((e) => [e.message.split("\n")[0].slice(0, 300)])));
      const extra = w.lastPicture;
      r.picture = await w.picture(`${p.id}-${i + 1}-${step.name}`).catch(() => null);
      r.extra = extra;
      r.ok = r.problems.length === 0;
      r.seconds = Math.round((Date.now() - t0) / 100) / 10;
      console.log(`${r.ok ? "ok  " : "FAIL"} ${screen.padEnd(6)} ${p.name}: ${step.name} (${r.seconds}s)${r.ok ? "" : `\n       ${r.problems.join("\n       ")}`}`);
      if (!r.ok && (p.stopIfBroken || step.stopIfBroken)) {
        broken = step.name;
        stuck ||= Boolean(p.stopIfBroken);
      }
    }
  }
  await w.context.close();
}

function report(base, seconds) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const failed = results.filter((r) => !r.ok);
  const headline = failed.length ? `${failed.length} of ${results.length} steps failed` : `All ${results.length} steps passed`;
  const picture = (f) => (f ? `<a href="${f}"><img loading="lazy" src="${f}" alt=""></a>` : "");
  const card = (r) => `<article class="${r.ok ? "" : "bad"}"><h3>${r.ok ? "Passed" : "Failed"} · ${esc(r.screen)}</h3><p>${esc(r.step)}</p>${r.problems.map((x) => `<p class="why">${esc(x)}</p>`).join("")}<div>${picture(r.extra)}${picture(r.picture)}</div></article>`;
  const groups = paths.map((p) => `<h2>${esc(p.name)}</h2><section>${results.filter((r) => r.path === p.id).map(card).join("")}</section>`);
  const by = live ? "Only the public pages were opened, signed out. Open the screen you changed yourself." : null;
  writeFileSync(
    path.join(out, "report.html"),
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${headline}</title><style>
body{font:15px/1.5 system-ui;margin:0 auto;max-width:1200px;padding:24px;background:#f4f3fa;color:#1b1533}h1{margin:0}h2{margin:32px 0 12px}
section{display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(260px,1fr))}article{background:#fff;border-radius:20px;padding:16px}
article.bad{outline:3px solid #c62828}h3{font-size:12px;margin:0;color:#5c5675}.bad h3,.why{color:#c62828}p{margin:4px 0}img{max-width:100%;max-height:320px;border-radius:10px;border:1px solid #e5e2f0;margin-top:8px}
</style><h1>${headline}</h1><p>${esc(base)} · ${new Date().toLocaleString("en-GB")} · ${seconds} seconds</p>
<h2>What this doesn't prove</h2><ul>${(by ? [by] : STILL_BY_HAND).map((s) => `<li>${esc(s)}</li>`).join("")}</ul>${groups.join("")}</html>`,
  );
  writeFileSync(path.join(out, "results.json"), JSON.stringify({ base, seconds, failed: failed.length, results }, null, 2));
  rmSync(path.join(root, "latest"), { recursive: true, force: true });
  symlinkSync(path.basename(out), path.join(root, "latest"));
  console.log(`\n${headline} in ${seconds} seconds.\nNot proven by this: ${by ?? STILL_BY_HAND.join(" ")}\nReport: ${path.join(out, "report.html")}`);
  return failed.length;
}

// The browser has to work before minutes go into a build.
const browser = await chromium.launch({ headless: !flag("headed"), slowMo: flag("headed") ? 250 : 0 }).catch((e) =>
  fail(`The browser won't start: ${e.message.split("\n")[0]}\nIf it isn't installed: node node_modules/playwright-core/cli.js install chromium-headless-shell\nInside an agent's sandbox it can't start at all: run this outside it.`),
);
if (live && PUBLIC_PAGES.length === 0) fail("No public pages to open.");
if (!live) build();
const base = live ? "https://goodbuildit.xyz" : await start();
const t0 = Date.now();
await Promise.all(screens.map((s) => walk(browser, base, s)));
await browser.close();
const failures = report(base, Math.round((Date.now() - t0) / 1000));
process.exit(failures ? 1 : 0);
