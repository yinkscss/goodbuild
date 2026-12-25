import type { DailyBuild } from "@/server/agent/daily-builds/types";

import { NAME_SLOT } from "./names";
import { isContractFile } from "./source";

/**
 * Applying a person's changes to a finished daily product, in code (D206). Every product keeps what a slot changes as a
 * constant or a CSS token in the slot's own file, so the person's words replace it directly: no AI call, a few
 * milliseconds. The name is done by `rename.ts`. Only what code can't apply (a colour that isn't a hex, a list that
 * isn't three labels, a question over its byte limit) goes to a small AI rewrite of that one value, and that call never
 * sees or returns a file. Nothing here can write under `contracts/` except the one poll question that lives in a
 * contract's constructor (day 3), and that is replaced by this code, from a checked string, before the source is hashed.
 */

/** Where each text slot's value lives: the constant a product's slot file exports. The same names in all 28 products. */
export const SLOT_CONSTANT: Record<string, string> = { heading: "HEADING", intro: "INTRO", theme: "SUBJECT", question: "QUESTION", options: "OPTIONS" };
/** The CSS custom property a product's accent slot changes: games use `--signal`, apps `--accent`. */
export const accentToken = (build: Pick<DailyBuild, "kind">) => (build.kind === "game" ? "--signal" : "--accent");

export interface SlotOutcome {
  key: string;
  how: "code" | "ai" | "kept";
  note?: string;
}
export interface EditResult {
  files: Record<string, string>;
  outcomes: SlotOutcome[];
  /** Slots code couldn't apply as typed. */
  needsAi: Array<{ key: string; reason: string }>;
}

type Slotted = Pick<DailyBuild, "kind" | "slots">;

/** The slots a person really changed: not the name (rename.ts), not empty, not the default. */
export function changedSlots<T extends Pick<DailyBuild, "slots">>(build: T, changes: Record<string, string>) {
  return build.slots.filter((s) => s.key !== NAME_SLOT && typeof changes[s.key] === "string" && changes[s.key].trim() && changes[s.key].trim() !== s.default);
}

/** A UTF-16 half with no partner. JSON.stringify writes it as a `\udXXX` escape, which solc refuses in the poll's literal. */
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/** One line of plain text: no control characters, line separators or broken characters, single spaces, trimmed. */
export function cleanText(value: string, max = 200): string {
  return value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ").replace(LONE_SURROGATE, " ").replace(/\s+/g, " ").trim().slice(0, max).replace(LONE_SURROGATE, "");
}

/** Replaces `export const NAME = <value>;` (one line, optionally `as const`) with the literal. Null when the file has no such line. */
export function setConstant(source: string, name: string, literal: string): string | null {
  const line = new RegExp(`^(export const ${name}\\b[^=\\n]*=\\s*)(.*?)(\\s+as const)?;[ \\t]*$`, "m");
  if (!line.test(source)) return null;
  return source.replace(line, (_m, head: string, _old: string, as: string | undefined) => `${head}${literal}${as ?? ""};`);
}

const QUESTION_LITERAL = /(createPoll\(\s*unicode)"(?:\\.|[^"\\\n])*"/;
/** The ballot question inside a poll contract's constructor (day 3). Replaced as an escaped literal, never spliced as code. */
export function setQuestionLiteral(source: string, question: string): string | null {
  if (!QUESTION_LITERAL.test(source)) return null;
  return source.replace(QUESTION_LITERAL, (_m, head: string) => `${head}${JSON.stringify(question)}`);
}

/** Three distinct, short labels from what was typed: split on "·" first (the sentence's own separator), then ";" or ",". */
export function parseOptions(value: string): string[] | null {
  for (const sep of [/\s*·\s*/, /\s*[;,|\n]\s*/]) {
    const parts = value.split(sep).map((p) => cleanText(p, 40)).filter(Boolean);
    if (parts.length === 3 && new Set(parts.map((p) => p.toLowerCase())).size === 3) return parts;
  }
  return null;
}

// ------------------------------------------------------------------ colour

const hexOf = (v: string): string | null => {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return `#${h.toLowerCase()}`;
};
const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const toHsl = (hex: string): [number, number, number] => {
  const [r, g, b] = rgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
};
const fromHsl = (h: number, s: number, l: number) => {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
};

/**
 * Keeps the product's designed contrast: an app's accent carries white text and sits on white, so it must reach 4.5:1
 * against white (darkened until it does); a game's signal colour carries the product's dark ink (lightened until it does).
 */
export function accessibleAccent(hex: string, kind: "game" | "app", ink = "#101418"): string {
  const against = kind === "app" ? "#ffffff" : ink;
  const [h, s, l0] = toHsl(hex);
  let l = l0;
  let out = hex;
  for (let i = 0; i < 40 && contrast(out, against) < 4.5; i++) {
    l = kind === "app" ? Math.max(0, l - 0.02) : Math.min(1, l + 0.02);
    out = fromHsl(h, s, l);
  }
  return out;
}

/**
 * A quest app (D265) names the colour written on its accent, `--on`, which can be dark. The new accent is moved away from
 * it until both read well, and away from the page too when links use the accent.
 */
function studioAccent(hex: string, root: string): string {
  const token = (name: string) => new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, "i").exec(root)?.[1];
  const on = token("on")!;
  const against = [on, ...(/--link:\s*var\(--accent\)/.test(root) ? [token("canvas"), token("panel")] : [])].filter((c) => c !== undefined);
  const step = contrast(on, "#ffffff") < contrast(on, "#000000") ? -0.02 : 0.02;
  const [h, s, l0] = toHsl(hex);
  let out = hex;
  for (let l = l0 + step; against.some((c) => contrast(out, c) < 4.5) && l > -0.02 && l < 1.02; l += step) out = fromHsl(h, s, Math.min(1, Math.max(0, l)));
  return out;
}

function setAccent(build: Pick<DailyBuild, "kind">, css: string, value: string): string | null {
  const hex = hexOf(value);
  if (!hex) return null;
  const root = /:root\s*\{[^}]*\}/.exec(css)?.[0] ?? "";
  if (build.kind === "app" && /--on:\s*#[0-9a-f]{6}/i.test(root)) {
    // Only the app's own accent. A part of the page with its own pair of colours keeps that pair.
    const next = root.replace(/(--accent:\s*)#[0-9a-f]{3,8}/i, (_, head: string) => head + studioAccent(hex, root));
    return next.includes("--accent:") ? css.replace(root, () => next) : null;
  }
  const token = accentToken(build);
  const ink = /--ink:\s*(#[0-9a-f]{6})/i.exec(css)?.[1];
  const next = accessibleAccent(hex, build.kind, ink);
  const declaration = new RegExp(`(${token}:\\s*)#[0-9a-fA-F]{3,8}(\\s*;)`, "g");
  let found = false;
  const out = css.replace(declaration, (m, head: string, tail: string) => {
    found = true;
    return `${head}${next}${tail}`;
  });
  return found ? out : null;
}

// ------------------------------------------------------------------ one slot

/** Applies one slot's value to the files. Null when the value or the product's file doesn't fit; the files are then unchanged. */
export function applyValue(build: Slotted, files: Record<string, string>, slotFiles: Record<string, string>, key: string, raw: string): Record<string, string> | null {
  const slot = build.slots.find((s) => s.key === key);
  if (!slot || key === NAME_SLOT) return null;
  const paths = slot.files.map((p) => slotFiles[p] ?? p);
  const out = { ...files };
  const edit = (path: string | undefined, fn: (text: string) => string | null): boolean => {
    if (!path || out[path] === undefined || isContractFile(path)) return false;
    const next = fn(out[path]);
    if (next === null) return false;
    out[path] = next;
    return true;
  };

  if (key === "accent") return edit(paths.find((p) => p.endsWith(".css")), (css) => setAccent(build, css, raw)) ? out : null;

  const constant = SLOT_CONSTANT[key];
  if (!constant) return null;
  const source = paths.find((p) => !p.endsWith(".css") && !isContractFile(p));

  if (key === "options") {
    const labels = parseOptions(raw);
    return labels && edit(source, (t) => setConstant(t, constant, JSON.stringify(labels))) ? out : null;
  }
  const text = cleanText(raw, key === "question" ? 280 : 200);
  if (!text || (key === "question" && Buffer.byteLength(text) > 280)) return null;
  if (!edit(source, (t) => setConstant(t, constant, JSON.stringify(text)))) return null;
  if (key === "question") {
    // The same question is in the contract's constructor. This is the only write under contracts/, and it is made here.
    const sol = paths.find((p) => p.endsWith(".sol"));
    if (sol) {
      const next = out[sol] === undefined ? null : setQuestionLiteral(out[sol], text);
      if (next === null) return null;
      out[sol] = next;
    }
  }
  return out;
}

/** Everything code can apply for the slots a person changed. The rest comes back in `needsAi`. */
export function applyDeterministic(build: Slotted, files: Record<string, string>, slotFiles: Record<string, string>, changes: Record<string, string>): EditResult {
  let current = files;
  const outcomes: SlotOutcome[] = [];
  const needsAi: EditResult["needsAi"] = [];
  for (const slot of changedSlots(build, changes)) {
    const next = applyValue(build, current, slotFiles, slot.key, changes[slot.key]);
    if (next) {
      current = next;
      outcomes.push({ key: slot.key, how: "code" });
    } else needsAi.push({ key: slot.key, reason: "doesn't fit as typed" });
  }
  return { files: current, outcomes, needsAi };
}
