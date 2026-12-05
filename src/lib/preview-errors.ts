/** A runtime or compile error the Sandpack preview reported. */
export interface PreviewError {
  title: string;
  message: string;
  path?: string;
  line?: number;
}

/** Text a build tool or the browser prints about a failure ("Missing BellJara683Abi export"), which is never a name (D211). */
export function looksLikeDiagnostic(text: string): boolean {
  return /\b(missing|failed|cannot|can't|undefined|exception|unexpected|not defined|not found)\b/i.test(text) || /\bAbi\b|[A-Za-z0-9](Abi|Address)\b/.test(text);
}

/** Marks prompts GoodBuild sent by itself, so an auto-fix never triggers another one. */
export const AUTO_FIX_LEAD = "Automatic check:";

/** How the "Fix it for me" prompt for a preview crash starts (D175: the server recognises it from old clients). */
export const PREVIEW_ERROR_LEAD = "The preview shows this error";

/** Bundler, CDN and network hiccups: not the app's fault, so never auto-fixed. */
export function isInfraError(e: Pick<PreviewError, "title" | "message">): boolean {
  return /timed? ?out|TIME_OUT|Failed to fetch|NetworkError|Could not fetch|ERR_CONNECTION|ECONN|Couldn't connect|dependency.*(fetch|download)|npm registry/i.test(`${e.title} ${e.message}`);
}

/** The prompt that asks the agent to fix a preview error (by the user's button, or automatically). */
export function previewFixPrompt(e: PreviewError, automatic: boolean): string {
  const where = e.path ? ` in ${e.path.replace(/^\//, "")}${e.line ? `:${e.line}` : ""}` : "";
  const lead = automatic ? `${AUTO_FIX_LEAD} the preview showed this error${where} right after the last build. Fix it:` : `${PREVIEW_ERROR_LEAD}${where}. Fix it:`;
  return `${lead}\n${e.title}\n${e.message}`.slice(0, 3000);
}

/**
 * Auto-fix policy (P17): only for the version the last turn in this browser just built, only
 * once per version, never for a version an auto-fix built, never for infrastructure errors.
 */
export function shouldAutoFix(args: { error: PreviewError; version: number; eligibleVersion: number | null; running: boolean }): boolean {
  return !args.running && args.eligibleVersion !== null && args.eligibleVersion === args.version && !isInfraError(args.error);
}

/** What "Try fix" sends after a build with errors left. */
export const FIX_PROMPT = "Fix the remaining errors from the last build.";

/** What Continue sends after a build paused for credits (D138): pick up from the saved draft, don't start over. */
export const CONTINUE_PROMPT = "Continue the last build from where it paused: the files it wrote are saved. Finish what the plan still needs, then fix the errors the checks report. Don't start over.";
