import "server-only";

import { createAnthropic } from "@ai-sdk/anthropic";
import { createDeepSeek } from "@ai-sdk/deepseek";

import { cheapClient, strongClient } from "./ai-credits";
import { demoModel } from "./demo-model";
import { aiSdkClient, MODEL_IDS, withFallback, type ModelClient } from "./model";
import { withoutThinking } from "./vision-model";

/** The AI SDK with tier-specific G$-funded routes first when enabled and direct-provider fallback (D281); the scripted demo model when GOODBUILD_DEMO_MODEL=1 (dev only). */
export function modelClient(env: Record<string, string | undefined> = process.env, direct: ModelClient = aiSdkClient()): ModelClient {
  return env.GOODBUILD_DEMO_MODEL === "1" ? demoModel() : withFallback(strongClient(direct, env), cheapClient(direct, env));
}

/** For short image questions (visual check, upload descriptions): same routing, no DeepSeek thinking. */
export function visionClient(): ModelClient {
  if (process.env.GOODBUILD_DEMO_MODEL === "1") return demoModel();
  return aiSdkClient({ strong: createAnthropic()(MODEL_IDS.strong), cheap: withoutThinking(createDeepSeek()(MODEL_IDS.cheap)) });
}

export { runTurn, TurnBusyError, type TurnEvent, type TurnRecord, type Step } from "./runner";
