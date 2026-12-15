// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

import { pendingAssetIds } from "@/lib/attachments";
import { checkpoint, loadFiles } from "@/server/agent/store";
import { signInUser } from "@/server/auth/service";
import { createTestDb, type Db } from "@/server/db/client";
import { deployments, upgradeableProjects } from "@/server/db/deploy-schema";
import { registryEvents } from "@/server/db/registry-schema";
import { ledgerEntries, messages, projectAssets, projects, usageEvents, users, versions } from "@/server/db/schema";
import { getOwnedProject } from "@/server/projects";
import { hackathonEntries } from "@/server/db/hackathon-schema";
import { publications } from "@/server/db/publish-schema";
import { entrySlug, listEntries } from "@/server/hackathon/community";
import { HACKATHON_ID } from "@/server/hackathon/ids";
import { DAILY_TEMPLATE_PREFIX } from "@/server/daily-build/service";
import { buildDeliveries } from "@/server/db/schema";
import { DAILY_PREFIX, REMIXES_PER_DAY, ShareError, fixedAddressesIn, isShareCode, originalShareCode, shareIsLive, sharedVersion, loadShareCard, loadShared, remixShared, shareProject, shareStatus, stopSharing } from "./share";

let db: Db;
beforeEach(async () => {
  db = await createTestDb();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const yes = { ageOk: true, notUsPerson: true };
const ADDR = "0x1111111111111111111111111111111111111111";
const MODULE = `// Platform-owned
import type { Address } from "viem";

export const TipJarAbi = [] as const;

/** Deployed addresses by chain id. Empty until you deploy. */
export const TipJarAddress: Partial<Record<number, Address>> = {
  "11142220": "${ADDR}"
};
`;

async function setup(opts: { chainId?: number; owner?: string } = {}) {
  const owner = await signInUser(db, { wallet: "0xa", walletKind: "external", attestation: yes });
  const remixer = await signInUser(db, { wallet: "0xb", walletKind: "external", attestation: yes });
  await db.update(users).set({ displayName: opts.owner ?? "Ada", email: "ada@example.com" }).where(eq(users.id, owner.id));
  const [project] = await db
    .insert(projects)
    .values({ ownerId: owner.id, name: "Club tip jar", chainId: opts.chainId ?? 11142220, status: "deployed", memory: { summary: "secret plan", decisions: ["x"], upTo: 1 } })
    .returning();
  await db.insert(messages).values({ projectId: project.id, role: "user", content: "my private prompt", status: "done" });
  await checkpoint(db, { projectId: project.id, files: { "src/App.tsx": "v1", "src/contracts/TipJar.ts": MODULE }, summary: "first" });
  return { owner, remixer, project };
}

describe("share links", () => {
  it("refuses a project with nothing built and other people's projects", async () => {
    const owner = await signInUser(db, { wallet: "0xa", walletKind: "external", attestation: yes });
    const other = await signInUser(db, { wallet: "0xb", walletKind: "external", attestation: yes });
    const [empty] = await db.insert(projects).values({ ownerId: owner.id, name: "Empty", chainId: 11142220 }).returning();
    await expect(shareProject(db, empty.id, owner.id)).rejects.toMatchObject({ code: "nothing_to_share" });
    await expect(shareProject(db, empty.id, other.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(shareStatus(db, empty.id, other.id)).rejects.toBeInstanceOf(ShareError);
  });

  it("makes a random link that shows only public details", async () => {
    const { owner, project } = await setup();
    const share = await shareProject(db, project.id, owner.id);
    expect(isShareCode(share.code)).toBe(true);
    expect(share.code).not.toContain(project.id.slice(0, 8));
    const view = await loadShared(db, share.code);
    expect(view).toMatchObject({ name: "Club tip jar", creator: "Ada", remixOf: null, remixCount: 0, publishedSlug: null, ownProjectId: null });
    const text = JSON.stringify(view);
    for (const secret of ["ada@example.com", "0xa", "my private prompt", "secret plan", owner.id, project.id]) expect(text).not.toContain(secret);
    expect((await loadShared(db, share.code, owner.id))?.ownProjectId).toBe(project.id);
  });

  it("keeps the same link when shared again, and a stopped link stops working", async () => {
    const { owner, remixer, project } = await setup();
    const first = await shareProject(db, project.id, owner.id);
    await checkpoint(db, { projectId: project.id, files: { "src/App.tsx": "v2" }, summary: "second" });
    expect(await shareStatus(db, project.id, owner.id)).toMatchObject({ code: first.code, versionNumber: 1, currentVersion: 2 });
    const again = await shareProject(db, project.id, owner.id);
    expect(again).toMatchObject({ code: first.code, versionNumber: 2 });

    await stopSharing(db, project.id, owner.id);
    expect(await loadShared(db, first.code)).toBeNull();
    expect(await shareStatus(db, project.id, owner.id)).toBeNull();
    await expect(remixShared(db, first.code, remixer)).rejects.toMatchObject({ code: "not_found" });
    const fresh = await shareProject(db, project.id, owner.id);
    expect(fresh.code).not.toBe(first.code);
  });

  it("gives a link preview the app's name and creator, and nothing once the link stops (D239)", async () => {
    const { owner, project } = await setup();
    const { code } = await shareProject(db, project.id, owner.id);
    const card = await loadShareCard(db, code);
    expect(card).toEqual({ name: "Club tip jar", creator: "Ada", isGame: false });
    expect(JSON.stringify(card)).not.toContain("ada@example.com");

    expect(await stopSharing(db, project.id, owner.id)).toEqual([code]);
    expect(await loadShareCard(db, code)).toBeNull();
    expect(await stopSharing(db, project.id, owner.id)).toEqual([]);
  });

  it("returns nothing for unknown or malformed codes", async () => {
    expect(await loadShared(db, "AAAAAAAAAAAA")).toBeNull();
    expect(await loadShared(db, "../../etc")).toBeNull();
  });
});

describe("remix", () => {
  it("copies the shared version only, with empty contract addresses and nothing private", async () => {
    const { owner, remixer, project } = await setup();
    await db.insert(deployments).values({
      projectId: project.id,
      userId: owner.id,
      version: 1,
      runId: "r1",
      chainId: 11142220,
      contractName: "TipJar",
      address: ADDR,
      deployer: "0xa",
      txHash: "0xabc",
      blockNumber: 1,
      compilerVersion: "0.8.28",
      evmVersion: "cancun",
      sourceHash: "h",
      abi: [],
    });
    await db.insert(upgradeableProjects).values({ projectId: project.id });
    const png = new Uint8Array([1, 2, 3]);
    await db.insert(projectAssets).values([
      { projectId: project.id, name: "logo.png", kind: "logo", mime: "image/png", bytes: png, size: 3 },
      { projectId: project.id, name: "ref.png", kind: "reference", mime: "image/png", bytes: png, size: 3, description: "private sketch" },
    ]);
    const { code } = await shareProject(db, project.id, owner.id);
    // A later, unshared edit must not leak into the remix.
    await checkpoint(db, { projectId: project.id, files: { "src/App.tsx": "half-finished" }, summary: "wip" });
    const usageBefore = (await db.select().from(usageEvents)).length;
    const ledgerBefore = (await db.select().from(ledgerEntries)).length;

    const copy = await remixShared(db, code, remixer);
    const owned = await getOwnedProject(db, copy.id, remixer.id);
    expect(owned?.project).toMatchObject({ name: "Club tip jar", status: "ready", currentVersion: 1, remixOfProjectId: project.id, remixOfName: "Club tip jar", remixOfCreator: "Ada", memory: null, chainId: 11142220 });
    const files = await loadFiles(db, copy.id);
    expect(files["src/App.tsx"]).toBe("v1");
    expect(files["src/contracts/TipJar.ts"]).not.toContain(ADDR);
    expect(files["src/contracts/TipJar.ts"]).toContain("TipJarAddress: Partial<Record<number, Address>> = {};");
    const [v] = await db.select().from(versions).where(eq(versions.projectId, copy.id));
    expect(v.files["src/contracts/TipJar.ts"]).not.toContain(ADDR);

    // Only the note, no chat; no deployments; the logo but not the design reference.
    expect(owned?.messages.map((m) => [m.role, m.meta?.kind])).toEqual([["system", "remix"]]);
    expect(owned?.messages[0].content).toContain("Club tip jar");
    expect(await db.select().from(deployments).where(eq(deployments.projectId, copy.id))).toHaveLength(0);
    expect(await db.select().from(upgradeableProjects).where(eq(upgradeableProjects.projectId, copy.id))).toHaveLength(1);
    const assets = await db.select().from(projectAssets).where(eq(projectAssets.projectId, copy.id));
    expect(assets.map((a) => a.name)).toEqual(["logo.png"]);
    // The copied logo belongs to the app: it doesn't wait above the remixer's prompt box.
    const pending = pendingAssetIds(
      owned!.messages.map((m) => ({ role: m.role, meta: m.meta ?? null, createdAt: m.createdAt.toISOString() })),
      assets.map((a) => ({ id: a.id, createdAt: a.createdAt.toISOString() })),
    );
    expect(pending.size).toBe(0);

    // Free: no AI, no charge, and not counted as a newly generated app.
    expect((await db.select().from(usageEvents)).length).toBe(usageBefore);
    expect((await db.select().from(ledgerEntries)).length).toBe(ledgerBefore);
    expect(await db.select().from(registryEvents).where(eq(registryEvents.key, `generated:${copy.id}`))).toHaveLength(0);

    // The original is untouched, and the remixer still can't open it.
    expect(await getOwnedProject(db, project.id, remixer.id)).toBeNull();
    expect((await loadFiles(db, project.id))["src/App.tsx"]).toBe("half-finished");
    expect((await loadShared(db, code))?.remixCount).toBe(1);
  });

  it("puts a mainnet original on Celo Sepolia unless the remixer may use mainnet", async () => {
    const { owner, remixer, project } = await setup({ chainId: 42220 });
    const { code } = await shareProject(db, project.id, owner.id);
    expect((await getOwnedProject(db, (await remixShared(db, code, remixer)).id, remixer.id))?.project.chainId).toBe(11142220);
    expect((await getOwnedProject(db, (await remixShared(db, code, remixer, { mainnetAllowed: true })).id, remixer.id))?.project.chainId).toBe(42220);
  });

  it("credits the original on a remix's own share page", async () => {
    const { owner, remixer, project } = await setup();
    const { code } = await shareProject(db, project.id, owner.id);
    const copy = await remixShared(db, code, remixer);
    const second = await shareProject(db, copy.id, remixer.id);
    expect((await loadShared(db, second.code))?.remixOf).toEqual({ name: "Club tip jar", creator: "Ada", code });
    await stopSharing(db, project.id, owner.id);
    expect((await loadShared(db, second.code))?.remixOf).toEqual({ name: "Club tip jar", creator: "Ada", code: null });
    // The credit outlives the original.
    await db.delete(projects).where(eq(projects.id, project.id));
    const kept = await getOwnedProject(db, copy.id, remixer.id);
    expect(kept?.project).toMatchObject({ remixOfProjectId: null, remixOfName: "Club tip jar" });
  });

  it("refuses your own project and more than the daily limit", async () => {
    const { owner, remixer, project } = await setup();
    const { code } = await shareProject(db, project.id, owner.id);
    await expect(remixShared(db, code, owner)).rejects.toMatchObject({ code: "own_project" });
    for (let i = 0; i < REMIXES_PER_DAY; i++) await remixShared(db, code, remixer);
    await expect(remixShared(db, code, remixer)).rejects.toMatchObject({ code: "too_many", status: 429 });
    const tomorrow = new Date(Date.now() + 25 * 60 * 60 * 1000);
    await expect(remixShared(db, code, remixer, { now: tomorrow })).resolves.toBeTruthy();
  });
});

describe("hackathon entries", () => {
  it("reads the app's subdomain from a live link", () => {
    expect(entrySlug("https://tipjar.goodbuildit.xyz/", "goodbuildit.xyz")).toBe("tipjar");
    expect(entrySlug("https://example.com/", "goodbuildit.xyz")).toBeNull();
    expect(entrySlug("not a link", "goodbuildit.xyz")).toBeNull();
  });

  it("marks an entry whose live app is a remix", async () => {
    vi.stubEnv("PUBLISHED_APPS_DOMAIN", "localhost");
    const { owner, remixer, project } = await setup();
    const { code } = await shareProject(db, project.id, owner.id);
    const copy = await remixShared(db, code, remixer);
    await db.insert(publications).values([
      { projectId: project.id, slug: "tipjar", versionNumber: 1 },
      { projectId: copy.id, slug: "tipjar-copy", versionNumber: 1 },
    ]);
    const entry = { hackathon: HACKATHON_ID, alias: "x", title: "t", pitch: "p" };
    await db.insert(hackathonEntries).values([
      { ...entry, userId: owner.id, liveUrl: "http://tipjar.localhost" },
      { ...entry, userId: remixer.id, liveUrl: "http://tipjar-copy.localhost:3000/" },
    ]);
    const byUrl = Object.fromEntries((await listEntries(db)).map((e) => [e.liveUrl, e.remixOf]));
    expect(byUrl["http://tipjar.localhost"]).toBeNull();
    expect(byUrl["http://tipjar-copy.localhost:3000/"]).toEqual({ name: "Club tip jar", creator: "Ada" });
  });
});

describe("what a remix leaves behind", () => {
  it("drops the daily-build template and the build plan, and warns about written-in wallets", async () => {
    expect(DAILY_PREFIX).toBe(DAILY_TEMPLATE_PREFIX);
    const { owner, remixer, project } = await setup();
    const wallet = "0x2222222222222222222222222222222222222222";
    await db.update(projects).set({ templateId: `${DAILY_TEMPLATE_PREFIX}tip-jar` }).where(eq(projects.id, project.id));
    await db.insert(buildDeliveries).values({ projectId: project.id, plan: { displayKind: "game", goal: "my private goal", milestones: [{ id: "m1", title: "Core" }, { id: "m2", title: "Shop" }] as never, completed: 1 } });
    await checkpoint(db, {
      projectId: project.id,
      files: {
        "src/App.tsx": "v",
        "contracts/TipJar.sol": `address constant OWNER = ${wallet}; address constant ZERO = 0x0000000000000000000000000000000000000000;`,
        "contracts/goodbuild/Base.sol": "address constant X = 0x3333333333333333333333333333333333333333;",
        "contracts/deploy.json": JSON.stringify({ contracts: [{ name: "TipJar", args: { gd_: "${GOODDOLLAR}", owner_: "${DEPLOYER}" } }] }),
      },
      summary: "daily",
    });
    const { code } = await shareProject(db, project.id, owner.id);
    const copy = await remixShared(db, code, remixer);
    const owned = await getOwnedProject(db, copy.id, remixer.id);
    expect(owned?.project.templateId).toBeNull();
    expect(await db.select().from(buildDeliveries).where(eq(buildDeliveries.projectId, copy.id))).toHaveLength(0);
    // ${DEPLOYER} stays a placeholder: it becomes the remixer's own wallet when they deploy.
    expect((await loadFiles(db, copy.id))["contracts/deploy.json"]).toContain("${DEPLOYER}");
    expect(owned?.messages[0].content).toContain("0x2222…2222");
    expect(owned?.messages[0].meta).toMatchObject({ fixedAddresses: [wallet] });
    expect(fixedAddressesIn({ "contracts/A.sol": "0x62B8B11039FcfE5aB0C56E502b1C372A3d2a9c7A" })).toEqual([]);
  });

  it("an app an admin took down can't be shared, shown or remixed", async () => {
    const { owner, remixer, project } = await setup();
    const { code } = await shareProject(db, project.id, owner.id);
    await db.insert(publications).values({ projectId: project.id, slug: "tipjar", versionNumber: 1, disabledAt: new Date() });
    expect(await loadShared(db, code)).toBeNull();
    expect(await sharedVersion(db, code)).toBeNull();
    await expect(remixShared(db, code, remixer)).rejects.toMatchObject({ code: "not_found" });
    await expect(shareProject(db, project.id, owner.id)).rejects.toMatchObject({ code: "not_found" });
  });

  it("leaves out uploads added after sharing, and counts a person's repeat remixes once", async () => {
    const { owner, remixer, project } = await setup();
    const png = new Uint8Array([1, 2, 3]);
    await db.insert(projectAssets).values({ projectId: project.id, name: "logo.png", kind: "logo", mime: "image/png", bytes: png, size: 3 });
    const { code } = await shareProject(db, project.id, owner.id);
    await db.insert(projectAssets).values({ projectId: project.id, name: "secret.png", kind: "image", mime: "image/png", bytes: png, size: 3, createdAt: new Date(Date.now() + 60_000) });
    const copy = await remixShared(db, code, remixer);
    const names = (await db.select().from(projectAssets).where(eq(projectAssets.projectId, copy.id))).map((a) => a.name);
    expect(names).toEqual(["logo.png"]);
    expect((await sharedVersion(db, code))?.assetIds).toHaveLength(1);
    await remixShared(db, code, remixer);
    expect((await loadShared(db, code))?.remixCount).toBe(1);
  });

  it("doesn't flag GoodBuild's test G$ token on Celo Sepolia as a wallet", () => {
    const before = process.env.NEXT_PUBLIC_TEST_GD_ADDRESS;
    process.env.NEXT_PUBLIC_TEST_GD_ADDRESS = "0x4444444444444444444444444444444444444444";
    try {
      expect(fixedAddressesIn({ "contracts/A.sol": "address constant GD = 0x4444444444444444444444444444444444444444;" })).toEqual([]);
    } finally {
      if (before === undefined) delete process.env.NEXT_PUBLIC_TEST_GD_ADDRESS;
      else process.env.NEXT_PUBLIC_TEST_GD_ADDRESS = before;
    }
  });
});

describe("review fixes", () => {
  it("keeps a link's uploads to those shared: a design reference re-tagged as a picture stays private, a deleted one leaves", async () => {
    const { owner, remixer, project } = await setup();
    const png = new Uint8Array([1, 2, 3]);
    const [logo] = await db.insert(projectAssets).values({ projectId: project.id, name: "logo.png", kind: "logo", mime: "image/png", bytes: png, size: 3 }).returning();
    const [image] = await db.insert(projectAssets).values({ projectId: project.id, name: "photo.png", kind: "image", mime: "image/png", bytes: png, size: 3 }).returning();
    const [ref] = await db.insert(projectAssets).values({ projectId: project.id, name: "moodboard.png", kind: "reference", mime: "image/png", bytes: png, size: 3 }).returning();
    const { code } = await shareProject(db, project.id, owner.id);
    await db.update(projectAssets).set({ kind: "image" }).where(eq(projectAssets.id, ref.id));
    await db.delete(projectAssets).where(eq(projectAssets.id, image.id));
    expect((await sharedVersion(db, code))?.assetIds).toEqual([logo.id]);
    const copy = await remixShared(db, code, remixer);
    expect((await db.select().from(projectAssets).where(eq(projectAssets.projectId, copy.id))).map((a) => a.name)).toEqual(["logo.png"]);
  });

  it("freezes the network and contract mode the files were shared with", async () => {
    const { owner, remixer, project } = await setup({ chainId: 11142220 });
    await db.insert(upgradeableProjects).values({ projectId: project.id });
    const { code } = await shareProject(db, project.id, owner.id);
    // The owner moves to mainnet and turns upgradeable off without sharing again.
    await db.update(projects).set({ chainId: 42220 }).where(eq(projects.id, project.id));
    await db.delete(upgradeableProjects).where(eq(upgradeableProjects.projectId, project.id));
    expect((await sharedVersion(db, code))?.project.chainId).toBe(11142220);
    const copy = await remixShared(db, code, remixer, { mainnetAllowed: true });
    expect((await getOwnedProject(db, copy.id, remixer.id))?.project.chainId).toBe(11142220);
    expect(await db.select().from(upgradeableProjects).where(eq(upgradeableProjects.projectId, copy.id))).toHaveLength(1);
  });

  it("counts remixes across all of a project's links", async () => {
    const { owner, remixer, project } = await setup();
    const first = await shareProject(db, project.id, owner.id);
    await remixShared(db, first.code, remixer);
    await stopSharing(db, project.id, owner.id);
    const second = await shareProject(db, project.id, owner.id);
    expect(second.code).not.toBe(first.code);
    expect(second.remixCount).toBe(1);
    expect((await loadShared(db, second.code))?.remixCount).toBe(1);
  });

  it("a link moves only to the newest version and never revives after a stop", async () => {
    const { owner, project } = await setup();
    const first = await shareProject(db, project.id, owner.id);
    await checkpoint(db, { projectId: project.id, files: { "src/App.tsx": "v2" }, summary: "second" });
    const [a, b] = await Promise.all([shareProject(db, project.id, owner.id), shareProject(db, project.id, owner.id)]);
    expect([a.code, b.code]).toEqual([first.code, first.code]);
    expect((await shareStatus(db, project.id, owner.id))?.versionNumber).toBe(2);
    await stopSharing(db, project.id, owner.id);
    expect(await shareIsLive(db, first.code)).toBe(false);
  });

  it("a shared preview's link check follows stopping and takedowns", async () => {
    const { owner, remixer, project } = await setup();
    const { code } = await shareProject(db, project.id, owner.id);
    expect(await shareIsLive(db, code)).toBe(true);
    const copy = await remixShared(db, code, remixer);
    expect(await originalShareCode(db, project.id)).toBe(code);
    await db.insert(publications).values({ projectId: project.id, slug: "tipjar", versionNumber: 1, disabledAt: new Date() });
    expect(await shareIsLive(db, code)).toBe(false);
    // The copy's credit keeps the name but no longer links to a taken-down original.
    expect(await originalShareCode(db, project.id)).toBeNull();
    expect((await getOwnedProject(db, copy.id, remixer.id))?.project.remixOfName).toBe("Club tip jar");
  });

  it("reads a very deeply nested deploy plan without failing", () => {
    const deep = "[".repeat(20_000) + '"0x' + "7".repeat(40) + '"' + "]".repeat(20_000);
    expect(fixedAddressesIn({ "contracts/deploy.json": deep })).toEqual(["0x" + "7".repeat(40)]);
  });

  it("finds wallets written into the deploy plan with JSON escapes", () => {
    const escaped = '{"contracts":[{"args":{"owner_":"\\u0030\\u0078' + "5".repeat(40) + '"}}]}';
    expect(fixedAddressesIn({ "contracts/deploy.json": escaped })).toEqual(["0x" + "5".repeat(40)]);
    expect(fixedAddressesIn({ "contracts/deploy.json": "not json 0x" + "6".repeat(40) })).toEqual(["0x" + "6".repeat(40)]);
  });
});
