/** The trees around the modelled square, from the City's map of single trees (place and height) and its map of the canopy; Open Government Licence – Toronto. */
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { toWorld } from '../../src/shared/geo-ref.ts';
import { SHEET } from '../../src/shared/sheets.ts';
import type { Frame } from './region-frame.ts';

/** The terrace of the chalet on Mount Royal is bare, and the slope below it is kept low so that the city can be seen: no trees there, and only shrubs a little further down. */
const lookout = (t: Float32Array): Float32Array => { const out: number[] = []; for (let i = 0; i < t.length; i += 3) { const x = t[i]! + 566, z = t[i + 1]! + 1300, along = x * 0.23 + z * 0.973, side = Math.abs(x * 0.973 - z * 0.23); let h = t[i + 2]!; if (along > -28 && along < 75 && side < 42 + Math.max(0, along) * 0.5) continue; if (along >= 75 && along < 230 && side < 80 + (along - 75) * 0.55) h = Math.min(h, 4.5); out.push(t[i]!, t[i + 1]!, h); } return new Float32Array(out); };
/** x, z, height in metres of every tree of the city. */
export async function cityTrees(raw: string): Promise<Float32Array> {
  if (SHEET.id === 'montreal') return lookout(new Float32Array(await Bun.file(join(raw, '../montreal/crowns.bin')).arrayBuffer())); // tools/montreal/canopy.py
  const v = new DataView(await Bun.file(join(raw, 'trees/TOPO_TREE_WGS84.shp')).arrayBuffer()), n = (v.byteLength - 100) / 28, out = new Float32Array(n * 3), keep = join(raw, 'trees/heights.bin');
  for (let i = 0; i < n; i++) { const o = 108 + i * 28, ok = v.getInt32(o, true) === 1, [x, z] = ok ? toWorld(v.getFloat64(o + 12, true), v.getFloat64(o + 4, true)) : [1e9, 1e9]; out[i * 3] = x; out[i * 3 + 1] = z; }
  if (!(await Bun.file(keep).exists())) { // one column out of a table of 800 MB, read as a stream
    const h = new Float32Array(n), p = Bun.spawn(['unzip', '-p', join(raw, 'trees.zip'), 'TOPO_TREE_WGS84.dbf'], { stdout: 'pipe' }), text = new TextDecoder('latin1'), LEN = 38, cell = new Uint8Array(LEN); let pos = 0, i = 0, head: { start: number; row: number; at: number } | null = null;
    for await (const c of p.stdout as unknown as AsyncIterable<Uint8Array>) {
      if (!head) { const d = new DataView(c.buffer, c.byteOffset, c.length); let at = 1; for (let f = 32; c[f] !== 13; f += 32) { if (text.decode(c.subarray(f, f + 11)).startsWith('DERIVED_HE')) break; at += c[f + 16]!; } head = { start: d.getUint16(8, true), row: d.getUint16(10, true), at }; }
      for (let o = 0; o < c.length && i < n;) { const s = head.start + i * head.row + head.at, a = pos + o; if (a < s) { o += Math.min(c.length - o, s - a); continue; } const k = a - s, m = Math.min(LEN - k, c.length - o); cell.set(c.subarray(o, o + m), k); o += m; if (k + m === LEN) h[i++] = parseFloat(text.decode(cell)) || 0; }
      pos += c.length;
    }
    await Bun.write(keep, new Uint8Array(h.buffer));
  }
  const h = new Float32Array(await Bun.file(keep).arrayBuffer()); for (let i = 0; i < n; i++) out[i * 3 + 2] = h[i]!; return out;
}

/** What planting needs to know about a place, all at the resolution of `f`. */
export interface Soil { f: Frame; /** land cover classes */ cover: Uint8Array; /** may a tree stand here at all */ free: (x: number, z: number) => boolean; /** how green the satellite sees the place today (NDVI) */ green: (x: number, z: number) => number; /** an evergreen: green before the leaves come */ ever: (x: number, z: number) => boolean; isle: (x: number, z: number) => boolean }
/** x, z, height, kind (0 broadleaf, 1 willow, 2 conifer, 3 poplar, 4 shrub) of all trees of an area: the City's points, and where its map shows more canopy than those have, trees as large as fit. */
export function plant(points: Float32Array, s: Soil): number[] {
  const { f, cover } = s, n = f.w * f.h, open = new Uint8Array(n), out: number[] = [], rnd = (a: number, b: number) => { let x = Math.imul(Math.round(a * 8) ^ Math.imul(Math.round(b * 8), 0x9e3779b1), 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16; return (x >>> 0) / 4294967296; };
  const disc = (x: number, z: number, R: number) => { const u = (x - f.x0) / f.cell - 0.5, v = (z - f.z0) / f.cell - 0.5, r = R / f.cell; for (let j = Math.max(0, Math.ceil(v - r)); j <= Math.min(f.h - 1, v + r); j++) for (let i = Math.max(0, Math.ceil(u - r)); i <= Math.min(f.w - 1, u + r); i++) if ((i - u) ** 2 + (j - v) ** 2 <= r * r) open[j * f.w + i] = 0; };
  const add = (x: number, z: number, h: number) => { const t = rnd(x, z), kind = s.ever(x, z) ? 2 : s.isle(x, z) ? (t < 0.15 ? 1 : t < 0.27 ? 3 : 0) : t < 0.04 ? 3 : t < 0.06 ? 1 : 0; out.push(x, z, h, kind); };
  /** Fills what is open with discs, the largest first. */
  const fill = (least: number, most: number, put: (x: number, z: number, R: number) => void) => {
    const D = new Uint16Array(n), w = f.w; for (let j = 1; j < f.h - 1; j++) for (let i = 1; i < w - 1; i++) { const o = j * w + i; if (open[o]) D[o] = Math.min(D[o - 1]! + 3, D[o - w]! + 3, D[o - w - 1]! + 4, D[o - w + 1]! + 4); } for (let j = f.h - 2; j > 0; j--) for (let i = w - 2; i > 0; i--) { const o = j * w + i; if (open[o]) D[o] = Math.min(D[o]!, D[o + 1]! + 3, D[o + w]! + 3, D[o + w + 1]! + 4, D[o + w - 1]! + 4); }
    const min = Math.ceil((least * 3) / f.cell), bins = new Uint32Array(512); let m = 0; for (let o = 0; o < n; o++) if (D[o]! >= min) { bins[Math.min(511, D[o]!)]!++; m++; } const at = new Uint32Array(512); for (let k = 511, a = 0; k >= 0; k--) { at[k] = a; a += bins[k]!; } const order = new Uint32Array(m); for (let o = 0; o < n; o++) if (D[o]! >= min) order[at[Math.min(511, D[o]!)]!++] = o;
    for (const o of order) { if (!open[o]) continue; const x = f.x0 + ((o % w) + 0.5) * f.cell, z = f.z0 + (((o / w) | 0) + 0.5) * f.cell, R = Math.min(most - 1.2 * rnd(x, z), (D[o]! / 3) * f.cell * 1.05 + 0.5); disc(x, z, R * 0.86); if (s.free(x, z)) put(x, z, R); }
  };
  for (let o = 0; o < n; o++) open[o] = cover[o] === 1 ? 1 : 0;
  for (let q = 0; q < points.length; q += 3) { const x = points[q]!, z = points[q + 1]!, h = Math.min(30, points[q + 2]!); if (x < f.x0 || z < f.z0 || x > f.x0 + f.w * f.cell || z > f.z0 + f.h * f.cell || h < 2) continue; disc(x, z, 0.36 * h); if (s.free(x, z) && s.green(x, z) > 0.2) add(x, z, h); }
  const known = out.length / 4; fill(2.5, 5.4, (x, z, R) => { if (s.green(x, z) > 0.22) add(x, z, R * 2.75 + 1.5 * rnd(z, x)); }); const filled = out.length / 4 - known;
  for (let o = 0; o < n; o++) open[o] = cover[o] === 8 ? 1 : 0; fill(1.7, 3, (x, z, R) => { if (s.isle(x, z) && s.green(x, z) > 0.2) out.push(x, z, Math.max(2, R * 1.5), 4); });
  console.log(`         ${known} trees of the City's map, ${filled} more under its canopy, ${out.length / 4 - known - filled} shrubs, ${((out.filter((v, i) => i % 4 === 3 && v === 2).length / (known + filled)) * 100).toFixed(1)} % evergreens`); return out;
}
/** Squares of 128 m, their numbers of trees, then for all trees: x and z in half metres (z as steps, sorted), height in metres + 32 × kind. Unpacked in src/render/water/region.ts. */
export function packTrees(list: number[]): Uint8Array {
  const C = 128, by = new Map<string, number[][]>(); let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < list.length; i += 4) { const u = Math.floor(list[i]! / C), v = Math.floor(list[i + 1]! / C), k = `${u},${v}`; a = Math.min(a, u); c = Math.max(c, u); b = Math.min(b, v); d = Math.max(d, v); if (!by.has(k)) by.set(k, []); by.get(k)!.push([Math.floor((list[i]! - u * C) * 2), Math.floor((list[i + 1]! - v * C) * 2), Math.max(0, Math.min(31, Math.round(list[i + 2]!) - 1)) + 32 * list[i + 3]!]); }
  const nx = c - a + 1, nz = d - b + 1, n = list.length / 4, head = new Int32Array([0x45455254, C, a, b, nx, nz, n]), many = new Uint16Array(nx * nz), X = new Uint8Array(n), Z = new Uint8Array(n), H = new Uint8Array(n); let o = 0; for (let v = b; v <= d; v++) for (let u = a; u <= c; u++) { const q = (by.get(`${u},${v}`) ?? []).sort((p, r) => p[1]! - r[1]! || p[0]! - r[0]!); many[(v - b) * nx + u - a] = q.length; let last = 0; for (const [x, z, h] of q) { X[o] = x!; Z[o] = z! - last; last = z!; H[o++] = h!; } }
  return gzipSync(new Uint8Array(Buffer.concat([head, many, X, Z, H].map((v) => Buffer.from(v.buffer)))), { level: 9 });
}
