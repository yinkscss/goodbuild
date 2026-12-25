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

import { completeGithubChallenge, githubChallenge, recordGithubCheckIn } from "./github-challenge";

describe("the GitHub challenge (D266)", () => {
  let db: Db;
  let userId: string;
  let projectId: string;
  let repo: { private: boolean; ownerId: number };
  let created: number;
  let trees: Array<{ path: string; content: string }>[];
  let fail: string | null;
  /** What GitHub already has under a name: when it was made and last pushed to, and whether it is only its first commit. */
  let taken: { id: number; made: Date; pushed: Date; untouched: boolean } | null;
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
      if (url.endsWith("/user/repos")) return created++, json({ id: 100 + created, full_name: `ada/${body.name}`, default_branch: "main", html_url: "x" }, 201);
      if (method === "GET" && url.includes("/git/ref/heads/")) return json({ object: { sha: head } });
      if (url.endsWith("/git/trees")) return trees.push(body.tree), json({ sha: "tree" }, 201);
      if (url.endsWith("/git/commits")) return json({ sha: "our-commit" }, 201);
      if (method === "PATCH") return (head = body.sha), json({});
      if (method === "GET" && url.includes("/repos/ada/")) return json({ id: taken?.id ?? 101, full_name: url.split("/repos/")[1], private: repo.private, html_url: "x", default_branch: "main", description: null, created_at: taken?.made, pushed_at: taken?.pushed, owner: { id: repo.ownerId } });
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

  it("lets people connect before they build, then asks for an app more each day they build", async () => {
    expect(await githubChallenge(db, userId)).toMatchObject({ on: true, connected: false, next: null, built: 0, ask: "easy" });
    const day = (n: number, at: string) => db.insert(dailyCompletions).values({ userId, root: "0xroot", gdDay: at.slice(0, 10), day: n, projectId, wallet: "0xabc", txHash: `0x${n}`, streak: 1, createdAt: new Date(at) });
    // Three days built before connecting: they don't count towards the ask.
    for (const n of [1, 2, 3]) await day(n, `2026-12-0${n}T13:00:00Z`);
    await connect();
    await db.update(githubAccounts).set({ createdAt: new Date("2026-12-04T09:00:00Z") });
    expect(await githubChallenge(db, userId)).toMatchObject({ connected: true, login: "ada", built: 3, ask: "easy" });
    const asks = [];
    for (const n of [4, 5, 6]) {
      await day(n, `2026-12-0${n}T13:00:00Z`);
      asks.push((await githubChallenge(db, userId)).ask);
    }
    expect(asks).toEqual(["easy", "ready", "now"]);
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
    const born = Date.now() - 60_000;
    const attempt = () => db.insert(githubAttempts).values({ projectId, fullName: "ada/savings-jar", repoId: "77" });
    const at = (ms: number) => new Date(born + ms);
    const url = async () => (await completeGithubChallenge(db, userId, projectId)).done[0].url;

    await attempt();
    taken = { id: 77, made: at(0), pushed: at(3_000), untouched: true };
    expect(await url()).toBe("https://github.com/ada/savings-jar");
    expect(created).toBe(0);
    expect(await db.select().from(githubAttempts)).toHaveLength(0);

    const theirs: Array<[string, typeof taken]> = [
      ["another repository with the name, as new and empty as ours", { id: 78, made: at(0), pushed: at(3_000), untouched: true }],
      ["pushed to since, even as one commit", { id: 77, made: at(0), pushed: at(50_000), untouched: true }],
      ["has more than the first commit", { id: 77, made: at(0), pushed: at(3_000), untouched: false }],
    ];
    for (const [why, state] of theirs) {
      await again();
      await attempt();
      taken = state;
      expect(await url(), why).toBe("https://github.com/ada/savings-jar-2");
    }
    // With no note of making it, the name is simply taken.
    await again();
    taken = { id: 77, made: at(0), pushed: at(3_000), untouched: true };
    expect(await url()).toBe("https://github.com/ada/savings-jar-2");
  });

  it("keeps the unfinished repository when GitHub can't answer, and goes on with it later", async () => {
    await build();
    await connect();
    await db.insert(githubAttempts).values({ projectId, fullName: "ada/savings-jar", repoId: "77" });
    taken = { id: 77, made: new Date(), pushed: new Date(), untouched: true };
    for (const what of ["/repos/ada/savings-jar", "/git/ref/heads/main"]) {
      fail = what;
      await expect(completeGithubChallenge(db, userId, projectId), what).rejects.toMatchObject({ code: "github_failed", message: expect.stringContaining("Try again") });
      expect(created).toBe(0);
      expect(await db.select().from(githubAttempts)).toMatchObject([{ repoId: "77" }]);
      expect(await db.select().from(githubRepos)).toHaveLength(0);
    }
    fail = null;
    expect((await completeGithubChallenge(db, userId, projectId)).done[0].url).toBe("https://github.com/ada/savings-jar");
    expect(created).toBe(0);
  });

  it("doesn't link a new repository before it knows the commit it starts from", async () => {
    await build();
    await connect();
    fail = "/git/ref/heads/main";
    await expect(completeGithubChallenge(db, userId, projectId)).rejects.toThrow(/isn't ready/);
    expect(await db.select().from(githubRepos)).toHaveLength(0);
    expect(trees).toHaveLength(0);
    fail = null;
    taken = { id: 101, made: new Date(), pushed: new Date(), untouched: true };
    expect((await completeGithubChallenge(db, userId, projectId)).done).toHaveLength(1);
    expect(created).toBe(1);
  });

  it("pauses when the owner pushes in the moment between checking an unfinished repository and linking it", async () => {
    await build();
    await connect();
    await db.insert(githubAttempts).values({ projectId, fullName: "ada/savings-jar", repoId: "77" });
    taken = { id: 77, made: new Date(), pushed: new Date(), untouched: true };
    const real = fetch;
    let pushed = false;
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (pushed && url.includes("/git/ref/heads/")) return new Response(JSON.stringify({ object: { sha: "owners-commit" } }));
      const res = await real(input, init);
      if ((init?.method ?? "GET") === "GET" && url.includes("/git/commits/")) pushed = true;
      return res;
    }));
    await expect(completeGithubChallenge(db, userId, projectId)).rejects.toThrow(/changes GoodBuild didn't make/);
    expect(pushed).toBe(true);
    expect(trees).toHaveLength(0);
    expect(await db.select().from(githubRepos)).toMatchObject([{ status: "diverged", lastCommitSha: "init" }]);
  });

  it("notes the repository's own id the moment GitHub makes it, so a stop before linking loses nothing", async () => {
    await build();
    await connect();
    const stopped = vi.spyOn(db, "transaction").mockRejectedValueOnce(new Error("the server restarted"));
    await expect(completeGithubChallenge(db, userId, projectId)).rejects.toThrow("restarted");
    stopped.mockRestore();
    expect(await db.select().from(githubAttempts)).toMatchObject([{ fullName: "ada/savings-jar", repoId: "101" }]);
    taken = { id: 101, made: new Date(), pushed: new Date(), untouched: true };
    expect((await completeGithubChallenge(db, userId, projectId)).done[0].url).toBe("https://github.com/ada/savings-jar");
    expect(created).toBe(1);
  });

  it("keeps the check-in with the app it was for, whatever the check-in log says", async () => {
    await build();
    await connect();
    expect((await githubChallenge(db, userId)).unrecorded).toBe(false);
    expect((await completeGithubChallenge(db, userId, projectId)).unrecorded).toBe(true);
    // The log is not proof: it drops reports past a daily cap and doesn't say which app.
    await recordCheckInEvent(db, userId, { kind: "github", outcome: "confirmed" });
    expect((await githubChallenge(db, userId)).unrecorded).toBe(true);
    const tx = (c: string) => "0x" + c.repeat(64);
    await recordGithubCheckIn(db, userId, projectId, tx("a"));
    await recordGithubCheckIn(db, userId, projectId, tx("b"));
    expect((await githubChallenge(db, userId)).unrecorded).toBe(false);
    expect(await db.select().from(dailyGithub)).toMatchObject([{ recordedTx: tx("a") }]);
    // A newer app asks for its own, and a late note for the older one doesn't answer for it.
    const other = (await createProjectFromPrompt(db, userId, { prompt: "Another app", network: "celo-sepolia" })).id;
    await db.insert(dailyGithub).values({ projectId: other, userId, fullName: "ada/another", githubId: "1", commitSha: "c", createdAt: new Date(Date.now() + 60_000) });
    await recordGithubCheckIn(db, userId, projectId, tx("c"));
    expect((await githubChallenge(db, userId)).unrecorded).toBe(true);
    // Nobody can note one for someone else's app.
    const stranger = await signInUser(db, { wallet: "0xdef", walletKind: "external", attestation: { ageOk: true, notUsPerson: true } });
    await expect(recordGithubCheckIn(db, stranger.id, other, tx("d"))).rejects.toMatchObject({ code: "not_found" });
  });
});
