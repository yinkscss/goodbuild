import { SCORES_RULE_JSON } from "../kits/game-2d";

import { ARCADE, BOARD, CHROME } from "./shell-chrome";
import { BASE_CSS } from "./shell-css";
import { ENDLESS } from "./shell-endless";
import { FX } from "./shell-fx";
import type { DailyBuild } from "./types";

/**
 * Daily games v2 (D200). Every game shares one immersive shell (full-screen stage, overlaid HUD,
 * designed title screen, pause, game over with the board, leaderboard sheet, difficulty for versus
 * games) and src/play/fx.ts (particles, shake, sound, music, haptics). Each game brings its own world:
 * an engine, a title illustration and its CSS.
 */
type Art = {
  /** surface (page behind the game), paper (panels), ink (text on paper), muted (secondary text), accent. */
  colors: [surface: string, paper: string, ink: string, muted: string, accent: string];
  /** Display font stack for the logo and numbers. */
  font: string;
  css: string;
  /** src/play/title.tsx: export function TitleArt() returning an SVG. Use var(--signal) so the accent shows. */
  title: string;
};

type GameSpec = {
  id: string;
  day: DailyBuild["day"];
  name: string;
  tagline: string;
  place: string;
  how: [string, string, string];
  subject: { label: string; value: string; prompt: string };
  art: Art;
  engine: string;
  extraFiles?: DailyBuild["files"];
  /** Easy, Medium and Hard on the title screen (versus games). */
  levels?: boolean;
  pauseTitle?: string;
  powerUps?: { name: string; text: string }[];
  /** Goes on until you lose, with stages and power-ups (D274): adds src/play/endless.ts for the engine to use. */
  endless?: boolean;
  /** Slots between the theme slot and the accent slot. */
  extraSlots?: DailyBuild["slots"];
  acceptance?: DailyBuild["acceptance"];
} & ({ mode: "arcade" } | { mode: "board"; style: "puzzle" | "turns" });

export const IDENTITY = "src/play/identity.ts";
const CSS_PATH = "src/styles.css";

export function createGame(spec: GameSpec): DailyBuild {
  const { id, day, name, tagline, place, how, subject, art } = spec;
  const [surface, paper, ink, muted, accent] = art.colors;
  const pauseTitle = spec.pauseTitle ?? "Paused";
  const identity: [string, unknown][] = [
    ["GAME_NAME", name], ["TAGLINE", tagline], ["PLACE", place], ["HOW", how],
    ["SUBJECT", subject.value], ["SUBJECT_LABEL", subject.label], ["GAME_ID", id],
    ["LEVELS", Boolean(spec.levels)], ["PAUSE_TITLE", pauseTitle], ["POWER_UPS", spec.powerUps ?? []],
  ];
  return {
    id, day, kind: "game", name, tagline, kits: ["game-2d"],
    title: { from: "./play/identity", name: "GAME_NAME" },
    files: {
      "src/App.tsx": spec.mode === "arcade" ? ARCADE : BOARD.replace("__STYLE__", JSON.stringify(spec.style)),
      [IDENTITY]: identity.map(([key, value]) => "export const " + key + (key === "GAME_ID" ? ": string" : "") + " = " + JSON.stringify(value) + ";").join("\n") + "\n",
      [CSS_PATH]: `body { background: ${surface}; }
.daily {
  --surface: ${surface};
  --paper: ${paper};
  --ink: ${ink};
  --muted: ${muted};
  --signal: ${accent};
  --heading: ${art.font};
}
` + BASE_CSS + art.css,
      "src/play/chrome.tsx": CHROME,
      "src/play/fx.ts": FX,
      "src/play/title.tsx": art.title,
      "src/play/random.ts": RANDOM,
      [spec.mode === "arcade" ? "src/play/engine.ts" : "src/play/engine.tsx"]: spec.engine,
      "src/lib/dataRules.json": '{ "collections": { ' + SCORES_RULE_JSON + " } }\n",
      ...(spec.mode === "arcade" ? { "src/play/arcade.ts": ARCADE_TYPES } : {}),
      ...(spec.endless ? { "src/play/endless.ts": ENDLESS } : {}),
      ...spec.extraFiles,
    },
    slots: [
      { key: "name", label: "Game name", default: name, prompt: "Set GAME_NAME to the requested title. Preserve GAME_ID so scores stay attached.", files: [IDENTITY] },
      { key: "theme", label: subject.label, default: subject.value, prompt: subject.prompt, files: [IDENTITY] },
      ...(spec.extraSlots ?? []),
      { key: "accent", label: "Accent colour", default: accent, prompt: "Edit only --signal. Keep at least 4.5:1 contrast for the dark ink on that colour and preserve all game-state colours.", files: [CSS_PATH] },
    ],
    acceptance: spec.acceptance ?? [
      { name: "Open the rules from the title screen", needs: "local", steps: [
        { expect: { role: "button", name: "Play" } },
        { click: { role: "button", name: "How to play" } },
        { expect: { role: "region", name: "How to play" } },
        { expect: { text: how[0] } },
      ] },
      { name: "Play, pause by keyboard, mute and resume", needs: "local", steps: [
        { click: { role: "button", name: "Play" } },
        { expect: { role: "button", name: "Pause" } },
        { press: "Escape" },
        { expect: { role: "heading", name: pauseTitle } },
        { click: { role: "button", name: "Mute sound" } },
        { expect: { role: "button", name: "Unmute sound" } },
        { click: { role: "button", name: "Resume" } },
        { expect: { role: "button", name: "Pause" } },
      ] },
    ],
  };
}

const RANDOM = String.raw`import { checkSeed } from "../game/probe";

export function randomSource() {
  const seed = checkSeed();
  if (seed === undefined) return Math.random;
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function shuffled<T>(values: readonly T[], random = randomSource()): T[] {
  const copy = [...values];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
`;

const ARCADE_TYPES = String.raw`export type { GameInput } from "../game/GameCanvas";
export type { GameCatalogue } from "../game/probe";
export type { Fx, Song } from "./fx";

/** A power-up that is working now. left counts down in seconds, or is Infinity until it is used. */
export type ActivePower = { id: string; name: string; color: string; icon: string; left: number };

/** The fields every arcade run has: the shell reads score, detail, over and powers, the probe reads x, y and speed. */
export function run(x: number, y: number, detail: string) {
  return { x, y, t: 0, speed: 0, score: 0, detail, over: "", powers: [] as ActivePower[] };
}
`;
