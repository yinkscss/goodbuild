import "server-only";

import { isTestFile } from "@/lib/deploy/test-file";

import { checkContracts, runSolc, type CheckReport, type ContractCheckOptions } from "./checks";
import { isTemplatePath } from "./contract-templates";
import { runContractTests, type UntestedFunctions } from "./contract-tests";
import { stripSolidity } from "./solidity-text";

/**
 * Are the contract tests any good? (D280) The same model writes a contract and its tests, so "every test passes" can
 * mean that the tests check very little. Two measurements that don't take the model's word for it:
 *
 * - Which of the contract's own state-changing functions did no passing test call successfully?
 * - Take one safety check out of the contract (an onlyOwner, an if-revert, a require) or turn an amount added into an
 *   amount taken away, and run the tests again. If they all still pass, nothing would notice that mistake.
 *
 * It shows where tests are missing, not that a contract is safe, and it is not an audit.
 */

type Json = Record<string, unknown>;

/** One deliberate mistake: `content` is the file with it in. */
export interface Mutant {
  file: string;
  line: number;
  /** The code that was changed, on one line, and what was done to it: "the check `onlyOwner` was removed". */
  what: string;
  /** The function it is in. */
  where: string;
  content: string;
}

export interface TestStrength {
  /** False when it couldn't be measured (the contracts don't compile, a test fails, or there is nothing to test). */
  measured: boolean;
  untested: UntestedFunctions[];
  /** Mistakes that no test noticed. */
  survived: Mutant[];
  /** Mistakes tried. */
  tried: number;
}

/** Mistakes tried per build. A count, not a time limit: a resumed build has to reach the same answer. */
export const MAX_MUTANTS = 8;
/** Compiles and test runs side by side. Each is a process of its own on the server that also runs builds. */
const SIDE_BY_SIDE = 2;

export const UNMEASURED: TestStrength = { measured: false, untested: [], survived: [], tried: 0 };

function visit(node: unknown, seen: (n: Json, fn: Json | undefined) => void, fn?: Json) {
  if (Array.isArray(node)) {
    for (const n of node) visit(n, seen, fn);
    return;
  }
  if (!node || typeof node !== "object") return;
  const n = node as Json;
  const inside = n.nodeType === "FunctionDefinition" || n.nodeType === "ModifierDefinition" ? n : fn;
  if (typeof n.nodeType === "string") seen(n, inside);
  for (const v of Object.values(n)) if (v && typeof v === "object") visit(v, seen, inside);
}

/** Does this statement (or the first one in its block) stop the call? */
function reverts(statement: unknown): boolean {
  const s = statement as Json | undefined;
  if (!s) return false;
  if (s.nodeType === "RevertStatement") return true;
  if (s.nodeType === "Block") return reverts((s.statements as unknown[] | undefined)?.[0]);
  const call = s.nodeType === "ExpressionStatement" ? (s.expression as Json) : undefined;
  return call?.nodeType === "FunctionCall" && (call.expression as Json | undefined)?.name === "revert";
}

/** Every mistake that can be made in one file, in the order of its code. `kind` spreads the picks. */
function mutantsIn(file: string, source: string, ast: Json): Array<Mutant & { kind: "access" | "check" | "amount" }> {
  // solc counts bytes, not characters.
  const bytes = Buffer.from(source, "utf8");
  const span = (n: Json) => {
    const [start, length] = String(n.src).split(":").map(Number);
    return { start, end: start + length };
  };
  const text = (a: number, b: number) => bytes.subarray(a, b).toString("utf8");
  const out: Array<Mutant & { kind: "access" | "check" | "amount" }> = [];
  const add = (kind: "access" | "check" | "amount", n: Json, fn: Json | undefined, at: { start: number; end: number }, put: string, what: string) => {
    out.push({ kind, file, line: text(0, span(n).start).split("\n").length, what, where: String(fn?.name || fn?.kind || "the contract"), content: text(0, at.start) + put + text(at.end, bytes.length) });
  };
  const short = (n: Json) => text(span(n).start, span(n).end).replace(/\s+/g, " ").slice(0, 90);
  visit(ast, (n, fn) => {
    // A constructor's call to a base contract looks like a modifier but isn't one. nonReentrant is left alone: well-ordered
    // code is safe without it too, so no test could tell.
    if (n.nodeType === "ModifierInvocation" && n.kind === "modifierInvocation") {
      const name = String((n.modifierName as Json | undefined)?.name ?? "");
      if (/^(nonReentrant|initializer|reinitializer|onlyInitializing|onlyProxy)$/.test(name)) return;
      add("access", n, fn, span(n), "", `the check \`${short(n)}\` was removed`);
    } else if (n.nodeType === "IfStatement" && !n.falseBody && reverts(n.trueBody)) {
      const c = n.condition as Json;
      add("check", n, fn, span(c), `false && (${text(span(c).start, span(c).end)})`, `the check \`if (${short(c)})\` was turned off`);
    } else if (n.nodeType === "FunctionCall" && (n.expression as Json | undefined)?.name === "require") {
      const c = (n.arguments as Json[] | undefined)?.[0];
      if (c) add("check", n, fn, span(c), `true || (${text(span(c).start, span(c).end)})`, `the check \`require(${short(c)})\` was turned off`);
    } else if (n.nodeType === "Assignment" && (n.operator === "+=" || n.operator === "-=")) {
      const left = span(n.leftHandSide as Json);
      const right = span(n.rightHandSide as Json);
      const put = text(left.end, right.start).replace(String(n.operator), n.operator === "+=" ? "-=" : "+=");
      add("amount", n, fn, { start: left.end, end: right.start }, put, `\`${short(n)}\` was changed to \`${n.operator === "+=" ? "-=" : "+="}\``);
    }
  });
  return out;
}

/** Up to `max` mistakes: who-may-call checks first, then the other checks and amounts, one per function before a second in any. */
export function pickMutants(files: Record<string, string>, asts: Record<string, { ast: Json }>, max = MAX_MUTANTS): Mutant[] {
  const all = Object.keys(asts)
    .filter((f) => f.startsWith("contracts/") && !isTestFile(f) && !isTemplatePath(f) && files[f] !== undefined)
    .sort()
    .flatMap((f) => mutantsIn(f, files[f], asts[f].ast));
  const order = { access: 0, check: 1, amount: 1 };
  const used = new Map<string, number>();
  const ranked = all.map((m, index) => {
    const key = `${m.file}:${m.where}:${m.kind === "access"}`;
    const nth = used.get(key) ?? 0;
    used.set(key, nth + 1);
    return { m, index, nth };
  });
  ranked.sort((a, b) => a.nth - b.nth || order[a.m.kind] - order[b.m.kind] || a.index - b.index);
  return ranked.slice(0, max).map(({ m }) => ({ file: m.file, line: m.line, what: m.what, where: m.where, content: m.content }));
}

/** Did a test fail on this mistake? One that doesn't compile, or tests that couldn't run, say nothing, so it isn't counted. */
async function noticed(files: Record<string, string>, mutant: Mutant, options: ContractCheckOptions, deps: Deps): Promise<boolean | null> {
  deps.stop();
  const report = await deps.check({ ...files, [mutant.file]: mutant.content }, options);
  if (!report.tests?.length || report.errors.some((e) => e.source === "solc")) return null;
  deps.stop();
  const { results } = await deps.run(report);
  return results.length ? results.some((r) => !r.ok) : null;
}

type Deps = {
  check: typeof checkContracts;
  run: typeof runContractTests;
  solc: typeof runSolc;
  /** Throws when the person pressed stop, so no more compiles and test runs start. */
  stop: () => void;
};

/**
 * Measure the tests of a project whose checks already pass. `mistakes` also tries the deliberate mistakes, which costs
 * a compile and a test run each, so it is for contracts that hold other people's money.
 */
export async function testStrength(files: Record<string, string>, options: ContractCheckOptions = {}, deps: Partial<Deps> = {}): Promise<TestStrength> {
  const d: Deps = { check: checkContracts, run: runContractTests, solc: runSolc, stop: () => undefined, ...deps };
  const report: CheckReport = await d.check(files, options);
  if (!report.ok || !report.contracts.length) return UNMEASURED;
  if (!report.tests?.length) {
    const untested = (report.targets ?? []).map((t) => ({ contract: t.name, file: t.file, functions: t.functions.map((f) => f.name) }));
    return { measured: true, untested, survived: [], tried: 0 };
  }
  d.stop();
  const base = await d.run(report);
  if (base.issues.length) return UNMEASURED;
  const untested = base.untested ?? [];
  if (!report.custody?.length) return { measured: true, untested, survived: [], tried: 0 };

  const sources = Object.fromEntries(Object.entries(files).filter(([p]) => p.startsWith("contracts/") && p.endsWith(".sol")));
  d.stop();
  const { output } = await d.solc(sources, undefined, { upgradeable: options.upgradeable });
  const mutants = pickMutants(files, output.sources ?? {});
  const seen: Array<boolean | null> = new Array(mutants.length).fill(null);
  let at = 0;
  const worker = async () => {
    while (at < mutants.length) {
      const i = at++;
      seen[i] = await noticed(files, mutants[i], options, d);
    }
  };
  await Promise.all(Array.from({ length: SIDE_BY_SIDE }, worker));
  return { measured: true, untested, survived: mutants.filter((_, i) => seen[i] === false), tried: seen.filter((s) => s !== null).length };
}

/** How many separate things the tests miss. */
export function weakSpots(s: TestStrength): number {
  return s.untested.reduce((n, u) => n + u.functions.length, 0) + s.survived.length;
}

/** What to tell the builder: which tests are missing, one line each. */
export function strengthMessage(s: TestStrength): string {
  const lines = [
    ...s.untested.map((u) => `- ${u.file}: no passing test calls ${u.functions.map((f) => `${f}()`).join(", ")} successfully. Add a test for each: what changes when it works, and who or what it refuses.`),
    ...s.survived.map((m) => `- ${m.file}:${m.line} in ${m.where}: GoodBuild made a deliberate mistake (${m.what}) and every test still passed. Add a test that fails when that mistake is there.`),
  ];
  return `The contract tests pass, but they miss things. GoodBuild measured this by running them, so trust it:
${lines.join("\n")}

Add the missing tests to the files in contracts/test/ (read_guide "contract-tests" covers fuzz tests and warp), then run_tests. The deliberate mistakes are not in your files: don't look for them. Change a contract only if a new test shows that it really misbehaves. Never delete or weaken a test. Don't touch the front end. If a mistake could not matter to anybody, skip it. Then stop with a very short note.`;
}

const TEST_NAME = /\bfunction\s+(test\w*)\s*\(/g;

/**
 * Test functions that were there before and are gone now, by name. Commented-out ones are gone, and two suites (or two
 * versions with different inputs) that share a name count as two. Moving a test to another file is fine.
 */
export function lostTests(before: Record<string, string>, after: Record<string, string>): string[] {
  const count = (files: Record<string, string>) => {
    const out = new Map<string, number>();
    for (const [path, text] of Object.entries(files)) {
      if (!path.startsWith("contracts/") || !isTestFile(path)) continue;
      for (const [, name] of stripSolidity(text).matchAll(TEST_NAME)) out.set(name, (out.get(name) ?? 0) + 1);
    }
    return out;
  };
  const now = count(after);
  return [...count(before)].filter(([name, n]) => (now.get(name) ?? 0) < n).map(([name]) => name);
}
