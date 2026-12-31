// @vitest-environment node
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createTestDb } from "@/server/db/client";
import { aiCreditsConfig, cheapClient, COOLDOWN_MS, creditsFailedRecently, hasCheapModel, probeAiCredits, setCreditsStateForTests, withAiCredits, type CreditsState } from "./ai-credits";
import { MODEL_IDS, ModelUnavailableError, ProviderFundsError, type ModelClient, type ModelEvent, type ModelRequest } from "./model";
import { anyProviderPaused, pauseProvider, runProviderChecks } from "./provider-status";

const req = (over: Partial<ModelRequest> = {}): ModelRequest => ({ tier: "cheap", messages: [{ role: "user", content: "hi" }], maxTokens: 50, ...over });
const says = (text: string, model = "deepseek-flash"): ModelEvent[] => [
  { type: "text", delta: text },
  { type: "usage", model, inputTokens: 10, outputTokens: 2, cachedInputTokens: 4, callId: "c1" },
  { type: "done", finishReason: "stop" },
];
function client(events: ModelEvent[], fail?: { after: number; error: Error }) {
  const seen: ModelRequest[] = [];
  const c: ModelClient = {
    async *stream(r) {
      seen.push(r);
      for (const [i, e] of events.entries()) {
        if (fail && i === fail.after) throw fail.error;
        yield e;
      }
      if (fail && fail.after >= events.length) throw fail.error;
    },
  };
  return { c, seen };
}
async function text(c: ModelClient, r = req()) {
  const out: ModelEvent[] = [];
  for await (const e of c.stream(r)) out.push(e);
  return { said: out.filter((e) => e.type === "text").map((e) => e.delta).join(""), model: out.find((e) => e.type === "usage")?.model };
}

describe("AI credits in front of DeepSeek (D281)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("is off until both settings are there", () => {
    expect(aiCreditsConfig({})).toBeNull();
    expect(aiCreditsConfig({ AI_CREDITS_BASE_URL: "http://g/v1" })).toBeNull();
    expect(aiCreditsConfig({ AI_CREDITS_BASE_URL: "http://g/v1/", AI_CREDITS_API_KEY: "k" })).toEqual({ baseURL: "http://g/v1", apiKey: "k", model: "deepseek-v4-flash" });
    const direct = client(says("x")).c;
    expect(cheapClient(direct, {})).toBe(direct);
    expect(hasCheapModel({})).toBe(false);
    expect(hasCheapModel({ DEEPSEEK_API_KEY: "k" })).toBe(true);
  });

  it("uses the credits, and reports usage under DeepSeek's own name so nobody is charged the price of an unknown model", async () => {
    const credits = client(says("from credits", "seller/DeepSeek-V4-Flash"));
    const direct = client(says("direct"));
    expect(await text(withAiCredits(credits.c, direct.c))).toEqual({ said: "from credits", model: MODEL_IDS.cheap });
    expect(credits.seen[0].noRetries).toBe(true);
    expect(direct.seen).toHaveLength(0);
  });

  it("goes to DeepSeek when the credits fail, stays there for a while, then tries the credits again", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let now = 1_000;
    const credits = client([], { after: 0, error: new ProviderFundsError("The AI provider account is out of funds (DeepSeek, 402)") });
    const direct = client(says("direct"));
    const c = withAiCredits(credits.c, direct.c, { until: 0 }, () => now);
    expect((await text(c)).said).toBe("direct");
    expect((await text(c)).said).toBe("direct");
    expect(credits.seen).toHaveLength(1);
    now += COOLDOWN_MS;
    await text(c);
    expect(credits.seen).toHaveLength(2);
  });

  it("doesn't answer twice when the credits break off halfway: the error is one the runner repeats, and never one that pauses builds", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const direct = client(says("direct"));
    const c = withAiCredits(client(says("half"), { after: 1, error: new ProviderFundsError("402") }).c, direct.c);
    const error = await text(c).catch((e: Error) => e);
    expect(error).toBeInstanceOf(ModelUnavailableError);
    expect(error).not.toBeInstanceOf(ProviderFundsError);
    expect(direct.seen).toHaveLength(0);
    expect((await text(c)).said).toBe("direct");
  });

  it("sends pictures and the strong model past the credits", async () => {
    const credits = client(says("credits"));
    const c = withAiCredits(credits.c, client(says("direct")).c);
    expect((await text(c, req({ messages: [{ role: "user", content: [{ type: "image", data: "AA==", mediaType: "image/png" }] }] }))).said).toBe("direct");
    expect((await text(c, req({ tier: "strong" }))).said).toBe("direct");
    expect(credits.seen).toHaveLength(0);
  });
});

describe("when DeepSeek is the empty one (D281)", () => {
  afterEach(() => vi.restoreAllMocks());
  const empty = () => client([], { after: 0, error: new ProviderFundsError("The AI provider account is out of funds (DeepSeek, 402)") });
  const picture = { role: "user" as const, content: [{ type: "text" as const, text: "like this" }, { type: "image" as const, data: "AA==", mediaType: "image/png" as const }] };
  const tools = [{ type: "function" as const, function: { name: "x", description: "", parameters: {} } }] as unknown as ModelRequest["tools"];

  it("tries the credits again during the quiet spell, instead of failing the build", async () => {
    const credits = client(says("credits"));
    expect((await text(withAiCredits(credits.c, empty().c, { until: Date.now() + COOLDOWN_MS }))).said).toBe("credits");
  });

  it("carries a build with an uploaded picture on, and has the builder say it couldn't see it", async () => {
    const credits = client(says("credits"));
    expect((await text(withAiCredits(credits.c, empty().c), req({ messages: [picture], tools }))).said).toBe("credits");
    const sent = JSON.stringify(credits.seen[0].messages);
    expect(sent).toContain("couldn't see their picture");
    expect(sent).not.toContain("AA==");
  });

  it("doesn't let a blind model judge the look of a page", async () => {
    const credits = client(says("credits"));
    await expect(text(withAiCredits(credits.c, empty().c), req({ messages: [picture] }))).rejects.toBeInstanceOf(ProviderFundsError);
    expect(credits.seen).toHaveLength(0);
  });

  it("says the account is empty when both are, asking the credits once", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const credits = empty();
    await expect(text(withAiCredits(credits.c, empty().c))).rejects.toBeInstanceOf(ProviderFundsError);
    expect(credits.seen).toHaveLength(1);
  });
});

describe("the gateway's API (D281)", () => {
  let server: Server | undefined;
  afterEach(() => new Promise<void>((done) => (server ? server.close(() => done()) : done())));

  it("gets DeepSeek's request, with the key and AntSeed's name for the model", async () => {
    let got: { url?: string; auth?: string; body: Record<string, unknown> } | undefined;
    server = createServer((r, res) => {
      let raw = "";
      r.on("data", (d) => (raw += d));
      r.on("end", () => {
        got = { url: r.url, auth: r.headers.authorization, body: JSON.parse(raw) };
        res.writeHead(200, { "content-type": "text/event-stream" });
        const chunk = (delta: object, extra: object = {}) => res.write(`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 1, model: "peer@deepseek-v4-flash", choices: [{ index: 0, delta, finish_reason: null }], ...extra })}\n\n`);
        chunk({ role: "assistant", content: "Hello" });
        res.write(`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 1, model: "peer@deepseek-v4-flash", choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 7, completion_tokens: 1, total_tokens: 8 } })}\n\n`);
        res.end("data: [DONE]\n\n");
      });
    });
    await new Promise<void>((done) => server!.listen(0, "127.0.0.1", done));
    const env = { AI_CREDITS_BASE_URL: `http://127.0.0.1:${(server!.address() as AddressInfo).port}/v1`, AI_CREDITS_API_KEY: "antseed_test" };
    expect(await text(cheapClient(client(says("direct")).c, env), req({ noThinking: true }))).toEqual({ said: "Hello", model: MODEL_IDS.cheap });
    expect(got).toMatchObject({ url: "/v1/chat/completions", auth: "Bearer antseed_test", body: { model: "deepseek-v4-flash", stream: true, thinking: { type: "disabled" } } });
  });
});

describe("an empty DeepSeek account while the credits work (D281)", () => {
  const ENV = { DEEPSEEK_API_KEY: "sk", AI_CREDITS_BASE_URL: "http://gateway/v1", AI_CREDITS_API_KEY: "k", TELEGRAM_BOT_TOKEN: "t", TELEGRAM_SUPPORT_CHAT_ID: "c" };
  function net(credits: () => number) {
    const telegrams: string[] = [];
    const fetcher = (async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      if (u.includes("api.telegram.org")) return telegrams.push(JSON.parse(String(init?.body)).text), new Response("{}");
      if (u === "https://api.deepseek.com/user/balance") return Response.json({ is_available: false, balance_infos: [{ currency: "USD", total_balance: "0.00" }] });
      if (u === "http://gateway/v1/chat/completions") return new Response("{}", { status: credits() });
      throw new Error(`unexpected fetch ${u}`);
    }) as typeof fetch;
    return { fetcher, telegrams };
  }
  const at = (min: number) => new Date(Date.UTC(2026, 11, 29, 12, min));

  it("doesn't pause builds, pauses them once both are empty, and starts them again when the credits work", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    const db = await createTestDb();
    let status = 200;
    const { fetcher } = net(() => status);
    expect(await pauseProvider(db, "deepseek", "Insufficient Balance", ENV, fetcher)).toBe(false);
    await runProviderChecks(db, ENV, fetcher, at(0));
    expect(await anyProviderPaused(db)).toBe(false);
    status = 402;
    expect(await probeAiCredits(ENV, fetcher)).toBe(false);
    await runProviderChecks(db, ENV, fetcher, at(10));
    expect(await anyProviderPaused(db)).toBe(true);
    status = 200;
    expect(await runProviderChecks(db, ENV, fetcher, at(20))).toEqual({ resumed: true });
    expect(await anyProviderPaused(db)).toBe(false);
  });

  it("tells the owner once when the credits are low", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const db = await createTestDb();
    const { fetcher, telegrams } = net(() => 200);
    const env = { ...ENV, AI_CREDITS_BUYER_ADDRESS: "0x1111111111111111111111111111111111111111" };
    const low = async () => ({ availableUsd: 1.2, reservedUsd: 0 });
    await runProviderChecks(db, env, fetcher, at(0), low);
    await runProviderChecks(db, env, fetcher, at(10), low);
    expect(telegrams.filter((t) => t.includes("AI credits are low, $1.20 left"))).toHaveLength(1);
  });
});

describe("a passing test call doesn't hide credits that just failed a build (D286)", () => {
  const ENV = { DEEPSEEK_API_KEY: "sk", AI_CREDITS_BASE_URL: "http://gateway/v1", AI_CREDITS_API_KEY: "k", TELEGRAM_BOT_TOKEN: "t", TELEGRAM_SUPPORT_CHAT_ID: "c" };
  const fetcher = (async (url: string | URL) => {
    const u = String(url);
    if (u.includes("api.telegram.org")) return new Response("{}");
    if (u === "https://api.deepseek.com/user/balance") return Response.json({ is_available: false, balance_infos: [{ currency: "USD", total_balance: "0.00" }] });
    // The 1-token test always passes, as a free seller's does.
    if (u === "http://gateway/v1/chat/completions") return new Response("{}", { status: 200 });
    throw new Error(`unexpected fetch ${u}`);
  }) as typeof fetch;
  const at = (min: number) => new Date(Date.UTC(2026, 11, 31, 12, min));
  afterEach(() => {
    setCreditsStateForTests({ until: 0 });
    vi.restoreAllMocks();
  });

  it("counts a failure until the quiet spell ends, or until the credits answer a whole call", () => {
    const failedAt = at(0).getTime();
    const state: CreditsState = { until: failedAt + COOLDOWN_MS };
    expect(creditsFailedRecently(failedAt + 1_000, state)).toBe(true);
    expect(creditsFailedRecently(failedAt + COOLDOWN_MS, state)).toBe(false);
    expect(creditsFailedRecently(failedAt + 1_000, { ...state, workedAt: failedAt + 500 })).toBe(false);
    expect(creditsFailedRecently(failedAt + 1_000, { ...state, workedAt: failedAt - 500 })).toBe(true);
    expect(creditsFailedRecently(failedAt, { until: 0 })).toBe(false);
  });

  it("notes when the credits answered, and when they failed", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let t = at(0).getTime();
    const state: CreditsState = { until: 0 };
    await text(withAiCredits(client(says("credits")).c, client(says("direct")).c, state, () => t));
    expect(state.workedAt).toBe(t);
    t += 1_000;
    await text(withAiCredits(client([], { after: 0, error: new ModelUnavailableError("gone") }).c, client(says("direct")).c, state, () => t));
    expect(creditsFailedRecently(t + 1, state)).toBe(true);
  });

  it("holds builds when the credits have just failed, even though their test call passes, and starts them once the quiet spell is over", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    const db = await createTestDb();
    setCreditsStateForTests({ until: Date.now() + COOLDOWN_MS });
    expect(await pauseProvider(db, "deepseek", "Insufficient Balance", ENV, fetcher)).toBe(true);
    expect(await anyProviderPaused(db)).toBe(true);
    // A failure at 12:00 keeps them held through 12:02.
    setCreditsStateForTests({ until: at(0).getTime() + COOLDOWN_MS });
    expect(await runProviderChecks(db, ENV, fetcher, at(1))).toEqual({ resumed: false });
    expect(await anyProviderPaused(db)).toBe(true);
    expect(await runProviderChecks(db, ENV, fetcher, at(10))).toEqual({ resumed: true });
    expect(await anyProviderPaused(db)).toBe(false);
  });
});
