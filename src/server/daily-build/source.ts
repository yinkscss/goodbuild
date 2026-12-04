import { createHash } from "node:crypto";

/**
 * The shipped-source rule (D204). A daily product's contracts are GoodBuild's own pre-written, pre-tested code. The
 * server hashes every file under `contracts/` when it makes the person's version (after the deterministic rename and
 * text edits, never anything an AI wrote), and the deploy service's owner-review gate is waived only while the project
 * still hashes to that, byte for byte. Anything else, in any contract file, is checked as before.
 */

const CONTRACTS = "contracts/";

/** Every file the hash covers: the contracts, their tests, the deploy manifest and the helpers under contracts/. */
export const isContractFile = (path: string) => path.startsWith(CONTRACTS);

/** A hash over the sorted paths and exact contents of everything under `contracts/`. Length-prefixed, so no two sets of files collide by shifting text between them. */
export function contractHash(files: Record<string, string>): string {
  const h = createHash("sha256");
  for (const path of Object.keys(files).filter(isContractFile).sort()) {
    const body = Buffer.from(files[path], "utf8");
    h.update(`${Buffer.byteLength(path)}:${path}\n${body.length}:`);
    h.update(body);
    h.update("\n");
  }
  return h.digest("hex");
}

/**
 * What an edit may change: files outside `contracts/` that a slot declared. Everything else goes back to the version
 * GoodBuild made. `contracts/` is never writable by an edit, whatever a slot says.
 */
export function guardEdits(baseline: Record<string, string>, current: Record<string, string>, allowed: Iterable<string>): { files: Record<string, string>; dropped: string[] } {
  const ok = new Set([...allowed].filter((p) => !isContractFile(p)));
  const files: Record<string, string> = {};
  const dropped: string[] = [];
  for (const path of new Set([...Object.keys(baseline), ...Object.keys(current)])) {
    const keep = ok.has(path) ? current : baseline;
    if (keep[path] !== current[path]) dropped.push(path);
    if (path in keep) files[path] = keep[path];
  }
  return { files, dropped: dropped.sort() };
}
