// @vitest-environment node
// D206: the daily build's fast path and the bounded owner-review exemption.
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getAddress } from "viem";

vi.mock("server-only", () => ({}));

import { DAILY_BUILDS } from "@/server/agent/daily-builds";
import type { ModelClient, ModelEvent } from "@/server/agent/model";
import { checkpoint, loadFiles, saveFiles } from "@/server/agent/store";
import { signInUser } from "@/server/auth/service";
import { createTestDb, type Db } from "@/server/db/client";
import { dailySources } from "@/server/db/daily-build-schema";
import { projects, users } from "@/server/db/schema";
import { prepareDeploy } from "@/server/deploy/service";
import { setMainnetMode } from "@/server/settings/mainnet-access";

import { applyDeterministic } from "./edits";
import { personalise } from "./rename";
import { assembleProduct, dropOutOfScopeEdits, prepareDay, startDay, DEPLOY_FAILED } from "./service";
import { rewriteValues } from "./slot-ai";
import { contractHash } from "./source";

const DAILY = getAddress("0x00000000000000000000000000000000000da11e");
const ENV = { DAILY_BUILD: "on", DAILY_CONTRACT_42220: DAILY };
const NOW = new Date(Date.UTC(2026, 11, 8, 13, 0, 0));
const WALLET = "0x7a3000000000000000000000000000000000e41c";

let db: Db;
let user: { id: string; wallet: string };

const identity = async () => ({ root: getAddress(`0x${randomUUID().replaceAll("-", "").padEnd(40, "1").slice(0, 40)}`), expiresAt: null });
const noCheck = async () => ({ ran: false, issues: [] });
const model = (reply: string | (() => AsyncIterable<ModelEvent>)): ModelClient & { calls: number } => {
  const m = {
    calls: 0,
    stream() {
      m.calls++;
      if (typeof reply !== "string") return reply();
      return (async function* () {
        yield { type: "text", delta: reply } as ModelEvent;
      })();
    },
  };
  return m;
};

beforeAll(async () => {
  vi.stubEnv("MAINNET_DEFAULT_MODE", "everyone");
  db = await createTestDb();
  const u = await signInUser(db, { wallet: WALLET, walletKind: "external", attestation: { ageOk: true, notUsPerson: true } });
  user = { id: u.id, wallet: WALLET };
  await db.update(users).set({ displayName: "Tobi" }).where(eq(users.id, u.id));
  await setMainnetMode(db, "everyone", null);
}, 120_000);

const start = (changes: Record<string, string>, m?: ModelClient) => startDay(db, user, { day: 1, changes }, { readIdentity: identity, env: ENV, now: NOW, model: m ?? model("{}"), check: noCheck });
const mainnet = (projectId: string) => prepareDeploy(db, { projectId, chainId: 42220, wallet: WALLET });

describe("the fast path: no AI for what code can do", () => {
  it("a build with name and colour edits makes zero AI calls and records its timings", async () => {
    const m = model("{}");
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const r = await start({ name: "Chalk Jar", accent: "#2a5d9f", heading: "Thanks, tutors.", intro: "Send G$ to the revision crew." }, m);
    expect(m.calls).toBe(0);
    expect(r.edits.map((e) => `${e.key}:${e.how}`).sort()).toEqual(["accent:code", "heading:code", "intro:code"]);
    expect(r.timings!.ai).toBe(0);
    expect(r.timings!.total).toBeLessThan(2000);
    expect(info).toHaveBeenCalledWith("[daily-build] start", expect.stringContaining('"timings"'));
    info.mockRestore();
    const files = await loadFiles(db, r.projectId);
    expect(files["src/styles.css"]).toMatch(/--accent:\s*#[0-9a-f]{6}/);
    expect(files["src/styles.css"]).not.toContain("#7a2559");
    expect(files["src/product/copy.ts"]).toContain('"Thanks, tutors."');
    expect(files["src/product/copy.ts"]).toContain(JSON.stringify("Chalk Jar"));
  });

  it("an unchanged build makes no AI call either, and a retry resumes the same project", async () => {
    const m = model("{}");
    const a = await start({}, m);
    const b = await start({}, m);
    expect(m.calls).toBe(0);
    expect(b).toMatchObject({ projectId: a.projectId, resumed: true });
    expect(await db.select().from(dailySources).where(eq(dailySources.projectId, a.projectId))).toHaveLength(1);
  });

  it("a double tap makes one project, not two", async () => {
    const [a, b] = await Promise.all([start({ heading: "Double tap" }), start({ heading: "Double tap" })]);
    expect(a.projectId).toBe(b.projectId);
    expect([a.resumed, b.resumed].sort()).toEqual([false, true]);
  });

  it("asks the AI only for a value code can't apply, never with a file, and applies its answer through the same checks", async () => {
    const m = model('{"accent": "#1f6f5c"}');
    const r = await start({ accent: "teal green" }, m);
    expect(m.calls).toBe(1);
    expect(r.edits).toEqual([{ key: "accent", how: "ai" }]);
    expect((await loadFiles(db, r.projectId))["src/styles.css"]).toMatch(/--accent:\s*#[0-9a-f]{6}/);
    // A bad answer keeps the product as designed and the day still ships.
    const bad = await start({ accent: "teal green again" }, model("not json"));
    expect(bad.edits).toEqual([{ key: "accent", how: "kept", note: "kept as designed" }]);
    expect(bad.note).toMatch(/stays as designed/);
  });

  it("gives up on a slow model at its budget", async () => {
    const slow = model(() => ({ [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => undefined) }) }) as AsyncIterable<ModelEvent>);
    const t = Date.now();
    const r = await rewriteValues(slow, [{ key: "accent", label: "Colour", rule: "x", current: "#000000", typed: "teal" }], 80);
    expect(r.values).toEqual({});
    expect(Date.now() - t).toBeLessThan(1500);
  });

  it("falls back to the designed code when the fast check fails on edited text", async () => {
    const r = await startDay(db, user, { day: 1, changes: { heading: "Edited heading", accent: "#2a5d9f" } }, { readIdentity: identity, env: ENV, now: NOW, model: model("{}"), check: async () => ({ ran: true, issues: [{ file: "src/product/copy.ts", message: "boom" }] }) });
    const files = await loadFiles(db, r.projectId);
    expect(files["src/product/copy.ts"]).not.toContain("Edited heading");
    expect(files["src/styles.css"]).not.toContain("#7a2559");
    expect(r.note).toMatch(/didn't pass the check/);
  });

  it("keeps the AI's colour when the check sends the text back to the design", async () => {
    const r = await startDay(db, user, { day: 1, changes: { heading: "Edited again", accent: "deep teal" } }, { readIdentity: identity, env: ENV, now: NOW, model: model('{"accent": "#1f6f5c"}'), check: async () => ({ ran: true, issues: [{ file: "src/product/copy.ts", message: "boom" }] }) });
    const files = await loadFiles(db, r.projectId);
    expect(files["src/product/copy.ts"]).not.toContain("Edited again");
    expect(files["src/styles.css"]).not.toContain("#7a2559");
    expect(r.edits.find((e) => e.key === "accent")?.how).toBe("ai");
  });
});

describe("the owner-review gate for GoodBuild's own daily products (D206)", { timeout: 600_000 }, () => {
  it("is refused today for a plain copy of the same source, and waived only when the contracts match the shipped hash", async () => {
    const r = await start({ name: "Gate Jar", accent: "#2a5d9f" });
    const files = await loadFiles(db, r.projectId);

    // The same project with no shipped-source row is checked as before.
    const [plain] = await db.insert(projects).values({ ownerId: user.id, name: "Copy", chainId: 42220, status: "draft" }).returning();
    await saveFiles(db, plain.id, files);
    await expect(mainnet(plain.id)).rejects.toMatchObject({ code: "needs_owner_review" });

    // Matching source: the review is waived; compile, guardrails and exploit tests still ran.
    const plan = await mainnet(r.projectId);
    expect(plan.steps.length).toBeGreaterThan(0);

    // Non-contract edits (a colour) don't change the hash.
    await saveFiles(db, r.projectId, { ...files, "src/styles.css": files["src/styles.css"].replace(/--accent:\s*#[0-9a-f]{6}/, "--accent: #123456") });
    await expect(mainnet(r.projectId)).resolves.toBeDefined();

    // One changed byte in any contract file: the gate applies as today.
    const sol = Object.keys(files).find((p) => p.startsWith("contracts/") && p.endsWith(".sol") && !p.startsWith("contracts/test/") && !p.startsWith("contracts/goodbuild/"))!;
    await saveFiles(db, r.projectId, { ...files, [sol]: `${files[sol]}\n` });
    await expect(mainnet(r.projectId)).rejects.toMatchObject({ code: "needs_owner_review" });
    const test = Object.keys(files).find((p) => p.startsWith("contracts/test/"))!;
    await saveFiles(db, r.projectId, { ...files, [test]: `${files[test]} ` });
    await expect(mainnet(r.projectId)).rejects.toMatchObject({ code: "needs_owner_review" });
    await saveFiles(db, r.projectId, { ...files, "contracts/extra.json": "{}" });
    await expect(mainnet(r.projectId)).rejects.toMatchObject({ code: "needs_owner_review" });

    // The shipped hash is the server's: another project's hash is no use here.
    const other = await start({ name: "Other Jar" });
    expect((await db.select().from(dailySources).where(eq(dailySources.projectId, other.projectId)))[0].contractHash).not.toBe(contractHash(files));
  });

  it("drops an AI edit to a contract before the day's transaction, keeps the slot's own files, and the gate then passes", async () => {
    const r = await start({ name: "Scope Jar" });
    const base = await loadFiles(db, r.projectId);
    const sol = Object.keys(base).find((p) => p.startsWith("contracts/") && p.endsWith(".sol") && !p.startsWith("contracts/test/") && !p.startsWith("contracts/goodbuild/"))!;
    await checkpoint(db, { projectId: r.projectId, summary: "AI edit", files: { ...base, [sol]: base[sol].replace("contract ", "contract /* hi */ "), "src/product/copy.ts": `${base["src/product/copy.ts"]}// ok\n`, "src/App.tsx": `${base["src/App.tsx"] ?? ""}// not a slot file\n` } });
    const build = DAILY_BUILDS.find((b) => b.id === "tip-jar")!;
    const dropped = await dropOutOfScopeEdits(db, r.projectId, build);
    expect(dropped).toEqual(expect.arrayContaining([sol, "src/App.tsx"]));
    const after = await loadFiles(db, r.projectId);
    expect(after[sol]).toBe(base[sol]);
    expect(after["src/product/copy.ts"]).toContain("// ok");
    expect(contractHash(after)).toBe((await db.select().from(dailySources).where(eq(dailySources.projectId, r.projectId)))[0].contractHash);
    expect(await dropOutOfScopeEdits(db, r.projectId, build)).toEqual([]);
  });

  it("shows a plain, kind message when the deploy is refused, and a retry is safe", async () => {
    const r = await start({ name: "Kind Jar" });
    const refuse = async () => {
      throw Object.assign(new Error("This contract takes in other people's money"), { code: "needs_owner_review" });
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    for (let i = 0; i < 2; i++) await expect(prepareDay(db, user, r.projectId, { prepareDeploy: refuse, env: ENV })).rejects.toMatchObject({ code: "deploy_failed", message: DEPLOY_FAILED });
    warn.mockRestore();
    expect(DEPLOY_FAILED).not.toMatch(/contract|review|gate/i);
    expect(DEPLOY_FAILED).toMatch(/Nothing was sent|haven't been charged/);
  });

  it("every contract product, renamed, passes the mainnet checks and has the one-step shape the day's transaction needs", async () => {
    const withContracts = DAILY_BUILDS.filter((b) => b.contract || b.quest);
    expect(withContracts).toHaveLength(64);
    for (const build of withContracts) {
      const mine = personalise(build, assembleProduct(build), { name: `Probe ${build.id}`.slice(0, 28), contractName: "ProbeThing7f3a" });
      const edited = applyDeterministic(build, mine.files, mine.slotFiles, Object.fromEntries(build.slots.filter((s) => s.key !== "name").map((s) => [s.key, s.key === "accent" ? "#336699" : s.key === "options" ? "One · Two · Three" : `Edited ${s.key}`])));
      const [p] = await db.insert(projects).values({ ownerId: user.id, name: `Probe ${build.id}`, templateId: `daily:${build.id}`, chainId: 42220, status: "draft" }).returning();
      await checkpoint(db, { projectId: p.id, files: edited.files, summary: "probe" });
      await db.insert(dailySources).values({ projectId: p.id, userId: user.id, day: build.day, contractHash: contractHash(edited.files), changesKey: randomUUID() });
      const tx = await prepareDay(db, user, p.id, { prepareDeploy: (id, wallet) => prepareDeploy(db, { projectId: id, chainId: 42220, wallet }), env: ENV });
      expect(tx.contractName, build.id).toBe("ProbeThing7f3a");
      expect(tx.creationCode.length, build.id).toBeGreaterThan(100);
      expect(tx.predicted, build.id).not.toBeNull();
    }
  });
});

void users;
