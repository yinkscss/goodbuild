import type { DailyBuild } from "@/server/agent/daily-builds/types";

import type { GeneratedName } from "./names";

/**
 * Giving a daily product its own name (D202). The name is a plain text change; the contract is a rename that has to
 * reach every place the old name is used and nowhere else: the `contract` declaration, its imports, its tests, the
 * deploy manifest and the front end's generated imports (`XAbi`, `XAddress`). Names are matched as whole identifiers
 * by a small scanner, never as substrings, so `ClassPoll` never touches `ClassPollFactory` or `MyClassPoll`.
 */

const MANIFEST = "contracts/deploy.json";
/** What may follow a contract name to make another identifier that is still ours: the module's `Abi`/`Address`, a test. */
const SUFFIXES = ["", "Abi", "Address", "Test"] as const;

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Solidity: identifiers outside strings (comments too, so the notes stay right). An import path's file name follows the rename. */
export function renameInSolidity(source: string, from: string, to: string): string {
  const token = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|(?:unicode|hex)?"(?:\\.|[^"\\\n])*"|(?:unicode|hex)?'(?:\\.|[^'\\\n])*'|[A-Za-z_$][\w$]*|[\s\S]/g;
  const file = new RegExp(`(^|/)${escapeRegExp(from)}(\\.t)?\\.sol$`);
  let inImport = false;
  return source.replace(token, (t) => {
    if (t.startsWith("//") || t.startsWith("/*")) return renameIdentifiers(t, from, to);
    if (t.endsWith('"') || t.endsWith("'")) {
      // Only an import's path is code; every other string is text the contract shows or stores.
      if (!inImport || /^(?:unicode|hex)/.test(t)) return t;
      const q = t[0];
      const path = t.slice(1, -1);
      return `${q}${path.replace(file, (_m, slash: string, test: string | undefined) => `${slash}${to}${test ?? ""}.sol`)}${q}`;
    }
    if (/^[A-Za-z_$]/.test(t)) {
      if (t === "import") inImport = true;
      return renameIdentifier(t, from, to);
    }
    if (t === ";") inImport = false;
    return t;
  });
}

function renameIdentifier(id: string, from: string, to: string): string {
  for (const suffix of SUFFIXES) if (id === from + suffix) return to + suffix;
  return id;
}

/** Every whole identifier in a text, wherever it sits: for the app's TypeScript, where the name is also in strings and notes. */
export function renameIdentifiers(source: string, from: string, to: string): string {
  const all = /[A-Za-z_$][\w$]*/g;
  return source.replace(all, (id) => renameIdentifier(id, from, to));
}

/** The deploy manifest: names parsed as data, and `${Name.address}` references inside the arguments. */
export function renameInManifest(source: string, from: string, to: string): string {
  let json: { contracts?: Array<{ name?: string; args?: unknown }> };
  try {
    json = JSON.parse(source);
  } catch {
    return source;
  }
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return v.replace(/\$\{([A-Za-z_$][\w$]*)\.address\}/g, (m, n: string) => (n === from ? `\${${to}.address}` : m));
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  for (const c of json.contracts ?? []) {
    if (c.name === from) c.name = to;
    if (c.args) c.args = walk(c.args);
  }
  return JSON.stringify(json, null, 2);
}

/** The path of a contract's own files follows its name: `contracts/X.sol` and `contracts/test/X.t.sol`. */
export function renamePath(path: string, from: string, to: string): string {
  return path.replace(new RegExp(`(^|/)${escapeRegExp(from)}(\\.t\\.sol|\\.sol|\\.ts)$`), (_m, slash: string, ext: string) => `${slash}${to}${ext}`);
}

/** Renames one contract across a project's files. Files other than Solidity, TypeScript and the manifest are left as they are. */
export function renameContract(files: Record<string, string>, from: string, to: string): Record<string, string> {
  if (from === to) return { ...files };
  const out: Record<string, string> = {};
  for (const [path, text] of Object.entries(files)) {
    let next = text;
    if (path.endsWith(".sol")) next = renameInSolidity(text, from, to);
    else if (path === MANIFEST) next = renameInManifest(text, from, to);
    else if (/\.(?:tsx?|jsx?)$/.test(path)) next = renameIdentifiers(text, from, to);
    out[renamePath(path, from, to)] = next;
  }
  return out;
}

/** The contracts a manifest deploys. */
export function manifestContracts(files: Record<string, string>): string[] {
  try {
    const json = JSON.parse(files[MANIFEST] ?? "") as { contracts?: Array<{ name?: string }> };
    return (json.contracts ?? []).map((c) => c.name).filter((n): n is string => typeof n === "string");
  } catch {
    return [];
  }
}

/** The product's name as a quoted literal in its text, which is how every product's copy keeps it. */
function renameLiteral(files: Record<string, string>, from: string, to: string): Record<string, string> {
  const literal = JSON.stringify(from);
  const next = JSON.stringify(to);
  return Object.fromEntries(Object.entries(files).map(([p, text]) => [p, p.endsWith(".sol") || !text.includes(literal) ? text : text.split(literal).join(next)]));
}

/**
 * The NFT products pass their token's name to `CampusCredential("Studio Night Ticket", "STUDIO", ...)`. That is what
 * wallets and explorers show, so it becomes the person's app name, plain ASCII because Solidity strings must be.
 */
function nameTokens(files: Record<string, string>, name: string): Record<string, string> {
  const ascii = name.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9 '&.,!?:+-]/g, "").replace(/\s+/g, " ").trim().slice(0, 32) || "Daily build";
  const call = /(\bCampusCredential\()"[^"\n]*"/g;
  return Object.fromEntries(Object.entries(files).map(([p, text]) => [p, p.endsWith(".sol") && !p.startsWith("contracts/goodbuild/") ? text.replace(call, `$1${JSON.stringify(ascii)}`) : text]));
}

export interface Personalised {
  files: Record<string, string>;
  /** The product's slot files, at their new paths. */
  slotFiles: Record<string, string>;
  /** The contract's old and new names, when the product has one. */
  contract: { from: string; to: string } | null;
}

/**
 * The finished product under a person's own name: the name's text replaced, the deployed contract renamed everywhere.
 * `files` is the assembled product (starter, kits, template, then the product's own).
 */
export function personalise(build: Pick<DailyBuild, "name" | "slots">, files: Record<string, string>, chosen: Pick<GeneratedName, "name" | "contractName">): Personalised {
  let next = nameTokens(renameLiteral(files, build.name, chosen.name), chosen.name);
  const roots = manifestContracts(next);
  let contract: Personalised["contract"] = null;
  // One deployed contract per daily product (D197); the others a manifest could name are left as they are.
  if (roots.length === 1 && roots[0] !== chosen.contractName) {
    contract = { from: roots[0], to: chosen.contractName };
    next = renameContract(next, roots[0], chosen.contractName);
  }
  const slotFiles: Record<string, string> = {};
  for (const slot of build.slots) for (const p of slot.files) slotFiles[p] = contract ? renamePath(p, contract.from, contract.to) : p;
  return { files: next, slotFiles, contract };
}
