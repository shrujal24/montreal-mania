/**
 * Streets, sidewalks, kerbs, parks, quays and elevated decks as meshes; road centrelines as a lookup grid for the ground
 * shader; painted markings as instanced quads; and the coarse maps ray-traced light uses to know what the ground looks like.
 */
import earcut from 'earcut';
import { CURB_H, LAKE_Y, WORLD, worldGrid } from '../shared/geo-ref.ts';
import { LAND_CELL, landPieces, riseAt } from '../shared/rise.ts';
import { DIVE, DIVE_LINES, GATE_X, RAIL_TOP, VIADUCT_X, bedAt, bedLines, bedPieces, bedRun, bedSpans, diveAt, diving } from '../shared/rail.ts';
import { bends, trackless } from '../shared/rail-bends.ts';
import { LAND_FINE, RAIL_FINE } from '../shared/sheets.ts';
import { FOLDS, isHilly, landAt } from '../shared/land.ts';
import { DOWNTOWN } from '../shared/sheets.ts';
import type { Poly, StreetsFile } from '../shared/city-types.ts';
import { rng } from '../core/geo.ts';
import { M, defineMaterial } from '../core/materials.ts';
import { PrimKind, PrimList, primFlags } from '../render/bvh.ts';
import { HF_H, HF_TEXEL, HF_W, rasterTri } from './city.ts';
import { clear, Elevated } from './ramps.ts';
import { rounder } from './slivers.ts';
import { deckCells, deckLines } from './viaduct-lines.ts';
import { EXACT, islands } from './islands.ts';
import { FLOORS, PAVE, stepped, WALK_UP, WALK_WIDTH, WALKS } from '../shared/bentway-ground.ts';

export const K = { Road: 0, Walk: 1, Plaza: 2, Grass: 3, Lot: 4, Board: 5, Kerb: 6, Deck: 7, Ballast: 8, Pool: 9, Quay: 10, Outer: 11, Side: 12, Track: 13, /** walls of the railway; v = metres below their top, or inside the cut minus the metres above their foot */ Retain: 14, /** u = metres from its edge, v = 0 sand, 1 gravel */ Sand: 15,
  /** The expressway and its ramps (wgsl/viaduct.wgsl). u = metres along, v = height above the road: outer faces, */ Flank: 16, /** those of a deck that stands open, whose girders lie back, */ Girt: 17, /** the inner side of a parapet; */ Inner: 18, /** its top, v = metres across it; */ Coping: 19, /** the underside */ Under: 20 } as const;
/** From Spadina Avenue to Bay Street, x. */ const QUAY_TRAIL = [-1116, 126] as const;
type Spot = readonly [x: number, z: number];
/** A line, where `on` says so, in as few straight pieces as stay within `off` metres of it. */
function stretches(t: readonly number[], off: number, on: (x: number, z: number) => boolean): [Spot, Spot][] {
  const out: [Spot, Spot][] = [], lay = (p: Spot[]): void => {
    for (let i = 0; i < p.length - 1;) { let j = i + 1; for (; j + 1 < p.length; j++) { const a = p[i]!, b = p[j + 1]!, l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > 40 || p.slice(i + 1, j + 1).some((q) => Math.abs((q[0] - a[0]) * (b[1] - a[1]) - (q[1] - a[1]) * (b[0] - a[0])) > off * l)) break; } out.push([p[i]!, p[j]!]); i = j; }
  };
  let run: Spot[] = []; for (let i = 0; i < t.length; i += 2) if (on(t[i]!, t[i + 1]!)) run.push([t[i]!, t[i + 1]!]); else { lay(run); run = []; } lay(run); return out;
}
const MARK_MANHOLE = 8, MARK_DRAIN = 9, MARK_TACTILE = 10, MARK_TREE = 11, MARK_LID = 12, MARK_SPRAY = 14;

export interface GroundData {
  /** pos xyz, u, v, kind */ vertices: Float32Array; indices: Uint32Array;
  segs: ArrayBuffer; segCells: Uint32Array; segIdx: Uint32Array;
  marks: ArrayBuffer; markCount: number;
  /** RGBA8 like the height field: sqrt albedo, a = 255 where water. */ map: Uint8ClampedArray;
  /** Manholes that may steam in the cold. */ vents: [number, number, number][];
  /** What nobody walks through: ramps where they stand on the ground, building sites. Counter-clockwise from above. */ solids: number[][];
  /** Vertices whose triangles already lie as they should in the world, so nothing may cut them along the bends of the land: from, to (without the last), from, to … Of those on the railway only what lies west of its viaduct. */ firm: number[];
  /** What kind of surface is where, a byte per texel of the height field (1.25 m), and the lookup in it. */ kinds: Uint8Array; kindAt(x: number, z: number): number;
}

/** Numbers added one after the other. They lie outside the region that all JavaScript of a tab shares (shared/room.ts); a number array would lie in it, together with every shorter self it had while it grew. */
class Row<A extends Float64Array | Uint32Array> {
  length = 0; constructor(/** With room at the end. */ public a: A) {}
  /** Three numbers, or six. */
  push(a: number, b: number, c: number, d?: number, e?: number, f?: number): void {
    if (this.length + 6 > this.a.length) { const more = new (this.a.constructor as new (n: number) => A)(this.a.length * 2); more.set(this.a); this.a = more; } const o = this.a, n = this.length; o[n] = a; o[n + 1] = b; o[n + 2] = c;
    if (d === undefined) { this.length = n + 3; return; } o[n + 3] = d; o[n + 4] = e!; o[n + 5] = f!; this.length = n + 6;
  }
  /** Without the room. */ get all(): A { return this.a.subarray(0, this.length) as A; }
}
class MeshOut {
  readonly p = new Row(new Float64Array(1 << 20)); readonly i = new Row(new Uint32Array(1 << 19));
  v(x: number, y: number, z: number, u: number, v: number, k: number): number { this.p.push(x, y, z, u, v, k); return this.p.length / 6 - 1; }
}
/** What a square is paved with, and the angle of the pattern. 0 grey stones, 1 granite slabs, 2 concrete panels, 3 the red setts of the harbour with their maple leaves, 4 red brick, 5 the granite of Yonge and Dundas, 6 red setts without leaves round the slip at Spadina (concrete panels in the park beside it). */
function paving(poly: Poly): [number, number] {
  const p = poly.outer, n = p.length / 2; let x = 0, z = 0, best = 0, a = 0;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n, dx = p[j * 2]! - p[i * 2]!, dz = p[j * 2 + 1]! - p[i * 2 + 1]!, l = Math.hypot(dx, dz); x += p[i * 2]! / n; z += p[i * 2 + 1]! / n; if (l > best) { best = l; a = Math.atan2(dz, dx); } }
  a -= Math.round(a / (Math.PI / 2)) * (Math.PI / 2); const h = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
  if (!DOWNTOWN) return [h < 0.5 ? 2 : h < 0.8 ? 0 : 1, a]; if (Math.abs(x - 356) < 60 && Math.abs(z + 950) < 60) return [5, 0]; if (z > 770) return [x > -1200 && x < -1000 ? 6 : h < 0.7 ? 3 : 1, a]; if (x > -230 && x < 120 && z > -800 && z < -540) return [2, a]; if (x > -170 && x < 340 && z > -430 && z < 170) return [1, a]; if (x > 430 && z > -360 && z < 430) return [h < 0.8 ? 4 : 0, a];
  return [h < 0.5 ? 0 : h < 0.72 ? 2 : h < 0.88 ? 1 : 4, a];
}
const flatOf = (poly: Poly) => { const f = poly.outer.slice(), h: number[] = []; for (const r of poly.holes ?? []) { h.push(f.length / 2); for (const c of r) f.push(c); } return { f, h }; };

/** Calls back with triangles wound to face up (or down). */
function triangulate(poly: Poly, up: boolean, emit: (ax: number, az: number, bx: number, bz: number, cx: number, cz: number, ia: number, ib: number, ic: number) => void): number[] {
  const { f, h } = flatOf(poly), t = earcut(f, h, 2);
  for (let k = 0; k < t.length; k += 3) {
    let a = t[k]!, b = t[k + 1]!, c = t[k + 2]!;
    const cr = (f[b * 2]! - f[a * 2]!) * (f[c * 2 + 1]! - f[a * 2 + 1]!) - (f[c * 2]! - f[a * 2]!) * (f[b * 2 + 1]! - f[a * 2 + 1]!);
    if (cr > 0 === up) { const q = b; b = c; c = q; }
    emit(f[a * 2]!, f[a * 2 + 1]!, f[b * 2]!, f[b * 2 + 1]!, f[c * 2]!, f[c * 2 + 1]!, a, b, c);
  }
  return f;
}

/** The bed of the railway for rays: where its pieces fill a triangle of the land's grid, that triangle in one piece, or there would be three times as much to search. */
class Whole {
  private readonly of = new Map<number, { area: number; half: number; i: number; j: number; p: number[] }>();
  /** The part (0, k, k + 3) of a piece: x, height, z of each corner. */
  add(q: readonly number[], k: number, low: number): void {
    const ax = q[0]!, az = q[2]!, bx = q[k]!, bz = q[k + 2]!, cx = q[k + 3]!, cz = q[k + 5]!, x = ((ax + bx + cx) / 3 - WORLD.minX) / LAND_CELL, z = ((az + bz + cz) / 3 - WORLD.minZ) / LAND_CELL, i = Math.floor(x), j = Math.floor(z), half = x - i > z - j ? 1 : 0, key = (i + 4096) * 16384 + (j + 4096) * 2 + half;
    let c = this.of.get(key); if (!c) this.of.set(key, (c = { area: 0, half, i, j, p: [] })); const n = ((bx - ax) * (cz - az) - (cx - ax) * (bz - az)) / 2; c.area += n; if (Math.abs(n) > 0.01) c.p.push(ax, q[1]! - low, az, bx, q[k + 1]! - low, bz, cx, q[k + 4]! - low, cz);
  }
  /** `alone`: nothing else lies below the land in this square. There the floor may go on below its banks, where no ray comes. */
  each(bed: (x: number, z: number) => number, alone: (x0: number, z0: number, x1: number, z1: number) => boolean, ray: (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number) => void): void {
    for (const { area, half, i, j, p } of this.of.values()) {
      const x0 = WORLD.minX + i * LAND_CELL, z0 = WORLD.minZ + j * LAND_CELL, x1 = x0 + LAND_CELL, z1 = z0 + LAND_CELL, mx = half ? x1 : x0, mz = half ? z0 : z1, turn = area > 0 === !!half, a = [x0, bed(x0, z0), z0] as const, b = [mx, bed(mx, mz), mz] as const, c = [x1, bed(x1, z1), z1] as const;
      if (Math.abs(area) < (LAND_CELL * LAND_CELL) / 2 - 0.5 && !(Math.max(a[1], b[1], c[1]) < -1 && alone(x0, z0, x1, z1))) { for (let k = 0; k < p.length; k += 9) ray(p[k]!, p[k + 1]!, p[k + 2]!, p[k + 3]!, p[k + 4]!, p[k + 5]!, p[k + 6]!, p[k + 7]!, p[k + 8]!); continue; }
      if (turn) ray(...a, ...b, ...c); else ray(...a, ...c, ...b);
    }
  }
}

/** `triangulate` for the bed of the railway: with the new land without slivers, since every triangle is cut wherever the bed bends. */
function rounded(p: Poly, up: boolean, emit: (ax: number, az: number, bx: number, bz: number, cx: number, cz: number) => void): void {
  if (!LAND_FINE) { triangulate(p, up, emit); return; } const l: number[] = [], f = triangulate(p, up, (_a, _b, _c, _d, _e, _f, a, b, c) => l.push(a, b, c)), v = new Float32Array((f.length / 2) * 3); for (let i = 0; i < f.length; i += 2) { v[(i / 2) * 3] = f[i]!; v[(i / 2) * 3 + 2] = f[i + 1]!; }
  const o = rounder(v, 3, Uint32Array.from(l)); for (let i = 0; i < o.length; i += 3) { const a = o[i]! * 2, b = o[i + 1]! * 2, c = o[i + 2]! * 2; emit(f[a]!, f[a + 1]!, f[b]!, f[b + 1]!, f[c]!, f[c + 1]!); }
}

/** What a ray sees of a lawn that is not flat, as bright as in the coarse map of the flat ones. */
const LAWN = FOLDS.length ? defineMaterial('lawn.slope', { color: [0.08, 0.11, 0.035], rough: 1 }) : 0;
/** Side of the squares into which hilly ground is cut, metres. */
const FACET = 3;
/** Hands on the pieces of a triangle on either side of a line of constant x (axis 0) or z (axis 1). */
function part(p: readonly number[], axis: 0 | 1, at: number, below: boolean): number[] {
  const o: number[] = [], n = p.length / 2, s = below ? -1 : 1; for (let i = 0; i < n; i++) { const j = (i + 1) % n, a = (p[i * 2 + axis]! - at) * s, b = (p[j * 2 + axis]! - at) * s; if (a >= 0) o.push(p[i * 2]!, p[i * 2 + 1]!); if ((a > 0 && b < 0) || (a < 0 && b > 0)) { const t = a / (a - b), q: [number, number] = [p[i * 2]! + (p[j * 2]! - p[i * 2]!) * t, p[i * 2 + 1]! + (p[j * 2 + 1]! - p[i * 2 + 1]!) * t]; q[axis] = at; o.push(q[0], q[1]); } } return o;
}
/** Cuts a triangle along the grid of hilly ground; neighbours are cut at the same places, so no gap opens between lawn and path. What lies outside comes back in one piece. */
function facets(tri: readonly number[], emit: (piece: number[]) => void): void {
  let rest: number[][] = [tri.slice()];
  for (const { box: [x0, z0, x1, z1] } of FOLDS) {
    const next: number[][] = []; for (const p of rest) {
      let q = p; for (const [axis, at, below] of [[0, x0, true], [0, x1, false], [1, z0, true], [1, z1, false]] as const) { if (q.length < 6) break; const out = part(q, axis, at, below); if (out.length >= 6) next.push(out); q = part(q, axis, at, !below); } if (q.length < 6) continue;
      const xs = q.filter((_, i) => !(i & 1)), a = Math.floor((Math.min(...xs) - x0) / FACET), b = Math.ceil((Math.max(...xs) - x0) / FACET);
      for (let i = a; i < b; i++) { const s = part(part(q, 0, x0 + i * FACET, false), 0, x0 + (i + 1) * FACET, true); if (s.length < 6) continue; const zs = s.filter((_, k) => k & 1), c = Math.floor((Math.min(...zs) - z0) / FACET), d = Math.ceil((Math.max(...zs) - z0) / FACET); for (let j = c; j < d; j++) { const t = part(part(s, 1, z0 + j * FACET, false), 1, z0 + (j + 1) * FACET, true); if (t.length >= 6) emit(t); } }
    } rest = next;
  }
  for (const p of rest) emit(p);
}

/** With the new land hilly ground comes in squares as large as their ground is even in the world (within `EVEN` metres), since the terraces level out what the land does below them. */
const SIDES = [FACET * 4, FACET * 2, FACET], EVEN = 0.002;
/** A flat piece of a square: x, height in the world, z of its corners. */
type Slab = readonly number[];
/** The surface of one square. All that lies on it, lawn or paving, lies on these same pieces, so nothing comes through what is 3 mm above it: an even square in two halves, the smallest ones cut where the land bends as well. */
interface Cell { x: number; z: number; side: number; slabs: Slab[] }
const cells = new Map<string, Cell | null>(), world = (x: number, z: number): number => landAt(x, z) + riseAt(x, z);
/** Null where a square has to be divided. */
function cellAt(x: number, z: number, side: number): Cell | null {
  const key = `${x},${z},${side}`; let c = cells.get(key); if (c !== undefined) return c; const H = (a: number, b: number): number => world(x + a, z + b), h = H(0, 0), sx = (H(side, 0) - h) / side, sz = (H(0, side) - h) / side; let even = true;
  for (let a = 0; a <= side && even; a += FACET / 4) for (let b = 0; b <= side; b += FACET / 4) if (Math.abs(H(a, b) - h - sx * a - sz * b) > EVEN) { even = false; break; }
  if (!even && side > FACET) c = null; else {
    c = { x, z, side, slabs: [] }; const X = x + side, Z = z + side, put = (r: readonly number[]): void => { for (let i = 2; i + 3 < r.length; i += 2) c!.slabs.push([r[0]!, world(r[0]!, r[1]!), r[1]!, r[i]!, world(r[i]!, r[i + 1]!), r[i + 1]!, r[i + 2]!, world(r[i + 2]!, r[i + 3]!), r[i + 3]!]); };
    for (const half of [[x, z, X, z, X, Z], [x, z, X, Z, x, Z]]) if (even) put(half); else landPieces(half, put);
  } cells.set(key, c); return c;
}
/** Twice the area of a piece, signed. */
const area2 = (p: readonly number[]): number => { let s = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) s += p[j]! * p[i + 1]! - p[i]! * p[j + 1]!; return s; };
/** The part of a convex piece that lies on a slab. */
function onSlab(p: readonly number[], t: Slab): number[] {
  const turn = Math.sign(area2([t[0]!, t[2]!, t[3]!, t[5]!, t[6]!, t[8]!])); let q = p as number[];
  for (let e = 0; e < 9 && q.length > 5; e += 3) {
    const f = (e + 3) % 9, ax = t[e]!, az = t[e + 2]!, dx = t[f]! - ax, dz = t[f + 2]! - az, L = turn / (Math.hypot(dx, dz) || 1), side = (i: number): number => { const d = (dx * (q[i + 1]! - az) - dz * (q[i]! - ax)) * L; return Math.abs(d) < 1e-6 ? 0 : d; }, o: number[] = [];
    for (let i = 0; i < q.length; i += 2) { const j = (i + 2) % q.length, a = side(i), b = side(j); if (a >= 0) o.push(q[i]!, q[i + 1]!); if (a * b < 0) { const u = a / (a - b); o.push(q[i]! + (q[j]! - q[i]!) * u, q[i + 1]! + (q[j + 1]! - q[i + 1]!) * u); } } q = o;
  } return q;
}
const slabAt = (t: Slab): ((x: number, z: number) => number) => { const bx = t[3]! - t[0]!, bz = t[5]! - t[2]!, cx = t[6]! - t[0]!, cz = t[8]! - t[2]!, d = bx * cz - cx * bz, sx = ((t[4]! - t[1]!) * cz - (t[7]! - t[1]!) * bz) / d, sz = ((t[7]! - t[1]!) * bx - (t[4]! - t[1]!) * cx) / d; return (x, z) => t[1]! + sx * (x - t[0]!) + sz * (z - t[2]!); };
/** The corners of a slab, in the order in which its area has this sign. */
const facing = (t: Slab, turn: number): number[] => { const a = [t[0]!, t[2]!, t[3]!, t[5]!, t[6]!, t[8]!]; return area2(a) * turn < 0 ? [a[0]!, a[1]!, a[4]!, a[5]!, a[2]!, a[3]!] : a; };
/** Shares a triangle out among the squares: `into` gets the part on each of them, `rest` what lies outside all hills. */
function shared(tri: readonly number[], into: (piece: number[], c: Cell) => void, rest: (piece: number[]) => void): void {
  const down = (q: number[], x0: number, z0: number, k: number): void => {
    const side = SIDES[k]!, xs = q.filter((_, i) => !(i & 1)), a = Math.floor((Math.min(...xs) - x0) / side), b = Math.ceil((Math.max(...xs) - x0) / side);
    for (let i = a; i < b; i++) { const s = part(part(q, 0, x0 + i * side, false), 0, x0 + (i + 1) * side, true); if (s.length < 6) continue; const zs = s.filter((_, n) => n & 1), c = Math.floor((Math.min(...zs) - z0) / side), d = Math.ceil((Math.max(...zs) - z0) / side);
      for (let j = c; j < d; j++) { const t = part(part(s, 1, z0 + j * side, false), 1, z0 + (j + 1) * side, true); if (t.length < 6) continue; const x = x0 + i * side, z = z0 + j * side, cell = cellAt(x, z, side); if (cell) into(t, cell); else down(t, x, z, k + 1); } }
  };
  let left: number[][] = [tri.slice()];
  for (const { box: [x0, z0, x1, z1] } of FOLDS) {
    const next: number[][] = []; for (const p of left) { let q = p; for (const [axis, at, below] of [[0, x0, true], [0, x1, false], [1, z0, true], [1, z1, false]] as const) { if (q.length < 6) break; const out = part(q, axis, at, below); if (out.length >= 6) next.push(out); q = part(q, axis, at, !below); } if (q.length >= 6) down(q, x0, z0, 0); } left = next;
  }
  for (const p of left) rest(p);
}

const PER_M = 1 / HF_TEXEL;
/** What lies under a point. On its own, because a function made inside buildGround would keep alive everything that was made there. */
export const finder = (kinds: Uint8Array) => (x: number, z: number): number => { const i = Math.floor((x - WORLD.minX) * PER_M), j = Math.floor((z - WORLD.minZ) * PER_M); return i < 0 || j < 0 || i >= HF_W || j >= HF_H ? K.Outer : kinds[j * HF_W + i]!; };

/** `pits`: openings that landmarks need in the pavement, such as stairs to the subway. */
export function buildGround(s: StreetsFile, prims: PrimList, height: Float32Array, pits: readonly number[][] = []): GroundData {
  const m = new MeshOut(), R = rng(99), firm: number[] = [];
  height.fill(LAKE_Y);
  /** With the new land the bed of the railway bends every few metres. The expressway lies in cuts of its own in the west, whose floor stays as deep below the land as it was. */
  const bent = (d: StreetsFile['decks'][number]): StreetsFile['decks'][number] => (RAIL_FINE && !trackless(d, s.rail) ? { ...d, poly: { outer: bends(d.poly.outer), ...(d.poly.holes ? { holes: d.poly.holes.map(bends) } : {}) } } : d);
  const cuts = s.decks.filter((d) => d.kind === 'cut').map(bent), unders = s.decks.filter((d) => d.kind === 'under').map(bent); // the floor of the railway cut, before the land around it is put on top
  const sunk = new Set([...cuts, ...unders].filter((d) => RAIL_FINE && trackless(d, s.rail))), bed = (d: (typeof cuts)[number], x: number, z: number): number => bedAt(x, sunk.has(d) ? undefined : z);
  const pieces = (d: (typeof cuts)[number], tri: number[], emit: (q: number[]) => void): void => { if (sunk.has(d)) emit([0, 2, 4].flatMap((i) => [tri[i]!, bedAt(tri[i]!), tri[i + 1]!])); else bedPieces(tri, emit); };
  const floor = (d: (typeof cuts)[number], x: number, z: number): number => bed(d, x, z) - (d.dive ? diveAt(x) : 0);
  for (const d of cuts) rounded(d.poly, true, (ax, az, bx, bz, cx, cz) => pieces(d, [ax, az, bx, bz, cx, cz], (q) => { const y = (i: number): number => q[i + 1]! - (d.dive ? diveAt(q[i]!) : 0); for (let i = 3; i + 3 < q.length; i += 3) rasterTri(height, q[0]!, y(0), q[2]!, q[i]!, y(i), q[i + 2]!, q[i + 3]!, y(i + 3), q[i + 5]!, true); }));
  /** One triangle of hilly ground, laid at `y` where nothing rises, for the height field and for rays, which know the plane of the streets only. */
  const flatTri = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, y: number, kind: number, what: 'both' | 'height' | 'ray' = 'both'): void => {
    const deep = Math.min(ay, by, cy) < y - 0.01, high = Math.max(ay, by, cy) > y + 0.01; if (what !== 'ray') rasterTri(height, ax, ay, az, bx, by, bz, cx, cy, cz, deep);
    if (what !== 'height' && (deep || high)) prims.push(ax, ay, az, bx - ax, by - ay, bz - az, cx - ax, cy - ay, cz - az, primFlags(false, PrimKind.Mesh, kind === K.Grass ? LAWN : M.concrete), 0);
  };
  /** Rays need the surface of a square of hilly ground once, not again for every path and lawn on it: what covers most of it gives the colour. `parts`: the pieces, for a square that is not covered all over. */
  const squares = new Map<Cell, { area: number; most: number; turn: number; y: number; kind: number; parts: { p: number[]; t: Slab; y: number; kind: number }[] }>();
  const laidOn = (p: readonly number[], t: Slab, y: number, kind: number, what: 'height' | 'ray'): void => { const h = slabAt(t), high = (x: number, z: number): number => y + h(x, z) - riseAt(x, z); landPieces(p, (r) => { for (let n = 2; n + 3 < r.length; n += 2) flatTri(r[0]!, high(r[0]!, r[1]!), r[1]!, r[n]!, high(r[n]!, r[n + 1]!), r[n + 1]!, r[n + 2]!, high(r[n + 2]!, r[n + 3]!), r[n + 3]!, y, kind, what); }); }; // (rays and the height field know the flat world, where the land bends below even ground)
  /** Ground that rises or falls: u and v carry its slope, and a quarter more on the kind says so to the shader. */
  const hilly = (poly: Poly, y: number, kind: number): void => {
    const seen = new Map<number, number>(), at = (x: number, z: number, high?: (x: number, z: number) => number): number => { const key = (Math.round(x * 500) + 2 ** 22) * 2 ** 23 + Math.round(z * 500) + 2 ** 22; let i = seen.get(key); if (i === undefined) { const e = 0.6; i = m.v(x, high ? high(x, z) : y + landAt(x, z), z, (landAt(x + e, z) - landAt(x - e, z)) / (2 * e), (landAt(x, z + e) - landAt(x, z - e)) / (2 * e), kind + 0.25); seen.set(key, i); } return i; };
    const tell = (A: number, B: number, C: number): void => { const q = m.p.a; flatTri(q[A]!, q[A + 1]!, q[A + 2]!, q[B]!, q[B + 1]!, q[B + 2]!, q[C]!, q[C + 1]!, q[C + 2]!, y, kind); }; // (in numbers of the vertices)
    const fan = (p: readonly number[], told: boolean): void => { for (let i = 1; i + 1 < p.length / 2; i++) {
      const x1 = p[i * 2]!, z1 = p[i * 2 + 1]!, x2 = p[i * 2 + 2]!, z2 = p[i * 2 + 3]!, [a, b, c] = [at(p[0]!, p[1]!), at(x1, z1), at(x2, z2)]; if (a === b || b === c || a === c || Math.abs((x1 - p[0]!) * (z2 - p[1]!) - (x2 - p[0]!) * (z1 - p[1]!)) < 1e-4) continue; m.i.push(a, b, c); if (told) tell(a * 6, b * 6, c * 6);
    } };
    if (!LAND_FINE) { triangulate(poly, true, (ax, az, bx, bz, cx, cz) => facets([ax, az, bx, bz, cx, cz], (p) => fan(p, true))); return; }
    const outside: number[][] = [], on = new Map<Cell, { pieces: number[][]; area: number }>(), from = m.p.length / 6;
    triangulate(poly, true, (ax, az, bx, bz, cx, cz) => shared([ax, az, bx, bz, cx, cz], (p, c) => { let e = on.get(c); if (!e) on.set(c, (e = { pieces: [], area: 0 })); e.pieces.push(p); e.area += area2(p); }, (p) => outside.push(p)));
    for (const [c, { pieces, area }] of on) {
      const full = Math.abs(area) > 2 * c.side * c.side - 0.004; let q = squares.get(c); if (!q) squares.set(c, (q = { area: 0, most: 0, turn: area, y, kind, parts: [] })); q.area += Math.abs(area); if (Math.abs(area) > q.most) Object.assign(q, { most: Math.abs(area), y, kind }); for (const t of c.slabs) {
        const h = slabAt(t), high = (x: number, z: number): number => y + h(x, z) - riseAt(x, z), whole = facing(t, area);
        for (const p of full ? [whole] : pieces.map((q) => onSlab(q, t))) {
          if (Math.abs(area2(p)) < 2e-4) continue; for (let i = 2; i + 3 < p.length; i += 2) { const A = at(p[0]!, p[1]!, high), B = at(p[i]!, p[i + 1]!, high), C = at(p[i + 2]!, p[i + 3]!, high); if (A !== B && B !== C && A !== C) m.i.push(A, B, C); }
          laidOn(p, t, y, kind, 'height'); q.parts.push({ p, t, y, kind });
        }
      }
    } firm.push(from, m.p.length / 6); seen.clear(); for (const p of outside) fan(p, true);
  };
  const isles = islands(s.road), onIsle = (p: Poly): boolean => { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (let i = 0; i < p.outer.length; i += 2) { x0 = Math.min(x0, p.outer[i]!); x1 = Math.max(x1, p.outer[i]!); z0 = Math.min(z0, p.outer[i + 1]!); z1 = Math.max(z1, p.outer[i + 1]!); } return isles.some(({ box: b }) => x0 > b[0] - 0.05 && z0 > b[1] - 0.05 && x1 < b[2] + 0.05 && z1 < b[3] + 0.05); };
  const flat = (polys: Poly[], y: number, kind: number) => {
    for (const poly of polys) {
      if (FOLDS.length) { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (let i = 0; i < poly.outer.length; i += 2) { x0 = Math.min(x0, poly.outer[i]!); x1 = Math.max(x1, poly.outer[i]!); z0 = Math.min(z0, poly.outer[i + 1]!); z1 = Math.max(z1, poly.outer[i + 1]!); } if (isHilly(x0, z0, x1, z1)) { hilly(poly, y, kind); continue; } }
      const base = m.p.length / 6, f = triangulate(poly, true, (ax, az, bx, bz, cx, cz, a, b, c) => { m.i.push(base + a, base + b, base + c); rasterTri(height, ax, y, az, bx, y, bz, cx, y, cz); });
      const own = kind === K.Plaza ? paving(poly) : kind === K.Walk && onIsle(poly) ? [0, EXACT] as const : null; for (let i = 0; i < f.length; i += 2) m.v(f[i]!, y, f[i + 1]!, own ? own[0] : f[i]!, own ? own[1] : f[i + 1]!, kind);
    }
  };
  const holds = (r: readonly number[], x: number, z: number) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1]! > z !== r[j + 1]! > z && x < ((r[j]! - r[i]!) * (z - r[i + 1]!)) / (r[j + 1]! - r[i + 1]!) + r[i]!) c = !c; return c; };
  const dug = (polys: Poly[]): Poly[] => (pits.length ? polys.map((p) => { const mine = pits.filter((q) => q.every((v, i) => i & 1 || holds(p.outer, v, q[i + 1]!)) && !p.holes?.some((h) => holds(h, (q[0]! + q[4]!) / 2, (q[1]! + q[5]!) / 2))); return mine.length ? { ...p, holes: [...(p.holes ?? []), ...mine] } : p; }) : polys);
  /** Yards lie on top of the pavement: one that reaches over the edge of an opening is left out, the pavement below it is cut anyway. */
  const spans = pits.map((q) => { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (let i = 0; i < q.length; i += 2) { x0 = Math.min(x0, q[i]!); x1 = Math.max(x1, q[i]!); z0 = Math.min(z0, q[i + 1]!); z1 = Math.max(z1, q[i + 1]!); } return [x0, z0, x1, z1] as const; });
  const besides = (polys: Poly[]): Poly[] => dug(polys.filter(({ outer: o }) => !pits.some((q, k) => { const [x0, z0, x1, z1] = spans[k]!; for (let i = 0; i < o.length; i += 2) if (o[i]! > x0 && o[i]! < x1 && o[i + 1]! > z0 && o[i + 1]! < z1 && holds(q, o[i]!, o[i + 1]!)) return true; return false; })));
  /** Below the Gardiner: the patterns carry what the shader needs to know about their edges (src/shared/bentway-ground.ts). */
  const bentway = (): void => {
    for (const f of FLOORS) {
      const y = CURB_H + f.up / 1000; if (!f.rim) { const base = m.p.length / 6, v = triangulate({ outer: f.ring }, true, (_ax, _az, _bx, _bz, _cx, _cz, a, b, c) => { m.i.push(base + a, base + b, base + c); }); for (let i = 0; i < v.length; i += 2) m.v(v[i]!, y, v[i + 1]!, f.pave, f.turn, K.Plaza); continue; }
      const RIM = 0.9, inner = [f.ring, ...(f.holes ?? [])].map((r, i) => stepped(r, i ? RIM : -RIM)), base = m.p.length / 6, v = triangulate({ outer: inner[0]!, holes: inner.slice(1) }, true, (_ax, _az, _bx, _bz, _cx, _cz, a, b, c) => { m.i.push(base + a, base + b, base + c); }); for (let i = 0; i < v.length; i += 2) m.v(v[i]!, y, v[i + 1]!, f.pave, RIM, K.Plaza);
      [f.ring, ...(f.holes ?? [])].forEach((r, k) => { const q = inner[k]!, n = r.length / 2, at = m.p.length / 6; for (let i = 0; i < n; i++) { m.v(r[i * 2]!, y, r[i * 2 + 1]!, f.pave, 0, K.Plaza); m.v(q[i * 2]!, y, q[i * 2 + 1]!, f.pave, RIM, K.Plaza); } for (let i = 0; i < n; i++) { const a = at + i * 2, b = at + ((i + 1) % n) * 2; if (k) m.i.push(a, a + 1, b, b, a + 1, b + 1); else m.i.push(a, b, a + 1, b, b + 1, a + 1); } });
    }
    // boards: one piece from pillar to pillar, square to its own edges; how far across one is goes along with the number of the pattern
    for (const { north: n, south: s } of WALKS) for (let i = 0; i + 1 < n.length; i++) { const a = n[i]!, b = n[i + 1]!, c = s[i + 1]!, d = s[i]!, t = Math.atan2(b[1] - a[1], b[0] - a[0]), y = CURB_H + WALK_UP / 1000, base = m.p.length / 6; for (const [p, w] of [[a, 0], [b, 0], [c, WALK_WIDTH], [d, WALK_WIDTH]] as const) m.v(p[0], y, p[1], PAVE.boards + w / 100, t, K.Plaza); m.i.push(base, base + 2, base + 1, base, base + 3, base + 2); }
  };
  // sand and gravel on the paving: a rim that thins out towards the edge, and the rest
  /** Is the ground below it a terrace, as high everywhere in the world and only not in the flat one? Then sand goes up with it. */
  const terrace = ({ outer: o }: Poly, within: number): boolean => {
    if (!LAND_FINE) return false; let lo = 1e9, hi = -1e9, up = false, x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; const ask = (x: number, z: number): boolean => { const w = world(x, z); lo = Math.min(lo, w); hi = Math.max(hi, w); up ||= Math.abs(landAt(x, z)) > 0.01; return hi - lo < within; };
    for (let i = 0; i < o.length; i += 2) { x0 = Math.min(x0, o[i]!); x1 = Math.max(x1, o[i]!); z0 = Math.min(z0, o[i + 1]!); z1 = Math.max(z1, o[i + 1]!); if (!ask(o[i]!, o[i + 1]!)) return false; }
    for (let x = x0 + 1; x < x1; x += 2) for (let z = z0 + 1; z < z1; z += 2) if (inRing(o, x, z) && !ask(x, z)) return false; return up;
  };
  /** Sand and gravel lie flat, so they stay away from hollows and hills: there the lawn below shows. */
  const level = ({ outer: o }: Poly): boolean => {
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (let i = 0; i < o.length; i += 2) { x0 = Math.min(x0, o[i]!); x1 = Math.max(x1, o[i]!); z0 = Math.min(z0, o[i + 1]!); z1 = Math.max(z1, o[i + 1]!); if (Math.abs(landAt(o[i]!, o[i + 1]!)) > 0.1) return false; }
    for (let x = x0 + 2; x < x1; x += 4) for (let z = z0 + 2; z < z1; z += 4) if (Math.abs(landAt(x, z)) > 0.1) return false; return true;
  };
  const RIM_ = 0.6, heap = (poly: Poly, up: number, coarse: 0 | 1, raised = false): void => {
    const y = (x: number, z: number): number => (raised ? up + landAt(x, z) : up), from = m.p.length / 6;
    const r = poly.outer, n = r.length / 2, inner: number[] = []; let twice = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; twice += r[i * 2]! * r[j * 2 + 1]! - r[j * 2]! * r[i * 2 + 1]!; } const way = Math.sign(twice) || 1;
    for (let i = 0; i < n; i++) {
      const p = (i + n - 1) % n, q = (i + 1) % n; let ax = r[i * 2]! - r[p * 2]!, az = r[i * 2 + 1]! - r[p * 2 + 1]!, bx = r[q * 2]! - r[i * 2]!, bz = r[q * 2 + 1]! - r[i * 2 + 1]!; const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1; ax /= la; az /= la; bx /= lb; bz /= lb;
      let nx = -(az + bz) * way, nz = (ax + bx) * way; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l; const k = RIM_ / Math.max(0.4, (nz * bx - nx * bz) * way); inner.push(r[i * 2]! + nx * k, r[i * 2 + 1]! + nz * k);
    }
    const base = m.p.length / 6, f = triangulate({ outer: inner, holes: poly.holes }, true, (_ax, _az, _bx, _bz, _cx, _cz, a, b, c) => { m.i.push(base + a, base + b, base + c); }); for (let i = 0; i < f.length; i += 2) m.v(f[i]!, y(f[i]!, f[i + 1]!), f[i + 1]!, RIM_, coarse, K.Sand);
    const rim = m.p.length / 6; for (let i = 0; i < n; i++) { m.v(r[i * 2]!, y(r[i * 2]!, r[i * 2 + 1]!), r[i * 2 + 1]!, 0, coarse, K.Sand); m.v(inner[i * 2]!, y(inner[i * 2]!, inner[i * 2 + 1]!), inner[i * 2 + 1]!, RIM_, coarse, K.Sand); }
    for (let i = 0; i < n; i++) { const a = rim + i * 2, b = rim + ((i + 1) % n) * 2; if (way > 0) m.i.push(a, a + 1, b, b, a + 1, b + 1); else m.i.push(a, b, a + 1, b, b + 1, a + 1); } if (raised) firm.push(from, m.p.length / 6);
  };

  flat(s.road.map((p) => ({ ...p, holes: (p.holes ?? []).map((ring) => isles.find((q) => q.ring === ring)?.band?.flat() ?? ring) })), 0, K.Road);
  for (const { ring, band, wide } of isles) if (band) band.forEach((l, i) => { // the band around an island, which knows how far the kerb is
    const n = band.length, j = (i + 1) % n, next = band[j]!, x = ring[i * 2]!, z = ring[i * 2 + 1]!, X = ring[j * 2]!, Z = ring[j * 2 + 1]!, tri = (p: number[], q: number[], r: number[]): void => { const [a, b, c] = (q[0]! - p[0]!) * (r[1]! - p[1]!) - (r[0]! - p[0]!) * (q[1]! - p[1]!) > 0 ? [p, r, q] : [p, q, r]; m.i.push(...([a!, b!, c!].map((v) => m.v(v[0]!, 0, v[1]!, v[2]!, EXACT, K.Road)) as [number, number, number])); rasterTri(height, a![0]!, 0, a![1]!, b![0]!, 0, b![1]!, c![0]!, 0, c![1]!); };
    for (let k = 0; k + 3 < l.length; k += 2) tri([x, z, 0], [l[k]!, l[k + 1]!, wide], [l[k + 2]!, l[k + 3]!, wide]); const a = [l.at(-2)!, l.at(-1)!, wide], b = [next[0]!, next[1]!, wide]; tri([x, z, 0], a, b); tri([x, z, 0], b, [X, Z, 0]);
  });
  if (s.yards) { const { grass, lot, paved, sand, gravel } = s.yards; flat(besides(grass), CURB_H + 0.003, K.Grass); flat(besides(lot), CURB_H + 0.002, K.Lot); flat(besides(paved), CURB_H + 0.002, K.Plaza); for (const [l, y, coarse] of [[sand, 0.004, 0], [gravel, 0.003, 1]] as const) for (const p of l) { const up = terrace(p, 0.001); if (up || level(p)) heap(p, CURB_H + y, coarse, up); } } /* first: what lies below them need not be painted */ flat(dug(s.sidewalk), CURB_H, K.Walk); flat(dug(s.plaza), CURB_H, K.Plaza); flat(s.grass, CURB_H, K.Grass); for (const p of s.sand ?? []) heap(p, CURB_H + 0.02, 0, terrace(p, 0.01)); if (DOWNTOWN) bentway();
  for (const outer of pits) triangulate({ outer }, true, (ax, az, bx, bz, cx, cz) => rasterTri(height, ax, CURB_H, az, bx, CURB_H, bz, cx, CURB_H, cz)); // the coarse map of heights knows nothing of them, so that nobody sinks in beside the edge
  const whole = (p: Poly) => p.outer.every((v, i) => (i & 1 ? v > WORLD.minZ - 59.9 && v < WORLD.maxZ + 59.9 : v > WORLD.minX - 59.9 && v < WORLD.maxX + 59.9)); // a pool cut in half by the end of the data becomes a lawn
  flat(s.lot, CURB_H, K.Lot); flat(s.boardwalk, CURB_H, K.Board); flat(s.pool.filter(whole), CURB_H + 0.02, K.Pool); flat(s.pool.filter((p) => !whole(p)), CURB_H, K.Grass);
  for (const [c, q] of squares) { // the surface of hilly ground, for rays
    if (q.area > 1.96 * c.side * c.side) for (const t of c.slabs) laidOn(facing(t, q.turn), t, q.y, q.kind, 'ray'); else for (const { p, t, y, kind } of q.parts) laidOn(p, t, y, kind, 'ray');
  } squares.clear();

  // walls along polygon borders. `into` = +1 when the wall faces the polygon's outside.
  const onEdge = (x0: number, z0: number, x1: number, z1: number) => {
    const at = (v0: number, v1: number, lim: number) => Math.abs(v0 - lim) < 0.6 && Math.abs(v1 - lim) < 0.6;
    return at(x0, x1, WORLD.minX) || at(x0, x1, WORLD.maxX) || at(z0, z1, WORLD.minZ) || at(z0, z1, WORLD.maxZ);
  };
  const wall = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, kind: number, u0: number): number => { // faces the left of p0→p1 seen from above
    const L = Math.hypot(x1 - x0, z1 - z0);
    if (L < 0.01) return u0;
    const a = m.v(x0, y0, z0, u0, 0, kind), b = m.v(x1, y0, z1, u0 + L, 0, kind), c = m.v(x1, y1, z1, u0 + L, y1 - y0, kind), d = m.v(x0, y1, z0, u0, y1 - y0, kind);
    m.i.push(a, b, c, a, c, d);
    return u0 + L;
  };
  /** The same for the expressway, whose shader wants to know how far above or below the road it is. */
  const flank = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, road: number, kind: number, u: number): number => {
    const L = Math.hypot(x1 - x0, z1 - z0); if (L < 0.01) return u; const a = m.v(x0, y0, z0, u, y0 - road, kind), b = m.v(x1, y0, z1, u + L, y0 - road, kind), c = m.v(x1, y1, z1, u + L, y1 - road, kind), d = m.v(x0, y1, z0, u, y1 - road, kind); m.i.push(a, b, c, a, c, d); return u + L;
  };
  const KERB_W = 0.17, roads = new Elevated(s), gate = (x: number, z: number): boolean => roads.road(x, z, 0, null, 0, 0.5);
  for (const poly of s.road) for (const ring of [poly.outer, ...(poly.holes ?? [])]) {
    const n = ring.length / 2; let u = 0;
    // offset direction at each vertex: away from the road
    const off: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const p = (i + n - 1) % n, q = (i + 1) % n;
      let ax = ring[i * 2]! - ring[p * 2]!, az = ring[i * 2 + 1]! - ring[p * 2 + 1]!, bx = ring[q * 2]! - ring[i * 2]!, bz = ring[q * 2 + 1]! - ring[i * 2 + 1]!;
      const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1; ax /= la; az /= la; bx /= lb; bz /= lb;
      let nx = -az - bz, nz = ax + bx; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
      const k = KERB_W / Math.max(0.35, nx * -bz + nz * bx); off.push([nx * k, nz * k]);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, x0 = ring[i * 2]!, z0 = ring[i * 2 + 1]!, x1 = ring[j * 2]!, z1 = ring[j * 2 + 1]!, L = Math.hypot(x1 - x0, z1 - z0);
      if (L < 0.02 || onEdge(x0, z0, x1, z1)) { u += L; continue; }
      const ox = ((z1 - z0) / L) * 0.4, oz = ((x0 - x1) / L) * 0.4; if (cuts.length && [0.1, 0.3, 0.5, 0.7, 0.9].some((t) => { const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t; return gate(x, z) && [1, -1].some((k) => cuts.some((c) => inRing(c.poly.outer, x + ox * k, z + oz * k))); })) { u += L; continue; } // here the road goes on into the cut
      wall(x1, z1, x0, z0, 0, CURB_H, K.Kerb, u);
      const y = CURB_H + 0.003, a = m.v(x0, y, z0, u, 0, K.Kerb), b = m.v(x1, y, z1, u + L, 0, K.Kerb), c = m.v(x1 + off[j]![0], y, z1 + off[j]![1], u + L, KERB_W, K.Kerb), d = m.v(x0 + off[i]![0], y, z0 + off[i]![1], u, KERB_W, K.Kerb);
      m.i.push(a, b, c, a, c, d); u += L;
    }
  }
  for (const poly of s.lake) for (const ring of [poly.outer, ...(poly.holes ?? [])]) {
    const n = ring.length / 2; let u = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, x0 = ring[i * 2]!, z0 = ring[i * 2 + 1]!, x1 = ring[j * 2]!, z1 = ring[j * 2 + 1]!;
      if (onEdge(x0, z0, x1, z1)) continue;
      u = wall(x1, z1, x0, z0, -2.8, CURB_H, K.Quay, u);
      prims.push(x0, -2.8, z0, x1 - x0, 0, z1 - z0, 0, 2.8 + CURB_H, 0, primFlags(true, PrimKind.Mesh, M.concreteDark), 0);
    }
  }

  // elevated decks: top, underside, edges and parapets
  const deckFlag = (mat: number, quad: boolean) => primFlags(quad, PrimKind.Mesh, mat);
  function inRing(r: number[], x: number, z: number): boolean { let c = false; for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) if (r[i + 1]! > z !== r[k + 1]! > z && x < ((r[k]! - r[i]!) * (z - r[i + 1]!)) / (r[k + 1]! - r[i + 1]!) + r[i]!) c = !c; return c; };
  /** Inner face and coping of a parapet; (nx, nz) = its thickness, outwards. */
  const parapet = (x0: number, z0: number, x1: number, z1: number, nx: number, nz: number, top: number, para: number, u: number, face: number = K.Side, cap: number = K.Kerb) => {
    const L = wall(x1 - nx, z1 - nz, x0 - nx, z0 - nz, top, top + para, face, u) - u, y = top + para, a = m.v(x0 - nx, y, z0 - nz, u, 0, cap), b = m.v(x1 - nx, y, z1 - nz, u + L, 0, cap), c = m.v(x1, y, z1, u + L, 0.3, cap), e = m.v(x0, y, z0, u, 0.3, cap);
    m.i.push(a, b, c, a, c, e);
  };
  // ---- the railway west of the station, down in its cut: src/shared/rail.ts ----
  const RIM = 1.2, inAny = (l: typeof cuts, x: number, z: number) => l.some((o) => inRing(o.poly.outer, x, z)), hard: number[][] = [];
  /** Bridges that carry the tracks over a street west of the station: they follow the bed, not one height. */
  const carried = s.decks.filter((d) => d.kind === 'rail' && d.poly.outer.every((v, i) => i & 1 || v < VIADUCT_X)).map(bent);
  /** A wall whose foot and top follow the slope. */
  const tilted = (x0: number, z0: number, x1: number, z1: number, lo0: number, lo1: number, hi0: number, hi1: number, inside: boolean, u: number): number => {
    const L = Math.hypot(x1 - x0, z1 - z0); if (L < 0.01) return u; const h0 = hi0 - lo0, h1 = hi1 - lo1, k = K.Retain, a = m.v(x0, lo0, z0, u, inside ? -1e-3 : h0, k), b = m.v(x1, lo1, z1, u + L, inside ? -1e-3 : h1, k), c = m.v(x1, hi1, z1, u + L, inside ? -h1 : 0, k), e = m.v(x0, hi0, z0, u, inside ? -h0 : 0, k); m.i.push(a, b, c, a, c, e); return u + L;
  };
  // the fly-under: a trench with walls between the other tracks, and a tunnel below them
  const dives = [...cuts, ...unders].filter((d) => d.dive), mouth = (x0: number, x1: number): boolean => [DIVE.west, DIVE.east].some((x) => Math.abs(x0 - x) < 0.3 && Math.abs(x1 - x) < 0.3);
  const under = (x: number, z: number): boolean => inAny(cuts, x, z) || inAny(unders, x, z) || s.decks.some((o) => o.kind === 'rail' && inRing(o.poly.outer, x, z));
  /** Ends of the walls: where, which way is out, and whether the wall belongs to the fly-under. */
  const joints: [x: number, z: number, nx: number, nz: number, dive: boolean][] = [];
  for (const d of [...cuts, ...unders]) for (const r of [d.poly.outer, ...(d.poly.holes ?? [])]) for (let i = 0, n = r.length / 2; i < n; i++) {
    const j = (i + 1) % n, x0 = r[i * 2]!, z0 = r[i * 2 + 1]!, x1 = r[j * 2]!, z1 = r[j * 2 + 1]!, L = Math.hypot(x1 - x0, z1 - z0); if (L < 0.01) continue; const nx = -(z1 - z0) / L, nz = (x1 - x0) / L;
    if (!d.dive && under((x0 + x1) / 2 + nx * 0.42, (z0 + z1) / 2 + nz * 0.42)) continue; joints.push([x0, z0, nx, nz, !!d.dive], [x1, z1, nx, nz, !!d.dive]);
  }
  /** How far the other face of a wall stands from the line at its end. Where the line bends both pieces take the same corner, or the sky shows through a slit between them. */
  const corner = (x: number, z: number, nx: number, nz: number, dive: boolean): [number, number] => {
    let ox = nx, oz = nz, most = dive ? 0.7 : -0.2; for (const [a, b, mx, mz, o] of joints) { if (o !== dive || Math.abs(a - x) > 0.002 || Math.abs(b - z) > 0.002) continue; const k = (nx * mx + nz * mz) / 0.3; if (k > most && k < 1 - 1e-9) { most = k; ox = (nx + mx * 0.3) / (1 + k); oz = (nz + mz * 0.3) / (1 + k); } } return [ox, oz];
  };
  const trench = (d: (typeof cuts)[number], x0: number, z0: number, x1: number, z1: number, nx: number, nz: number, px: number, pz: number, L: number, u: number): number => {
    const gate = mouth(x0, x1), b0 = bedAt(x0, z0), b1 = bedAt(x1, z1), f0 = floor(d, x0, z0), f1 = floor(d, x1, z1); if (dives.some((o) => o !== d && o.dive === d.dive && inRing(o.poly.outer, px, pz)) || (gate && d.dive === 2) || Math.max(b0 - f0, b1 - f1) < 0.03) return u + L;
    const shut = d.dive === 2, l0 = gate ? b0 - DIVE.roof : f0, l1 = gate ? b1 - DIVE.roof : f1, t0 = shut ? b0 - DIVE.roof : b0 + (gate ? 1 : Math.min(0.45, b0 - f0)), t1 = shut ? b1 - DIVE.roof : b1 + (gate ? 1 : Math.min(0.45, b1 - f1)), low = Math.min(l0, l1); tilted(x1, z1, x0, z0, l1, l0, t1, t0, true, u); prims.push(x0, low, z0, x1 - x0, 0, z1 - z0, 0, Math.max(t0, t1) - low, 0, deckFlag(M.concreteDark, true), 0); if (shut) return u + L;
    const [p0, q0] = corner(x0, z0, nx, nz, true), [p1, q1] = corner(x1, z1, nx, nz, true);
    tilted(x0 + p0, z0 + q0, x1 + p1, z1 + q1, b0, b1, t0, t1, false, u); const a = m.v(x0, t0, z0, u, 0, K.Kerb), b = m.v(x1, t1, z1, u + L, 0, K.Kerb), c = m.v(x1 + p1, t1, z1 + q1, u + L, 0.3, K.Kerb), e = m.v(x0 + p0, t0, z0 + q0, u, 0.3, K.Kerb); m.i.push(a, b, c, a, c, e); return u + L;
  };
/** Where something lies deeper than the bed: the trench of the fly-under and the sunken expressway. */
  const other = [...cuts, ...unders].filter((d) => d.dive || sunk.has(d)).map(({ poly: { outer: r } }) => { const xs = r.filter((_, i) => !(i & 1)), zs = r.filter((_, i) => i & 1); return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] as const; });
/** A surface that lies `low` under the bed, or in the trench of the fly-under, in pieces that are flat however the land bends. */
  const laid = (d: (typeof cuts)[number], upward: boolean, low: number, kind: number, mat: number, dive = false, raster = false): void => {
    const ray = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number): void => prims.push(ax, ay, az, bx - ax, by - ay, bz - az, cx - ax, cy - ay, cz - az, deckFlag(mat, false), 0), rays = RAIL_FINE && !dive && !sunk.has(d) ? new Whole() : null; // (rays need no corner where nothing bends)
    const seen = new Map<string, number>(), y = (q: readonly number[], i: number): number => q[i + 1]! - low - (dive ? diveAt(q[i]!) : 0), v = (q: readonly number[], i: number): number => { const k = `${Math.round(q[i]! * 500)},${Math.round(q[i + 2]! * 500)}`; let n = seen.get(k); if (n === undefined) seen.set(k, (n = m.v(q[i]!, y(q, i), q[i + 2]!, q[i]!, q[i + 2]!, kind))); return n; };
    const own = RAIL_FINE && !sunk.has(d), from = m.p.length / 6, draw = (q: readonly number[]): void => { for (let i = 3; i + 3 < q.length; i += 3) m.i.push(v(q, 0), v(q, i), v(q, i + 3)); };
    rounded(d.poly, upward, (ax, az, bx, bz, cx, cz) => { const tri = [ax, az, bx, bz, cx, cz]; if (own) bedSpans(tri, draw, dive ? DIVE_LINES : []); pieces(d, tri, (q) => { if (!own) draw(q); for (let i = 3; i + 3 < q.length; i += 3) { const j = i + 3, y0 = y(q, 0), y1 = y(q, i), y2 = y(q, j); if (raster) rasterTri(height, q[0]!, y0, q[2]!, q[i]!, y1, q[i + 2]!, q[j]!, y2, q[j + 2]!); if (rays) rays.add(q, i, low); else ray(q[0]!, y0, q[2]!, q[i]!, y1, q[i + 2]!, q[j]!, y2, q[j + 2]!); } }); }); if (own) firm.push(from, m.p.length / 6);
    rays?.each((x, z) => bedAt(x, z) - low, (x0, z0, x1, z1) => upward && !other.some((b) => b[0] < x1 && b[2] > x0 && b[1] < z1 && b[3] > z0), ray);
  };
  const roofed = (d: (typeof cuts)[number]): void => laid(d, false, DIVE.roof, K.Side, M.concreteDark);
  for (const d of [...cuts, ...unders]) {
    laid(d, true, 0, K.Ballast, M.soil, !!d.dive); if (d.dive === 2) roofed(d); if (d.kind === 'cut') hard.push(d.poly.outer);
    for (const ring of [d.poly.outer, ...(d.poly.holes ?? [])]) for (let i = 0, n = ring.length / 2, u = 0; i < n; i++) {
      const j = (i + 1) % n, x0 = ring[i * 2]!, z0 = ring[i * 2 + 1]!, x1 = ring[j * 2]!, z1 = ring[j * 2 + 1]!, L = Math.hypot(x1 - x0, z1 - z0); if (L < 0.01 || Math.max(x0, x1) < WORLD.minX - 239) continue; const nx = -(z1 - z0) / L * 0.3, nz = (x1 - x0) / L * 0.3, px = (x0 + x1) / 2 + nx * 1.4, pz = (z0 + z1) / 2 + nz * 1.4;
      if (d.dive) { u = trench(d, x0, z0, x1, z1, nx, nz, px, pz, L, u); continue; } const c0 = corner(x0, z0, nx, nz, false), c1 = corner(x1, z1, nx, nz, false);
      if (d.kind === 'cut' && [0.1, 0.3, 0.5, 0.7, 0.9].some((t) => gate(x0 + (x1 - x0) * t + nx, z0 + (z1 - z0) * t + nz))) { // here a road comes down into the cut: below it the earth has a face, beside it stands the wall
        const open = (t: number): boolean => gate(x0 + (x1 - x0) * t + nx, z0 + (z1 - z0) * t + nz), P = (t: number): [number, number] => [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t], low = bed(d, (x0 + x1) / 2, (z0 + z1) / 2);
        for (const [shut, l] of [[false, clear(L, (t) => !open(t))], [true, clear(L, open)]] as const) for (const [p, q] of l) { const [ax, az] = P(p), [bx, bz] = P(q), top = shut ? RIM : -0.06, [p0, q0] = p < 1e-6 ? c0 : [nx, nz], [p1, q1] = q > 1 - 1e-6 ? c1 : [nx, nz]; tilted(bx - p1, bz - q1, ax - p0, az - q0, low, low, top, top, true, u + p * L); prims.push(ax - nx, low, az - nz, bx - ax, 0, bz - az, 0, top - low, 0, deckFlag(M.concreteDark, true), 0); if (!shut) continue;
          tilted(ax, az, bx, bz, 0, 0, RIM, RIM, false, u + p * L); const a = m.v(ax - p0, RIM, az - q0, p * L, 0, K.Kerb), b = m.v(bx - p1, RIM, bz - q1, q * L, 0, K.Kerb), c = m.v(bx, RIM, bz, q * L, 0.3, K.Kerb), e = m.v(ax, RIM, az, p * L, 0.3, K.Kerb); m.i.push(a, b, c, a, c, e);
          for (const [ex, ez] of [[ax, az], [bx, bz]] as const) { wall(ex, ez, ex - nx, ez - nz, -0.06, RIM, K.Side, 0); wall(ex - nx, ez - nz, ex, ez, -0.06, RIM, K.Side, 0); } hard.push([ax, az, bx, bz, bx - nx, bz - nz, ax - nx, az - nz]); }
        u += L; continue;
      }
      const over = d.kind === 'cut' ? carried.find((o) => inRing(o.poly.outer, px, pz)) : undefined; if (over) { // the bank ends here at a street that passes below: a wall up to the bridge
        const h0 = bedAt(x0, z0) - over.thickness, h1 = bedAt(x1, z1) - over.thickness; if (Math.min(h0, h1) > 0.3) { u = tilted(x0, z0, x1, z1, 0, 0, h0, h1, false, u); prims.push(x0, 0, z0, x1 - x0, 0, z1 - z0, 0, Math.max(h0, h1), 0, deckFlag(M.concreteDark, true), 0); } continue;
      }
      const b0 = bed(d, x0, z0), b1 = bed(d, x1, z1); if (under(px, pz)) { // no wall within the cut, but a face where the next piece lies deeper: beside the sunken expressway
        const o = RAIL_FINE && x0 < VIADUCT_X ? [...cuts, ...unders].find((e) => e !== d && inRing(e.poly.outer, px, pz)) : undefined, l0 = o ? bed(o, x0, z0) : b0, l1 = o ? bed(o, x1, z1) : b1; if (Math.min(b0 - l0, b1 - l1) > 0.05) { u = tilted(x0, z0, x1, z1, l0, l1, b0, b1, false, u); prims.push(x0, Math.min(l0, l1), z0, x1 - x0, 0, z1 - z0, 0, Math.max(b0 - l0, b1 - l1), 0, deckFlag(M.concreteDark, true), 0); } continue;
      }
      const [p0, q0] = c0, [p1, q1] = c1, bridged = d.kind === 'under', t0 = bridged ? -0.05 : Math.max(b0 + 0.5, RIM), t1 = bridged ? -0.05 : Math.max(b1 + 0.5, RIM), lo = Math.min(b0, b1); if (bridged) { /* in one line with the wall of the open cut, or the sky shows through where they meet */ tilted(x1 - p1, z1 - q1, x0 - p0, z0 - q0, b1, b0, t1, t0, true, x0 + x1 < 2 * GATE_X - 30 ? 1e5 : u); /* (at the end of the tracks it is dark) */ prims.push(x0 - nx, lo, z0 - nz, x1 - x0, 0, z1 - z0, 0, -0.05 - lo, 0, deckFlag(M.concreteDark, true), 0); u += L; continue; }
      tilted(x1 - p1, z1 - q1, x0 - p0, z0 - q0, b1, b0, t1, t0, lo < 0, u); tilted(x0, z0, x1, z1, 0, 0, t0, t1, false, u);
      const a = m.v(x0 - p0, t0, z0 - q0, u, 0, K.Kerb), b = m.v(x1 - p1, t1, z1 - q1, u + L, 0, K.Kerb), c = m.v(x1, t1, z1, u + L, 0.3, K.Kerb), e = m.v(x0, t0, z0, u, 0.3, K.Kerb); m.i.push(a, b, c, a, c, e);
      prims.push(x0, Math.min(lo, 0), z0, x1 - x0, 0, z1 - z0, 0, Math.max(t0, t1) - Math.min(lo, 0), 0, deckFlag(M.concreteDark, true), 0); u += L;
    }
  }
  /** One of `carried`: ballast on top, a plain underside, and beams at its edges that stand half a metre above the ballast. */
  const span = (d: (typeof cuts)[number]): void => {
    const T = d.thickness; laid(d, true, 0, K.Ballast, M.soil, false, true); laid(d, false, T, K.Quay, M.concreteDark);
    for (const ring of [d.poly.outer, ...(d.poly.holes ?? [])]) for (let i = 0, n = ring.length / 2, u = 0; i < n; i++) {
      const j = (i + 1) % n, x0 = ring[i * 2]!, z0 = ring[i * 2 + 1]!, x1 = ring[j * 2]!, z1 = ring[j * 2 + 1]!, L = Math.hypot(x1 - x0, z1 - z0); if (L < 0.01) continue; const nx = -(z1 - z0) / L * 0.3, nz = (x1 - x0) / L * 0.3, mx = (x0 + x1) / 2 + nx * 1.4, mz = (z0 + z1) / 2 + nz * 1.4;
      if (inAny(cuts, mx, mz) || carried.some((o) => o !== d && inRing(o.poly.outer, mx, mz))) { u += L; continue; }
      const y0 = bedAt(x0, z0), y1 = bedAt(x1, z1), P = 0.5; tilted(x0, z0, x1, z1, y0 - T, y1 - T, y0 + P, y1 + P, false, u); tilted(x1 - nx, z1 - nz, x0 - nx, z0 - nz, y1, y0, y1 + P, y0 + P, false, u); prims.push(x0, Math.min(y0, y1) - T, z0, x1 - x0, 0, z1 - z0, 0, T + P, 0, deckFlag(M.concreteDark, true), 0);
      const a = m.v(x0 - nx, y0 + P, z0 - nz, u, 0, K.Kerb), b = m.v(x1 - nx, y1 + P, z1 - nz, u + L, 0, K.Kerb), c = m.v(x1, y1 + P, z1, u + L, 0.3, K.Kerb), e = m.v(x0, y0 + P, z0, u, 0.3, K.Kerb); m.i.push(a, b, c, a, c, e); u += L;
    }
  };
  carried.forEach(span);
  for (const d of s.decks) if (d.kind === 'bridge') { // a street over the cut: the asphalt is there already, this is what carries it, and its parapets
    const y = -d.thickness, base = m.p.length / 6, f = triangulate(d.poly, false, (ax, az, bx, bz, cx, cz, a, b, c) => { m.i.push(base + a, base + b, base + c); prims.push(ax, y, az, bx - ax, 0, bz - az, cx - ax, 0, cz - az, deckFlag(M.concreteDark, false), 0); });
    for (let i = 0; i < f.length; i += 2) m.v(f[i]!, y, f[i + 1]!, f[i]!, f[i + 1]!, K.Side);
    const ring = d.poly.outer, n = ring.length / 2; for (let i = 0, u = 0; i < n; i++) {
      const j = (i + 1) % n, x0 = ring[i * 2]!, z0 = ring[i * 2 + 1]!, x1 = ring[j * 2]!, z1 = ring[j * 2 + 1]!, L = Math.hypot(x1 - x0, z1 - z0); if (L < 0.01) continue; const nx = -(z1 - z0) / L * 0.3, nz = (x1 - x0) / L * 0.3; if (!inAny(cuts, (x0 + x1) / 2 + nx * 1.4, (z0 + z1) / 2 + nz * 1.4)) { u += L; continue; }
      wall(x0, z0, x1, z1, y, RIM, K.Side, u); prims.push(x0, y, z0, x1 - x0, 0, z1 - z0, 0, RIM - y, 0, deckFlag(M.concreteDark, true), 0); parapet(x0, z0, x1, z1, nx, nz, 0, RIM, u); hard.push([x0, z0, x1, z1, x1 - nx, z1 - nz, x0 - nx, z0 - nz]); u += L;
    }
  }
  for (const d of s.decks) {
    if (d.kind === 'cut' || d.kind === 'under' || d.kind === 'bridge' || (d.kind === 'rail' && d.poly.outer[0]! < VIADUCT_X)) continue; if (d.kind === 'rail' && d.thickness > d.top - 1) hard.push(d.poly.outer);
    const top = d.top, bot = d.top - d.thickness, kind = d.kind === 'rail' ? K.Ballast : d.kind === 'expressway' ? K.Deck : K.Walk, mat = d.kind === 'rail' ? M.soil : M.concreteDark;
    let base = m.p.length / 6;
    let f = triangulate(d.poly, true, (ax, az, bx, bz, cx, cz, a, b, c) => { m.i.push(base + a, base + b, base + c); rasterTri(height, ax, top, az, bx, top, bz, cx, top, cz); prims.push(ax, top, az, bx - ax, 0, bz - az, cx - ax, 0, cz - az, deckFlag(mat, false), 0); });
    for (let i = 0; i < f.length; i += 2) m.v(f[i]!, top, f[i + 1]!, f[i]!, f[i + 1]!, kind);
    if (bot > 0.5) {
      base = m.p.length / 6;
      f = triangulate(d.poly, false, (ax, az, bx, bz, cx, cz, a, b, c) => { m.i.push(base + a, base + b, base + c); prims.push(ax, bot, az, bx - ax, 0, bz - az, cx - ax, 0, cz - az, deckFlag(M.concreteDark, false), 0); });
      for (let i = 0; i < f.length; i += 2) m.v(f[i]!, bot, f[i + 1]!, f[i]!, f[i + 1]!, d.kind === 'expressway' ? K.Under : K.Quay + 0); // girders, or plain concrete
    }
    const para = d.kind === 'footbridge' ? 0 : d.kind === 'rail' ? 0.5 : 0.95;
    for (const ring of [d.poly.outer, ...(d.poly.holes ?? [])]) {
      const n = ring.length / 2; let u = 0;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, x0 = ring[i * 2]!, z0 = ring[i * 2 + 1]!, x1 = ring[j * 2]!, z1 = ring[j * 2 + 1]!, lo = bot > 0.5 ? bot : 0;
        if (onEdge(x0, z0, x1, z1)) continue;
        const L = Math.hypot(x1 - x0, z1 - z0) || 1, nx = -(z1 - z0) / L * 0.3, nz = (x1 - x0) / L * 0.3;
        // where the next piece of the same viaduct begins there is neither wall nor parapet; past the edge of the data the land goes on with it (src/render/water/ways.ts)
        const mx = (x0 + x1) / 2; if ((d.kind === 'rail' || d.kind === 'expressway') && (mx < WORLD.minX - 234 || mx > WORLD.maxX + 234)) continue;
        const next = s.decks.filter((o) => o !== d && (o.kind === d.kind || (d.kind === 'rail' && o.kind === 'cut')) && Math.abs(o.top - top) < 0.6 && [-1.4, 1.4].some((k) => inRing(o.poly.outer, (x0 + x1) / 2 + nx * k, (z0 + z1) / 2 + nz * k)));
        if (next.length) { // except beside a street that passes below: there the embankment ends in a wall up to the bridge
          const open = d.kind === 'rail' && !lo ? Math.max(0, ...next.filter((o) => o.kind === 'rail').map((o) => o.top - o.thickness)) : 0;
          if (open > 0.5) { prims.push(x0, 0, z0, x1 - x0, 0, z1 - z0, 0, open, 0, deckFlag(M.concreteDark, true), 0); u = tilted(x0, z0, x1, z1, 0, 0, open, open, false, u); }
          continue;
        }
        if (d.kind === 'expressway') { // no parapet where a ramp leaves
          const open = clear(L, (t) => roads.road(x0 + (x1 - x0) * t + nx * 1.3, z0 + (z1 - z0) * t + nz * 1.3, top, null, 0.05, 0.8, false, true));
          if (open.length !== 1 || open[0]![0] > 0 || open[0]![1] < 1) {
            prims.push(x0, lo, z0, x1 - x0, 0, z1 - z0, 0, top - lo, 0, deckFlag(M.concreteDark, true), 0);
            for (const [a, b] of open) {
              const ax = x0 + (x1 - x0) * a, az = z0 + (z1 - z0) * a, bx = x0 + (x1 - x0) * b, bz = z0 + (z1 - z0) * b, v = u + a * L; flank(ax, az, bx, bz, top, top + para, top, K.Flank, v); parapet(ax, az, bx, bz, nx, nz, top, para, v, K.Inner, K.Coping);
              if (a > 0) wall(ax - nx, az - nz, ax, az, top, top + para, K.Inner, 0); if (b < 1) wall(bx, bz, bx - nx, bz - nz, top, top + para, K.Inner, 0);
              prims.push(ax, top, az, bx - ax, 0, bz - az, 0, para, 0, deckFlag(M.concreteDark, true), 0);
            }
            u = flank(x0, z0, x1, z1, lo, top, top, lo ? K.Girt : K.Flank, u); continue;
          }
        }
        prims.push(x0, lo, z0, x1 - x0, 0, z1 - z0, 0, top + para - lo, 0, deckFlag(M.concreteDark, true), 0);
        if (d.kind === 'expressway') { parapet(x0, z0, x1, z1, nx, nz, top, para, u, K.Inner, K.Coping); u = flank(x0, z0, x1, z1, lo, top + para, top, lo ? K.Girt : K.Flank, u); continue; }
        if (para > 0) parapet(x0, z0, x1, z1, nx, nz, top, para, u);
        u = d.kind === 'rail' && !lo ? tilted(x0, z0, x1, z1, 0, 0, top + para, top + para, false, u) : wall(x0, z0, x1, z1, lo, top + para, K.Side, u);
      }
    }
  }
  // ramps and the flyover, and the lines on everything elevated
  const RAMP = { road: K.Deck, wall: K.Flank, girt: K.Girt, inner: K.Inner, coping: K.Coping, under: K.Under } as const, lines: number[][] = [], solids = roads.build({
    quad: (what, a, b, c, d, nx, ny, nz, ray) => {
      const ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2], fx = c[0] - a[0], fy = c[1] - a[1], fz = c[2] - a[2], k = RAMP[what], front = (ey * fz - ez * fy) * nx + (ez * fx - ex * fz) * ny + (ex * fy - ey * fx) * nz > 0;
      const o = m.p.length / 6; for (const q of [a, b, c, d]) m.v(q[0], q[1], q[2], q[3], q[4], k); if (front) m.i.push(o, o + 1, o + 2, o, o + 2, o + 3); else m.i.push(o, o + 2, o + 1, o, o + 3, o + 2);
      if (!ray) return; for (const [p, q] of [[b, c], [c, d]] as const) { prims.push(a[0], a[1], a[2], p[0] - a[0], p[1] - a[1], p[2] - a[2], q[0] - a[0], q[1] - a[1], q[2] - a[2], deckFlag(M.concreteDark, false), 0); if (what === 'road') rasterTri(height, a[0], a[1], a[2], p[0], p[1], p[2], q[0], q[1], q[2]); }
    },
    line: (x, y, z, dx, dz, len, colour, rise, dash, phase) => s.deckPaint ? 0 : lines.push([x, z, dx, dz, len, 0.075, y + 0.004, (colour | ((Math.round(rise * 4096) & 0xffff) << 16)) >>> 0, dash ? 3 : 0, dash ? 6 : 0, phase, 0.35]),
  });
  for (const [colour, wide, on, off, ...p] of (s.deckPaint?.lines ?? []) as [number, number, number, number, ...number[]][]) for (let i = 3, run = 0; i < p.length; i += 3) { const dx = p[i]! - p[i - 3]!, dy = p[i + 1]! - p[i - 2]!, dz = p[i + 2]! - p[i - 1]!, len = Math.hypot(dx, dz); if (len < 0.02) continue; lines.push([p[i - 3]!, p[i - 1]!, dx / len, dz / len, len, wide / 2, p[i - 2]! + 0.004, (colour | ((Math.round((dy / len) * 4096) & 0xffff) << 16)) >>> 0, on, off, run, 0.35]); run += len; }
  for (const p of (s as { sites?: Poly[] }).sites ?? []) solids.push(p.outer);
  solids.push(...hard);

  // railway tracks on their viaduct: a ribbon of ballast and sleepers, and the two rails standing on it
  const dips = diving(s); // where the bed bends the rails need a point
  [...s.rail, ...(s.low ?? [])].forEach((raw, q) => {
    const dip = dips[q] ?? true, bed = (x: number, z: number): number => bedAt(x, z) - (dip ? diveAt(x) : 0);
    const way: number[] = [raw[0]!, raw[1]!]; for (let i = 2; i < raw.length; i += 2) { const ax = raw[i - 2]!, az = raw[i - 1]!, bx = raw[i]!, bz = raw[i + 1]!; if (Math.abs(bx - ax) > 0.02) { const x0 = Math.min(ax, bx) + 0.04, x1 = Math.max(ax, bx) - 0.04, cross = bedLines(x0, x1, (az + bz) / 2); if (dip) { cross.push(...DIVE_LINES.filter((x) => x > x0 + 0.01 && x < x1 - 0.01)); cross.sort((a, b) => a - b); } if (bx < ax) cross.reverse(); for (const x of cross) way.push(x, az + ((bz - az) * (x - ax)) / (bx - ax)); } way.push(bx, bz); } const p = bedRun(way);
    const n = p.length / 2, nx: number[] = [], nz: number[] = [], along: number[] = [0];
    const dir = (i: number): [number, number] => { const dx = p[i * 2 + 2]! - p[i * 2]!, dz = p[i * 2 + 3]! - p[i * 2 + 1]!, L = Math.hypot(dx, dz) || 1; return [dx / L, dz / L]; };
    for (let i = 0; i < n; i++) {
      const [ax, az] = dir(Math.max(0, i - 1)), [bx, bz] = dir(Math.min(n - 2, i)), k = 1 / Math.max(0.5, 1 + ax * bx + az * bz); nx.push(-(az + bz) * k); nz.push((ax + bx) * k);
      if (i) along.push(along[i - 1]! + Math.hypot(p[i * 2]! - p[i * 2 - 2]!, p[i * 2 + 1]! - p[i * 2 - 1]!));
    }
    // u = metres from the centre line + 8 per track (tells the tracks apart), v = metres along it
    const band = (o0: number, y0: number, o1: number, y1: number) => { let a = 0, b = 0; for (let i = 0; i < n; i++) { const xa = p[i * 2]! + nx[i]! * o0, xb = p[i * 2]! + nx[i]! * o1, za = p[i * 2 + 1]! + nz[i]! * o0, zb = p[i * 2 + 1]! + nz[i]! * o1, c = m.v(xa, bed(xa, za) + y0, za, q * 8 + o0, along[i]!, K.Track), d = m.v(xb, bed(xb, zb) + y1, zb, q * 8 + o1, along[i]!, K.Track); if (i) m.i.push(a, b, d, a, d, c); a = c; b = d; } };
    const from = m.p.length / 6, y = 0.012 + (q % 5) * 0.003, head = RAIL_TOP; // tracks that cross at a switch must not lie in one plane
    band(-1.75, y, 1.75, y);
    for (const c of [-0.7525, 0.7525]) { band(c - 0.036, head, c + 0.036, head); band(c - 0.07, y, c - 0.036, head); band(c + 0.036, head, c + 0.07, y); } if (RAIL_FINE) firm.push(from, m.p.length / 6);
  });

  // ---- centreline lookup ----
  interface S { a: [number, number]; b: [number, number]; t0: number; half: number; info: number; len: number }
  const list: S[] = [];
  s.edges.forEach((e, ei) => {
    if (e.cls === 'pedestrian' || (e.elev && Math.max(...e.elev) > 1)) return;
    let len = 0; for (let i = 2; i < e.pts.length; i += 2) len += Math.hypot(e.pts[i]! - e.pts[i - 2]!, e.pts[i + 1]! - e.pts[i - 1]!);
    const info = ((Math.min(7, e.fwd) << 1) | (Math.min(7, e.back) << 4) | ((e.parking[0] || e.parking[1] ? 1 : 0) << 7) | ((e.bike ? 1 : 0) << 8) | ((ei & 0xffff) << 16)) >>> 0;
    let t = 0;
    for (let i = 2; i < e.pts.length; i += 2) { const a: [number, number] = [e.pts[i - 2]!, e.pts[i - 1]!], b: [number, number] = [e.pts[i]!, e.pts[i + 1]!]; list.push({ a, b, t0: t, half: e.width / 2, info, len }); t += Math.hypot(b[0] - a[0], b[1] - a[1]); }
  });
  for (const line of s.tram) { let t = 0; for (let i = 2; i < line.length; i += 2) { const a: [number, number] = [line[i - 2]!, line[i - 1]!], b: [number, number] = [line[i]!, line[i + 1]!]; list.push({ a, b, t0: t, half: 1.4, info: 1, len: 0 }); t += Math.hypot(b[0] - a[0], b[1] - a[1]); } }
  // (behind the cells of the streets come those of the elevated roads and their joints: DECK_GRID)
  const aloft = deckLines(s), streetsOnly = list.length; list.push(...aloft);
  const segs = new ArrayBuffer(Math.max(1, list.length) * 32), sf = new Float32Array(segs), su = new Uint32Array(segs), { w: G, h: GH } = worldGrid(16), cell: number[][] = Array.from({ length: G * GH }, () => []);
  list.forEach((q, i) => {
    sf.set([q.a[0], q.a[1], q.b[0], q.b[1], q.t0, q.half], i * 8); su[i * 8 + 6] = q.info; sf[i * 8 + 7] = q.len;
    if (i >= streetsOnly) return; const r = q.half * 1.3 + 0.5, dx = q.b[0] - q.a[0], dz = q.b[1] - q.a[1], l2 = dx * dx + dz * dz || 1;
    const c0 = Math.max(0, Math.floor((Math.min(q.a[0], q.b[0]) - r - WORLD.minX) / 16)), c1 = Math.min(G - 1, Math.floor((Math.max(q.a[0], q.b[0]) + r - WORLD.minX) / 16));
    const r0 = Math.max(0, Math.floor((Math.min(q.a[1], q.b[1]) - r - WORLD.minZ) / 16)), r1 = Math.min(GH - 1, Math.floor((Math.max(q.a[1], q.b[1]) + r - WORLD.minZ) / 16));
    for (let z = r0; z <= r1; z++) for (let x = c0; x <= c1; x++) {
      const px = WORLD.minX + x * 16 + 8, pz = WORLD.minZ + z * 16 + 8, t = Math.max(0, Math.min(1, ((px - q.a[0]) * dx + (pz - q.a[1]) * dz) / l2));
      if (Math.hypot(px - q.a[0] - t * dx, pz - q.a[1] - t * dz) < r + 11.4) cell[z * G + x]!.push(i);
    }
  });
  for (const l of deckCells(aloft)) cell.push(l.map((i) => i + streetsOnly));
  const segCells = new Uint32Array(cell.length * 2), idx: number[] = [];
  cell.forEach((l, i) => { segCells[i * 2] = idx.length; segCells[i * 2 + 1] = l.length; for (const v of l) idx.push(v); });

  // ---- paint ----
  const GHOST = 1.5; // instead of a random number 0..1, see marks.wgsl
  const mk: number[][] = [];
  const mark = (x: number, z: number, dx: number, dz: number, len: number, half: number, kind: number, on = 0, off = 0, phase = 0, seed = R(), up = kind >= 10 ? CURB_H : 0) => mk.push([x, z, dx, dz, len, half, up + 0.004 + (kind >= 8 ? 0.002 : 0) + (mk.length % 8) * 0.0002, kind, on, off, phase, seed]); // (each a hair above the one before: where two lie on each other, the upper one shows instead of both by turns)
  for (const q of s.deckPaint ? [...s.markings, ...s.deckPaint.marks] : s.markings) {
    const p = q.p;
    if (q.t === 0 || q.t === 1 || (q.t as number) === 15) {
      let ph = 0; const sd = R(), stripe = (o: number, seed: number): void => { ph = 0; for (let i = 2; i < p.length; i += 2) { const dx = p[i]! - p[i - 2]!, dz = p[i + 1]! - p[i - 1]!, L = Math.hypot(dx, dz); if (L < 0.02) continue; mark(p[i - 2]! - (dz / L) * o, p[i - 1]! + (dx / L) * o, dx / L, dz / L, L, (q.w ?? 0.12) / 2, q.t, q.dash?.[0] ?? 0, q.dash?.[1] ?? 0, ph, seed, q.y ?? 0); ph += L; } };
      stripe(0, sd); const old = (sd * 91.7) % 1; if (old < 0.14 && !q.y) stripe((0.15 + old) * (old < 0.07 ? 1 : -1), GHOST); // what is left of an older line that was not hit again when they painted anew
    } else if (q.t === 2 || q.t === 3) {
      const dx = p[2]! - p[0]!, dz = p[3]! - p[1]!, L = Math.hypot(dx, dz), W = Math.hypot(p[4]! - p[2]!, p[5]! - p[3]!); if (L < 0.02 || W < 0.02) continue;
      const cx = (p[2]! + p[4]!) / 2 - p[2]!, cz = (p[3]! + p[5]!) / 2 - p[3]!; mark(p[0]! + cx, p[1]! + cz, dx / L, dz / L, L, W / 2, q.t);
    } else mark(p[0]! - p[2]! * 1.6, p[1]! - p[3]! * 1.6, p[2]!, p[3]!, 3.2, 0.75, q.t, 0, 0, 0, R(), q.y ?? 0);
  }
  for (const l of lines) mk.push(l);
  const vents: [number, number, number][] = [];
  for (const e of s.edges) {
    if (e.cls === 'pedestrian' || e.cls === 'motorway' || e.elev || e.width < 5) continue;
    let next = 12 + R() * 30, t = 0;
    for (let i = 2; i < e.pts.length; i += 2) {
      const x0 = e.pts[i - 2]!, z0 = e.pts[i - 1]!, dx = e.pts[i]! - x0, dz = e.pts[i + 1]! - z0, L = Math.hypot(dx, dz); if (L < 0.5) continue;
      while (next < t + L) {
        const u = next - t, ux = dx / L, uz = dz / L, side = R() < 0.5 ? -1 : 1, off = side * (0.8 + R() * Math.max(0.2, e.width / 2 - 2.4)), x = x0 + ux * u - uz * off, z = z0 + uz * u + ux * off;
        mark(x - ux * 0.36, z - uz * 0.36, ux, uz, 0.72, 0.36, MARK_MANHOLE); if (R() < 0.3) vents.push([x, 0.01, z]);
        if (R() < 0.75) { const h = e.width / 2 - 0.24; mark(x0 + ux * (u + 3) - uz * h * side, z0 + uz * (u + 3) + ux * h * side, ux, uz, 0.62, 0.2, MARK_DRAIN); }
        next += 22 + R() * 42;
      }
      t += L;
    }
  }
  // ---- coarse map for bounce light, minimap-free ----
  const cv = new OffscreenCanvas(HF_W, HF_H), g = cv.getContext('2d', { willReadFrequently: true })!, sc = 1 / HF_TEXEL;
  const fill = (polys: Poly[], css: string) => { g.fillStyle = css; for (const p of polys) { g.beginPath(); for (const r of [p.outer, ...(p.holes ?? [])]) { for (let i = 0; i < r.length; i += 2) { const x = (r[i]! - WORLD.minX) * sc, y = (r[i + 1]! - WORLD.minZ) * sc; if (i) g.lineTo(x, y); else g.moveTo(x, y); } g.closePath(); } g.fill('evenodd'); } };
  const css = (r: number, gg: number, b: number) => `rgb(${Math.round(Math.sqrt(r) * 255)},${Math.round(Math.sqrt(gg) * 255)},${Math.round(Math.sqrt(b) * 255)})`;
  g.imageSmoothingEnabled = false; g.fillStyle = css(0.3, 0.29, 0.27); g.fillRect(0, 0, HF_W, HF_H);
  fill(s.sidewalk, css(0.33, 0.32, 0.3)); fill([...s.plaza, ...(s.yards?.paved ?? [])], css(0.29, 0.285, 0.275)); fill([...s.grass, ...(s.yards?.grass ?? [])], css(0.08, 0.11, 0.035)); fill([...s.lot, ...(s.yards?.lot ?? [])], css(0.1, 0.1, 0.1)); fill([...(s.sand ?? []), ...(s.yards?.sand ?? [])], css(0.47, 0.4, 0.29)); fill(s.yards?.gravel ?? [], css(0.24, 0.22, 0.19)); fill(s.road, css(0.092, 0.092, 0.09)); fill(cuts.map((d) => d.poly), css(0.17, 0.16, 0.15)); fill(s.boardwalk, css(0.25, 0.2, 0.15));
  if (DOWNTOWN) for (const f of FLOORS) fill([{ outer: f.ring, holes: f.holes }], css(...({ [PAVE.slabs]: [0.3, 0.29, 0.27], [PAVE.rink]: [0.36, 0.37, 0.37], [PAVE.mats]: [0.09, 0.083, 0.078], [PAVE.pebbles]: [0.28, 0.24, 0.2], [PAVE.painted]: [0.13, 0.17, 0.165] }[f.pave] as [number, number, number])));
  g.fillStyle = '#ff00ff'; // key colour → water
  fill(s.lake, '#ff00ff'); fill(s.pool, '#ff00ff'); fill(s.boardwalk, css(0.25, 0.2, 0.15));
  const map = g.getImageData(0, 0, HF_W, HF_H).data;
  { const u = new Uint32Array(map.buffer); for (let i = 0; i < u.length; i++) { const p = u[i]!; u[i] = (p & 255) > 200 && ((p >> 16) & 255) > 200 && ((p >> 8) & 255) < 60 ? 0xff3e3c2d : p & 0xffffff; } } // (45, 60, 62 for water)

  const kc = new OffscreenCanvas(HF_W, HF_H), kg = kc.getContext('2d', { willReadFrequently: true })!;
  const kfill = (polys: Poly[], k: number) => { kg.fillStyle = `rgb(${k * 16 + 8},0,0)`; for (const p of polys) { kg.beginPath(); for (const r of [p.outer, ...(p.holes ?? [])]) { for (let i = 0; i < r.length; i += 2) { const x = (r[i]! - WORLD.minX) * sc, y = (r[i + 1]! - WORLD.minZ) * sc; if (i) kg.lineTo(x, y); else kg.moveTo(x, y); } kg.closePath(); } kg.fill('evenodd'); } };
  kfill(s.road, K.Road); kfill(s.sidewalk, K.Walk); kfill([...s.plaza, ...(s.yards?.paved ?? [])], K.Plaza); kfill([...s.grass, ...(s.yards?.grass ?? [])], K.Grass); kfill([...s.lot, ...(s.yards?.lot ?? [])], K.Lot); kfill([...(s.sand ?? []), ...(s.yards?.sand ?? []), ...(s.yards?.gravel ?? [])], K.Sand); kfill(s.lake, K.Quay); kfill(s.pool, K.Pool); kfill(s.boardwalk, K.Board); kfill(cuts.map((d) => d.poly), K.Ballast);
  const kd = new Uint32Array(kg.getImageData(0, 0, HF_W, HF_H).data.buffer), kinds = new Uint8Array(HF_W * HF_H); for (let i = 0; i < kinds.length; i++) kinds[i] = (kd[i]! & 255) >> 4;
  const kindAt = finder(kinds);
  // the two lines, green and blue, each 11 cm wide and 6 cm apart, in the middle of the Martin Goodman Trail where Queens Quay West was laid out anew; not across the streets
  for (const t of (s as StreetsFile & { trails?: number[][] }).trails ?? []) for (const [a, b] of stretches(t, 0.03, (x, z) => x > QUAY_TRAIL[0] && x < QUAY_TRAIL[1] && kindAt(x, z) === K.Lot)) {
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); for (const [k, tint] of [[-1, 1], [1, 2]] as const) mark(a[0] - (dz / L) * 0.088 * k, a[1] + (dx / L) * 0.088 * k, dx / L, dz / L, L, 0.056, tint << 4, 0, 0, 0, 0.2, CURB_H);
  }

  // ---- what is set into the pavement ----
  const paved = (x: number, z: number) => { const k = kindAt(x, z); return k === K.Walk || k === K.Plaza; }, tubs = new Map<number, number[][]>(), tubAt = (x: number, z: number): number => Math.floor(x / 1.2) * 65536 + Math.floor(z / 1.2); for (const f of s.furniture) if (f[0] === 'planter') { const k = tubAt(f[1], f[2]), l = tubs.get(k); if (l) l.push([f[1], f[2]]); else tubs.set(k, [[f[1], f[2]]]); }
  const byTub = (x: number, z: number): boolean => { for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) if (tubs.get(tubAt(x, z) + i * 65536 + j)?.some((f) => Math.abs(f[0]! - x) < 1.2 && Math.abs(f[1]! - z) < 1.2)) return true; return false; };
  const trail = (s as StreetsFile & { trails?: number[][] }).trails?.[0] ?? [], treeBed = (x: number, z: number): number => { let d = 1e9; if (x > QUAY_TRAIL[0] && x < QUAY_TRAIL[1]) for (let i = 0; i + 3 < trail.length; i += 2) { const ax = trail[i]!, az = trail[i + 1]!, dx = trail[i + 2]! - ax, dz = trail[i + 3]! - az, u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))), ex = x - ax - dx * u, ez = z - az - dz * u; if (ex * ex + ez * ez < d * d * 1.000001) d = Math.min(d, Math.hypot(ex, ez)); } return d < 9.5 ? Math.min(0.9, d - 1.87) : 0; };
  for (const [x, z] of s.trees) if (treeBed(x, z)) { const r = treeBed(x, z); if (r > 0.35 && paved(x, z)) mark(x - r, z, 1, 0, r * 2, r, MARK_TREE, 0, 0, 0, 1 + (((x * 7.3) % 1) + 1) / 2.1); } // (a seed above 1: round, with broken stone, as wide as the strip beside the trail allows)
  else if (paved(x, z) && [-0.9, 0.9].every((o) => paved(x + o, z) && paved(x, z + o)) && !byTub(x, z)) { const h = 0.7 + 0.12 * Math.floor(R() * 3), long = R() < 0.3 ? h * 1.6 : h; if (R() < 0.5) mark(x - long, z, 1, 0, long * 2, h, MARK_TREE); else mark(x, z - long, 0, 1, long * 2, h, MARK_TREE); }
  // kerb stones by place, to find where a crossing meets the pavement
  const near = new Map<number, number[]>(), key = (x: number, z: number) => Math.floor(x / 8) * 4096 + Math.floor(z / 8), kerb: number[] = [];
  for (const poly of s.road) for (const ring of [poly.outer, ...(poly.holes ?? [])]) for (let i = 0, n = ring.length / 2; i < n; i++) {
    const j = (i + 1) % n, x0 = ring[i * 2]!, z0 = ring[i * 2 + 1]!, x1 = ring[j * 2]!, z1 = ring[j * 2 + 1]!, L = Math.hypot(x1 - x0, z1 - z0); if (L < 0.02 || onEdge(x0, z0, x1, z1)) continue;
    const at = kerb.push(x0, z0, x1, z1) - 4; let last = NaN; for (let d = 0; d <= L + 1; d += 1) { const k = key(x0 + ((x1 - x0) * Math.min(d, L)) / L, z0 + ((z1 - z0) * Math.min(d, L)) / L); if (k !== last) { last = k; const l = near.get(k); if (l) l.push(at); else near.set(k, [at]); } }
    // lids and the paint of the people who look for pipes, a few steps from the kerb
    const nx = -(z1 - z0) / L, nz = (x1 - x0) / L; for (let d = 6 + R() * 30; d < L - 3; d += 14 + R() * 34) {
      const o = 1.75 + R() * 1.1, x = x0 + ((x1 - x0) * d) / L + nx * o, z = z0 + ((z1 - z0) * d) / L + nz * o, ux = (x1 - x0) / L, uz = (z1 - z0) / L; if (![-0.8, 0, 0.8].every((q) => paved(x + ux * q, z + uz * q) && paved(x + nx * q, z + nz * q))) continue;
      const big = R() < 0.35, len = big ? 0.92 : 0.36, half = big ? 0.32 : 0.18; mark(x - (ux * len) / 2, z - (uz * len) / 2, ux, uz, len, half, MARK_LID); if (R() < 0.4) { const a = R() * Math.PI * 2, q = 0.6 + R() * 0.9; mark(x + Math.cos(a) * 0.7, z + Math.sin(a) * 0.7, Math.cos(a), Math.sin(a), q, 0.17, MARK_SPRAY); }
    }
  }
  const plates = new Map<number, number[][]>(); // by place, 8 m apart: the plates of one corner are of one cast, and where two crossings meet and theirs overlap, one lies on the other
  for (const c of s.walkEdges) {
    if (c.kind !== 1) continue; const a = s.walkNodes[c.a]!, b = s.walkNodes[c.b]!;
    for (const [p, q] of [[a, b], [b, a]] as const) {
      const L = Math.hypot(q.x - p.x, q.z - p.z), dx = (q.x - p.x) / L, dz = (q.z - p.z) / L, seen = new Set<number>(); let best = Infinity, hit = -1;
      for (let d = 0; d < Math.min(L / 2, 9); d += 2) for (const i of near.get(key(p.x + dx * d, p.z + dz * d)) ?? []) { if (seen.has(i)) continue; seen.add(i); const ex = kerb[i + 2]! - kerb[i]!, ez = kerb[i + 3]! - kerb[i + 1]!, den = dx * ez - dz * ex; if (Math.abs(den) < 1e-6) continue; const wx = kerb[i]! - p.x, wz = kerb[i + 1]! - p.z, t = (wx * ez - wz * ex) / den, u = (wx * dz - wz * dx) / den; if (t > -1 && t < best && u >= -0.01 && u <= 1.01) { best = t; hit = i; } }
      if (hit < 0) continue; const ex = kerb[hit + 2]! - kerb[hit]!, ez = kerb[hit + 3]! - kerb[hit + 1]!, l = Math.hypot(ex, ez), ux = ex / l, uz = ez / l, side = -uz * dx + ux * dz > 0 ? -1 : 1, nx = -uz * side, nz = ux * side, len = Math.min(3.05, Math.max(1.22, Math.round((c.width - 0.4) / 0.61) * 0.61)), o = 0.17 + 0.16 + 0.305;
      const x = p.x + dx * best + nx * o, z = p.z + dz * best + nz * o; if (paved(x, z)) {
        mark(x - (ux * len) / 2, z - (uz * len) / 2, ux, uz, len, 0.305, MARK_TACTILE); const q = mk[mk.length - 1]!, by: number[][] = [];
        for (const u of [-4, 4]) for (const v of [-4, 4]) for (const o of plates.get(key(x + u, z + v)) ?? []) if (Math.hypot(o[0]! + (o[2]! * o[4]!) / 2 - x, o[1]! + (o[3]! * o[4]!) / 2 - z) < 4 && !by.includes(o)) by.push(o);
        if (by.length) q[11] = by[0]![11]!; q[6] = CURB_H + 0.006 + 0.0004 * Math.min(by.length, 6); const k = key(x, z), l = plates.get(k); if (l) l.push(q); else plates.set(k, [q]);
      }
    }
  }
  const marks = new ArrayBuffer(Math.max(1, mk.length) * 48), mf = new Float32Array(marks), mu = new Uint32Array(marks);
  mk.forEach((q, i) => { mf.set(q, i * 12); mu[i * 12 + 7] = q[7]!; });

  return { vertices: new Float32Array(m.p.all), indices: new Uint32Array(m.i.all), segs, segCells, segIdx: new Uint32Array(idx.length ? idx : [0]), marks, markCount: mk.length, map, vents, solids, kinds, kindAt, firm };
}
