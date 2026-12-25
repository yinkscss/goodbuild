// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

vi.mock("server-only", () => ({}));

import { saveFiles } from "@/server/agent/store";
import { signInUser } from "@/server/auth/service";
import { createTestDb, type Db } from "@/server/db/client";
import { dailyCompletions, dailyGithub } from "@/server/db/daily-build-schema";
import { githubAccounts, githubAttempts, githubRepos } from "@/server/db/github-schema";
import { encryptToken } from "@/server/github/crypto";
import { createAndLink, unlinkProject } from "@/server/github/sync";
import { recordCheckInEvent } from "@/server/gas-grant/checkin-events";
import { createProjectFromPrompt } from "@/server/projects";

import { completeGithubChallenge, githubChallenge } from "./github-challenge";

describe("the GitHub challenge (D266)", () => {
  let db: Db;
  let userId: string;
  let projectId: string;
  let repo: { private: boolean; ownerId: number };
  let created: number;
  let trees: Array<{ path: string; content: string }>[];
  let fail: string | null;
  /** What GitHub already has under a name: when it was made and last pushed to, and whether it is only its first commit. */
  let taken: { made: Date; pushed: Date; untouched: boolean } | null;
  let compare: string;

  beforeEach(async () => {
    vi.stubEnv("GITHUB_CLIENT_ID", "id");
    vi.stubEnv("GITHUB_CLIENT_SECRET", "secret");
    db = await createTestDb();
    repo = { private: false, ownerId: 1 };
    created = 0;
    trees = [];
    fail = null;
    taken = null;
    compare = "identical";
    let head = "init";
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
      if (fail && url.endsWith(fail)) return json({ message: "no" }, 500);
      if (url.endsWith("/user")) return json({ id: 1, login: "ada" });
      if (url.endsWith("/user/repos") && taken && body.name === "savings-jar") return json({ message: "name already exists" }, 422);
      if (url.includes("/compare/")) return json({ status: compare });
      if (method === "GET" && url.includes("/git/commits/")) return json({ parents: taken?.untouched ? [] : [{ sha: "a" }] });
      if (url.endsWith("/user/repos")) return created++, json({ full_name: `ada/${body.name}`, default_branch: "main", html_url: "x" }, 201);
      if (method === "GET" && url.includes("/git/ref/heads/")) return json({ object: { sha: head } });
      if (url.endsWith("/git/trees")) return trees.push(body.tree), json({ sha: "tree" }, 201);
      if (url.endsWith("/git/commits")) return json({ sha: "our-commit" }, 201);
      if (method === "PATCH") return (head = body.sha), json({});
      if (method === "GET" && url.includes("/repos/ada/")) return json({ full_name: url.split("/repos/")[1], private: repo.private, html_url: "x", default_branch: "main", description: null, created_at: taken?.made, pushed_at: taken?.pushed, owner: { id: repo.ownerId } });
      return json({ message: "unexpected " + url }, 500);
    }));
    const user = await signInUser(db, { wallet: "0xabc", walletKind: "external", attestation: { ageOk: true, notUsPerson: true } });
    userId = user.id;
    projectId = (await createProjectFromPrompt(db, userId, { prompt: "A savings jar for our club", network: "celo-sepolia" })).id;
    await saveFiles(db, projectId, { "src/App.tsx": "export default 1" });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  const connect = () => db.insert(githubAccounts).values({ userId, githubId: "1", login: "ada", tokenEnc: encryptToken("gho_tok"), scope: "public_repo" });
  const build = () => db.insert(dailyCompletions).values({ userId, root: "0xroot", gdDay: "2026-12-07", day: 43, projectId, wallet: "0xabc", txHash: "0x1", streak: 1 });

  it("is off when GitHub isn't set up, and only takes an app built in the challenge", async () => {
    await connect();
    await expect(completeGithubChallenge(db, userId, projectId)).rejects.toMatchObject({ code: "not_found" });
    expect(created).toBe(0);
    vi.stubEnv("GITHUB_CLIENT_ID", "");
    expect(await githubChallenge(db, userId)).toMatchObject({ on: false, next: null });
  });

  it("asks for GitHub first, then makes one public repository, checks it and counts it once", async () => {
    await build();
    expect(await githubChallenge(db, userId)).toMatchObject({ on: true, connected: false, next: { projectId }, done: [] });
    await expect(completeGithubChallenge(db, userId, projectId)).rejects.toMatchObject({ code: "github_connect" });
    await connect();
    const after = await completeGithubChallenge(db, userId, projectId);
    expect(after).toMatchObject({ connected: true, next: null, done: [{ projectId, url: "https://github.com/ada/savings-jar" }] });
    await completeGithubChallenge(db, userId, projectId);
    expect(created).toBe(1);
    expect(await db.select().from(dailyGithub)).toMatchObject([{ commitSha: "our-commit", githubId: "1" }]);
    expect(trees[0].find((t) => t.path === "README.md")?.content).toContain("Built with [GoodBuild]");
  });

  it("stays done after syncing is switched off", async () => {
    await build();
    await connect();
    await completeGithubChallenge(db, userId, projectId);
    await unlinkProject(db, projectId);
    expect(await db.select().from(githubRepos).where(eq(githubRepos.projectId, projectId))).toHaveLength(0);
    expect((await githubChallenge(db, userId)).done).toHaveLength(1);
  });

  it("doesn't count a private repository, someone else's, or code that never arrived", async () => {
    await build();
    await connect();
    fail = "/git/trees";
    await expect(completeGithubChallenge(db, userId, projectId)).rejects.toMatchObject({ code: "github_failed" });
    fail = null;
    repo.private = true;
    await expect(completeGithubChallenge(db, userId, projectId)).rejects.toThrow(/private/);
    repo = { private: false, ownerId: 9 };
    await expect(completeGithubChallenge(db, userId, projectId)).rejects.toThrow(/another GitHub account/);
    expect(await db.select().from(dailyGithub)).toHaveLength(0);
    repo.ownerId = 1;
    expect((await completeGithubChallenge(db, userId, projectId)).done).toHaveLength(1);
    // The failed tries never made a second repository.
    expect(created).toBe(1);
  });

  it("doesn't count a repository whose code was replaced since", async () => {
    await build();
    await connect();
    compare = "diverged";
    await expect(completeGithubChallenge(db, userId, projectId)).rejects.toThrow(/isn’t in that repository/);
    expect(await db.select().from(dailyGithub)).toHaveLength(0);
    // Newer commits on top are fine.
    compare = "ahead";
    expect((await completeGithubChallenge(db, userId, projectId)).done).toHaveLength(1);
  });

  it("sends the files again when an app was already on GitHub, so an older repository gets its start command", async () => {
    await build();
    await connect();
    await createAndLink(db, userId, projectId);
    expect(trees).toHaveLength(1);
    await completeGithubChallenge(db, userId, projectId);
    expect(trees).toHaveLength(2);
    expect(created).toBe(1);
  });

  it("goes on with a repository it made but never linked, and leaves anything else with that name alone", async () => {
    await build();
    await connect();
    const again = async () => {
      await db.delete(dailyGithub);
      await unlinkProject(db, projectId);
    };
    const asked = new Date(Date.now() - 60_000);
    const attempt = () => db.insert(githubAttempts).values({ projectId, fullName: "ada/savings-jar", startedAt: asked });
    const at = (ms: number) => new Date(asked.getTime() + ms);
    const url = async () => (await completeGithubChallenge(db, userId, projectId)).done[0].url;

    await attempt();
    taken = { made: at(1_000), pushed: at(3_000), untouched: true };
    expect(await url()).toBe("https://github.com/ada/savings-jar");
    expect(created).toBe(0);
    expect(await db.select().from(githubAttempts)).toHaveLength(0);

    const theirs: Array<[string, typeof taken]> = [
      ["made before we asked", { made: at(-3_600_000), pushed: at(-3_600_000), untouched: true }],
      ["pushed to since, even as one commit", { made: at(1_000), pushed: at(50_000), untouched: true }],
      ["has more than the first commit", { made: at(1_000), pushed: at(3_000), untouched: false }],
    ];
    for (const [why, state] of theirs) {
      await again();
      await attempt();
      taken = state;
      expect(await url(), why).toBe("https://github.com/ada/savings-jar-2");
    }
    // With no note of asking for it, the name is simply taken.
    await again();
    taken = { made: at(1_000), pushed: at(3_000), untouched: true };
    expect(await url()).toBe("https://github.com/ada/savings-jar-2");
  });

  it("knows whether their newest app is recorded on Celo, so a lost answer never loses the button", async () => {
    await build();
    await connect();
    expect((await githubChallenge(db, userId)).unrecorded).toBe(false);
    expect((await completeGithubChallenge(db, userId, projectId)).unrecorded).toBe(true);
    await recordCheckInEvent(db, userId, { kind: "github", outcome: "failed" });
    expect((await githubChallenge(db, userId)).unrecorded).toBe(true);
    await recordCheckInEvent(db, userId, { kind: "github", outcome: "confirmed" });
    expect((await githubChallenge(db, userId)).unrecorded).toBe(false);
    // The next app they put there asks again.
    await db.update(dailyGithub).set({ createdAt: new Date(Date.now() + 60_000) });
    expect((await githubChallenge(db, userId)).unrecorded).toBe(true);
  });
});
