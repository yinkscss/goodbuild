import { readFileSync } from "node:fs";
import path from "node:path";

import { TEMPLATE_IMAGE_MODULE } from "@/config/page-templates";

/** Width and height from a WebP file's own header. */
function sizeOf(bytes: Buffer): [number, number] {
  const kind = bytes.toString("latin1", 12, 16);
  if (kind === "VP8X") return [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1];
  if (kind === "VP8L") return [(bytes.readUInt32LE(21) & 0x3fff) + 1, ((bytes.readUInt32LE(21) >> 14) & 0x3fff) + 1];
  return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
}

/**
 * The picture a quest app carries (D265), made for it with Codex image generation and prepared by scripts/quest-art.mjs.
 * It travels inside the app, in the module GoodBuild already keeps its bundled photographs in, so a preview, a published app
 * and a GitHub copy all show it with nothing to fetch. An app still works without one.
 */
export function artFiles(id: string, alt: string): Record<string, string> {
  let image = { src: "", alt, width: 1, height: 1 };
  try {
    const bytes = readFileSync(path.join(process.cwd(), "public", "daily", "art", `${id}.webp`));
    const [width, height] = sizeOf(bytes);
    image = { src: `data:image/webp;base64,${bytes.toString("base64")}`, alt, width, height };
  } catch {
    console.warn(`daily app ${id}: its picture is missing from public/daily/art`);
  }
  return { [TEMPLATE_IMAGE_MODULE]: `// This app's own picture, bundled so it shows everywhere.\nexport const templateImage = ${JSON.stringify(image)};\n` };
}
