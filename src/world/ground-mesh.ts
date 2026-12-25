/** The ground as the graphics chip wants it: cut where the slope of the land changes, sorted into tiles, long lines of paint in pieces. Free of engine imports, since a worker does it. */
import { WORLD } from '../shared/geo-ref.ts';
import { VIADUCT_X } from '../shared/rail.ts';
import { cutToLand, landStops } from '../shared/rise.ts';
import { LAND_FINE } from '../shared/sheets.ts';
import { type GroundData, K } from './ground.ts';
import { rounder } from './slivers.ts';

/** Long lines of paint in pieces, wherever the slope of the land changes under them: each is one flat strip a few millimetres above the road. Twelve words each, see `Mark` in marks.wgsl. */
function bentPaint(data: ArrayBuffer, count: number): { data: ArrayBuffer; count: number } {
  const f = new Float32Array(data), u = new Uint32Array(data), cuts: [number, number[]][] = [];
  for (let i = 0; i < count; i++) { const o = i * 12, len = f[o + 4]!; if (len < 4 || (u[o + 7]! & 15) >= 4) continue; const s = landStops(f[o]!, f[o + 1]!, f[o]! + f[o + 2]! * len, f[o + 1]! + f[o + 3]! * len); if (s.length) cuts.push([i, s]); }
  if (!cuts.length) return { data, count }; const n = count + cuts.reduce((k, [, s]) => k + s.length, 0), out = new ArrayBuffer(n * 48), F = new Float32Array(out), U = new Uint32Array(out); U.set(u.subarray(0, count * 12)); let at = count;
  for (const [i, s] of cuts) {
    const o = i * 12, len = f[o + 4]!, up = ((u[o + 7]! | 0) >> 16) / 4096;
    [0, ...s].forEach((a, k) => { const q = k ? 12 * at++ : o, from = a * len, to = (s[k] ?? 1) * len; if (k) U.set(u.subarray(o, o + 12), q); F[q] = f[o]! + f[o + 2]! * from; F[q + 1] = f[o + 1]! + f[o + 3]! * from; F[q + 4] = to - from; F[q + 6] = f[o + 6]! + up * from; F[q + 10] = f[o + 10]! + from; });
  }
  return { data: out, count: n };
}

/** Side of a tile of the ground, metres. */
const TILE = 200;
export interface Tile { base: number; count: number; min: [number, number, number]; max: [number, number, number] }
/** The same triangles sorted into squares, so that the ground behind and beside the visitor can be left out, and what buildings hide (render/veil.ts): the whole map is half a million triangles. */
function inTiles(v: Float32Array, idx: Uint32Array): { idx: Uint32Array; tiles: Tile[] } {
  const cols = Math.ceil(WORLD.sizeX / TILE), rows = Math.ceil(WORLD.sizeZ / TILE), n = idx.length / 3, of = new Uint16Array(n), at = new Uint32Array(cols * rows + 1), cell = (a: number, b: number, c: number, min: number, most: number): number => Math.min(most - 1, Math.max(0, Math.floor(((a + b + c) / 3 - min) / TILE)));
  for (let t = 0; t < n; t++) { const a = idx[t * 3]! * 6, b = idx[t * 3 + 1]! * 6, c = idx[t * 3 + 2]! * 6; at[(of[t] = cell(v[a + 2]!, v[b + 2]!, v[c + 2]!, WORLD.minZ, rows) * cols + cell(v[a]!, v[b]!, v[c]!, WORLD.minX, cols)) + 1]!++; }
  for (let i = 0; i < cols * rows; i++) at[i + 1]! += at[i]!;
  const tiles: Tile[] = Array.from({ length: cols * rows }, (_, i) => ({ base: at[i]! * 3, count: (at[i + 1]! - at[i]!) * 3, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] })), next = at.slice(), out = new Uint32Array(idx.length);
  for (let t = 0; t < n; t++) { const q = tiles[of[t]!]!; let o = next[of[t]!]!++ * 3; for (let k = 0; k < 3; k++) { const i = (out[o++] = idx[t * 3 + k]!) * 6; for (let d = 0; d < 3; d++) { const e = v[i + d]!; if (e < q.min[d]!) q.min[d] = e; if (e > q.max[d]!) q.max[d] = e; } } }
  return { idx: out, tiles: tiles.filter((t) => t.count) };
}

/** What is laid; the rest of the ground may come along. */
export type Laying = Pick<GroundData, 'vertices' | 'indices' | 'marks' | 'markCount' | 'firm'>;
/** `vertices`, `indices` and `marks` are ready to be drawn; `tiles` are pieces of `indices`. */
export interface GroundMesh extends GroundData { tiles: Tile[] }
/** Surfaces of the railway and the quay have nothing within a centimetre above or below them: they may lie a little further off the land. */
const ALONE = new Set<number>([K.Ballast, K.Quay, K.Side, K.Track, K.Retain]);
/** Paved yards lie 2 mm above the pavement: both keep closer to the land, or it comes through. */
const PAVED = new Set<number>([K.Walk, K.Plaza, K.Lot]);
export function layGround<G extends Laying>(g: G): G & { tiles: Tile[] } {
  const v = g.vertices, whole = new Uint8Array(v.length / 6); for (let i = 0; i < g.firm.length; i += 2) whole.fill(1, g.firm[i]!, g.firm[i + 1]!);
  /** The bed runs on over the viaduct, which stands on the land. */ const placed = (a: number, b: number, c: number): boolean => !!whole[a] && !!whole[b] && !!whole[c] && (!ALONE.has(v[a * 6 + 5]!) || v[a * 6]! + v[b * 6]! + v[c * 6]! < VIADUCT_X * 3);
  const cut = cutToLand(v, 6, LAND_FINE ? rounder(v, 6, g.indices) : g.indices, (a, b, c) => (placed(a, b, c) ? Infinity : ALONE.has(v[a * 6 + 5]!) ? 0.005 : PAVED.has(v[a * 6 + 5]!) ? 0.0013 : 0.002)), sorted = inTiles(cut.v, cut.idx), paint = bentPaint(g.marks, g.markCount); return { ...g, firm: [], vertices: cut.v, indices: sorted.idx, tiles: sorted.tiles, marks: paint.data, markCount: paint.count };
}
