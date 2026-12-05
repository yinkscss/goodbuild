// @vitest-environment node
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import { signInUser } from "@/server/auth/service";
import { createTestDb, type Db } from "@/server/db/client";
import { projects, usageEvents } from "@/server/db/schema";
import { createProjectFromPrompt } from "@/server/projects";
import type { ModelClient } from "./model";
import { cleanName, nameProject, uniqueName } from "./project-name";

function replying(text: string): ModelClient {
  return {
    async *stream() {
      yield { type: "text", delta: text };
      yield { type: "usage", callId: `call-${text}`, model: "deepseek-flash", inputTokens: 50, outputTokens: 5, cachedInputTokens: 0 };
      yield { type: "done" };
    },
  } as unknown as ModelClient;
}

describe("cleanName", () => {
  it("accepts a short name and strips quotes", () => {
    expect(cleanName('"Ikeja Fan Fund".')).toBe("Ikeja Fan Fund");
    expect(cleanName("Mama's Tip & Save")).toBe("Mama's Tip & Save");
    expect(cleanName("G$ Savings Circle")).toBe("G$ Savings Circle");
  });
  it("rejects anything that isn't a name", () => {
    expect(cleanName("")).toBeNull();
    expect(cleanName("On it. G$ is an ERC-20 on Celo, so the contract takes the token")).toBeNull();
    expect(cleanName("<script>alert(1)</script>")).toBeNull();
    expect(cleanName("https://evil.example")).toBeNull();
    // A build error is never a name (D211).
    expect(cleanName("Missing BellJara683Abi export")).toBeNull();
    expect(cleanName("BellJara683Abi")).toBeNull();
  });
});

describe("uniqueName", () => {
  it("numbers a repeat, ignoring case", () => {
    expect(uniqueName("Tip Jar", ["Other"])).toBe("Tip Jar");
    expect(uniqueName("Tip Jar", ["tip jar", "Tip Jar 2"])).toBe("Tip Jar 3");
  });
});

describe("nameProject", () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => {
    db = await createTestDb();
    userId = (await signInUser(db, { wallet: "0x7a3000000000000000000000000000000000e41c", walletKind: "external", attestation: { ageOk: true, notUsPerson: true } })).id;
  });
  const project = async (prompt: string) => (await createProjectFromPrompt(db, userId, { prompt, network: "celo-sepolia" })).id;
  const nameOf = async (id: string) => (await db.select().from(projects).where(eq(projects.id, id)))[0].name;

  it("renames the project, keeps names unique per owner, and counts the call as usage", async () => {
    const a = await project("I would like to build a fund for my club");
    const b = await project("I would like to build a fund for my other club");
    await nameProject(db, replying("Club Fund"), { projectId: a, userId, prompt: "x", funding: "free" });
    await nameProject(db, replying("Club Fund"), { projectId: b, userId, prompt: "y", funding: "free" });
    expect(await nameOf(a)).toBe("Club Fund");
    expect(await nameOf(b)).toBe("Club Fund 2");
    expect((await db.select().from(usageEvents)).map((u) => u.funding)).toEqual(["free"]);
  });

  it("keeps the current name when the reply isn't a name", async () => {
    const a = await project("Tip jar for the coach");
    const before = await nameOf(a);
    await nameProject(db, replying("Sure! Here is a great name for your application, it is"), { projectId: a, userId, prompt: "x", funding: "free" });
    expect(await nameOf(a)).toBe(before);
  });

  it("never names a 28-day build, and never names from an automatic fix prompt (D211)", async () => {
    const daily = await project("Tip jar for the coach");
    await db.update(projects).set({ name: "Bell Jar", templateId: "daily:tip-jar" }).where(eq(projects.id, daily));
    const error = "Automatic check: the preview showed this error right after the last build. Fix it:\nMissing BellJara683Abi export\nMissing BellJara683Abi export";
    expect(await nameProject(db, replying("Missing BellJara683Abi export"), { projectId: daily, userId, prompt: error, funding: "free" })).toBeNull();
    expect(await nameOf(daily)).toBe("Bell Jar");
    const plain = await project("A plain project");
    const before = await nameOf(plain);
    expect(await nameProject(db, replying("Club Fund"), { projectId: plain, userId, prompt: error, funding: "free" })).toBeNull();
    expect(await nameOf(plain)).toBe(before);
  });
});
