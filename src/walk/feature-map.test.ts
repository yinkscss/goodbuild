// @vitest-environment node
import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { NOT_WALKED, PATHS } from "../../scripts/walk/paths.mjs";

const app = path.resolve("src/app");
const pages = (readdirSync(app, { recursive: true }) as string[])
  .filter((f) => path.basename(f) === "page.tsx")
  .map((f) => `/${path.dirname(f).split(path.sep).filter((s) => s !== "." && !/^\(.*\)$/.test(s)).join("/")}`)
  .sort();
const walked = new Set(PATHS.flatMap((p) => p.pages));

describe("the walk's feature map (pnpm walk)", () => {
  it("covers every page, or says why not. New page? Add a step or a reason in scripts/walk/paths.mjs", () => {
    expect(pages.length).toBeGreaterThan(20);
    expect(pages.filter((p) => !walked.has(p) && !(p in NOT_WALKED))).toEqual([]);
  });

  it("names no page that is gone, and none twice", () => {
    expect([...walked, ...Object.keys(NOT_WALKED)].filter((p) => !pages.includes(p))).toEqual([]);
    expect(Object.keys(NOT_WALKED).filter((p) => walked.has(p))).toEqual([]);
  });
});
