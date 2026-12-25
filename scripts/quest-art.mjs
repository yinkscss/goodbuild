/**
 * Prepares the pictures the 50 quest apps carry (D265): `node scripts/quest-art.mjs <folder of PNGs>`.
 * Each `<app id>.png` is trimmed to what's drawn, made small enough for a phone, and saved to public/daily/art/<app id>.webp.
 */
import { mkdir, readdir } from "node:fs/promises";
import { join, parse } from "node:path";
import sharp from "sharp";

const OUT = "public/daily/art";
const MOST = 110_000;
/** Grids of several pictures: the app cuts them by position, so nothing may be trimmed off. */
const GRIDS = new Set(["pocket-beast", "full-set", "print-shop", "boss-bash", "pop-card", "clap-wall"]);

const from = process.argv[2];
if (!from) throw new Error("Give the folder with the PNG files.");
await mkdir(OUT, { recursive: true });
for (const file of (await readdir(from)).filter((f) => /^[a-z].*\.png$/.test(f))) {
  const { name } = parse(file);
  const source = sharp(join(from, file));
  const { hasAlpha } = await source.metadata();
  const cut = hasAlpha && !GRIDS.has(name) ? await source.trim({ threshold: 8 }).toBuffer() : await source.toBuffer();
  let done;
  for (let size = 1100, quality = 80; ; quality > 60 ? (quality -= 8) : (size -= 120)) {
    done = await sharp(cut).resize({ width: size, height: size, fit: "inside", withoutEnlargement: true }).webp({ quality, alphaQuality: 80, effort: 6 }).toBuffer({ resolveWithObject: true });
    if (done.data.length <= MOST || size < 500) break;
  }
  await sharp(done.data).toFile(join(OUT, `${name}.webp`));
  console.log(name, `${done.info.width}x${done.info.height}`, `${Math.round(done.data.length / 1000)} kB`);
}
