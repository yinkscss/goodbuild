import type { Step } from "../../acceptance";
import { gd, publisher } from "../app-contracts";
import { custodyTests, type CustodyCase } from "../app-safety-tests";
import type { DailyBuild, QuestType } from "../types";

import { CONTEXT_FILE } from "./contracts";
import { KIT, KIT_CSS } from "./kit";
import { SCENES, SCENE_CSS, type SceneName } from "./scenes";

const FONTS = {
  round: "'Arial Rounded MT Bold', 'Nunito', 'Trebuchet MS', sans-serif",
  serif: "Georgia, 'Times New Roman', serif",
  poster: "Impact, 'Arial Narrow Bold', 'Haettenschweiler', sans-serif",
  mono: "ui-monospace, 'SF Mono', Menlo, monospace",
  plain: "'Avenir Next', 'Segoe UI', system-ui, sans-serif",
  slab: "Rockwell, 'Roboto Slab', 'Courier New', serif",
};

export interface StudioProduct {
  day: number;
  id: string;
  quest: QuestType;
  level: 1 | 2 | 3;
  name: string;
  heading: string;
  tagline: string;
  mission: string;
  /** A dark accent; the canvas and tint are mixed from it, so text stays readable on both. */
  accent: string;
  spark: string;
  font: keyof typeof FONTS;
  /** A lucide icon name. */
  icon: string;
  scenes?: SceneName[];
  /** Extra imports for the product file, one per line. */
  imports?: string;
  css?: string;
  contractName: string;
  solidity: string;
  how: string[];
  /** The product file's own code: `const sample: Data = …` and `function view(ctx: Ctx<Data>): View`. */
  code: string;
  safety: CustodyCase;
  /** `first` fills a field on the page itself before the button is tapped. */
  main: { first?: [label: string, value: string]; act: string; done: string; fields?: [label: string, value: string][] };
}

/** `share` of the accent on white, as a hex colour. */
function mix(accent: string, share: number) {
  return "#" + accent.slice(1).match(/.{2}/g)!.map((c) => Math.round(255 - (255 - parseInt(c, 16)) * share).toString(16).padStart(2, "0")).join("");
}

const KIT_NAMES = ["DAY", "G", "P", "T", "day", "gd", "left", "many", "none", "same", "who", "SendLink"];

export function studioApp(p: StudioProduct): DailyBuild {
  const copy = "src/product/copy.ts";
  const css = "src/styles.css";
  const scenes = (p.scenes ?? []).map((name) => SCENES[name]).join("");
  const body = p.code;
  const uses = (name: string) => new RegExp(`(?<![\\w.$])${name}\\b`).test(body);
  const local: Step[] = [
    { expect: { role: "heading", name: p.heading } },
    { expect: { role: "button", name: "Share link" } },
    { expect: { text: "Example data." } },
  ];
  const deployed: Step[] = [
    { expect: { testid: "live-metric" } },
    { expect: { role: "button", name: "Connect wallet" } },
    { connectWallet: true },
    ...(p.main.first ? [{ fill: { label: p.main.first[0] }, value: p.main.first[1] }] : []),
    { click: { role: "button", name: p.main.act } },
    ...(p.main.fields ?? []).map(([label, value]) => ({ fill: { label }, value })),
    { click: { role: "button", name: "Confirm in wallet" } },
    { expect: { role: "heading", name: p.main.done } },
    { expect: { role: "link", name: "View receipt" } },
  ];
  const slot = (key: string, label: string, value: string, prompt: string, file: string) => ({ key, label, default: value, prompt, files: [file] });
  return {
    id: p.id, day: p.day, name: p.name, tagline: p.tagline, kind: "app", kits: [],
    quest: p.quest, mission: p.mission, level: p.level,
    title: { from: "./product/copy", name: "NAME" },
    sentence: "An app called {name}: “{heading}” {intro} In {accent}.",
    files: {
      [copy]: Object.entries({ NAME: p.name, HEADING: p.heading, INTRO: p.tagline }).map(([k, v]) => `export const ${k} = ${JSON.stringify(v)};`).join("\n") + "\n",
      "src/studio/kit.tsx": KIT,
      ...(scenes ? { "src/studio/scenes.tsx": (scenes.includes("ReactNode") ? 'import type { ReactNode } from "react";\n' : "") + scenes } : {}),
      "src/product/app.tsx": `import type { Address } from "viem";
import { ${p.icon} } from "lucide-react";
${p.imports ? p.imports.trim() + "\n" : ""}import { ${p.contractName}Abi, ${p.contractName}Address } from "../contracts";
import { chain, publicClient } from "../lib/chain";
import { ${[...KIT_NAMES.filter(uses), ...["Act", "Card", "Form"].filter(uses).map((t) => "type " + t), "type Ctx", "type Product", "type View"].join(", ")} } from "../studio/kit";
${p.scenes?.length ? `import { ${p.scenes.join(", ")} } from "../studio/scenes";\n` : ""}
const address = ${p.contractName}Address[chain.id];
const load = (user: Address) => publicClient.readContract({ address: address!, abi: ${p.contractName}Abi, functionName: "look", args: [user], authorizationList: undefined });
type Data = Awaited<ReturnType<typeof load>>;
${body.trim()}

export const product: Product<Data> = { address, abi: ${p.contractName}Abi, icon: ${p.icon}, load, sample, view,
  how: ${JSON.stringify(p.how, null, 2)} };
`,
      "src/App.tsx": `import { product } from "./product/app";
import { Studio } from "./studio/kit";

export default function App() {
  return <Studio product={product} />;
}
`,
      [css]: `:root { --accent: ${p.accent}; --canvas: ${mix(p.accent, 0.05)}; --tint: ${mix(p.accent, 0.14)}; --spark: ${p.spark}; --display: ${FONTS[p.font]}; }\n${KIT_CSS}${p.scenes?.length ? SCENE_CSS : ""}${p.css ?? ""}`,
      ...CONTEXT_FILE,
      [`contracts/${p.contractName}.sol`]: p.solidity,
      [`contracts/test/${p.contractName}.t.sol`]: custodyTests(p.contractName, { owner: `assertEq(app.publisher(), address(this), "the wallet passed in is the publisher");`, ...p.safety }),
      "contracts/deploy.json": JSON.stringify({ contracts: [{ name: p.contractName, args: { gd_: gd, publisher_: publisher } }] }, null, 2),
    },
    slots: [
      slot("name", "App name", p.name, "Replace only NAME with a short name for this app.", copy),
      slot("heading", "Main headline", p.heading, "Replace only HEADING with a short headline for the same app.", copy),
      slot("intro", "Intro line", p.tagline, "Replace only INTRO with one sentence for the same app. Keep what it says about money and rules true.", copy),
      slot("accent", "Accent colour", p.accent, "Replace only --accent with a dark colour giving at least 4.5:1 against white, --canvas and --tint.", css),
    ],
    acceptance: [
      { name: "Visitors can see and share the app before it is live", needs: "local", steps: local },
      { name: p.main.done + ", confirmed on Celo", needs: "deployed", steps: deployed },
    ],
  };
}
