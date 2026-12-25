import type { Step } from "../../acceptance";
import { gd, publisher } from "../app-contracts";
import { custodyTests, type CustodyCase } from "../app-safety-tests";
import type { DailyBuild, QuestType } from "../types";

import { artFiles } from "./art";
import { CONTEXT_FILE } from "./contracts";
import { KIT, KIT_CSS } from "./kit";
import { FONT_VERSION, FONTS, type FontName, type Look } from "./looks";
import { CONNECT } from "./looks-connect";
import { GROW } from "./looks-grow";
import { MOVE } from "./looks-move";
import { OWN } from "./looks-own";
import { PLAY } from "./looks-play";
import { SHIP } from "./looks-ship";
import { LAUNCH, SHOW } from "./looks-show";
import { layoutOf } from "./parts";
import { SCENES, SCENE_CSS, type SceneName } from "./scenes";

export interface StudioProduct {
  day: number;
  id: string;
  quest: QuestType;
  level: 1 | 2 | 3;
  name: string;
  heading: string;
  tagline: string;
  mission: string;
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

/** Every app's page design, by app id. */
export const LOOKS: Record<string, Look> = { ...SHIP, ...OWN, ...PLAY, ...MOVE, ...CONNECT, ...GROW, ...SHOW, ...LAUNCH };

const family = (name: FontName) => name[0].toUpperCase() + name.slice(1) + " App";

/** The app's own colours and fonts. The fonts come from a pinned address and swap in; until then, and offline, the phone's own fonts show. */
function theme(look: Look) {
  const used = [...new Set([look.font, ...(look.text ? [look.text] : [])])];
  const faces = used.flatMap((name) => {
    const [pack, weights] = FONTS[name];
    return weights.map((w) => `@font-face { font-family: "${family(name)}"; font-weight: ${w}; font-display: swap; src: url(https://cdn.jsdelivr.net/npm/@fontsource/${pack}@${FONT_VERSION}/files/${pack}-latin-${w}-normal.woff2) format("woff2"); }`);
  });
  const stack = (name?: FontName) => name ? `"${family(name)}", ${FONTS[name][2]}` : `"Avenir Next", "Segoe UI", system-ui, sans-serif`;
  const dark = parseInt(look.panel.slice(1, 3), 16) + parseInt(look.panel.slice(3, 5), 16) * 2 + parseInt(look.panel.slice(5, 7), 16) < 512;
  return `:root { color-scheme: ${dark ? "dark" : "light"}; --accent: ${look.accent}; --on: ${look.on}; --link: ${look.link ?? "var(--accent)"}; --canvas: ${look.canvas}; --panel: ${look.panel}; --tint: ${look.tint}; --ink: ${look.ink}; --muted: ${look.muted}; --spark: ${look.spark}; --display: ${stack(look.font)}; --text: ${stack(look.text)}; }\n${faces.join("\n")}\n`;
}

const KIT_NAMES = ["DAY", "G", "P", "T", "day", "gd", "left", "many", "none", "same", "who", "SendLink", "Pic"];

export function studioApp(p: StudioProduct): DailyBuild {
  const look = LOOKS[p.id];
  if (!look) throw new Error(`${p.id} needs a page design in looks.ts`);
  const picked = p.solidity.includes("uint256 pick) external view returns (Look memory");
  const paged = picked || p.solidity.includes("uint256 back) external view returns (Look memory");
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
const load = (user: Address${paged ? ", at: bigint" : ""}) => publicClient.readContract({ address: address!, abi: ${p.contractName}Abi, functionName: "look", args: [user${paged ? ", at" : ""}], authorizationList: undefined });
type Data = Awaited<ReturnType<typeof load>>;
${body.trim()}

export const product: Product<Data> = { address, abi: ${p.contractName}Abi, icon: ${p.icon}, load, sample, view,${picked ? " picked: true," : ""}
  layout: ${JSON.stringify(layoutOf(look.layout))},
  how: ${JSON.stringify(p.how, null, 2)} };
`,
      "src/App.tsx": `import { product } from "./product/app";
import { Studio } from "./studio/kit";

export default function App() {
  return <Studio product={product} />;
}
`,
      [css]: `${theme(look)}${KIT_CSS}${p.scenes?.length ? SCENE_CSS : ""}${p.css ? p.css + "\n" : ""}${look.css}\n`,
      ...CONTEXT_FILE,
      ...artFiles(p.id, look.alt),
      [`contracts/${p.contractName}.sol`]: p.solidity,
      [`contracts/test/${p.contractName}.t.sol`]: custodyTests(p.contractName, { owner: `assertEq(app.publisher(), address(this), "the wallet passed in is the publisher");`, ...p.safety }),
      "contracts/deploy.json": JSON.stringify({ contracts: [{ name: p.contractName, args: { gd_: gd, publisher_: publisher } }] }, null, 2),
    },
    slots: [
      slot("name", "App name", p.name, "Replace only NAME with a short name for this app.", copy),
      slot("heading", "Main headline", p.heading, "Replace only HEADING with a short headline for the same app.", copy),
      slot("intro", "Intro line", p.tagline, "Replace only INTRO with one sentence for the same app. Keep what it says about money and rules true.", copy),
      slot("accent", "Accent colour", look.accent, "Replace only --accent with a colour giving at least 4.5:1 against --on, which is written on it" + (look.link ? "." : ", and against --canvas and --panel."), css),
    ],
    acceptance: [
      { name: "Visitors can see and share the app before it is live", needs: "local", steps: local },
      { name: p.main.done + ", confirmed on Celo", needs: "deployed", steps: deployed },
    ],
  };
}
