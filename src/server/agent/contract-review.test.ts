// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { moneyProblems } from "@/server/deploy/exploit-gate";
import { checkContracts } from "./checks";
import { aboutThisApp, contractReviewPrompt, creditsReviewer, holdsMoney, parseContractReview, REVIEW_COOLDOWN_MS, reviewedSources } from "./contract-review";
import { REVIEW_CASES } from "./contract-review.cases";

const files = (source: string) => ({ [`contracts/${/contract (\w+)/.exec(source)![1]}.sol`]: source });

describe("the contracts the review is measured on", () => {
  // A mistake today's checks already refuse would prove nothing about the review.
  it.each(REVIEW_CASES)("$id compiles, holds money, and gets past today's checks", async ({ source }) => {
    const report = await checkContracts(files(source), { mainnet: true });
    expect(report.errors.filter((e) => e.source !== "test")).toEqual([]);
    expect(report.custody?.length).toBeGreaterThan(0);
    expect(await moneyProblems(files(source))).toEqual([]);
  });
});

describe("reading the review's answer", () => {
  it("takes a finding out of a fenced answer", () => {
    expect(parseContractReview('```json\n{"findings":[{"contract":"A","function":"take(uint256)","attack":"x  y","fix":"z"}]}\n```')).toEqual([{ contract: "A", fn: "take", attack: "x y", fix: "z" }]);
  });
  it("tells nothing found from an answer it can't read", () => {
    expect(parseContractReview('{"findings":[]}')).toEqual([]);
    for (const bad of ["", "All good!", '{"findings":"none"}', '{"findings":[{"contract":"A"}]}', '{"findings":[']) expect(parseContractReview(bad)).toBeNull();
  });
  it("sends the contracts and not their tests", () => {
    const prompt = contractReviewPrompt({ "contracts/A.sol": "contract A {}", "contracts/test/A.t.sol": "contract ATest {}", "src/App.tsx": "app" });
    expect(prompt).toContain("contract A {}");
    expect(prompt).not.toMatch(/ATest|src\/App/);
  });
  it("leaves out a report about a template, and keeps one about its use", () => {
    const files = { "contracts/goodbuild/GoodStaking.sol": "", "contracts/A.sol": "" };
    const f = (contract: string) => ({ contract, fn: "", attack: "x", fix: "" });
    expect(aboutThisApp([f("GoodStaking (inherited by A)"), f("A"), f("GoodStakingPlus")], files).map((x) => x.contract)).toEqual(["A", "GoodStakingPlus"]);
  });
  it("counts a GoodBuild template only when the app uses it", () => {
    const template = { "contracts/goodbuild/GoodEscrow.sol": "import {X} from './X.sol'; abstract contract GoodEscrow {}", "contracts/goodbuild/X.sol": "contract X {}" };
    const custody = [{ file: "contracts/goodbuild/GoodEscrow.sol", contract: "GoodEscrow", fn: "createDeal", how: "pulls" }] as never;
    const plain = { ...template, "contracts/A.sol": "contract A {}" };
    const uses = { ...template, "contracts/A.sol": 'import {GoodEscrow} from "./goodbuild/GoodEscrow.sol"; contract A is GoodEscrow {}' };
    expect(reviewedSources(plain).map(([p]) => p)).toEqual(["contracts/A.sol"]);
    expect(holdsMoney(plain, custody)).toBe(false);
    expect(reviewedSources(uses)).toHaveLength(3);
    expect(holdsMoney(uses, custody)).toBe(true);
  });
});

describe("asking through the G$ credits", () => {
  const env = { AI_CREDITS_BASE_URL: "http://gateway/v1/", AI_CREDITS_API_KEY: "builds", AI_CREDITS_REVIEW_API_KEY: "review", AI_CREDITS_REVIEW_ENABLED: "1", AI_CREDITS_REVIEW_VERIFIED_PEER: "1234567890123456789012345678901234567890" };
  const answer = (content: string, finish_reason = "stop") => new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason }] }));
  it("is off without its own key", () => {
    expect(creditsReviewer({ ...env, AI_CREDITS_REVIEW_API_KEY: "" })).toBeNull();
  });
  it("uses its own key and Opus", async () => {
    const f = vi.fn(async () => answer("hi"));
    expect(await creditsReviewer(env, f as never, { until: 0 })!("p")).toBe("hi");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://gateway/v1/chat/completions");
    expect(init.headers).toMatchObject({ Authorization: "Bearer review" });
    expect(JSON.parse(String(init.body))).toMatchObject({ model: "1234567890123456789012345678901234567890@claude-opus-5-6" });
  });
  it("answers nothing when it fails or is cut off, and then rests for a while", async () => {
    for (const bad of [() => new Response("no credits", { status: 402 }), () => answer('{"findings":[]}', "length"), () => answer(null as never)]) {
      let t = 1000;
      const f = vi.fn(async () => bad());
      const ask = creditsReviewer(env, f as never, { until: 0 }, () => t)!;
      expect(await ask("p")).toBeNull();
      expect(await ask("p")).toBeNull();
      expect(f).toHaveBeenCalledTimes(1);
      t += REVIEW_COOLDOWN_MS;
      await ask("p");
      expect(f).toHaveBeenCalledTimes(2);
    }
  });
  it("passes a stopped build on", async () => {
    const stop = new AbortController();
    stop.abort(new Error("stopped"));
    await expect(creditsReviewer(env, (async () => { throw new Error("aborted"); }) as never, { until: 0 })!("p", stop.signal)).rejects.toThrow();
  });
});
