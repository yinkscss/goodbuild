// @vitest-environment node
// D212 end to end, in a real browser: start a 28-day project through the real start path, run the repo's run check on the
// person's own files, count the day with their CREATE2 address, publish, and open the built app in Chromium.
// Off unless DAILY_E2E=1 (it needs a browser and takes a minute): DAILY_E2E=1 DAILY_E2E_OUT=/some/dir npx vitest run src/server/daily-build/e2e.test.ts
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { chromium, type Browser } from "playwright-core";
import { getAddress, keccak256, type Hex } from "viem";

vi.mock("server-only", () => ({}));

import { loadFiles } from "@/server/agent/store";
import { rpcStub, runCheck } from "@/server/agent/run-check";
import { signInUser } from "@/server/auth/service";
import { createTestDb, type Db } from "@/server/db/client";
import { dailyCompletions } from "@/server/db/daily-build-schema";
import { deployments } from "@/server/db/deploy-schema";
import { publicationFiles, publications } from "@/server/db/publish-schema";
import { users } from "@/server/db/schema";
import { prepareDeploy } from "@/server/deploy/service";
import { setMainnetMode } from "@/server/settings/mainnet-access";

import type { Completion } from "./contract";
import { publishDailyProduct } from "./publish";
import { completeDay, prepareDay, productForDay, startDay } from "./service";

const RUN = process.env.DAILY_E2E === "1";
const OUT = process.env.DAILY_E2E_OUT ?? path.join(process.cwd(), ".daily-e2e");
const DAILY = getAddress("0x00000000000000000000000000000000000da11e");
const ENV = { DAILY_BUILD: "on", DAILY_CONTRACT_42220: DAILY };
const NOW = new Date(Date.UTC(2026, 11, 8, 13, 0, 0));
const hash = () => `0x${randomUUID().replaceAll("-", "")}${randomUUID().replaceAll("-", "")}` as Hex;

let db: Db;
let browser: Browser;
let server: Server;
const site = new Map<string, { mime: string; bytes: Uint8Array }>();

beforeAll(async () => {
  if (!RUN) return;
  mkdirSync(OUT, { recursive: true });
  vi.stubEnv("MAINNET_DEFAULT_MODE", "everyone");
  db = await createTestDb();
  await setMainnetMode(db, "everyone", null);
  browser = await chromium.launch({ headless: true, executablePath: process.env.PILOT_CHROMIUM || undefined, args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  server = createServer((req, res) => {
    const file = site.get(decodeURIComponent((req.url ?? "/").split("?")[0]).replace(/^\//, "") || "index.html");
    if (!file) return void res.writeHead(404).end("not found");
    res.writeHead(200, { "content-type": file.mime }).end(Buffer.from(file.bytes));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
}, 120_000);

afterAll(async () => {
  await browser?.close();
  server?.close();
});

async function person(day: number) {
  const wallet = `0x${(0x7b00 + day).toString(16)}${"0".repeat(36)}`.slice(0, 42);
  const u = await signInUser(db, { wallet, walletKind: "external", attestation: { ageOk: true, notUsPerson: true } });
  await db.update(users).set({ displayName: "Tobi" }).where(eq(users.id, u.id));
  const root = getAddress(`0x${randomUUID().replaceAll("-", "").padEnd(40, "1").slice(0, 40)}`);
  await db.update(users).set({ goodidRoot: root.toLowerCase() }).where(eq(users.id, u.id));
  if (day > 1) await db.insert(dailyCompletions).values({ userId: u.id, root: root.toLowerCase(), gdDay: "2026-12-07", day: day - 1, wallet: wallet.toLowerCase(), txHash: hash(), streak: day - 1 });
  return { id: u.id, wallet: u.wallet, root };
}

describe.skipIf(!RUN)("start, preview, count, publish, open", () => {
  it.each([[1], [9], [25], [2]])("day %i", async (day) => {
    const build = productForDay(day)!;
    const u = await person(day);
    const identity = async () => ({ root: u.root, expiresAt: null });
    const started = await startDay(db, u, { day, changes: {} }, { readIdentity: identity, env: ENV, now: NOW, model: null, check: async () => ({ ran: false, issues: [] }) });
    const files = await loadFiles(db, started.projectId);
    const dir = path.join(OUT, `day-${String(day).padStart(2, "0")}-${build.id}`);
    mkdirSync(dir, { recursive: true });
    console.info(`[e2e] day ${day} ${build.id}: start`, JSON.stringify(started.timings), "contract", started.contractName);

    // (a) the preview: the repo's run check on the person's own files.
    const isGame = build.kind === "game";
    const checked = await runCheck(files, { chainId: 42220, screenshots: true, browser, ...(isGame ? { game: true, game2d: true, canvas: true, probeReady: true } : {}) });
    console.info(`[e2e] day ${day} run check: ran=${checked.ran} issues=${JSON.stringify(checked.issues.map((i) => i.message.slice(0, 200)))} note=${checked.note}`);
    for (const s of checked.screenshots ?? []) writeFileSync(path.join(dir, `preview-${s.width}${s.shows ? `-${s.shows}` : ""}.png`), s.png);
    expect(checked.ran).toBe(true);
    expect(checked.issues).toEqual([]);
    expect(checked.screenshots?.length ?? 0).toBeGreaterThan(0);

    // (b) count the day with the person's own CREATE2 address, then publish.
    let predicted: string | null = null;
    if (started.contractName) {
      const tx = await prepareDay(db, u, started.projectId, { prepareDeploy: (projectId, wallet) => prepareDeploy(db, { projectId, chainId: 42220, wallet }), env: ENV });
      predicted = tx.predicted;
      expect(predicted).toBeTruthy();
      const done = await completeDay(db, u, { projectId: started.projectId, txHash: hash() }, { readIdentity: identity, prepare: async () => tx, readCompletion: async (): Promise<Completion> => ({ account: getAddress(u.wallet), day, deployed: tx.predicted, blockNumber: BigInt(10), at: NOW, pending: false }), env: ENV, now: NOW });
      expect(done.completion.day).toBe(day);
      const [row] = await db.select().from(deployments).where(eq(deployments.projectId, started.projectId));
      expect(row.address).toBe(predicted!.toLowerCase());
      const after = await loadFiles(db, started.projectId);
      expect(after[`src/contracts/${started.contractName}.ts`], "the saved module holds the live address").toContain(predicted!.toLowerCase());
    } else {
      const tx = { to: DAILY, day, creationCode: "0x" as Hex, salt: keccak256("0x01"), predicted: null, contractName: null, plan: null };
      await completeDay(db, u, { projectId: started.projectId, txHash: hash() }, { readIdentity: identity, prepare: async () => tx, readCompletion: async (): Promise<Completion> => ({ account: getAddress(u.wallet), day, deployed: null, blockNumber: BigInt(10), at: NOW, pending: false }), env: ENV, now: NOW });
    }
    const published = await publishDailyProduct(db, u, started.projectId, { build: { client: { readContract: async () => "0x" } as never } });
    expect(published, "published").not.toBeNull();
    const [pub] = await db.select().from(publications).where(eq(publications.projectId, started.projectId));
    const built = await db.select().from(publicationFiles).where(eq(publicationFiles.publicationId, pub.id));
    site.clear();
    for (const f of built) {
      site.set(f.path, { mime: f.mime, bytes: f.bytes });
      writeFileSync(path.join(dir, `site-${f.path.replaceAll("/", "_")}`), f.bytes);
    }

    // (c) the built app in headless Chromium.
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const context = await browser.newContext({ viewport: { width: 420, height: 860 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message.slice(0, 200)}`));
    page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text().slice(0, 200)}`));
    await page.route(/^(?!http:\/\/127\.0\.0\.1)/, async (route) => {
      const req = route.request();
      if (req.method() === "POST") {
        try {
          return await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(rpcStub(JSON.parse(req.postData() ?? ""), 42220)) });
        } catch {
          /* not JSON-RPC */
        }
      }
      return route.abort("blockedbyclient");
    });
    await page.goto(origin, { waitUntil: "load" });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(dir, "published.png") });
    const text = (await page.locator("body").innerText()).replace(/\s+/g, " ");
    const html = await page.content();
    console.info(`[e2e] day ${day} published ${published!.url}: errors=${JSON.stringify(errors)} text=${text.slice(0, 140)}`);
    const real = errors.filter((e) => !/Failed to load resource|net::ERR|No network in GoodBuild|blocked|Failed to fetch|HTTP request failed|ERR_BLOCKED/i.test(e));
    expect(real, `no runtime error in the published app`).toEqual([]);
    expect(await page.locator("vite-error-overlay, #root:empty").count()).toBe(0);
    expect(text.length).toBeGreaterThan(40);
    expect(text).not.toMatch(/Missing .*Abi|is not defined|Something went wrong/i);
    if (predicted) {
      const js = built.filter((f) => f.path.endsWith(".js")).map((f) => Buffer.from(f.bytes).toString("utf8")).join("\n");
      expect(js.toLowerCase(), "the person's own contract address is in the built app").toContain(predicted.toLowerCase());
      expect(html.toLowerCase(), "the page links the contract").toContain(predicted.toLowerCase());
    }
    await context.close();
  }, 300_000);
});
