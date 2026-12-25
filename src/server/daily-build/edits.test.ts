// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { DAILY_BUILDS } from "@/server/agent/daily-builds";

import { accentToken, accessibleAccent, applyDeterministic, applyValue, cleanText, contrast, parseOptions, setConstant, setQuestionLiteral } from "./edits";
import { personalise } from "./rename";
import { assembleProduct } from "./service";
import { contractHash, guardEdits } from "./source";

const chosen = (b: { name: string }) => ({ name: `Mine ${b.name}`.slice(0, 30), contractName: "MyThing7f3a" });

describe("deterministic edits (D206)", () => {
  it("finds every slot's constant or token in every product, and sets it", () => {
    for (const build of DAILY_BUILDS) {
      const mine = personalise(build, assembleProduct(build), chosen(build));
      const changes: Record<string, string> = {};
      for (const s of build.slots) if (s.key !== "name") changes[s.key] = s.key === "accent" ? "#336699" : s.key === "options" ? "One · Two · Three" : `New ${s.key} text`;
      const r = applyDeterministic(build, mine.files, mine.slotFiles, changes);
      expect(r.needsAi, build.id).toEqual([]);
      for (const s of build.slots) if (s.key !== "name") expect(r.outcomes.find((o) => o.key === s.key)?.how, `${build.id}.${s.key}`).toBe("code");
      const accent = r.files["src/styles.css"].match(new RegExp(`${accentToken(build)}:\\s*(#[0-9a-f]{6})`))?.[1];
      const root = r.files["src/styles.css"].match(/:root\s*\{[^}]*\}/)?.[0] ?? "";
      const token = (name: string) => root.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`))?.[1];
      const against = token("on") ? [token("on")!, ...(root.includes("--link: var(--accent)") ? [token("canvas")!, token("panel")!] : [])] : [build.kind === "app" ? "#ffffff" : "#101418"];
      for (const colour of against) expect(contrast(accent!, colour), `${build.id} on ${colour}`).toBeGreaterThanOrEqual(4.5);
      // A quest app's parts with their own colour pair keep it: only the app's own accent changed.
      if (token("on")) expect(r.files["src/styles.css"].replace(root, ""), build.id).toBe(mine.files["src/styles.css"].replace(/:root\s*\{[^}]*\}/, ""));
      // Only slot files changed, and nothing under contracts/ except day 3's question.
      for (const path of Object.keys(r.files)) if (r.files[path] !== mine.files[path] && path.startsWith("contracts/")) expect(build.id).toBe("class-poll");
    }
  });

  it("leaves unchanged and default slots alone", () => {
    const build = DAILY_BUILDS.find((b) => b.id === "tip-jar")!;
    const mine = personalise(build, assembleProduct(build), chosen(build));
    const r = applyDeterministic(build, mine.files, mine.slotFiles, { heading: build.slots.find((s) => s.key === "heading")!.default, intro: "   " });
    expect(r.outcomes).toEqual([]);
    expect(r.files).toBe(mine.files);
  });

  it("replaces a constant safely: quotes, newlines and code never leave the string", () => {
    const out = setConstant('export const HEADING = "a; b";\nexport const X = 1;', "HEADING", JSON.stringify('x"; evil(); //\n'))!;
    expect(out).toBe('export const HEADING = "x\\"; evil(); //\\n";\nexport const X = 1;');
    expect(setConstant('export const OPTIONS = ["a","b","c"] as const;', "OPTIONS", '["1","2","3"]')).toBe('export const OPTIONS = ["1","2","3"] as const;');
    expect(setConstant("export const A = 1;", "B", '"x"')).toBeNull();
  });

  it("sets the poll question in the contract as an escaped literal, and changes nothing else in it", () => {
    const build = DAILY_BUILDS.find((b) => b.id === "class-poll")!;
    const mine = personalise(build, assembleProduct(build), chosen(build));
    const sol = mine.slotFiles["contracts/ClassPoll.sol"];
    const r = applyValue(build, mine.files, mine.slotFiles, "question", 'Who brings "jollof"?\nNow')!;
    expect(r[sol]).toContain('createPoll(unicode"Who brings \\"jollof\\"? Now", 3,');
    expect(r[sol].replace(/createPoll\(unicode"[^\n]*", 3/, "")).toBe(mine.files[sol].replace(/createPoll\(unicode"[^\n]*", 3/, ""));
    expect(setQuestionLiteral("contract X {}", "q")).toBeNull();
    // A broken character (half a surrogate pair) would reach the contract as an escape solc refuses: it is dropped.
    expect(cleanText("Jollof \ud83d or rice\ud83d")).toBe("Jollof or rice");
    expect(applyValue(build, mine.files, mine.slotFiles, "question", "Rice \udc00?")![sol]).toContain('unicode"Rice ?"');
    expect(applyValue(build, mine.files, mine.slotFiles, "question", "x".repeat(300))).not.toBeNull(); // cut to 200 characters
    expect(applyValue(build, mine.files, mine.slotFiles, "question", "é".repeat(150))).toBeNull(); // 300 bytes: over the contract's limit
  });

  it("sends only what code can't apply to the AI", () => {
    const build = DAILY_BUILDS.find((b) => b.id === "class-poll")!;
    const mine = personalise(build, assembleProduct(build), chosen(build));
    const r = applyDeterministic(build, mine.files, mine.slotFiles, { options: "only two · here", accent: "teal" });
    expect(r.needsAi.map((n) => n.key).sort()).toEqual(["accent", "options"]);
    expect(parseOptions("A · B · C")).toEqual(["A", "B", "C"]);
    expect(parseOptions("A, B, a")).toBeNull();
  });

  it("keeps contrast for any colour a person picks", () => {
    expect(contrast(accessibleAccent("#ffff00", "app"), "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrast(accessibleAccent("#000080", "game"), "#101418")).toBeGreaterThanOrEqual(4.5);
  });
});

describe("the shipped-source hash and edit scope (D206)", () => {
  const files = { "contracts/A.sol": "contract A {}", "contracts/deploy.json": "{}", "src/product/copy.ts": "x" };
  it("covers every file under contracts/ and nothing else", () => {
    const h = contractHash(files);
    expect(contractHash({ ...files, "src/product/copy.ts": "y" })).toBe(h);
    expect(contractHash({ ...files, "contracts/A.sol": "contract A { }" })).not.toBe(h);
    expect(contractHash({ ...files, "contracts/test/A.t.sol": "" })).not.toBe(h);
    expect(contractHash({ ...files, "contracts/deploy.json": "{} " })).not.toBe(h);
    const { "contracts/A.sol": _a, ...without } = files;
    void _a;
    expect(contractHash(without)).not.toBe(h);
  });

  it("drops AI edits to contracts and to files no slot declared; keeps the slot's non-contract files", () => {
    const baseline = { ...files, "src/styles.css": "a", "src/other.ts": "o" };
    const edited = { ...baseline, "contracts/A.sol": "contract A { /* AI */ }", "src/other.ts": "AI", "src/styles.css": "b", "contracts/New.sol": "contract N {}" };
    const { files: out, dropped } = guardEdits(baseline, edited, ["src/styles.css", "contracts/A.sol"]);
    expect(out["src/styles.css"]).toBe("b");
    expect(out["contracts/A.sol"]).toBe(baseline["contracts/A.sol"]);
    expect(out["src/other.ts"]).toBe("o");
    expect(out["contracts/New.sol"]).toBeUndefined();
    expect(dropped).toEqual(["contracts/A.sol", "contracts/New.sol", "src/other.ts"]);
    expect(contractHash(out)).toBe(contractHash(baseline));
  });
});
