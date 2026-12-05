import { describe, expect, it } from "vitest";

import { slugProblem } from "@/lib/published-host";
import { DAILY_BUILDS } from "@/server/agent/daily-builds";

import { ADJECTIVES, FLAVOURS, KINDS, cleanName, contractNameFor, kindsFor, nameCandidate, pascalCase, pickName, suffixFor, usesOnlyGeneratedWords } from "./names";

const SOLIDITY_IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const SOLIDITY_KEYWORDS = new Set(["contract", "function", "library", "interface", "import", "pragma", "returns", "event", "error", "mapping", "address", "uint", "int", "bool", "string", "bytes", "public", "private", "internal", "external", "view", "pure", "payable", "constructor", "new", "delete", "this", "super", "is", "using", "struct", "enum", "emit", "revert", "require", "assert", "if", "else", "for", "while", "do", "return", "type", "var", "abstract", "virtual", "override"]);

const input = (seed: string, day = 3, productId = "class-poll") => ({ seed, day, productId, productName: "Class Poll" });

describe("daily name generator", () => {
  it("gives the same name for the same person and day, every time", () => {
    for (const seed of ["a", "user-1", "7e1b0a52-6c0b-4e19-9a75-0d34e1c1f0aa"]) {
      expect(nameCandidate(input(seed))).toEqual(nameCandidate(input(seed)));
      expect(nameCandidate(input(seed), 3)).toEqual(nameCandidate(input(seed), 3));
    }
  });

  it("gives different people and different days different names", () => {
    const people = new Set(Array.from({ length: 300 }, (_, i) => nameCandidate(input(`person-${i}`)).name));
    expect(people.size).toBeGreaterThan(120);
    const days = new Set(DAILY_BUILDS.map((b) => nameCandidate({ seed: "same-person", day: b.day, productId: b.id, productName: b.name }).name));
    expect(days.size).toBe(DAILY_BUILDS.length);
  });

  it("is unique across a large number of people once rerolls skip names already taken", () => {
    const taken = new Set<string>();
    const chosen: string[] = [];
    for (let i = 0; i < 3000; i++) {
      const picked = pickName(input(`user-${i}`), taken);
      expect(taken.has(picked.name.toLowerCase())).toBe(false);
      taken.add(picked.name.toLowerCase());
      taken.add(picked.slug);
      chosen.push(picked.name);
    }
    expect(new Set(chosen).size).toBe(3000);
  });

  it("keeps the product's kind and a campus flavour, from curated lists only", () => {
    const flavours = new Set<string>([...FLAVOURS, ...ADJECTIVES]);
    for (const build of DAILY_BUILDS) {
      for (let i = 0; i < 40; i++) {
        const { name } = nameCandidate({ seed: `u${i}`, day: build.day, productId: build.id, productName: build.name }, i % 12);
        const words = name.split(" ");
        expect(words.length).toBeGreaterThanOrEqual(2);
        expect(words.length).toBeLessThanOrEqual(3);
        expect(KINDS[build.id]).toContain(words[words.length - 1]);
        for (const w of words.slice(0, -1)) expect(flavours.has(w), `${w} is not in a curated list`).toBe(true);
        expect(name.length).toBeLessThanOrEqual(34);
      }
    }
  });

  it("never repeats a word in a name", () => {
    for (let i = 0; i < 4000; i++) {
      const words = nameCandidate({ seed: `s${i}`, day: 17, productId: "marketplace" }, i % 12).name.split(" ");
      expect(new Set(words).size).toBe(words.length);
    }
  });

  it("covers every product and every word is plain, capitalised ASCII", () => {
    for (const build of DAILY_BUILDS) expect(KINDS[build.id], build.id).toBeDefined();
    for (const w of [...FLAVOURS, ...ADJECTIVES, ...Object.values(KINDS).flat()]) expect(w).toMatch(/^[A-Z][a-z]+$/);
    expect(kindsFor("unknown-product", "Made Up Thing")).toEqual(["Thing"]);
  });

  it("makes a valid Solidity contract name with a four-character suffix", () => {
    for (let i = 0; i < 500; i++) {
      for (const build of DAILY_BUILDS) {
        const g = nameCandidate({ seed: `person-${i}`, day: build.day, productId: build.id, productName: build.name }, i % 12);
        expect(g.contractName).toMatch(SOLIDITY_IDENT);
        expect(g.contractName.endsWith(g.suffix)).toBe(true);
        expect(g.suffix).toMatch(/^[0-9a-f]{4}$/);
        expect(SOLIDITY_KEYWORDS.has(g.contractName)).toBe(false);
        expect(g.contractName.length).toBeLessThanOrEqual(40);
      }
    }
    expect(nameCandidate({ seed: "x", day: 3, productId: "class-poll" }).contractName).toMatch(/^[A-Z][a-z]+(?:[A-Z][a-z]+){1,2}[0-9a-f]{4}$/);
  });

  it("makes safe slugs", () => {
    for (let i = 0; i < 500; i++) {
      const g = nameCandidate(input(`person-${i}`, 1 + (i % 28)), i % 12);
      expect(slugProblem(g.slug), g.slug).toBeNull();
      expect(g.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(g.slug.length).toBeLessThanOrEqual(40);
      expect(g.slug.endsWith(`-${g.suffix}`)).toBe(true);
    }
  });

  it("derives the contract name from a person's own edit, plus their suffix", () => {
    const suffix = suffixFor("person", 3);
    expect(contractNameFor("Saturday Group Read", suffix)).toBe(`SaturdayGroupRead${suffix}`);
    expect(contractNameFor("2 fast 4 you", suffix)).toMatch(/^App2Fast4You/);
    expect(contractNameFor("Ẹ̀kọ́ Quiz!", suffix)).toMatch(SOLIDITY_IDENT);
    expect(contractNameFor("!!!", suffix)).toBe(`Daily${suffix}`);
    expect(contractNameFor("a".repeat(80), suffix).length).toBeLessThanOrEqual(32);
    expect(pascalCase("hostel ajo")).toBe("HostelAjo");
  });

  it("tidies what a person types and refuses what is empty", () => {
    expect(cleanName("  Hostel   <b>Ballot</b>  ")).toBe("Hostel b Ballot b");
    expect(cleanName("Dues & Decisions")).toBe("Dues & Decisions");
    expect(cleanName("😀😀")).toBeNull();
    expect(cleanName("x")).toBeNull();
    expect(cleanName("n".repeat(100))?.length).toBe(40);
  });

  it("rerolls past names that are taken, and always ends with a name nobody has", () => {
    const first = nameCandidate(input("p"), 0);
    const second = pickName(input("p"), new Set([first.name.toLowerCase()]));
    expect(second.name).not.toBe(first.name);
    expect(second).toEqual(nameCandidate(input("p"), 1));
    const everything = pickName(input("p"), () => true);
    expect(everything.name).toMatch(/ [0-9a-f]{4}$/);
    expect(everything.contractName).toMatch(SOLIDITY_IDENT);
    // A taken slug counts as a clash too.
    expect(pickName(input("p"), new Set([first.slug])).name).not.toBe(first.name);
  });
});

describe("a name is only ever words (D211)", () => {
  it("generated names use only the curated words, never an error or an identifier", () => {
    for (const b of DAILY_BUILDS) {
      for (let i = 0; i < 60; i++) {
        for (const attempt of [0, 1, 4, 7]) {
          const { name } = nameCandidate({ seed: `person-${i}`, day: b.day, productId: b.id, productName: b.name }, attempt);
          expect(usesOnlyGeneratedWords(name, b.id, b.name)).toBe(true);
          expect(cleanName(name)).toBe(name);
        }
      }
    }
  });

  it("refuses a pasted build error as a typed name", () => {
    expect(cleanName("Missing BellJara683Abi export")).toBeNull();
    expect(cleanName("Cannot find module './BellJar'")).toBeNull();
    expect(cleanName("My Bell Jar")).toBe("My Bell Jar");
    expect(usesOnlyGeneratedWords("Missing BellJara683Abi export", "tip-jar", "Tip Jar")).toBe(false);
  });
});
