// @vitest-environment node
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { claudeCreditsConfig, strongClient, withClaudeCredits, COOLDOWN_MS, probeClaudeCredits } from "./ai-credits";
import { MODEL_IDS, ModelInterruptedError, ModelUnavailableError, ProviderFundsError, type ModelClient, type ModelEvent, type ModelRequest } from "./model";
import { creditsReviewer } from "./contract-review";
import { modelClient } from "./index";
import { createTestDb } from "@/server/db/client";
import { anyProviderPaused, pauseProvider, runProviderChecks } from "./provider-status";

const PEER = "1234567890123456789012345678901234567890";
const OPUS_PEER = "abcdefabcdefabcdefabcdefabcdefabcdefabcd";
const config = {
  AI_CREDITS_BASE_URL: "http://gateway/v1/",
  AI_CREDITS_API_KEY: "cheap-key",
  AI_CREDITS_SONNET_ENABLED: "1",
  AI_CREDITS_SONNET_API_KEY: "sonnet-key",
  AI_CREDITS_SONNET_VERIFIED_PEER: PEER,
  AI_CREDITS_REVIEW_ENABLED: "1",
  AI_CREDITS_REVIEW_API_KEY: "review-key",
  AI_CREDITS_REVIEW_VERIFIED_PEER: OPUS_PEER,
  ANTHROPIC_API_KEY: "direct-anthropic-key",
};
const req = (extra: Partial<ModelRequest> = {}): ModelRequest => ({ tier: "strong", maxTokens: 50, messages: [{ role: "user", content: "synthetic fixture" }], ...extra });
function fake(value: string, fail?: { after: number; error: Error }) {
  const requests: ModelRequest[] = [];
  const client: ModelClient = { async *stream(r) {
    requests.push(r);
    const events: ModelEvent[] = [
      { type: "text", delta: value },
      { type: "usage", model: "seller@alias", inputTokens: 9, outputTokens: 2, cachedInputTokens: 1, callId: "synthetic" },
      { type: "done", finishReason: "stop" },
    ];
    for (const [i, e] of events.entries()) {
      if (fail && i === fail.after) throw fail.error;
      yield e;
    }
  } };
  return { client, requests };
}
async function collect(c: ModelClient, r = req()) {
  const events: ModelEvent[] = [];
  for await (const e of c.stream(r)) events.push(e);
  return events;
}

describe("G$ Claude configuration: opt-in, pinned, independent budgets", () => {
  it("requires an explicit enable, a separate key and a verified-peer pin; both tiers default off", () => {
    const direct = fake("direct").client;
    expect(strongClient(direct, {})).toBe(direct);
    expect(claudeCreditsConfig("sonnet", config)).toEqual({ baseURL: "http://gateway/v1", apiKey: "sonnet-key", model: `${PEER}@claude-sonnet-5-5` });
    expect(claudeCreditsConfig("review", config)).toEqual({ baseURL: "http://gateway/v1", apiKey: "review-key", model: `${OPUS_PEER}@claude-opus-5-6` });
    expect(claudeCreditsConfig("sonnet", { ...config, AI_CREDITS_SONNET_ENABLED: "" })).toBeNull();
    expect(claudeCreditsConfig("sonnet", { ...config, AI_CREDITS_SONNET_VERIFIED_PEER: "" })).toBeNull();
    expect(claudeCreditsConfig("sonnet", { ...config, AI_CREDITS_SONNET_VERIFIED_PEER: "anyone@claude-sonnet-5-5" })).toBeNull();
    expect(claudeCreditsConfig("sonnet", { ...config, AI_CREDITS_SONNET_API_KEY: "cheap-key" })).toBeNull();
    expect(claudeCreditsConfig("sonnet", { ...config, AI_CREDITS_SONNET_API_KEY: "review-key" })).toBeNull();
    expect(claudeCreditsConfig("sonnet", { ...config, AI_CREDITS_SONNET_API_KEY: "direct-anthropic-key" })).toBeNull();
    expect(claudeCreditsConfig("sonnet", { ...config, AI_CREDITS_SONNET_MODEL: "other-model" })).toBeNull();
    expect(claudeCreditsConfig("sonnet", { ...config, AI_CREDITS_SONNET_MODEL: "claude-sonnet-5.5" })?.model).toBe(`${PEER}@claude-sonnet-5.5`);
    expect(creditsReviewer({ ...config, AI_CREDITS_REVIEW_ENABLED: "" })).toBeNull();
    expect(creditsReviewer({ ...config, AI_CREDITS_REVIEW_VERIFIED_PEER: "" })).toBeNull();
    expect(creditsReviewer({ ...config, AI_CREDITS_REVIEW_API_KEY: "cheap-key" })).toBeNull();
  });
});

describe("G$ Sonnet before direct Claude", () => {
  afterEach(() => vi.restoreAllMocks());
  it("routes existing strong text calls only, preserving Anthropic tier pricing and disabling SDK retries", async () => {
    const a = fake("Antseed");
    const d = fake("direct");
    const c = withClaudeCredits(a.client, d.client, { until: 0 });
    expect(await collect(c)).toEqual([
      { type: "text", delta: "Antseed" },
      { type: "usage", model: MODEL_IDS.strong, inputTokens: 9, outputTokens: 2, cachedInputTokens: 1, callId: "synthetic" },
      { type: "done", finishReason: "stop" },
    ]);
    expect(a.requests[0].noRetries).toBe(true);
    await collect(c, req({ tier: "cheap" }));
    await collect(c, req({ messages: [{ role: "user", content: [{ type: "image", data: "AA==", mediaType: "image/png" }] }] }));
    expect(a.requests).toHaveLength(1);
    expect(d.requests).toHaveLength(2);
  });

  it("falls back to direct once before output, with independent cooldown; never after output", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let clock = 1_000;
    const d = fake("direct");
    const a = fake("Antseed", { after: 0, error: new ProviderFundsError("402") });
    const c = withClaudeCredits(a.client, d.client, { until: 0 }, () => clock);
    expect((await collect(c))[0]).toMatchObject({ delta: "direct" });
    await collect(c);
    expect(a.requests).toHaveLength(1);
    clock += COOLDOWN_MS;
    await collect(c);
    expect(a.requests).toHaveLength(2);
    const mid = fake("half", { after: 1, error: new ProviderFundsError("402") });
    const fallback = fake("direct");
    const partial = withClaudeCredits(mid.client, fallback.client, { until: 0 });
    const err = await collect(partial).catch((e: Error) => e);
    expect(err).toBeInstanceOf(ModelInterruptedError);
    expect(err).not.toBeInstanceOf(ProviderFundsError);
    expect(fallback.requests).toHaveLength(0);
    await collect(partial);
    expect(fallback.requests).toHaveLength(1);
  });

  it("passes caller aborts on without falling back", async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    const a = fake("Antseed", { after: 0, error: new Error("aborted") });
    const d = fake("direct");
    await expect(collect(withClaudeCredits(a.client, d.client, { until: 0 }), req({ signal: ctrl.signal }))).rejects.toThrow("aborted");
    expect(d.requests).toHaveLength(0);
  });
});

describe("the Anthropic-compatible gateway protocol", () => {
  let server: Server | undefined;
  afterEach(() => new Promise<void>((done) => server ? (server.closeAllConnections(), server.close(() => done())) : done()));
  it("uses the Anthropic Messages endpoint, Bearer auth, pinned peer, tools and canonical usage", async () => {
    let got: { path?: string; authorization?: string; directKey?: string | string[]; body: Record<string, unknown> } | undefined;
    server = createServer((r, res) => {
      let raw = "";
      r.on("data", (d) => (raw += d));
      r.on("end", () => {
        got = { path: r.url, authorization: r.headers.authorization, directKey: r.headers["x-api-key"], body: JSON.parse(raw) };
        res.writeHead(200, { "content-type": "text/event-stream" });
        const ev = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
        ev("message_start", { message: { id: "msg_fixture", type: "message", role: "assistant", model: "seller-alias", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 20, output_tokens: 0 } } });
        ev("content_block_start", { index: 0, content_block: { type: "tool_use", id: "tool_fixture", name: "read_file", input: {} } });
        ev("content_block_delta", { index: 0, delta: { type: "input_json_delta", partial_json: '{"path":"fixture.ts"}' } });
        ev("content_block_stop", { index: 0 });
        ev("message_delta", { delta: { stop_reason: "tool_use", stop_sequence: null }, usage: { output_tokens: 3 } });
        ev("message_stop", {});
        res.end();
      });
    });
    await new Promise<void>((done, fail) => { server!.once("error", fail); server!.listen(0, "127.0.0.1", done); });
    const env = { ...config, AI_CREDITS_BASE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1` };
    const d = fake("direct");
    const events = await collect(modelClient(env, d.client), req({ tools: [{ type: "function", function: { name: "read_file", parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } } }] }));
    expect(got).toMatchObject({ path: "/v1/messages", authorization: "Bearer sonnet-key", body: { model: `${PEER}@claude-sonnet-5-5`, stream: true, tools: [{ name: "read_file" }] } });
    expect(got?.directKey).toBeUndefined();
    expect(events).toContainEqual({ type: "tool_call", call: { id: "tool_fixture", name: "read_file", arguments: '{"path":"fixture.ts"}' } });
    expect(events.find((e) => e.type === "usage")).toMatchObject({ model: MODEL_IDS.strong, inputTokens: 20, outputTokens: 3 });
    expect(d.requests).toHaveLength(0);
  });
});

describe("the existing worker's provider pause logic", () => {
  afterEach(() => vi.restoreAllMocks());
  it("does not hold builds while the pinned Sonnet route works, and resumes a prior hold", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    const db = await createTestDb();
    let gatewayWorks = false;
    const fetcher = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      if (u === "http://gateway/v1/messages") {
        expect(init?.headers).toMatchObject({ Authorization: "Bearer sonnet-key" });
        expect(JSON.parse(String(init?.body))).toMatchObject({ model: `${PEER}@claude-sonnet-5-5`, max_tokens: 1 });
        return gatewayWorks ? Response.json({ type: "message", content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" }) : new Response("{}", { status: 402 });
      }
      if (u === "https://api.anthropic.com/v1/messages") return new Response("{}", { status: 402 });
      throw new Error(`unexpected fetch: ${u}`);
    }) as unknown as typeof fetch;
    expect(await probeClaudeCredits({}, fetcher)).toBeNull();
    gatewayWorks = true;
    expect(await pauseProvider(db, "anthropic", "402", config, fetcher)).toBe(false);
    expect(await anyProviderPaused(db)).toBe(false);
    gatewayWorks = false;
    expect(await pauseProvider(db, "anthropic", "402", config, fetcher)).toBe(true);
    expect(await anyProviderPaused(db)).toBe(true);
    gatewayWorks = true;
    expect(await runProviderChecks(db, config, fetcher, new Date(Date.now() + 180_001))).toEqual({ resumed: true });
    expect(await anyProviderPaused(db)).toBe(false);
  });
});

describe("explicit Advanced: no paid-provider fallback or downgrade", () => {
  it("rejects an unavailable route before the direct provider gets any data", async () => {
    const direct = fake("direct");
    await expect(collect(modelClient({}, direct.client), req({ strictClaude: true }))).rejects.toThrow(/Advanced is temporarily unavailable/);
    expect(direct.requests).toHaveLength(0);
  });
  it("never falls back, including cooldown, wrong tier, images or a pre-output failure", async () => {
    const a = fake("Antseed", { after: 0, error: new ProviderFundsError("402") });
    const d = fake("direct");
    const c = withClaudeCredits(a.client, d.client, { until: 0 });
    for (const r of [req({ strictClaude: true }), req({ strictClaude: true }), req({ tier: "cheap", strictClaude: true }), req({ strictClaude: true, messages: [{ role: "user", content: [{ type: "image", data: "AA==", mediaType: "image/png" }] }] })]) {
      await expect(collect(c, r)).rejects.toThrow(/Advanced is temporarily unavailable/);
    }
    expect(d.requests).toHaveLength(0);
    expect(a.requests).toHaveLength(1);
  });
});
