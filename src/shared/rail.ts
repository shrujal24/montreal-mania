import { WAYS_END, WORLD } from './geo-ref.ts';
import { RAIL_NORTH, RAIL_NORTH_Z, RAIL_SOUTH, RAIL_SOUTH_Z, RAIL_STEP, RAIL_X0 } from './rail-heights.ts';
import { landBase, landPieces, riseAt } from './rise.ts';
import { RAIL_FINE, downtown } from './sheets.ts';

/**
 * How high the railway lies. The land of this model is flat, the railway is not: at Union Station it runs on its viaduct above the streets, west of Simcoe Street
 * it goes down past the stadium into its cut, where Blue Jays Way and Spadina Avenue cross it on bridges. At the end of the data the land closes over it, as the
 * bridge of Bathurst Street does a little further on, and trains come and go in its shade.
 *
 * With the new land (`RAIL_FINE` in sheets.ts) the railway west of the viaduct lies as high as it really does (rail-heights.ts), and the land around it too. The world stays flat and is lifted by the
 * land on its way to the screen, so `bedAt` is the height of the rails less that of the land right there: it bends wherever the land does, and the tracks come out straight. Ask it for every
 * corner by itself, and cut surfaces with `bedPieces` first. Without the new land everything is as it was, and z does not matter.
 */
/** Top of the viaduct and floor of the cut, metres above the street. */
export const RAIL_H = 5.5, CUT_H = -7;
/** West of this line the bed has a slope or lies in the cut; east of it everything is viaduct. */
export const VIADUCT_X = -396;
/** West of this line the tracks run on under the land. */
export const GATE_X = WORLD.minX - 220;
/** Rails above their bed. */
export const RAIL_TOP = 0.16;

const ROUND = 40, STEP = 10, END = WAYS_END.west, BENDS: readonly [number, number][] = [[END, CUT_H], [-845, CUT_H], [VIADUCT_X - ROUND, RAIL_H]];
const line = (x: number): number => { let i = 1; while (i < BENDS.length - 1 && x > BENDS[i]![0]) i++; const [a, ya] = BENDS[i - 1]!, [b, yb] = BENDS[i]!, t = Math.max(0, Math.min(1, (x - a) / (b - a))); return ya + (yb - ya) * t; };
/** Heights every 10 m, rounded where the slope begins and ends; straight in between, so that meshes cut at `bedLines` match exactly. */
const TABLE = Array.from({ length: Math.ceil((VIADUCT_X + 60 - END) / STEP) + 1 }, (_, k) => { const x = END + k * STEP; if (x - ROUND < END) return line(x); let s = 0; for (let o = -ROUND; o < ROUND; o += 2) s += line(x + o + 1); return s / ROUND; });

/** The bed without the new land: it depends on x alone. */
function plainBed(x: number): number {
  if (x >= VIADUCT_X) return RAIL_H; const f = Math.max(0, (x - END) / STEP), i = Math.min(TABLE.length - 2, Math.floor(f)); return TABLE[i]! + (TABLE[i + 1]! - TABLE[i]!) * Math.min(1, f - i);
}
const read = (t: readonly number[], step: number, x: number): number => { const f = Math.min(t.length - 1, Math.max(0, (x - RAIL_X0) / step)), i = Math.min(t.length - 2, Math.floor(f)); return t[i]! + (t[i + 1]! - t[i]!) * (f - i); };
/** Metres above the sea of the bed west of the viaduct: that of the northern line up to its middle and beside it, that of the southern one likewise, and straight in between. */
export function railAt(x: number, z: number): number { const zn = read(RAIL_NORTH_Z, RAIL_STEP * 5, x), zs = read(RAIL_SOUTH_Z, RAIL_STEP * 5, x), t = zs - zn < 1 ? 1 : Math.max(0, Math.min(1, (z - zn) / (zs - zn))); return (read(RAIL_NORTH, RAIL_STEP, x) * (1 - t) + read(RAIL_SOUTH, RAIL_STEP, x) * t) / 100; }
/** Over so many metres the bed goes over from its own height to that of the viaduct, which stands on the land: gently, without a bend at either end. */
const JOIN = 120;
/** Height of the railway bed at a place, metres above the street there. Any place will do, also beside the tracks. The new land has to be there first (`setLand`). Left out, z says: as before the new land. */
export function bedAt(x: number, z?: number): number {
  const base = RAIL_FINE ? landBase() : null; if (z === undefined || base === null || x >= VIADUCT_X) return plainBed(x); const y = railAt(x, z) - base - riseAt(x, z), t = (x - VIADUCT_X) / JOIN + 1; if (t <= 0) return y;
  return y + (riseAt(VIADUCT_X, z) + base + RAIL_H - railAt(VIADUCT_X, z)) * t * t * (3 - 2 * t);
}
/** A triangle of the bed (x, z of its corners) in pieces that are flat in the world and on the screen: hands on x, height, z of each corner. In one piece without the new land. */
export function bedPieces(tri: readonly number[], emit: (piece: number[]) => void): void {
  const up = (p: readonly number[]): void => { const o: number[] = []; for (let i = 0; i < p.length; i += 2) o.push(p[i]!, bedAt(p[i]!, p[i + 1]!), p[i + 1]!); emit(o); }; if (RAIL_FINE && landBase() !== null) landPieces(tri, up); else up(tri);
}
/** So far may a drawn piece of the bed lie off its true height, metres. */
const NEAR = 0.005;
const world = (x: number, z: number): number => bedAt(x, z) + riseAt(x, z);
/** Does the bed west of the viaduct leave a straight line between two places by more than that? At its middle alone a long line can be right by chance. */
function off(ax: number, az: number, bx: number, bz: number): boolean {
  if (Math.hypot(bx - ax, bz - az) < 1 || (ax > VIADUCT_X - 0.01 && bx > VIADUCT_X - 0.01)) return false; if (ax > bx || (ax === bx && az > bz)) return off(bx, bz, ax, az); const a = world(ax, az), b = world(bx, bz);
  for (let k = 1; k < 8; k++) { const t = k / 8; if (Math.abs(world(ax + (bx - ax) * t, az + (bz - az) * t) - a - (b - a) * t) > NEAR) return true; } return false;
}
/** A line on the bed (x, z of its points) with more points where the bed leaves it. */
export function bedRun(p: number[]): number[] {
  if (!RAIL_FINE || landBase() === null) return p; const out = [p[0]!, p[1]!], go = (ax: number, az: number, bx: number, bz: number): void => { if (off(ax, az, bx, bz)) { const x = (ax + bx) / 2, z = (az + bz) / 2; go(ax, az, x, z); go(x, z, bx, bz); } else out.push(bx, bz); };
  for (let i = 2; i < p.length; i += 2) go(p[i - 2]!, p[i - 1]!, p[i]!, p[i + 1]!); return out;
}
/** The same for what is drawn: west of the viaduct the bed has a height of its own in the world, so it needs no corner where the land below it bends (`Infinity` for cutToLand), only at `bedLines` and where it curves. East of there it comes as it is. Two triangles that share an edge get the same corners on it. `more`: other lines of constant x where it bends. */
export function bedSpans(tri: readonly number[], emit: (piece: number[]) => void, more: readonly number[] = []): void {
  if (!RAIL_FINE || landBase() === null) { bedPieces(tri, emit); return; }
  const halve = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number, deep = 0): void => {
    const p = off(ax, az, bx, bz), q = off(bx, bz, cx, cz), r = off(cx, cz, ax, az); if ((!p && !q && !r) || deep > 40) { emit([ax, bedAt(ax, az), az, bx, bedAt(bx, bz), bz, cx, bedAt(cx, cz), cz]); return; }
    const ux = (ax + bx) / 2, uz = (az + bz) / 2, vx = (bx + cx) / 2, vz = (bz + cz) / 2, wx = (cx + ax) / 2, wz = (cz + az) / 2;
    if (p && q && r) { halve(ax, az, ux, uz, wx, wz, deep + 1); halve(ux, uz, bx, bz, vx, vz, deep + 1); halve(wx, wz, vx, vz, cx, cz, deep + 1); halve(ux, uz, vx, vz, wx, wz, deep + 1); } else if (!p && (q || !r)) { if (r) { halve(wx, wz, vx, vz, cx, cz, deep + 1); halve(ax, az, bx, bz, vx, vz, deep + 1); halve(ax, az, vx, vz, wx, wz, deep + 1); } else { halve(ax, az, bx, bz, vx, vz, deep + 1); halve(ax, az, vx, vz, cx, cz, deep + 1); } } else halve(bx, bz, cx, cz, ax, az, deep + 1); // (turned until its first edge is a whole one, or its second the only one to halve)
  };
  let rest = tri.slice(); const cut = (at: number): void => { const low: number[] = [], high: number[] = [], n = rest.length / 2; for (let i = 0; i < n; i++) { const j = (i + 1) % n, ax = rest[i * 2]!, az = rest[i * 2 + 1]!, bx = rest[j * 2]!, bz = rest[j * 2 + 1]!, a = ax - at, b = bx - at; if (a <= 1e-6) low.push(ax, az); if (a >= -1e-6) high.push(ax, az); if ((a > 1e-6 && b < -1e-6) || (a < -1e-6 && b > 1e-6)) { const z = ax < bx ? az + ((bz - az) * a) / (a - b) : bz + ((az - bz) * b) / (b - a); low.push(at, z); high.push(at, z); } } fan(low); rest = high; };
  const fan = (p: readonly number[]): void => { for (let i = 2; i + 3 < p.length; i += 2) if (Math.abs((p[i]! - p[0]!) * (p[i + 3]! - p[1]!) - (p[i + 2]! - p[0]!) * (p[i + 1]! - p[1]!)) > 1e-6) halve(p[0]!, p[1]!, p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!); };
  const x0 = Math.min(tri[0]!, tri[2]!, tri[4]!), x1 = Math.max(tri[0]!, tri[2]!, tri[4]!), lines = bedLines(x0, x1, tri[1]!); if (more.length) { lines.push(...more.filter((x) => x > x0 + 0.01 && x < x1 - 0.01)); lines.sort((a, b) => a - b); } for (const x of lines) cut(x); fan(rest);
}
/** Where the bed is as high as the land around it, west of the station: from here to the west the land is open. With the new land that differs from place to place, ask `bedAt(x, z) <= 0.15`. */
export const OPEN_X = ((): number => { for (let x = VIADUCT_X; x > END; x -= 0.05) if (plainBed(x) <= 0.15) return x; return END; })();
/** Where the heights of the two lines need a corner so that nothing drawn between them lies more than 4 mm off: of the points every 20 m only those that matter. Close together where the bed goes over to the viaduct. */
function bedCorners(): number[] {
  const n = Math.round((VIADUCT_X - JOIN - RAIL_X0) / RAIL_STEP), out: number[] = [], split = (a: number, b: number): void => {
    let most = 0.4, at = -1; for (const t of [RAIL_NORTH, RAIL_SOUTH]) for (let k = a + 1; k < b; k++) { const d = Math.abs(t[k]! - t[a]! - ((t[b]! - t[a]!) * (k - a)) / (b - a)); if (d > most) { most = d; at = k; } } if (at < 0) return; split(a, at); out.push(RAIL_X0 + at * RAIL_STEP); split(at, b);
  }; split(0, n); for (let x = RAIL_X0 + n * RAIL_STEP; x < VIADUCT_X; x += RAIL_STEP / 4) out.push(x); return [...out, VIADUCT_X];
}
let corners: number[] | null = null;
/** Lines of constant x at which the slope changes, between x0 and x1; surfaces and walls need corners there. With the new land: `bedCorners`. In the world the bed runs straight in between, whatever the land does below it. */
export function bedLines(x0: number, x1: number, z?: number): number[] {
  if (RAIL_FINE && z !== undefined && landBase() !== null) {
    const l = (corners ??= bedCorners()).filter((x) => x > x0 && x < x1);
    return l.sort((p, q) => p - q).filter((x, i, all) => x > x0 + 0.01 && x < x1 - 0.01 && (!i || x - all[i - 1]! > 0.02));
  }
  const out: number[] = []; for (let k = 1; k < TABLE.length - 1; k++) { const x = END + k * STEP; if (x > x0 + 0.01 && x < x1 - 0.01 && Math.abs(TABLE[k - 1]! + TABLE[k + 1]! - 2 * TABLE[k]!) > 1e-6) out.push(x); }
  if (OPEN_X > x0 + 0.01 && OPEN_X < x1 - 0.01 && !out.some((x) => Math.abs(x - OPEN_X) < 0.2)) out.push(OPEN_X); return out.sort((a, b) => a - b);
}

/**
 * The fly-under of the Bathurst Yard, built in 1983 when GO took the yard over: three tracks go down in a trench from `down` to `west`, pass below the two that change sides above them
 * and come up again between `east` and `up`. Metres along x. `depth` = how much deeper than their neighbours they lie in the tunnel, `roof` = its thickness, `half` = room on both sides of a track.
 */
export const DIVE = { down: -1636, west: -1404.7, east: -1298.5, up: -985, depth: 5.75, roof: 0.4, half: 2.45 } as const;
const EASE = 24, slope = (x: number): number => DIVE.depth * Math.max(0, Math.min(1, (x - DIVE.down - EASE) / (DIVE.west - DIVE.down - EASE * 2), (DIVE.up - EASE - x) / (DIVE.up - DIVE.east - EASE * 2)));
const DEPTHS = Array.from({ length: Math.ceil((DIVE.up - DIVE.down) / STEP) + 1 }, (_, k) => { let s = 0; for (let o = -EASE; o < EASE; o += 2) s += slope(DIVE.down + k * STEP + o + 1); return s / EASE; });
/** How much lower than `bedAt(x)` the tracks of the fly-under lie at x. */
export function diveAt(x: number): number { if (x <= DIVE.down || x >= DIVE.up) return 0; const f = (x - DIVE.down) / STEP, i = Math.min(DEPTHS.length - 2, Math.floor(f)); return DEPTHS[i]! + (DEPTHS[i + 1]! - DEPTHS[i]!) * (f - i); }
/** Lines of constant x at which the slope of the fly-under changes, with the new land also its two ends: nothing else puts a corner there any more. */
export const DIVE_LINES: readonly number[] = [...(RAIL_FINE ? [DIVE.down] : []), ...DEPTHS.flatMap((d, k) => (k && k < DEPTHS.length - 1 && Math.abs(DEPTHS[k - 1]! + DEPTHS[k + 1]! - 2 * d) > 1e-6 ? [DIVE.down + k * STEP] : [])), ...(RAIL_FINE ? [DIVE.up] : [])];

interface Rails { rail: readonly number[][]; /** the pieces in the tunnel */ low?: readonly number[][] }
const ends = (l: readonly number[]): [number, number][] => [[l[0]!, l[1]!], [l[l.length - 2]!, l[l.length - 1]!]], same = (a: readonly number[], b: readonly number[]): boolean => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!) < 0.05;
/** Which lines of `rail` go down to the tunnel. */
export const diving = (s: Rails): boolean[] => { const mouths = (s.low ?? []).flatMap(ends); return s.rail.map((l) => ends(l).some((e) => mouths.some((m) => same(e, m)))); };
/** The lines of `rail` with those through the tunnel in one piece, as trains take them. */
export function throughRails(s: Rails): number[][] {
  const out = s.rail.map((l) => l.slice()), flip = (l: number[]): number[] => { const o: number[] = []; for (let i = l.length - 2; i >= 0; i -= 2) o.push(l[i]!, l[i + 1]!); return o; };
  for (const t of s.low ?? []) { const [a, b] = ends(t) as [[number, number], [number, number]], i = out.findIndex((l) => ends(l).some((e) => same(e, a))), j = out.findIndex((l, k) => k !== i && ends(l).some((e) => same(e, b))); if (i < 0 || j < 0) continue; const p = same(ends(out[i]!)[1]!, a) ? out[i]! : flip(out[i]!), q = same(ends(out[j]!)[0]!, b) ? out[j]! : flip(out[j]!); out[i] = [...p, ...t.slice(2, -2), ...q]; out.splice(j, 1); }
  return out;
}

/** Buffer stops: where a track ends, and the direction out over its end. Reasons and sources are in tools/data/tracks-check.ts, which also checks that every one stands at the end of a track. */
export const STOPS: readonly (readonly [x: number, z: number, dx: number, dz: number])[] = downtown([
  [-1546.82, 222.83, -0.9984, 0.0574], [-1507.58, 225.24, -0.9982, 0.06], [-1503.52, 229.17, -0.9985, 0.0549], [-1626.82, 206.62, -0.9981, 0.0611], [-1630.83, 218.72, -0.9984, 0.0573], [-1635.73, 214.54, -0.9983, 0.0578],
  [-2337.94, 77.31, 0.9429, 0.333], [-2355.64, 75.3, 0.9434, 0.3316], [-2938.47, -130.92, -0.9427, -0.3337], [-3125.6, -199.2, -0.9491, -0.3149],
]);
