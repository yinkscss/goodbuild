import { posix } from "node:path";

import { TAILWIND_BROWSER_FILE } from "@/lib/preview-engine";

import type { TreeEntry } from "./api";

const MAX_FILES = 600;
const MAX_FILE_BYTES = 1_000_000;

/** A path GitHub and git will take, that isn't a secret file or git's own. */
export function safePath(path: string): boolean {
  if (!path || path.length > 240 || path.startsWith("/") || path.includes("\\") || path.includes("\0")) return false;
  const parts = path.split("/");
  if (parts.some((p) => p === "" || p === "." || p === ".." || p.toLowerCase() === ".git")) return false;
  if (parts.includes("node_modules")) return false;
  // Environment files hold secrets in most projects; never push them.
  if (parts.some((p) => /^\.env(rc)?(\.|$)/i.test(p))) return false;
  return true;
}

/** What the README can say about the app beyond its name. Each is left out when GoodBuild doesn't know it. */
export interface RepoFacts {
  /** The published app. */
  url?: string | null;
  /** It has a start command. */
  runs?: boolean;
  /** The app's contract on Celo mainnet. */
  contract?: { name: string; address: string } | null;
}

export function readme(name: string, facts: RepoFacts = {}): string {
  const parts = [`# ${name.replace(/\s+/g, " ").trim()}`];
  if (facts.url) parts.push(`**Try it:** ${facts.url}`);
  parts.push("Built with [GoodBuild](https://goodbuildit.xyz) and running on [Celo](https://celo.org). Edits made in GoodBuild are pushed here automatically.");
  if (facts.contract) parts.push(`## On Celo\n\n${facts.contract.name}: [\`${facts.contract.address}\`](https://celoscan.io/address/${facts.contract.address})\n\nIts code is in \`contracts/\`. It has not been audited.`);
  if (facts.runs) parts.push("## Run it on your computer\n\nYou need [Node.js](https://nodejs.org).\n\n```bash\nnpm install\nnpm run dev\n```");
  return `${parts.join("\n\n")}\n`;
}

const GITIGNORE = "node_modules\ndist\n.env\n.env.*\n.DS_Store\n";

/**
 * Two files whose names differ only in case and ending (Leaderboard.tsx, leaderboard.ts) are one name on Windows and Mac,
 * so an import without the ending finds the wrong one there. Those imports get their ending.
 */
export function exactCase(files: Record<string, string>): Record<string, string> {
  const stems = new Map<string, string[]>();
  for (const p of Object.keys(files)) {
    if (!/\.tsx?$/.test(p)) continue;
    const key = p.replace(/\.tsx?$/, "").toLowerCase();
    stems.set(key, [...(stems.get(key) ?? []), p]);
  }
  // Every file whose name clashes, by its path without the ending. For a.ts beside a.tsx the bundler takes a.ts, so that one is set last.
  const clash = new Map([...stems.values()].filter((v) => v.length > 1).flat().sort().reverse().map((p) => [p.replace(/\.tsx?$/, ""), p.slice(p.lastIndexOf("."))]));
  if (!clash.size) return files;
  return Object.fromEntries(
    Object.entries(files).map(([p, text]) => [
      p,
      /\.tsx?$/.test(p) ? text.replace(/(from\s+["'])(\.{1,2}\/[^"']+)(["'])/g, (all, before, spec: string, after) => {
        const ending = clash.get(posix.join(posix.dirname(p), spec));
        return ending ? `${before}${spec}${ending}${after}` : all;
      }) : text,
    ]),
  );
}

const VITE_CONFIG = `import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [react()] });
`;

/**
 * GoodBuild runs an app without a dev server of its own, so its files have no start command. In the repository they get
 * one, so "npm install, npm run dev" in the README is true (D266). A project that already has scripts is left alone.
 */
export function runnable(files: Record<string, string>): Record<string, string> {
  const page = files["public/index.html"];
  let pkg: { scripts?: unknown; devDependencies?: Record<string, string> };
  try {
    pkg = JSON.parse(files["package.json"] ?? "");
  } catch {
    return files;
  }
  if (!pkg || typeof pkg !== "object" || pkg.scripts || !page || files["index.html"] || files["vite.config.js"]) return files;
  const { ["public/index.html"]: _moved, ...rest } = files;
  void _moved;
  return {
    ...exactCase(rest),
    "index.html": page
      .replace("</head>", `  <script src="${TAILWIND_BROWSER_FILE.url}" integrity="${TAILWIND_BROWSER_FILE.integrity}" crossorigin="anonymous"></script>\n  </head>`)
      .replace("</body>", `  <script type="module" src="/src/main.tsx"></script>\n  </body>`),
    "vite.config.js": VITE_CONFIG,
    "package.json": `${JSON.stringify({ ...pkg, main: undefined, type: "module", scripts: { dev: "vite", build: "vite build" }, devDependencies: { ...pkg.devDependencies, "@vitejs/plugin-react": "^5.0.0", vite: "^7.0.0" } }, null, 2)}\n`,
  };
}

/** The project's files as a git tree: safe paths only, plus a README and .gitignore when the project has none. */
export function buildTree(files: Record<string, string>, projectName: string, facts: RepoFacts = {}): { tree: TreeEntry[]; skipped: string[] } {
  const skipped: string[] = [];
  const tree: TreeEntry[] = [];
  for (const [path, content] of Object.entries(runnable(files)).sort(([a], [b]) => a.localeCompare(b))) {
    if (!safePath(path) || typeof content !== "string" || Buffer.byteLength(content) > MAX_FILE_BYTES || tree.length >= MAX_FILES) {
      skipped.push(path);
      continue;
    }
    tree.push({ path, mode: "100644", type: "blob", content });
  }
  const has = (p: string) => tree.some((t) => t.path.toLowerCase() === p);
  if (!has("readme.md")) tree.push({ path: "README.md", mode: "100644", type: "blob", content: readme(projectName, { runs: tree.some((t) => t.path === "package.json" && t.content.includes('"dev"')), ...facts }) });
  if (!has(".gitignore")) tree.push({ path: ".gitignore", mode: "100644", type: "blob", content: GITIGNORE });
  return { tree, skipped };
}

/** A GitHub repository name from the project's name. */
export function repoName(projectName: string, attempt = 0): string {
  const base =
    projectName
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60)
      .replace(/-+$/g, "") || "goodbuild-app";
  return attempt === 0 ? base : `${base}-${attempt + 1}`;
}
