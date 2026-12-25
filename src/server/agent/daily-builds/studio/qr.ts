/**
 * A small QR code maker for one size: version 8, low error correction, up to 192 bytes, which fits an app's link and
 * one secret (D265). Written here so an app needs no extra package. qr.test.ts checks it square by square against the `qrcode` package.
 */
export const QR = String.raw`
/** Draws a QR code for a link of up to 192 letters. */
export function qrCells(text: string): boolean[][] {
  const size = 49, blocks = 2, each = 97, extra = 24, bytes = [...new TextEncoder().encode(text)];
  if (bytes.length > 192) throw new Error("That link is too long for a code.");
  const bits: number[] = [], put = (value: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((value >> i) & 1); };
  put(4, 4); put(bytes.length, 8); for (const b of bytes) put(b, 8);
  put(0, Math.min(4, blocks * each * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const data = Array.from({ length: bits.length / 8 }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((n, b) => n * 2 + b, 0));
  for (let i = 0; data.length < blocks * each; i++) data.push(i % 2 ? 17 : 236);
  // Reed-Solomon over GF(256), so a scuffed print still scans.
  const exp: number[] = [], log: number[] = []; for (let i = 0, x = 1; i < 255; i++) { exp[i] = x; log[x] = i; x = x * 2 ^ (x > 127 ? 285 : 0); }
  const times = (a: number, b: number) => a && b ? exp[(log[a] + log[b]) % 255] : 0;
  let gen = [1]; for (let i = 0; i < extra; i++) gen = [...gen, 0].map((c, k) => c ^ (k ? times(gen[k - 1], exp[i]) : 0));
  const parts = Array.from({ length: blocks }, (_, i) => data.slice(i * each, (i + 1) * each));
  const checks = parts.map((part) => { const rest = [...part, ...Array<number>(extra).fill(0)]; for (let i = 0; i < part.length; i++) { const lead = rest[i]; if (lead) gen.forEach((c, k) => { rest[i + k] ^= times(c, lead); }); } return rest.slice(part.length); });
  const stream = [...Array.from({ length: each }, (_, i) => parts.map((p) => p[i])).flat(), ...Array.from({ length: extra }, (_, i) => checks.map((c) => c[i])).flat()];
  const grid = Array.from({ length: size }, () => Array<boolean>(size).fill(false)), fixed = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const set = (x: number, y: number, on: boolean) => { if (x >= 0 && y >= 0 && x < size && y < size) { grid[y][x] = on; fixed[y][x] = true; } };
  for (let i = 0; i < size; i++) { set(i, 6, i % 2 === 0); set(6, i, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) for (let y = -4; y < 5; y++) for (let x = -4; x < 5; x++) { const r = Math.max(Math.abs(x), Math.abs(y)); set(cx + x, cy + y, r !== 2 && r !== 4); }
  for (const cy of [6, 24, 42]) for (const cx of [6, 24, 42]) if (!((cx === 6 && cy !== 24) || (cy === 6 && cx !== 24)) || (cx === 42 && cy === 42)) for (let y = -2; y < 3; y++) for (let x = -2; x < 3; x++) set(cx + x, cy + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
  // Low correction with mask 0, then the version number, each with its own check bits.
  let format = 8; for (let i = 0; i < 10; i++) format = format * 2 ^ (format >> 9) * 1335; format = (8 << 10 | format) ^ 21522;
  const f = (i: number) => ((format >> i) & 1) === 1;
  for (let i = 0; i < 6; i++) set(8, i, f(i)); set(8, 7, f(6)); set(8, 8, f(7)); set(7, 8, f(8)); for (let i = 9; i < 15; i++) set(14 - i, 8, f(i));
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, f(i)); for (let i = 8; i < 15; i++) set(8, size - 15 + i, f(i)); set(8, size - 8, true);
  let version = 8; for (let i = 0; i < 12; i++) version = version * 2 ^ (version >> 11) * 7973; version = 8 << 12 | version;
  for (let i = 0; i < 18; i++) { const on = ((version >> i) & 1) === 1, a = size - 11 + i % 3, b = Math.floor(i / 3); set(a, b, on); set(b, a, on); }
  let at = 0; for (let right = size - 1; right > 0; right -= 2) { if (right === 6) right = 5; for (let step = 0; step < size; step++) for (let k = 0; k < 2; k++) { const x = right - k, y = ((right + 1) & 2) === 0 ? size - 1 - step : step; if (fixed[y][x]) continue; const on = at < stream.length * 8 && ((stream[at >> 3] >> (7 - (at & 7))) & 1) === 1; at++; grid[y][x] = on !== ((x + y) % 2 === 0); } }
  return grid;
}
function Qr({ text }: { text: string }) {
  const grid = qrCells(text);
  return <svg viewBox="-4 -4 57 57" role="img" aria-label="A code to scan" shapeRendering="crispEdges"><rect x="-4" y="-4" width="57" height="57" fill="#fff" /><path d={grid.flatMap((row, y) => row.map((on, x) => on ? "M" + x + " " + y + "h1v1h-1z" : "")).join("")} fill="#000" /></svg>;
}`;
