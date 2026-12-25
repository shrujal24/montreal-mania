/**
 * Large buildings stand level. Everything climbs with the land below it (rise.ts), which is right for houses, but a stadium 200 m long would lean by the four metres that the street beside it falls.
 * So public/data/land.json names the large ones: outlines and one height for each. Above the storey with the doors, whatever stands inside such an outline is lifted by the height of the building and
 * not by that of the land: walls, windows, signs, lamps, things on the roof. Doors, awnings and people stay on the ground on every side, and the wall between `low` and `high` takes up the difference.
 * The same is written for shaders in render/frame.ts (`raised`, `offLand`).
 *
 * Houses and shops on a steep street stand level as well, each for itself, as in reality: sills, windows, signs and roofs are level, the pavement climbs past them, and the strip below the windows takes
 * up the difference. Each has its own outline, and in front of its walls another one for what hangs there above people's heads. The corners of two neighbours are the same point, but they need two
 * heights, so `standLevel` makes these houses 2 cm smaller all round.
 */
import { LAND } from './land-box.ts';
import { DOWNTOWN, LAND_FINE } from './sheets.ts';

/**
 * A house on a steep street, as public/data/land.json has it: [height, where it begins to stand level, its top, x, z, x, z ...], or for what hangs in front of its walls [height, minus where that begins to hang level, top, ...]. A taller one whose
 * street falls too far for its doors stands level only above its shops: from twice the height of the ground floor on (`high` > 3), and the storey between takes up the difference.
 */
export type LevelFront = readonly number[];
const DOOR = 0.15;
/** From here on, metres above the street, things hang over people's heads. */
export const OVERHEAD = 2.2;
/** Between `low` and `high` a wall is stretched or squeezed. Where a house stands lower than the land beside it, that must leave something of it, and the shaders have to find the way back (`landUnder` in render/frame.ts): so many times the drop at least. */
export const ROOM = 1.35;
export const frontBody = ([h, high, top, ...ring]: LevelFront): LevelBody => ({ name: '', h: h!, low: high! < 0 ? OVERHEAD : high! > 3 ? high! / 2 : DOOR, high: Math.abs(high!), top: top!, rings: [ring], own: high! > 0 });
/** Above the roof, over so many metres, the land counts again: a bird or a plane that crosses the outline up there does not jump. */
export const FADE = 14;
/**
 * `rings`: outlines, all the same way round, a little wider than the walls; they may overlap. `h`: metres above the shore, like the land. Metres above the street: below `low` things follow the
 * land, from `high` on they stand level, up to `top`.
 */
export interface LevelBody { name: string; h: number; low: number; high: number; top: number; rings: number[][]; /** one house by itself, see `standLevel` */ own?: boolean }

/**
 * Four numbers each. The list of a cell starts with [edges, plus 256 times (8 + how often the outlines run round the cell apart from those edges); h; top; where the next building of the cell starts, or 0], [low, high, 1 for a house by itself, -], then
 * come its edges x0 z0 x1 z1.
 */
export const LEVEL_ROOM = !LAND_FINE ? 1 : DOWNTOWN ? 40960 : 81920;
export const levelWords = new Float32Array(LEVEL_ROOM * 4);
let size = 0, full = false, cols = 0, rows = 0, lowest = Infinity, first = new Uint32Array(0), all: { h: number; x0: number; z0: number; x1: number; z1: number }[] = [];

/** Was there not enough room for all of them? tools/data/land.ts stops then. */ export const levelFull = (): boolean => full;
const HANGS = Math.fround(OVERHEAD);
/** Sorts the outlines into the cells of the land. Returns for each cell where its list starts, 0 for most. */
export function layLevel(bodies: readonly LevelBody[], cell: number, c: number, r: number): Uint32Array {
  size = cell; cols = bodies.length ? c : 0; rows = r; first = new Uint32Array(c * r); levelWords.fill(0); full = false; all = []; lowest = Math.min(...bodies.map((b) => b.low)); let at = 1;
  for (const b of bodies) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, whole = 0; const E: [number, number, number, number][] = [];
    for (const p of b.rings) for (let i = 0, k = p.length - 2; i < p.length; k = i, i += 2) { const e: [number, number, number, number] = [p[k]!, p[k + 1]!, p[i]!, p[i + 1]!]; x0 = Math.min(x0, e[2]); x1 = Math.max(x1, e[2]); z0 = Math.min(z0, e[3]); z1 = Math.max(z1, e[3]); if (e[1] !== e[3]) E.push(e); }
    all.push({ h: b.h, x0, z0, x1, z1 }); const I = (v: number, lo: number, most: number): number => Math.min(most - 1, Math.max(0, Math.floor((v - lo) / cell)));
    for (let j = I(z0, LAND.minZ, r); j <= I(z1, LAND.minZ, r); j++) for (let i = I(x0, LAND.minX, c); i <= I(x1, LAND.minX, c); i++) {
      const X0 = LAND.minX + i * cell, Z0 = LAND.minZ + j * cell, X1 = X0 + cell, Z1 = Z0 + cell, own: typeof E = [], east: typeof E = []; let base = 0;
      for (const e of E) { // a ray towards the east counts the edges it crosses
        if (Math.max(e[1], e[3]) <= Z0 || Math.min(e[1], e[3]) > Z1 || Math.max(e[0], e[2]) < X0) continue; (Math.min(e[0], e[2]) > X1 ? east : own).push(e);
      }
      // of those further east only the sum counts, which changes with z alone: it stands in the list as upright edges just outside the cell
      const stops = [...new Set([Z0, Z1, ...east.flatMap((e) => [e[1], e[3]]).filter((v) => v > Z0 && v < Z1)])].sort((p, q) => p - q), sums = stops.slice(1).map((v, k) => turns(east, X1, (v + stops[k]!) / 2)); base = sums[0]!;
      for (let k = 1, from = k; k < sums.length; k++) { if (sums[k + 1] === sums[k] && k + 1 < sums.length) continue; for (let n = sums[k]! - base; n; n -= Math.sign(n)) own.push(n > 0 ? [X1 + 1, stops[from]!, X1 + 1, stops[k + 1]!] : [X1 + 1, stops[k + 1]!, X1 + 1, stops[from]!]); from = k + 1; }
      if (!own.length && !base) continue; if (!own.length && base < 0) throw new Error(`${b.name}: an outline runs the wrong way round`);
      const plain = !own.length && !first[j * c + i]; if (plain && whole) { first[j * c + i] = whole; continue; }
      if (at + 2 + own.length > LEVEL_ROOM) { if (!full) console.warn('too many level buildings (LEVEL_ROOM): the others follow the land'); full = true; return first; }
      levelWords.set([own.length + 256 * (base + 8), b.h, b.top, first[j * c + i]!, b.low, b.high, b.own ? 1 : 0, 0], at * 4); own.forEach((e, k) => levelWords.set(e, (at + 2 + k) * 4)); first[j * c + i] = at; if (plain) whole = at; at += 2 + own.length;
    }
  }
  return first;
}
/** How far the level buildings stand above or below a place whose land is `h` high, per metre of the way to them: the camera looks past the edge of its picture by so much (`slopeFrom` in rise.ts). Those within 15 m count as 15 m away. */
export function levelSlope(x: number, z: number, h: number): number { let s = 0; for (const b of all) s = Math.max(s, Math.abs(b.h - h) / Math.max(15, Math.hypot(Math.max(0, b.x0 - x, x - b.x1), Math.max(0, b.z0 - z, z - b.z1)))); return s; }
function turns(E: readonly (readonly [number, number, number, number])[], x: number, z: number): number { let n = 0; for (const [ax, az, bx, bz] of E) if (az <= z !== bz <= z && ax + ((z - az) / (bz - az)) * (bx - ax) > x) n += bz > az ? 1 : -1; return n; }

/** Where the entry of the building at a place starts, or 0. */
export function levelAt(x: number, z: number): number {
  if (!cols) return 0; const i = Math.floor((x - LAND.minX) / size), j = Math.floor((z - LAND.minZ) / size); if (i < 0 || j < 0 || i >= cols || j >= rows) return 0;
  for (let q = first[j * cols + i]!; q; q = levelWords[q * 4 + 3]!) {
    const w = levelWords[q * 4]!, n = w % 256; let t = Math.floor(w / 256) - 8; for (let k = 0; k < n; k++) { const o = (q + 2 + k) * 4, az = levelWords[o + 1]!, bz = levelWords[o + 3]!; if (az <= z !== bz <= z && levelWords[o]! + ((z - az) / (bz - az)) * (levelWords[o + 2]! - levelWords[o]!) > x) t += bz > az ? 1 : -1; } if (t) return q;
  }
  return 0;
}
/** What a place y metres above the street is lifted by, where the land is `h` high. */
export function levelled(x: number, y: number, z: number, h: number): number {
  const q = levelAt(x, z) * 4; if (!q) return h; const low = levelWords[q + 4]!, high = levelWords[q + 5]!, top = levelWords[q + 2]!; return h + (levelWords[q + 1]! - h) * Math.max(0, Math.min(1, (y - low) / (high - low), (top + FADE - y) / FADE));
}

/** Does a level building reach into this circle? */
export const levelNear = (x: number, z: number, r: number): boolean => all.some((b) => b.x0 < x + r && b.x1 > x - r && b.z0 < z + r && b.z1 > z - r);
/** A list of triangles in which those at `t` have made way for others. Null if there are none. */
export function spliced(idx: ArrayLike<number>, cuts: readonly { t: number; into: readonly number[] }[]): Uint32Array | null {
  if (!cuts.length) return null; const out = new Uint32Array(cuts.reduce((n, c) => n + c.into.length - 3, idx.length)); let from = 0, to = 0; const upTo = (t: number): void => { while (from < t) out[to++] = idx[from++]!; };
  for (const { t, into } of cuts) { upTo(t); out.set(into, to); to += into.length; from = t + 3; } upTo(idx.length); return out;
}
/** Cuts the triangles of level buildings at `low`, at `high` and twice in between, where a wall and what hangs on it would else shift differently by more than 1 cm at the ends or 3 cm between them. `rise`: height of the land. `at`: place of a vertex in the world, `y`: its height; `mix` makes a vertex between two others and returns its number; `whole`: must not be cut. Null if nothing was cut. */
export function cutRungs(rise: (x: number, z: number) => number, idx: ArrayLike<number>, at: (i: number, o: [number, number, number]) => void, y: (i: number) => number, mix: (a: number, b: number, t: number) => number, whole?: (i: number) => boolean): Uint32Array | null {
  if (!cols) return null; const A: [number, number, number] = [0, 0, 0], B: [number, number, number] = [0, 0, 0], C: [number, number, number] = [0, 0, 0], made = new Map<number, Map<number, number>>(), cuts: { t: number; into: number[] }[] = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t]!, b = idx[t + 1]!, c = idx[t + 2]!, ya = y(a), yb = y(b), yc = y(c), lo = Math.min(ya, yb, yc), hi = Math.max(ya, yb, yc); if (hi <= lowest + 0.01 || hi - lo < 0.02) continue; at(a, A); at(b, B); at(c, C); const q = whole?.(a) ? 0 : levelAt((A[0] + B[0] + C[0]) / 3, (A[2] + B[2] + C[2]) / 3) * 4, low = levelWords[q + 4]!, high = levelWords[q + 5]!;
    if (!q || hi <= low + 0.01 || lo >= high - 0.01) continue;
    const ha = rise(A[0], A[2]), hb = rise(B[0], B[2]), hc = rise(C[0], C[2]), bend = (Math.abs(levelWords[q + 1]! - (ha + hb + hc) / 3) + 0.05) / (high - low), warp = ((Math.max(ha, hb, hc) - Math.min(ha, hb, hc)) * Math.min(1, (hi - lo) / (high - low))) / 4;
    let poly = [a, b, c]; const done: number[][] = [];
    const small = low < 1, h = levelWords[q + 1]!; if (low === HANGS || (small && Math.max(Math.abs(ha - h), Math.abs(hb - h), Math.abs(hc - h)) < 0.06)) continue; // (a house gets one cut, and what hangs in front of it none)
    for (let k = small ? 3 : 0; k < 4; k++) {
      const r = low + ((high - low) * k) / 3; if (lo >= r || hi <= r || (k % 3 ? warp < 0.03 : (bend * (hi - r) * (r - lo)) / (hi - lo) < 0.01)) continue; const d = poly.map((i) => { const v = y(i) - r; return Math.abs(v) < 0.01 ? 0 : v; }); if (!d.some((v) => v < 0) || !d.some((v) => v > 0)) continue; const under: number[] = [], over: number[] = []; let mine = made.get(r); if (!mine) made.set(r, (mine = new Map()));
      for (let i = 0; i < poly.length; i++) {
        const j = (i + 1) % poly.length, P = poly[i]!, Q = poly[j]!, dp = d[i]!, dq = d[j]!; if (dp <= 0) under.push(P); if (dp >= 0) over.push(P); if (dp * dq >= 0) continue;
        const [p, s, u] = P < Q ? [P, Q, dp / (dp - dq)] : [Q, P, dq / (dq - dp)], key = p * 67108864 + s; let m = mine.get(key); if (m === undefined) mine.set(key, (m = mix(p, s, u))); under.push(m); over.push(m);
      }
      if (under.length > 2) done.push(under); poly = over;
    }
    if (!done.length) continue; if (poly.length > 2) done.push(poly); const into: number[] = []; for (const p of done) for (let i = 2; i < p.length; i++) into.push(p[0]!, p[i - 1]!, p[i]!); cuts.push({ t, into });
  }
  return spliced(idx, cuts);
}

/** Does this triangle stand level as a whole, so that no bend of the land below it matters? */
export function standsLevel(a: ArrayLike<number>, b: ArrayLike<number>, c: ArrayLike<number>): boolean {
  const lo = Math.min(a[1]!, b[1]!, c[1]!); if (lo < lowest) return false; const q = levelAt((a[0]! + b[0]! + c[0]!) / 3, (a[2]! + b[2]! + c[2]!) / 3) * 4;
  return q > 0 && lo >= levelWords[q + 5]! - 1e-3 && Math.max(a[1]!, b[1]!, c[1]!) <= levelWords[q + 2]! && levelAt(a[0]!, a[2]!) * 4 === q && levelAt(b[0]!, b[2]!) * 4 === q && levelAt(c[0]!, c[2]!) * 4 === q;
}

/** So much smaller is a house drawn that stands level by itself: 6 cm where a neighbour stands so close that the outline had to give way. */
export const SMALLER = [0.02, 0.06] as const;
/** A ring `by` metres smaller (it runs as all outer rings do, see city-types.ts). */
export function smaller(r: readonly number[], by: number): number[] {
  const n = r.length / 2, o: number[] = []; for (let i = 0; i < n; i++) {
    const p = (i + n - 1) % n, q = (i + 1) % n; let ax = r[i * 2]! - r[p * 2]!, az = r[i * 2 + 1]! - r[p * 2 + 1]!, bx = r[q * 2]! - r[i * 2]!, bz = r[q * 2 + 1]! - r[i * 2 + 1]!; const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1; ax /= la; az /= la; bx /= lb; bz /= lb;
    let nx = az + bz, nz = -ax - bx; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l; const k = by / Math.max(0.4, nx * bz - nz * bx); o.push(r[i * 2]! + nx * k, r[i * 2 + 1]! + nz * k);
  } return o;
}
/** Makes the houses that stand level by themselves a little smaller, all their parts. Once the land is known, and before anything is made from the list. */
export function standLevel<B extends { outer: number[]; crest?: unknown; foot?: unknown }>(buildings: readonly B[]): void {
  if (!cols) return; for (const b of buildings) {
    if (b.crest || b.foot) continue;
    for (const by of SMALLER) {
      const r = smaller(b.outer, by), q = levelAt(r[0]!, r[1]!); if (!q || !levelWords[q * 4 + 6]) continue;
      const h = levelWords[q * 4 + 1]!; let all = true; for (let i = 2; i < r.length && all; i += 2) { const p = levelAt(r[i]!, r[i + 1]!); all = p > 0 && levelWords[p * 4 + 1] === h && levelWords[p * 4 + 6] === 1; } if (all) { b.outer = r; break; }
    }
  }
}
