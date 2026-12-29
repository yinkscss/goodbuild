import "server-only";

import { createDeepSeek } from "@ai-sdk/deepseek";

import { MODEL_IDS, aiSdkClient, ModelUnavailableError, ProviderFundsError, type ModelClient, type ModelEvent, type ModelRequest } from "./model";

/**
 * GoodBuild's AI credits, bought with G$ (D281). GoodDollar's vault takes G$ on Celo and funds a wallet on AntSeed, a
 * network of independent sellers of AI models. GoodBuild runs AntSeed's own gateway next to the app (deploy/docker-compose.yml,
 * service `ai-credits`): it holds that wallet, picks a seller and speaks DeepSeek's API. So a call on the cheap model tries
 * the credits first and goes to DeepSeek directly when they can't answer. Off until both settings below are set.
 *
 * Only the operator's own wallet is involved: no user's key or G$ is touched, and what people pay for a build is unchanged.
 */

type Env = Record<string, string | undefined>;

export interface AiCreditsConfig {
  baseURL: string;
  apiKey: string;
  /** The model's name on AntSeed. */
  model: string;
}

/** AntSeed's name for DeepSeek Flash (antseed.com/docs/gateway/api, read 29 Dec 2026). */
export const DEFAULT_CREDITS_MODEL = "deepseek-v4-flash";
/** A seller that sends nothing for this long is given up on. Shorter than DeepSeek's own two minutes: there is a second way to go. */
export const CREDITS_IDLE_MS = 45_000;
/** After a failure, calls go straight to DeepSeek for this long, so an empty or broken gateway costs one slow call and not one per step. */
export const COOLDOWN_MS = 2 * 60_000;

export function aiCreditsConfig(env: Env = process.env): AiCreditsConfig | null {
  const baseURL = env.AI_CREDITS_BASE_URL?.trim().replace(/\/+$/, "");
  const apiKey = env.AI_CREDITS_API_KEY?.trim();
  return baseURL && apiKey ? { baseURL, apiKey, model: env.AI_CREDITS_MODEL?.trim() || DEFAULT_CREDITS_MODEL } : null;
}

/** Is there any way to reach the cheap model? */
export function hasCheapModel(env: Env = process.env): boolean {
  return Boolean(env.DEEPSEEK_API_KEY || aiCreditsConfig(env));
}

const hasPictures = (req: ModelRequest) => req.messages.some((m) => m.role === "user" && Array.isArray(m.content) && m.content.some((p) => p.type === "image"));

/**
 * The credits first, then DeepSeek. A call that fails before it has said anything moves over without a trace; one that
 * breaks off halfway is thrown as always (the runner repeats it) and the repeat goes to DeepSeek. Calls with pictures
 * always go to DeepSeek: whether a seller's model reads them isn't known. Usage is reported under DeepSeek's own name,
 * because a seller's spelling of it would be billed at the price for unknown models.
 */
export function withAiCredits(credits: ModelClient, direct: ModelClient, state: { until: number } = { until: 0 }, now: () => number = Date.now): ModelClient {
  return {
    async *stream(req: ModelRequest) {
      if (req.tier !== "cheap" || hasPictures(req) || now() < state.until) {
        yield* direct.stream(req);
        return;
      }
      let emitted = false;
      try {
        // One try: DeepSeek is the second one.
        for await (const event of credits.stream({ ...req, noRetries: true })) {
          emitted = true;
          yield event.type === "usage" ? ({ ...event, model: MODEL_IDS.cheap } satisfies ModelEvent) : event;
        }
        return;
      } catch (error) {
        if (req.signal?.aborted) throw error;
        state.until = now() + COOLDOWN_MS;
        const why = (error as Error).message;
        console.warn(`[ai-credits] ${emitted ? "a call broke off" : "a call failed, using DeepSeek"} (${error instanceof ProviderFundsError ? "no credits left" : why.slice(0, 200)})`);
        // Not a ProviderFundsError: that one pauses every build, and DeepSeek may still have money.
        if (emitted) throw error instanceof ProviderFundsError ? new ModelUnavailableError("The AI provider stopped halfway.") : error;
      }
      yield* direct.stream(req);
    },
  };
}

/** Shared by every client in this process, so one failure is enough. */
const cooldown = { until: 0 };

/** `direct`, with the credits in front of it when they are set up. */
export function cheapClient(direct: ModelClient, env: Env = process.env): ModelClient {
  const config = aiCreditsConfig(env);
  if (!config) return direct;
  const model = createDeepSeek({ baseURL: config.baseURL, apiKey: config.apiKey })(config.model);
  return withAiCredits(aiSdkClient({ strong: model, cheap: model }, CREDITS_IDLE_MS), direct, cooldown);
}

/** Do the credits answer? A 1-token call: true when they do, false when they are used up, null when that can't be told or they are off. */
export async function probeAiCredits(env: Env = process.env, fetcher: typeof fetch = fetch): Promise<boolean | null> {
  const config = aiCreditsConfig(env);
  if (!config) return null;
  try {
    const res = await fetcher(`${config.baseURL}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ model: config.model, max_tokens: 1, messages: [{ role: "user", content: "ok" }] }),
      signal: AbortSignal.timeout(20_000),
    });
    return res.ok ? true : res.status === 402 ? false : null;
  } catch {
    return null;
  }
}
