import "server-only";

import { createAnthropic } from "@ai-sdk/anthropic";
import { createDeepSeek } from "@ai-sdk/deepseek";

import { cheapClient, strongClient, claudeCreditsConfig } from "./ai-credits";
import { demoModel } from "./demo-model";
import { aiSdkClient, MODEL_IDS, withFallback, ModelUnavailableError, type ModelClient } from "./model";
import { withoutThinking } from "./vision-model";

/** The AI SDK with tier-specific G$-funded routes first when enabled and direct-provider fallback (D281); the scripted demo model when GOODBUILD_DEMO_MODEL=1 (dev only). */
export function modelClient(env: Record<string, string | undefined> = process.env, direct: ModelClient = aiSdkClient()): ModelClient {
  const advancedReady = Boolean(claudeCreditsConfig("sonnet", env));
  const strong = strongClient(direct, env);
  const auto = env.GOODBUILD_DEMO_MODEL === "1" ? demoModel() : withFallback(strong, cheapClient(direct, env));
  return { async *stream(req) {
    if (!req.strictClaude) { yield* auto.stream(req); return; }
    if (!advancedReady || !claudeCreditsConfig("sonnet", env)) throw new ModelUnavailableError("Advanced is temporarily unavailable. Select Auto or Fast for another request.");
    yield* strong.stream(req);
  } };
}

/** For short image questions (visual check, upload descriptions): same routing, no DeepSeek thinking. */
export function visionClient(): ModelClient {
  if (process.env.GOODBUILD_DEMO_MODEL === "1") return demoModel();
  return aiSdkClient({ strong: createAnthropic()(MODEL_IDS.strong), cheap: withoutThinking(createDeepSeek()(MODEL_IDS.cheap)) });
}

export { runTurn, TurnBusyError, type TurnEvent, type TurnRecord, type Step } from "./runner";
