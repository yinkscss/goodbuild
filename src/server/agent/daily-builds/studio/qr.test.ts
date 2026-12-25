// @vitest-environment node
import { createHash } from "node:crypto";
import { transform } from "esbuild";
import { expect, it } from "vitest";
import { QR } from "./qr";

/** The fingerprint is of the same link drawn by the `qrcode` package (version 8, low correction, mask 0), compared square by square. */
const LINK = "https://0123456789abcdef0123456789abcdef.goodbuildit.xyz/#find=12.3.0x" + "a1b2c3d4".repeat(8);

export async function cells(text: string): Promise<boolean[][]> {
  const { code } = await transform(QR.slice(0, QR.indexOf("function Qr(")).replace("export function", "function"), { loader: "ts" });
  return new Function("text", `${code}; return qrCells(text);`)(text) as boolean[][];
}

it("draws a code phones can read", async () => {
  const grid = await cells(LINK);
  expect([grid.length, grid[0].length]).toEqual([49, 49]);
  const print = createHash("sha256").update(grid.map((row) => row.map(Number).join("")).join("\n")).digest("hex");
  const real = process.env.QR_PACKAGE;
  if (real) {
    const { create } = await import(real) as { create(text: string, options: object): { modules: { data: Uint8Array } } };
    for (const text of [LINK, "https://goodbuildit.xyz", "x".repeat(192)]) {
      const { data } = create([{ data: new TextEncoder().encode(text), mode: "byte" }] as never, { version: 8, errorCorrectionLevel: "L", maskPattern: 0 }).modules;
      expect((await cells(text)).flat().map(Number), text).toEqual([...data]);
    }
    console.log("fingerprint", print);
  }
  expect(print).toBe("dc2cb21232d03ca2c2e855207d7314b70bfeb2ebba91735939e1a2d9c9fe48fe");
  await expect(cells("x".repeat(193))).rejects.toThrow("too long");
});
