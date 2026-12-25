/**
 * The lie of the land in full detail: public/data/land.json, read by src/shared/rise.ts unless the old land is switched on (LAND_NOW in src/shared/sheets.ts). Downtown only.
 *
 *   LAND=fine bun tools/data/land.ts [--show]      (after streets.ts, buildings.ts and rail-heights.ts; --show lists what is left of errors, leaning houses and the room over the rails)
 *
 * Source: tools/lib/ground.ts. A height every 20 m, fitted to the streets: every crease between two flat triangles costs something, more where it would run through a house,
 * the expressway, a station or the viaduct, so those stay straight; large buildings stand level as far as the streets beside them allow. What is no ground at street level is left out:
 * railway, bridges, what lies below houses. Then squares of up to 160 m are made flat again where that changes nothing worth seeing, so meshes are cut only where the land bends.
 */
import type { BuildingsFile, StreetsFile } from '../../src/shared/city-types.ts';
import { LAND } from '../../src/shared/land-box.ts';
import { type LevelBody, levelFull, OVERHEAD, ROOM, smaller, SMALLER } from '../../src/shared/level.ts';
import { HILL_BOX } from '../../src/shared/canoe-ground.ts';
import { landAt } from '../../src/shared/land.ts';
import { bedAt, railAt, RAIL_H, VIADUCT_X } from '../../src/shared/rail.ts';
import { joinSquares, type LandFile, planeAt, type RiseFile, setLand } from '../../src/shared/rise.ts';
import { DOWNTOWN, downtown, LAND_FINE, SHEET } from '../../src/shared/sheets.ts';
import { LANDMARKS } from '../../src/models/landmarks/index.ts';
import type { MetroFile } from '../../src/shared/metro.ts';
import { groundAt } from '../lib/ground.ts';
import { baked } from '../lib/where.ts';

if (!LAND_FINE) throw new Error('run it with LAND=fine, or it would measure against the old railway');
/** Metres above the sea of our zero: the promenade along the harbour and Queens Quay. */
const MTL = SHEET.id === 'montreal', BASE = MTL ? 11.5 : 76.1, CELL = 20, BLOCK = 8, NX = LAND.sizeX / CELL + 1, NZ = LAND.sizeZ / CELL + 1, N = NX * NZ;
/** What a square may be off where it is made flat, metres: beside the streets of LINES, in the core, elsewhere, and on banks (`plateaus`), and under water. Every bend that is left costs triangles in all layers above it. Phones have a file of their own, because their ground must not grow at all. */
const TOL = [0.08, 0.12, 0.3, 0.45, 0.08] as const, TOL_PHONE = [0.1, 0.5, 0.5, 1.2, 0.3] as const, CORE = MTL ? ([-1600, -760, 2080, 1000] as const) : ([-1500, -900, 900, 650] as const);
/**
 * Streets where the survey shows something else than the street: the railway on top of it (King; Queen and Dufferin), the ground far below a bridge that was taken out of it (Bathurst, Strachan, Dufferin),
 * or nothing. From x, z, metres above the sea to x, z, metres above the sea, both measured where the street is in the open again; straight in between.
 */
const LINES: readonly (readonly [number, number, number, number, number, number])[] = downtown([
  // below the northern line, whose rails lie at 88.0 to 88.7 over King and at 93 to 93.5 over Queen and Dufferin: a streetcar with its wire and the floor of the bridge need 4.95 m from street to rail
  [-3303, -206, 84.3, -3245, -204, 83.2], [-3245, -204, 83.2, -3154, -203, 82.5], [-3154, -203, 82.5, -3100, -203, 81.95], [-3100, -203, 81.95, -3080, -202, 82.7], [-3080, -202, 82.7, -3040, -200, 84.4], [-3040, -200, 84.4, -3000, -199, 85.4], // (out of it on the east side, which would else climb as steeply as its bank)
  [-3845, -594, 88.2, -3795, -594, 87.8], [-3795, -594, 87.8, -3762, -594, 87.75], [-3762, -594, 87.75, -3735, -594, 88.5],
  [-3829, -702, 89.3, -3829, -655, 88.3], [-3829, -655, 88.3, -3830, -610, 88.1], [-3830, -610, 88.1, -3832, -583, 88.4],
  [-1777, 194, 84.5, -1777, 280, 84.4], [-1777, 280, 84.4, -1777, 408, 82.4], [-2351, 122, 85.4, -2333, 63, 85.4], [-2330, 198, 86.5, -2326, 260, 86.3], // (the last two: Garrison Crossing, for people on foot; a train has to pass below its beams)
  [-2553, -20, 85, -2553, 60, 84.8], [-2553, 225, 86, -2553, 280, 85.8], [-3850, 300, 88.7, -3850, 350, 88.7], // over the railway
  [-908, 236, 84.5, -928, 297, 84.6], [-880, 244, 86, -880, 284, 87], [-845, 256, 85.6, -845, 284, 86.6], // Blue Jays Way and the terrace beside it, which is higher still in reality
]);
/**
 * Where the true height would look wrong, because what is steep there is narrower than a square of ours: x and z from, to, and metres above the sea at most. Around it the land may rise from there by `SOFT` metres
 * a metre until it meets the survey again. The plateau with the fountain at Exhibition Place ends in a bank of two metres right beside Lake Shore Boulevard, which tipped the outer lane.
 */
const GENTLE: readonly (readonly [number, number, number, number, number])[] = downtown([[-3722, 752, -3686, 802, 77.4]] as const), SOFT = 0.045;
/** Large buildings that stand level (src/shared/level.ts): from so many square metres on, where the land falls by so many metres along their walls and they reach well above the storey that follows the land. */
const LARGE = 4000, FALLS = 1.3, LOW = 4.5, HIGH = 12;
/** Landmarks whose outline takes in open ground or more than one house: `ring` = the part that is one building, x z x z ...; null: it stays on the land. */
const OWN: Record<string, { ring: readonly number[]; low?: number; high?: number } | null> = { 'fort-york': null, 'dundas-square': null, 'nathan-phillips-square': null, 'canoe-landing': null, 'canoe-landing-campus': null, // (the campus stands on a terrace of its own, with walls and stairs)
  'union-station': { ring: [-204.5, 163.4, 92.9, 166, 92.3, 232.5, -205.1, 229.9] } }; // the house along Front Street, without the hall over the tracks
/** Montréal: these stand on ground that was made level for them. */
const PLATEAU = new Set(['mcgill-arts', 'chalet-du-mont-royal', 'croix-du-mont-royal']);
/** Places with ground of their own (src/shared/canoe-ground.ts), which the land runs below however the streets around them want it: the school and the park hill at CityPlace. x and z from, to. */
const PADS: readonly (readonly [number, number, number, number])[] = downtown([[-1361, 429, -1265, 552], [-1547, 427, -1467, 552]] as const);

/** Open ground that has changed since it was measured, or that our map has no use for: the pit beside Rees Street, Ontario Place west of the park. x and z from, to. */
const CHANGED: readonly (readonly [number, number, number, number])[] = downtown([[-840, 495, -690, 605], [-3940, 890, -2860, 1160]] as const);
/** Weight of open ground, which is parks, squares, car parks and yards further than so many metres from any street. It counts where the land that follows from the streets alone lies further off the survey than `SEEN` metres over at least so many
 * squares of 10 m: there the survey is believed whatever the streets want. That is how the edge of the old lake shore comes out, a plateau with a bank and not one long slope. Streets beside such a place stay level across. */
const OPEN = 0.225, APART = 12, SEEN = 0.8, PATCH = 12, GROW = 2, ACROSS = 0.4;

const streets = (await Bun.file(baked('streets.json')).json()) as StreetsFile, buildings = (await Bun.file(baked('buildings.json')).json()) as BuildingsFile, metro = (await Bun.file(baked('metro.json')).json()) as MetroFile, old = (await Bun.file(baked('rise.json')).json()) as RiseFile;
const X = (i: number) => LAND.minX + i * CELL, Z = (j: number) => LAND.minZ + j * CELL, sea = (x: number, z: number): number => groundAt(x, z) - BASE;
/** The land of rise.json, over our zero. */
const oldAt = (x: number, z: number): number => { const u = Math.min(Math.max((x - SHEET.minX) / old.cell, 0), old.cols - 1), v = Math.min(Math.max((z - SHEET.minZ) / old.cell, 0), old.rows - 1); return planeAt(old.cm, old.cols, old.rows, u, v) / 100 + old.base - BASE; };

// ---- what lies where, in squares of 5 m
const Q = 5, RIM = 200, MW = (LAND.sizeX + RIM * 2) / Q, MH = (LAND.sizeZ + RIM * 2) / Q, mask = new Uint8Array(MW * MH), stiff = new Float32Array(MW * MH), level = new Float32Array(MW * MH);
const cellOf = (x: number, z: number): number => { const i = Math.floor((x - LAND.minX + RIM) / Q), j = Math.floor((z - LAND.minZ + RIM) / Q); return i < 0 || j < 0 || i >= MW || j >= MH ? -1 : j * MW + i; };
const inside = (r: readonly number[], x: number, z: number): boolean => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1]! > z !== r[j + 1]! > z && x < ((r[j]! - r[i]!) * (z - r[i + 1]!)) / (r[j + 1]! - r[i + 1]!) + r[i]!) c = !c; return c; };
const box = (r: readonly number[]) => { const b = [1e9, 1e9, -1e9, -1e9] as [number, number, number, number]; for (let i = 0; i < r.length; i += 2) { b[0] = Math.min(b[0], r[i]!); b[1] = Math.min(b[1], r[i + 1]!); b[2] = Math.max(b[2], r[i]!); b[3] = Math.max(b[3], r[i + 1]!); } return b; };
const area = (r: readonly number[]): number => { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j]! * r[i + 1]! - r[i]! * r[j + 1]!; return Math.abs(a / 2); };
function paint(outer: readonly number[], holes: readonly (readonly number[])[], grow: number, put: (k: number) => void): void {
  const b = box(outer), g = Math.ceil(grow / Q); for (let z = Math.floor(b[1] / Q) * Q + Q / 2; z < b[3] + Q; z += Q) for (let x = Math.floor(b[0] / Q) * Q + Q / 2; x < b[2] + Q; x += Q) if (inside(outer, x, z) && !holes.some((h) => inside(h, x, z))) for (let v = -g; v <= g; v++) for (let u = -g; u <= g; u++) if (u * u + v * v <= g * g) { const k = cellOf(x + u * Q, z + v * Q); if (k >= 0) put(k); }
}
const strip = (l: readonly number[], step: number, half: number, put: (k: number) => void): void => { for (let i = step; i < l.length; i += step) { const dx = l[i]! - l[i - step]!, dz = l[i + 1]! - l[i - step + 1]!, L = Math.hypot(dx, dz) || 1; for (let s = 0; s <= L; s += Q) for (let o = -half; o <= half; o += Q) { const k = cellOf(l[i - step]! + (dx * s - dz * o) / L, l[i - step + 1]! + (dz * s + dx * o) / L); if (k >= 0) put(k); } } };
const rect = (r: readonly [number, number, number, number]): number[] => [r[0], r[1], r[2], r[1], r[2], r[3], r[0], r[3]], byLine = (x: number, z: number, d: number): boolean => LINES.some(([a, b, , c, e]) => { const t = Math.max(0, Math.min(1, ((x - a) * (c - a) + (z - b) * (e - b)) / ((c - a) ** 2 + (e - b) ** 2))); return Math.hypot(a + (c - a) * t - x, b + (e - b) * t - z) < d; });
const TRACKS = 1, HOUSE = 2, WET = 4, NEARBY = 8, SITE = 16, STREET = 32, more = (list: Float32Array, v: number) => (k: number) => { if (list[k]! < v) list[k] = v; };
for (const d of streets.decks) { if (d.kind === 'footbridge') continue; const r = d.poly.outer, h = d.poly.holes ?? []; if (d.kind === 'expressway') { paint(r, h, 5, more(stiff, 12)); continue; } paint(r, h, 14, (k) => { mask[k]! |= TRACKS; }); if (d.kind === 'rail' && r[0]! > VIADUCT_X - 5) paint(r, h, 5, more(stiff, 40)); }
for (const l of streets.rail) strip(l, 2, 20, (k) => { mask[k]! |= NEARBY; });
for (const e of streets.edges) if (e.elev) strip(e.pts, 2, 10, more(stiff, 12));
for (const p of streets.lake) paint(p.outer, p.holes ?? [], 0, (k) => { mask[k]! |= WET; });
for (const p of (streets as StreetsFile & { sites?: { outer: number[]; holes?: number[][] }[] }).sites ?? []) paint(p.outer, p.holes ?? [], 0, (k) => { mask[k]! |= SITE; }); for (const r of CHANGED) paint(rect(r), [], 0, (k) => { mask[k]! |= SITE; }); for (const d of LANDMARKS) if (OWN[d.id] !== null) for (const r of d.clear) if (area(r) > 300) paint(r, [], 0, (k) => { mask[k]! |= SITE; }); // (inside a stadium the survey guesses)
for (const e of streets.edges) if (!e.elev) strip(e.pts, 2, e.width / 2 + APART, (k) => { mask[k]! |= STREET; });
/** These stand level in reality, whatever the street beside them does. The large ones do so without the help of the land. */
const LEVEL = /church|cathedral|basilica|synagogue|station|arena|stadium|convention|blockhouse|barracks|armoury/i, pad = (r: readonly number[], w: number, s: number): void => { paint(r, [], 0, more(level, w)); paint(r, [], 0, more(stiff, s)); };
for (const b of buildings.buildings) { const a = area(b.outer), q = box(b.outer), thin = Math.min(q[2] - q[0], q[3] - q[1]); paint(b.outer, b.holes ?? [], 0, (k) => { mask[k]! |= HOUSE; }); if (a > 150 && thin > 9) paint(b.outer, [], 0, more(stiff, 3)); if (a > 250 && a < LARGE && LEVEL.test(b.name ?? '')) pad(b.outer, 0.6, 10); }
for (const d of LANDMARKS) for (const r of d.clear) if (area(r) > 300 && d.id !== 'fort-york') { if (MTL && PLATEAU.has(d.id)) pad(r, 12, 40); else if (area(r) < LARGE) pad(r, 1, 14); else paint(r, [], 0, more(stiff, 3)); }
for (const s of metro.stations) strip([s.x - s.hx * s.half, s.z - s.hz * s.half, s.x + s.hx * s.half, s.z + s.hz * s.half], 2, 12, more(stiff, 8));

// ---- samples: x, z, height, weight
const smp: number[] = [], on = (x: number, z: number): boolean => x >= LAND.minX && z >= LAND.minZ && x <= LAND.maxX && z <= LAND.maxZ;
const soft = (x: number, z: number, h: number): number => { for (const [x0, z0, x1, z1, y] of GENTLE) h = Math.min(h, y - BASE + SOFT * Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1))); return h; };
const take = (x: number, z: number, w: number, not: number): void => { const k = cellOf(x, z); if (!on(x, z) || k < 0 || mask[k]! & not || byLine(x, z, w > 0.2 ? 14 : 30)) return; const h = soft(x, z, sea(x, z)) - landAt(x, z); if (!Number.isNaN(h)) smp.push(x, z, h, w); };
for (const e of streets.edges) { if (e.elev) continue; const w = e.cls === 'service' || e.cls === 'pedestrian' ? 0.25 : 1, p = e.pts; for (let i = 2; i < p.length; i += 2) { const dx = p[i]! - p[i - 2]!, dz = p[i + 1]! - p[i - 1]!, n = Math.max(1, Math.round(Math.hypot(dx, dz) / 8)); for (let k = 0; k < n; k++) take(p[i - 2]! + (dx * (k + 0.5)) / n, p[i - 1]! + (dz * (k + 0.5)) / n, w, TRACKS | WET); } }
const open = smp.length / 4; for (const [a, b, p, c, d, q] of LINES) { const n = Math.ceil(Math.hypot(c - a, d - b) / 8), l = Math.hypot(c - a, d - b); for (let k = 0; k <= n; k++) for (const o of a > -3310 && c < -2990 ? [-16, -8, 0, 8, 16] : [-7, 0, 7]) smp.push(a + ((c - a) * k) / n - ((d - b) / l) * o, b + ((d - b) * k) / n + ((c - a) / l) * o, p + ((q - p) * k) / n - BASE, 1); }
for (const [x0, z0, x1, z1, y] of GENTLE) for (let z = z0; z <= z1; z += 10) for (let x = x0; x <= x1; x += 10) smp.push(x, z, y - BASE, 1);
const onStreets = smp.length / 4; for (let z = LAND.minZ; z <= LAND.maxZ; z += 15) for (let x = LAND.minX; x <= LAND.maxX; x += 15) take(x, z, 0.12, TRACKS | HOUSE | WET | NEARBY | SITE);
const apart = smp.length / 4; for (let z = LAND.minZ + 5; z <= LAND.maxZ; z += 10) for (let x = LAND.minX + 5; x <= LAND.maxX; x += 10) take(x, z, OPEN, TRACKS | HOUSE | WET | NEARBY | SITE | STREET);
const across = smp.length / 4; for (const e of streets.edges) { if (e.elev) continue; const p = e.pts; for (let i = 2; i < p.length; i += 2) { const dx = p[i]! - p[i - 2]!, dz = p[i + 1]! - p[i - 1]!, l = Math.hypot(dx, dz) || 1, n = Math.max(1, Math.round(l / 8)); for (let k = 0; k < n; k++) { const x = p[i - 2]! + (dx * (k + 0.5)) / n, z = p[i - 1]! + (dz * (k + 0.5)) / n, q = smp.length; take(x, z, ACROSS, TRACKS | WET); if (smp.length === q) continue; const y = smp[q + 2]!; smp.length = q; for (const o of [-1, 1]) for (const w of [e.width / 2, e.width / 2 + 4]) { const u = x - (dz / l) * o * w, v = z + (dx / l) * o * w, c = cellOf(u, v); if (on(u, v) && c >= 0 && !(mask[c]! & (TRACKS | WET))) smp.push(u, v, y, ACROSS); } } } }
/** The viaduct at Union stands on the land: its rails lie as high as measured when the land below them does. Medians over all tracks, then over 160 m. */
const med = (a: number[]): number => { const s = a.filter((v) => !Number.isNaN(v)).sort((p, q) => p - q); return s.length ? s[s.length >> 1]! : NaN; };
const tracksAt = (x: number): number[] => { const o: number[] = []; for (const l of streets.rail) for (let i = 2; i < l.length; i += 2) { const a = l[i - 2]!, b = l[i]!; if (a !== b && (a - x) * (b - x) <= 0) o.push(l[i - 1]! + ((x - a) / (b - a)) * (l[i + 1]! - l[i - 1]!)); } return o.sort((a, b) => a - b); };
const viaduct = smp.length / 4, rails = new Map<number, number>(); if (DOWNTOWN) for (let x = -400; x <= LAND.maxX; x += 20) rails.set(x, x === -400 ? railAt(x, 270) - BASE : med(tracksAt(x).map((z) => sea(x, z))));
if (DOWNTOWN) for (let x = VIADUCT_X + 6; x <= LAND.maxX; x += 10) { const c = Math.round(x / 20) * 20, s: number[] = [], zs = tracksAt(x); for (let o = -80; o <= 80; o += 20) if (rails.has(c + o)) s.push(rails.get(c + o)!); if (zs.length) for (let z = zs[0]! - 8; z <= zs[zs.length - 1]! + 8; z += 10) if (on(x, z)) smp.push(x, z, Math.max(0, med(s) - RAIL_H), 0.6); }

// ---- the fit
const fixed = new Uint8Array(N); for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { if (Z(j) < 300) continue; if (j === NZ - 1) { fixed[j * NX + i] = 1; continue; } /* beyond its last row the land goes on as it ends there: that is the shore */ for (let v = -2; v <= 2 && !fixed[j * NX + i]; v++) for (let u = -2; u <= 2; u++) { const k = cellOf(X(i) + u * 9, Z(j) + v * 9); if (k >= 0 && mask[k]! & WET) { fixed[j * NX + i] = 1; break; } } } // water lies level
const n = smp.length / 4, idx = new Int32Array(n * 3), wt = new Float64Array(n * 3), rob = new Float64Array(n).fill(1), h = new Float64Array(N);
for (let k = 0; k < n; k++) { const gx = (smp[k * 4]! - LAND.minX) / CELL, gz = (smp[k * 4 + 1]! - LAND.minZ) / CELL, i = Math.min(NX - 2, Math.floor(gx)), j = Math.min(NZ - 2, Math.floor(gz)), u = gx - i, v = gz - j, o = j * NX + i; if (u > v) { idx.set([o, o + 1, o + NX + 1], k * 3); wt.set([1 - u, u - v, v], k * 3); } else { idx.set([o, o + NX, o + NX + 1], k * 3); wt.set([1 - v, v - u, u], k * 3); } }
for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) h[j * NX + i] = fixed[j * NX + i] ? 0 : oldAt(X(i), Z(j));
/** Water lies level: the corners of all squares that a pond, a fountain or a rink touches have one height. */
const pond = new Uint8Array(N), ponds = new Set<number>(); for (const p of streets.pool) { const b = box(p.outer), i0 = Math.floor((b[0] - LAND.minX) / CELL), j0 = Math.floor((b[1] - LAND.minZ) / CELL), i1 = Math.ceil((b[2] - LAND.minX) / CELL), j1 = Math.ceil((b[3] - LAND.minZ) / CELL); if (i0 < 0 || j0 < 0 || i1 >= NX || j1 >= NZ) continue; const wet = new Set<number>(), touch = (x: number, z: number): void => void wet.add(Math.floor((z - LAND.minZ) / CELL) * NX + Math.floor((x - LAND.minX) / CELL)); /* (not all squares of its box: a long pool that lies askew would level a whole field) */
  for (let k = 0, q = p.outer.length - 2; k < p.outer.length; q = k, k += 2) { const dx = p.outer[k]! - p.outer[q]!, dz = p.outer[k + 1]! - p.outer[q + 1]!, m = Math.max(1, Math.ceil(Math.hypot(dx, dz))); for (let t = 0; t < m; t++) touch(p.outer[q]! + (dx * t) / m, p.outer[q + 1]! + (dz * t) / m); } for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) if (inside(p.outer, X(i) + CELL / 2, Z(j) + CELL / 2)) wet.add(j * NX + i);
  for (const o of wet) { for (const q of [o, o + 1, o + NX, o + NX + 1]) pond[q] = 1; for (const q of [o * 2, (o + NX) * 2, o * 2 + 1, (o + 1) * 2 + 1]) ponds.add(q); } }
/** A crease: a and b on the edge between two triangles, c and d the corners across it; both lie in one plane when a + b = c + d. And what a bend there costs. */
const cr: number[] = [], cw: number[] = [], lv: number[] = [], lw: number[] = [], lt: number[] = [], along = (list: Float32Array, x0: number, z0: number, x1: number, z1: number): number => { let s = 0; for (let k = 0; k < 5; k++) { const c = cellOf(x0 + (x1 - x0) * ((k + 0.5) / 5), z0 + (z1 - z0) * ((k + 0.5) / 5)); if (c >= 0) s += list[c]! / 5; } return s; };
const crease = (a: number, b: number, c: number, d: number, x0: number, z0: number, x1: number, z1: number): void => { cr.push(a, b, c, d); cw.push(0.35 + along(stiff, x0, z0, x1, z1)); };
for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
  const o = j * NX + i, x = X(i), z = Z(j);
  if (i < NX - 1 && j < NZ - 1) crease(o, o + NX + 1, o + 1, o + NX, x, z, x + CELL, z + CELL);
  if (i && i < NX - 1 && j < NZ - 1) crease(o, o + NX, o - 1, o + NX + 1, x, z, x, z + CELL);
  if (j && j < NZ - 1 && i < NX - 1) crease(o, o + 1, o - NX, o + NX + 1, x, z, x + CELL, z);
  for (const [on, p, X1, Z1] of [[i < NX - 1, o + 1, x + CELL, z], [j < NZ - 1, o + NX, x, z + CELL]] as const) if (on) { // level places, and those that keep the slope they had
    const w = ponds.has(o * 2 + (p === o + 1 ? 0 : 1)) ? 60 : along(level, x, z, X1, Z1); if (w > 0) { lv.push(o, p); lw.push(w); lt.push(0); }
  }
}
const nc = cw.length, C = Int32Array.from(cr), W = Float64Array.from(cw), nl = lw.length, LV = Int32Array.from(lv), LW = Float64Array.from(lw);
/** What the open ground and the sides of the streets beside it count: nothing before the streets have found their place (`plateaus`). */
const rough = new Uint8Array(N), count = new Float64Array(n).fill(1).fill(0, apart, viaduct), firm = new Uint8Array(n);
function plateaus(): string {
  const at = new Map<number, number>(), key = (x: number, z: number): number => Math.floor((z - LAND.minZ) / 10) * 4096 + Math.floor((x - LAND.minX) / 10), big = new Set<number>(); let patches = 0; for (let k = apart; k < across; k++) if (Math.abs(off(k)) > SEEN) at.set(key(smp[k * 4]!, smp[k * 4 + 1]!), Math.sign(off(k)));
  const seen = new Set<number>(); for (const [k, sign] of at) { if (seen.has(k)) continue; const l = [k]; seen.add(k); for (let i = 0; i < l.length; i++) for (const o of [1, -1, 4096, -4096]) { const q = l[i]! + o; if (!seen.has(q) && at.get(q) === sign) { seen.add(q); l.push(q); } } if (l.length < PATCH) continue; patches++; for (const q of l) for (let v = -GROW; v <= GROW; v++) for (let u = -GROW; u <= GROW; u++) if (u * u + v * v <= GROW * GROW + 1) big.add(q + v * 4096 + u); }
  for (let o = 0; o < N; o++) if (big.has(key(X(o % NX), Z(Math.floor(o / NX))))) rough[o] = 1;
  let m = 0; for (let k = 0; k < viaduct; k++) if (big.has(key(smp[k * 4]!, smp[k * 4 + 1]!))) { if (k >= apart) { count[k] = 1; m++; } firm[k] = 1; } return `${patches} places where the open ground lies further than ${SEEN} m off what the streets around it say, ${m} heights there count`;
}
const besidePond = (x: number, z: number): boolean => { const i = Math.round((x - LAND.minX) / CELL), j = Math.round((z - LAND.minZ) / CELL); for (let v = -3; v <= 3; v++) for (let u = -3; u <= 3; u++) if (i + u >= 0 && i + u < NX && j + v >= 0 && j + v < NZ && pond[(j + v) * NX + i + u]) return true; return false; };
/**
 * Streets lie level across, in strips of about 4 m from kerb to kerb: between their kerbs alone they could still arch their backs. The bank beside them takes up the difference. Not within `CROSSING` metres of a corner, where the
 * street that crosses may climb. Two points each, as corners of their triangles and shares; the second counts against the first, and both as if they lay 10 m apart. Beside water, which lies level at any price, `POOL` times as much.
 */
const EVEN = 20, POOL = 5, CROSSING = 13, ei: number[] = [], ew: number[] = []; {
  const meet = new Map<string, Set<string>>(), node = (x: number, z: number): string => `${Math.round(x)},${Math.round(z)}`; for (const e of streets.edges) if (!e.elev && e.cls !== 'service') for (const i of [0, e.pts.length - 2]) { const k = node(e.pts[i]!, e.pts[i + 1]!); (meet.get(k) ?? meet.set(k, new Set()).get(k)!).add(e.name || e.cls); }
  const corner = (x: number, z: number, sign: number): void => { const gx = (x - LAND.minX) / CELL, gz = (z - LAND.minZ) / CELL, i = Math.min(NX - 2, Math.floor(gx)), j = Math.min(NZ - 2, Math.floor(gz)), u = gx - i, v = gz - j, o = j * NX + i; if (u > v) { ei.push(o, o + 1, o + NX + 1); ew.push((1 - u) * sign, (u - v) * sign, v * sign); } else { ei.push(o, o + NX, o + NX + 1); ew.push((1 - v) * sign, (v - u) * sign, u * sign); } };
  for (const e of streets.edges) { if (e.elev || e.cls === 'service' || e.cls === 'pedestrian') continue; const p = e.pts, L = p.reduce((l, _, i) => (i > 1 && !(i & 1) ? l + Math.hypot(p[i]! - p[i - 2]!, p[i + 1]! - p[i - 1]!) : l), 0), busy = [0, p.length - 2].map((i) => meet.get(node(p[i]!, p[i + 1]!))!.size > 1); let at = 0;
    for (let i = 2; i < p.length; i += 2) { const dx = p[i]! - p[i - 2]!, dz = p[i + 1]! - p[i - 1]!, l = Math.hypot(dx, dz) || 1, n = Math.max(1, Math.round(l / 6)), half = e.width / 2 + 1; for (let k = 0; k < n; k++) { const t = (k + 0.5) / n, s = at + l * t, x = p[i - 2]! + dx * t, z = p[i - 1]! + dz * t, ox = (-dz / l) * half, oz = (dx / l) * half; if ((busy[0] && s < CROSSING) || (busy[1] && L - s < CROSSING) || !on(x + ox, z + oz) || !on(x - ox, z - oz)) continue; const m = Math.max(2, Math.round(half / 2)), far = (Math.sqrt(m) / ((half * 2) / 10)) * (besidePond(x, z) ? Math.sqrt(POOL) : 1); /* (all strips of a street together count as much as one) */ for (let c = 0; c < m; c++) { const a = (c / m) * 2 - 1, b = ((c + 1) / m) * 2 - 1; corner(x + ox * a, z + oz * a, far); corner(x + ox * b, z + oz * b, -far); } } at += l; } }
}
const EI = Int32Array.from(ei), EW = Float64Array.from(ew), ne = EI.length / 6;
const mul = (x: Float64Array, y: Float64Array): void => {
  y.fill(0); for (let k = 0; k < n; k++) { const a = idx[k * 3]!, b = idx[k * 3 + 1]!, c = idx[k * 3 + 2]!, p = wt[k * 3]!, q = wt[k * 3 + 1]!, r = wt[k * 3 + 2]!, v = (x[a]! * p + x[b]! * q + x[c]! * r) * smp[k * 4 + 3]! * rob[k]! * count[k]!; y[a]! += v * p; y[b]! += v * q; y[c]! += v * r; }
  for (let k = 0; k < nc; k++) { const a = C[k * 4]!, b = C[k * 4 + 1]!, c = C[k * 4 + 2]!, d = C[k * 4 + 3]!, v = (x[a]! + x[b]! - x[c]! - x[d]!) * W[k]!; y[a]! += v; y[b]! += v; y[c]! -= v; y[d]! -= v; }
  for (let k = 0; k < nl; k++) { const a = LV[k * 2]!, b = LV[k * 2 + 1]!, v = (x[b]! - x[a]!) * LW[k]!; y[b]! += v; y[a]! -= v; }
  for (let k = 0; k < ne; k++) { let v = 0; for (let q = k * 6; q < k * 6 + 6; q++) v += x[EI[q]!]! * EW[q]!; v *= EVEN; for (let q = k * 6; q < k * 6 + 6; q++) y[EI[q]!]! += v * EW[q]!; }
  for (let o = 0; o < N; o++) if (fixed[o]) y[o] = 0; else y[o]! += x[o]! * 1e-9;
};
/** Streets around the level places count fully: without that the fit takes them for mistakes of the survey as soon as the place next to them pulls. */
const beside = (x: number, z: number): boolean => PADS.some((r) => x > r[0] - 60 && x < r[2] + 60 && z > r[1] - 40 && z < r[3] + 60) || besidePond(x, z);
const off = (k: number): number => h[idx[k * 3]!]! * wt[k * 3]! + h[idx[k * 3 + 1]!]! * wt[k * 3 + 1]! + h[idx[k * 3 + 2]!]! * wt[k * 3 + 2]! - smp[k * 4 + 2]!;
for (const c of [2.5, 1.5, 0.9, 0.6, 0.45, 0.4, 0.4, 0, 0.8, 0.5, 0.4, 0.4]) {
  if (!c) { console.log(plateaus()); continue; }
  const b = new Float64Array(N), r = new Float64Array(N), p = new Float64Array(N), A = new Float64Array(N); for (let k = 0; k < n; k++) for (let q = 0; q < 3; q++) b[idx[k * 3 + q]!]! += smp[k * 4 + 2]! * smp[k * 4 + 3]! * rob[k]! * count[k]! * wt[k * 3 + q]!;
  for (let k = 0; k < nl; k++) { const v = lt[k]! * LW[k]!; b[LV[k * 2 + 1]!]! += v; b[LV[k * 2]!]! -= v; }
  mul(h, A); let rr = 0; for (let o = 0; o < N; o++) { r[o] = fixed[o] ? 0 : b[o]! - A[o]!; p[o] = r[o]!; rr += r[o]! ** 2; } const r0 = rr;
  for (let it = 0; it < 3000 && rr > r0 * 1e-9; it++) { mul(p, A); let pa = 0; for (let o = 0; o < N; o++) pa += p[o]! * A[o]!; const al = rr / pa; let next = 0; for (let o = 0; o < N; o++) { h[o]! += al * p[o]!; r[o]! -= al * A[o]!; next += r[o]! ** 2; } const be = next / rr; rr = next; for (let o = 0; o < N; o++) p[o] = r[o]! + be * p[o]!; }
  for (let k = 0; k < n; k++) rob[k] = k >= viaduct || (k >= apart && k < viaduct) || (k >= open && k < onStreets) || (k < open && beside(smp[k * 4]!, smp[k * 4 + 1]!)) ? 1 : 1 / (1 + (off(k) / (firm[k] ? Math.max(0.8, c) : c)) ** 2) ** (k < onStreets ? 1 : 2);
}

// ---- squares
const cm = Int32Array.from(h, (v) => Math.round(v * 100));
const near = (i0: number, j0: number, s: number): number => { const x0 = X(i0), z0 = Z(j0), x1 = x0 + s * CELL, z1 = z0 + s * CELL; for (let z = z0; z <= z1; z += CELL) for (let x = x0; x <= x1; x += CELL) if (byLine(x, z, 30)) return 0; return x0 < CORE[2] && x1 > CORE[0] && z0 < CORE[3] && z1 > CORE[1] ? 1 : 2; };
/** The lake is drawn at height 0 whatever the land says: that far off may the land lie below it. */
const SHORE = 0.05;
/** Where fences stand on walls with a height of their own (beside the dives under the railway, on the hill at Canoe Landing), phones get the same land as computers: fences.json is made for one land only. */
const ALIKE = downtown([HILL_BOX, [-3420, -300, -3300, -260], [-3940, -770, -3900, -700], [-500, 220, -380, 340]] as const);
const same = (i0: number, j0: number, s: number): boolean => { const x0 = X(i0), z0 = Z(j0), x1 = x0 + s * CELL, z1 = z0 + s * CELL; if (ALIKE.some(([a, b, c, d]) => x0 < c + CELL && x1 > a - CELL && z0 < d + CELL && z1 > b - CELL)) return true; for (let z = z0; z <= z1; z += CELL) for (let x = x0; x <= x1; x += CELL) if (byLine(x, z, 60)) return true; return false; };
function squares(tol: readonly number[]): { land: LandFile; leaves: [number, number, number][] } {
  const split: string[] = [], leaves: [number, number, number][] = [], used = new Uint8Array(N);
  const cut = (i0: number, j0: number, s: number): void => {
    let worst = 0; const like = same(i0, j0, s) ? TOL : tol, most = like[near(i0, j0, s)]!; if (s > 1) { const c = [cm[j0 * NX + i0]!, cm[j0 * NX + i0 + s]!, cm[(j0 + s) * NX + i0]!, cm[(j0 + s) * NX + i0 + s]!]; for (let v = 0; v <= s; v++) for (let u = 0; u <= s; u++) { const o = (j0 + v) * NX + i0 + u; worst = Math.max(worst, Math.abs(h[o]! - planeAt(c, 2, 2, u / s, v / s) / 100) * (fixed[o] ? Math.max(1, most / SHORE) : pond[o] ? Math.max(1, most / like[4]!) : rough[o] ? most / like[3]! : 1)); } }
    if (s === 1 || worst < most) { if (s > 1) split.push('0'); leaves.push([i0, j0, s]); for (const [a, b] of [[0, 0], [s, 0], [0, s], [s, s]] as const) used[(j0 + b) * NX + i0 + a] = 1; return; }
    split.push('1'); const m = s / 2; cut(i0, j0, m); cut(i0 + m, j0, m); cut(i0, j0 + m, m); cut(i0 + m, j0 + m, m);
  };
  for (let j = 0; j < NZ - 1; j += BLOCK) for (let i = 0; i < NX - 1; i += BLOCK) cut(i, j, BLOCK);
  const step: number[] = []; let last = 0; for (let o = 0; o < N; o++) if (used[o]) { step.push(cm[o]! - last); last = cm[o]!; }
  let bits = split.join(''); while (bits.length % 4) bits += '0'; return { land: { cell: CELL, cols: NX, rows: NZ, base: BASE, block: BLOCK, split: (bits.match(/..../g) ?? []).map((q) => parseInt(q, 2).toString(16)).join(''), step }, leaves };
}
// ---- large buildings that stand level
const ringway = (r: readonly number[]): number[] => { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j]! * r[i + 1]! - r[i]! * r[j + 1]!; if (a > 0) return [...r]; const o: number[] = []; for (let i = r.length - 2; i >= 0; i -= 2) o.push(r[i]!, r[i + 1]!); return o; };
/** Without corners that make less than 25 cm of difference. */
function plainer(r: readonly number[]): number[] { let o = [...r]; for (let again = true; again && o.length > 8; ) { again = false; for (let i = 0; i < o.length && o.length > 8; i += 2) { const n = o.length, ax = o[(i + n - 2) % n]!, az = o[(i + n - 1) % n]!, bx = o[(i + 2) % n]!, bz = o[(i + 3) % n]!, L = Math.hypot(bx - ax, bz - az) || 1; if (Math.abs((bx - ax) * (o[i + 1]! - az) - (bz - az) * (o[i]! - ax)) / L < 0.25) { o.splice(i, 2); again = true; } } } return o; }
const toLine = (x: number, z: number, r: readonly number[]): number => { let d = 1e9; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const ax = r[j]!, az = r[j + 1]!, ex = r[i]! - ax, ez = r[i + 1]! - az, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1))); d = Math.min(d, Math.hypot(ax + ex * t - x, az + ez * t - z)); } return d; };
const touches = (a: readonly number[], b: readonly number[], d: number): boolean => { const p = box(a), q = box(b); if (p[0] > q[2] + d || q[0] > p[2] + d || p[1] > q[3] + d || q[1] > p[3] + d) return false; for (const [u, v] of [[a, b], [b, a]] as const) for (let i = 0; i < u.length; i += 2) if (inside(v, u[i]!, u[i + 1]!) || toLine(u[i]!, u[i + 1]!, v) < d) return true; return false; };
/** An outline `by` metres wider all round, for signs and canopies on the walls. */
function wider(r: readonly number[], by: number): number[] { const n = r.length / 2, o: number[] = []; for (let i = 0; i < n; i++) { const p = (i + n - 1) % n, q = (i + 1) % n; let ax = r[i * 2]! - r[p * 2]!, az = r[i * 2 + 1]! - r[p * 2 + 1]!, bx = r[q * 2]! - r[i * 2]!, bz = r[q * 2 + 1]! - r[i * 2 + 1]!; const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1; ax /= la; az /= la; bx /= lb; bz /= lb; let nx = az + bz, nz = -ax - bx; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l; const k = by / Math.max(0.5, nx * bz - nz * bx); o.push(Math.round((r[i * 2]! + nx * k) * 10) / 10, Math.round((r[i * 2 + 1]! + nz * k) * 10) / 10); } return o; }
interface House { name: string; ring: number[]; top: number; mark: boolean; low: number; high: number }
function levels(height: (x: number, z: number) => number): { bodies: LevelBody[]; notes: string[] } {
  const around = (r: readonly number[]): [number, number] => { let lo = 1e9, hi = -1e9; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const n = Math.max(1, Math.ceil(Math.hypot(r[i]! - r[j]!, r[i + 1]! - r[j + 1]!) / 5)); for (let k = 0; k < n; k++) { const v = height(r[j]! + ((r[i]! - r[j]!) * k) / n, r[j + 1]! + ((r[i + 1]! - r[j + 1]!) * k) / n); lo = Math.min(lo, v); hi = Math.max(hi, v); } } return [lo, hi]; };
  const houses: House[] = [], taken = LANDMARKS.flatMap((d) => d.clear), tops = new Map<string, number>(); for (const b of buildings.buildings) if (b.osm) tops.set(b.osm, Math.max(tops.get(b.osm) ?? 0, b.y1));
  for (const d of LANDMARKS) { const own = OWN[d.id]; if (own === null) continue; for (const r of own ? [own.ring] : d.clear) if (area(r) > 300) houses.push({ name: d.id, ring: ringway(r), top: d.id === 'cn-tower' ? 600 : 90, mark: true, low: own?.low ?? LOW, high: own?.high ?? HIGH }); }
  for (const b of buildings.buildings) { let x = 0, z = 0; const n = b.outer.length / 2; for (let i = 0; i < n; i++) { x += b.outer[i * 2]! / n; z += b.outer[i * 2 + 1]! / n; } if (taken.some((r) => inside(r, x, z)) || PADS.some((r) => x > r[0] && x < r[2] && z > r[1] && z < r[3])) continue; /* the first are not built, the others stand on a terrace */ houses.push({ name: b.name ?? `${x.toFixed(0)},${z.toFixed(0)}`, ring: ringway(b.outer), top: (b.osm && tops.get(b.osm)) || b.y1, mark: false, low: LOW, high: HIGH }); }
  /** The furthest that the land lies from h where two outlines meet. */
  const seam = (a: readonly number[], b: readonly number[], h: number): number => { let m = 0; for (const [u, v] of [[a, b], [b, a]] as const) for (let i = 0; i < u.length; i += 2) if (inside(v, u[i]!, u[i + 1]!) || toLine(u[i]!, u[i + 1]!, v) < 0.6) m = Math.max(m, Math.abs(height(u[i]!, u[i + 1]!) - h)); return m; };
  const used = new Set<House>(), bodies: LevelBody[] = [], notes: string[] = [];
  for (const seed of houses.map((q) => ({ q, a: area(q.ring) })).filter((e) => e.a > LARGE && e.q.top > HIGH + 1).sort((a, b) => b.a - a.a).map((e) => e.q)) {
    if (used.has(seed)) continue; const own = around(seed.ring); if (own[1] - own[0] < FALLS) continue;
    const h = Math.round(((own[0] + own[1]) / 2) * 100) / 100, gather = (deep: number): House[] => { const g = [seed]; for (let i = 0; i < Math.min(g.length, deep) && g.length < 40; i++) for (const q of houses) if (q.top > LOW && !g.includes(q) && touches(g[i]!.ring, q.ring, 0.6) && seam(g[i]!.ring, q.ring, h) > 0.4) g.push(q); return g; };
    let group = gather(99); if (group.length > 24) group = gather(1); // whatever shares a wall with it stands as it does, where one would see the difference; of a whole block only the next ones
    const [lo, hi] = group.reduce(([a, b], q) => { const [c, d] = around(q.ring); return [Math.min(a, c), Math.max(b, d)]; }, [1e9, -1e9]), say = `${seed.name}: ${group.length} houses, ${area(seed.ring).toFixed(0)} m2, falls ${(own[1] - own[0]).toFixed(2)} m, all of them ${(hi - lo).toFixed(2)}${group.length > 1 ? ` (${[...new Set(group.slice(1).map((q) => q.name))].slice(0, 5).join('; ')})` : ''}`;
    if (group.some((q) => used.has(q) || q.ring.some((v, i) => (i & 1 ? v < LAND.minZ + 2 || v > LAND.maxZ - 2 : v < LAND.minX + 2 || v > LAND.maxX - 2))) || group.length > 24 || hi - lo > (MTL ? 13 : 9)) { notes.push(say); continue; } for (const q of group) used.add(q);
    const off = Math.max(h - lo, hi - h), rings = group.map((q) => plainer(q.ring)).filter((r, i, l) => !l.some((o, k) => k !== i && (area(o) > area(r) || (area(o) === area(r) && k < i)) && r.every((v, m) => m & 1 || inside(o, v, r[m + 1]!)))), close = houses.filter((q) => !group.includes(q) && q.top > LOW);
    bodies.push({ name: say, h, low: seed.low, high: seed.high === HIGH ? Math.round(Math.max(HIGH, LOW + off * 4.5) * 10) / 10 : seed.high, top: Math.ceil(Math.max(...group.map((q) => q.top)) + 8), rings: rings.map((r) => wider(r, close.some((q) => touches(r, q.ring, 2.6)) ? 0.3 : 1.2)) });
  }
  return { bodies, notes };
}
// ---- houses on steep streets, each level for itself
/**
 * From this slope of the front on, when nothing at its walls lies further from its own height than so many metres, and nothing at its front than so many: more would squeeze or stretch the doors. The pavement keeps
 * climbing past it. Where it falls further, a house of three storeys or more keeps its shops on the street and stands level above them, if the storey between can take up the difference; a lower one does so from
 * just above its shop windows on, whose tops are level then and whose feet follow the street. Houses that reach into each other, such as a tower and the lower part around it, get one height together.
 */
const STEEP = MTL ? 0.04 : 0.025, MOST = 0.6, DOORS = 0.45, HANGS = 2, GROUP = 9, UP = (v: number): number => Math.ceil(v * 100) / 100, wide2 = (v: number): number => Math.round(v * 100) / 100;
/** An outline whose edges each move out by an amount of their own (negative: in). */
function moved(r: readonly number[], by: readonly number[]): number[] {
  const n = r.length / 2, o: number[] = []; for (let i = 0; i < n; i++) {
    const p = (i + n - 1) % n, q = (i + 1) % n, x = r[i * 2]!, z = r[i * 2 + 1]!; let ax = x - r[p * 2]!, az = z - r[p * 2 + 1]!, bx = r[q * 2]! - x, bz = r[q * 2 + 1]! - z; const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1; ax /= la; az /= la; bx /= lb; bz /= lb;
    const s = by[p]!, t = by[i]!, c = ax * bz - az * bx; if (Math.abs(c) > 0.25) { const v = (t - s * (ax * bx + az * bz)) / c; o.push(x + az * s + ax * v, z - ax * s + az * v); } else o.push(x + az * s, z - ax * s, x + bz * t, z - bx * t);
  } return o.map(wide2);
}
/** Lists of [height, where it begins to stand level, top, x, z ...] for `frontBody` of src/shared/level.ts. For one land: that of phones differs. */
function fronts(height: (x: number, z: number) => number, large: readonly LevelBody[]): { list: number[][]; notes: string } {
  const B = buildings.buildings, C = 40, grid = new Map<string, number[]>(), boxes = B.map((b) => box(b.outer)), taken = LANDMARKS.flatMap((d) => d.clear), why = new Map<string, number>();
  /** What one house needs to stand level, or why it cannot; `met`: who stands in its way. */
  type Placed = { body: number[]; strips: number[][]; tall: boolean }; type Try = Placed | { no: string; met?: number[] };
  boxes.forEach((q, i) => { for (let a = Math.floor(q[0] / C); a <= Math.floor(q[2] / C); a++) for (let c = Math.floor(q[1] / C); c <= Math.floor(q[3] / C); c++) { const k = `${a},${c}`, l = grid.get(k); if (l) l.push(i); else grid.set(k, [i]); } });
  const raised: [number, number][] = []; for (const e of streets.edges) if (e.elev) for (let i = 2; i < e.pts.length; i += 2) { const dx = e.pts[i]! - e.pts[i - 2]!, dz = e.pts[i + 1]! - e.pts[i - 1]!, l = Math.hypot(dx, dz) || 1; for (let s = 0; s < l; s += 3) for (const o of [-1, -0.5, 0, 0.5, 1]) raised.push([e.pts[i - 2]! + (dx * s - (dz * o * e.width) / 2) / l, e.pts[i - 1]! + (dz * s + (dx * o * e.width) / 2) / l]); }
  const by = (q: readonly number[]): number[] => { const s = new Set<number>(); for (let a = Math.floor((q[0]! - 3) / C); a <= Math.floor((q[2]! + 3) / C); a++) for (let c = Math.floor((q[1]! - 3) / C); c <= Math.floor((q[3]! + 3) / C); c++) for (const i of grid.get(`${a},${c}`) ?? []) s.add(i); return [...s]; };
  /** How far the land lies above or below h anywhere along an outline. */
  const drop = (ring: readonly number[], h: number): number => { let m = 0; for (let k = 0, j = ring.length - 2; k < ring.length; j = k, k += 2) { const n = Math.ceil(Math.hypot(ring[k]! - ring[j]!, ring[k + 1]! - ring[j + 1]!) / 2) || 1; for (let q = 0; q < n; q++) m = Math.max(m, Math.abs(height(ring[j]! + ((ring[k]! - ring[j]!) * q) / n, ring[j + 1]! + ((ring[k + 1]! - ring[j + 1]!) * q) / n) - h)); } return m; };
  const ends = (i: number): number[] => { const r = B[i]!.outer; return Array.from({ length: r.length / 2 }, (_, k) => height(r[k * 2]!, r[k * 2 + 1]!)); }, mid = (l: readonly number[]): number => wide2((Math.min(...l) + Math.max(...l)) / 2);
  /** Heights from which on a house may stand level above its shops: a storey above them, just above their windows, or its own roof when it is no higher than they are. */
  const levels = (b: (typeof B)[number]): number[] => { const l = [[2 * b.groundH, 1.5], [b.groundH + 0.3, 0.8], [b.groundH + 0.8, 0.5]].filter(([v, over]) => b.y1 >= v! + over!).map(([v]) => v!); return (l.length ? l : [b.y1 - 0.4]).filter((v) => v > 3.05).map(wide2); };
  /** `friends` stand at the height `joint` too, so they may reach into each other; `from`: all of them from there on. */
  const place = (i: number, friends?: ReadonlySet<number>, joint?: number, from?: number): Try => {
    const b = B[i]!, r = b.outer, n = r.length / 2, y = ends(i), long = (k: number): number => { const j = (k + 1) % n; return Math.hypot(r[j * 2]! - r[k * 2]!, r[j * 2 + 1]! - r[k * 2 + 1]!); }, front = b.frontage.filter((e) => long(e) > 2);
    if (raised.some(([x, z]) => x > boxes[i]![0] - 4 && x < boxes[i]![2] + 4 && z > boxes[i]![1] - 4 && z < boxes[i]![3] + 4 && (inside(r, x, z) || toLine(x, z, r) < 3))) return { no: 'a raised road runs over it' }; // (that road would sink with it)
    const X0 = r.reduce((s, v, k) => (k & 1 ? s : s + v / n), 0), Z0 = r.reduce((s, v, k) => (k & 1 ? s + v / n : s), 0); if (taken.some((t) => inside(t, X0, Z0)) || large.some((l) => l.rings.some((t) => inside(t, X0, Z0)))) return { no: 'part of a landmark or large' };
    if (b.row || b.crest || b.foot) return { no: 'row or sloping top' };
    const at = front.length ? front.flatMap((e) => [y[e]!, y[(e + 1) % n]!]) : y, far = (v: number): number => Math.max(...y.map((o) => Math.abs(o - v))), doors = (v: number): number => Math.max(...at.map((o) => Math.abs(o - v))), own0 = joint ?? mid(at), tall = !!from || far(own0) > MOST || doors(own0) > DOORS, h = joint ?? mid(tall ? y : at);
    const beside = by(boxes[i]!).filter((k) => k !== i), within = (k: number, ring: readonly number[]): number => { let c = 0; const o = B[k]!.outer; for (let v = 0; v < o.length; v += 2) if (inside(ring, o[v]!, o[v + 1]!)) c++; return c; };
    const near = beside.filter((k) => { const o = B[k]!.outer; let s = 0; for (let v = 0; v < o.length; v += 2) if (inside(r, o[v]!, o[v + 1]!) || toLine(o[v]!, o[v + 1]!, r) < 0.03) s++; return s < o.length / 2; }), parts = beside.filter((k) => !near.includes(k)), strange = near.filter((k) => !friends?.has(k)); // (what lies on it or in it belongs to it)
    const turned = ringway(r).every((v, k) => v === r[k]) ? 1 : -1;
    /** Does another house stand along this edge? */
    const party = Array.from({ length: n }, (_, e) => { const j = (e + 1) % n; let met = 0; const L = long(e) || 1, ox = ((r[j * 2 + 1]! - r[e * 2 + 1]!) / L) * turned, oz = (-(r[j * 2]! - r[e * 2]!) / L) * turned; for (const t of [0.08, 0.3, 0.5, 0.7, 0.92]) { const x = r[e * 2]! + (r[j * 2]! - r[e * 2]!) * t, z = r[e * 2 + 1]! + (r[j * 2 + 1]! - r[e * 2 + 1]!) * t; if (near.some((k) => [0.02, 0.3, 0.6, 0.95].some((d) => inside(B[k]!.outer, x + ox * d, z + oz * d)))) met++; } return met > 1; }); // (in front of it: the corner of a neighbour beside a narrow shop is none)
    const out = party.map((p, e): number => (p ? -0.01 : b.frontage.includes(e) ? 0.3 : 0.45)); let own = moved(r, out.map((v) => v * turned));
    // where a corner of a neighbour still lies in it, the walls there keep behind that corner, up to 5 cm
    for (let round = 0; round < 4 && strange.some((k) => within(k, own)); round++) {
      for (const k of strange) { const o = B[k]!.outer; for (let v = 0; v < o.length; v += 2) { const x = o[v]!, z = o[v + 1]!; if (!inside(own, x, z)) continue; const deep = inside(r, x, z) ? toLine(x, z, r) : 0; for (let e = 0; e < n; e++) { const j = (e + 1) % n; if (toLine(x, z, [r[e * 2]!, r[e * 2 + 1]!, r[j * 2]!, r[j * 2 + 1]!]) < 0.5 && out[e]! > -deep - 0.01) out[e] = Math.max(-0.05, -deep - 0.01); } } }
      own = moved(r, out.map((v) => v * turned));
    }
    const met = strange.filter((k) => within(k, own)); if (met.length) return { no: 'a neighbour stands into it', met }; if (parts.some((k) => B[k]!.crest || B[k]!.foot || B[k]!.outer.some((v, m) => !(m & 1) && toLine(v, B[k]!.outer[m + 1]!, r) > 0.03 && !inside(r, v, B[k]!.outer[m + 1]!)))) return { no: 'a part reaches out of it' };
    if (!SMALLER.some((v) => { const q = smaller(r, v); return q.every((x, k) => k & 1 || inside(own, x, q[k + 1]!)); })) return { no: 'too tight between its neighbours' };
    const top = Math.ceil(Math.max(b.y1, ...parts.map((k) => B[k]!.y1)) + 3), deep = drop(own, h), high = tall ? (from ? [from] : levels(b)).find((v) => deep * ROOM <= v / 2) : 0; if (high === undefined) return { no: 'falls too far' };
    const strips: number[][] = []; for (let e = 0; e < n; e++) { if (out[e]! < 0 || long(e) < 1.5 || !(b.frontage.includes(e) || b.balcony > 0)) continue; const j = (e + 1) % n, L = long(e), dx = (r[j * 2]! - r[e * 2]!) / L, dz = (r[j * 2 + 1]! - r[e * 2 + 1]!) / L, P = (u: number, o: number): number[] => [r[e * 2]! + dx * u - dz * o, r[e * 2 + 1]! + dz * u + dx * o]; const s = [...P(0.02, 0.2), ...P(L - 0.02, 0.2), ...P(L - 0.02, HANGS), ...P(0.02, HANGS)]; const fall = drop(s, h); if (tall && fall * ROOM > high / 2) continue; strips.push([h, tall ? wide2(high) : -UP(OVERHEAD + Math.max(0.4, fall * ROOM)), top, ...ringway(s.map(wide2))]); }
    return { body: [h, tall ? wide2(high) : UP(0.15 + Math.max(0.4, deep * ROOM)), top, ...ringway(own)], strips, tall };
  };
  const steepFront = (i: number): boolean => { const b = B[i]!, r = b.outer, n = r.length / 2, y = ends(i); return b.frontage.some((e) => { const j = (e + 1) % n, L = Math.hypot(r[j * 2]! - r[e * 2]!, r[j * 2 + 1]! - r[e * 2 + 1]!); return L > 4 && Math.abs(y[j]! - y[e]!) / L > STEEP; }); };
  const reaches = (i: number, body: readonly number[]): boolean => { const p = B[i]!.outer, ring = body.slice(3); for (let v = 0; v < p.length; v += 2) if (inside(ring, p[v]!, p[v + 1]!)) return true; return false; };
  const done = new Map<number, Placed>(), left: [number, Extract<Try, { no: string }>][] = []; let joined = 0;
  B.forEach((b, i) => { if (b.y0 > 1 || !steepFront(i)) return; const t = place(i); if ('no' in t) left.push([i, t]); else done.set(i, t); });
  for (const [i, t] of left) {
    if (done.has(i)) continue; let bad = t.no; const all = new Set([i, ...(t.met ?? [])]); let got: [number, Placed][] | null = null;
    for (let round = 0; t.met && round < 5 && all.size <= GROUP; round++) {
      const h = mid([...all].flatMap(ends)), l = [...all].map((k): [number, Try] => [k, place(k, all, h)]), more = l.flatMap(([, q]) => ('no' in q ? q.met ?? [] : [])), stuck = l.find(([, q]) => 'no' in q && !q.met); if (stuck) { bad = (stuck[1] as { no: string }).no; break; }
      // (whoever stands level already and reaches into one of them has to come along)
      for (const [k, q] of l) if (!('no' in q)) for (const o of by(boxes[k]!)) if (!all.has(o) && done.has(o) && (reaches(o, q.body) || reaches(k, done.get(o)!.body))) more.push(o);
      if (!more.length) { got = l as [number, Placed][]; if (got.some(([, q]) => q.tall)) for (const v of [...new Set([...all].flatMap((k) => levels(B[k]!)))].sort((a, b) => b - a)) { const same = [...all].map((k): [number, Try] => [k, B[k]!.y1 >= v ? place(k, all, h, v) : { no: 'too low' }]); if (same.every(([, q]) => !('no' in q))) { got = same as [number, Placed][]; break; } } const top = Math.max(...got.map(([, q]) => q.body[2]!)); for (const [, q] of got) for (const o of [q.body, ...q.strips]) o[2] = top; break; } more.forEach((k) => all.add(k));
    }
    if (got) { got.forEach(([k, q]) => done.set(k, q)); joined++; } else why.set(bad, (why.get(bad) ?? 0) + 1);
    if (!got && process.argv.includes('--show')) console.log(`  leans: ${i} ${B[i]!.name ?? ''} (${bad}) ${boxes[i]!.map((v) => v.toFixed(0)).join(' ')}`);
  }
  // two that still reach into each other with different heights both stay on the land
  const torn = [...done].filter(([i, q]) => by(boxes[i]!).some((o) => o !== i && done.has(o) && done.get(o)!.body[0] !== q.body[0] && (reaches(i, done.get(o)!.body) || reaches(o, q.body)))).map(([i]) => i); for (const i of torn) done.delete(i); if (torn.length) why.set('two in one place', torn.length);
  if (process.argv.includes('--show')) for (const [i, q] of done) console.log(`  stands level: ${i} ${B[i]!.name ?? ''} at ${q.body[0]} from ${q.body[1]} to ${q.body[2]}`);
  const l = [...done].sort((a, b) => a[0] - b[0]).map((d) => d[1]), strips = l.flatMap((d) => d.strips);
  return { list: [...strips, ...l.map((d) => d.body)], /* (what comes last is found first: a house goes before the strip of its neighbour) */ notes: `${l.length} houses on steep streets stand level (${l.filter((d) => d.tall).length} of them only above their shops, ${joined} groups that reach into each other), with ${strips.length} strips in front of their walls; left as they are: ${[...why].map(([w, k]) => `${k} (${w})`).join(', ')}` };
}
const share = (l: number[], m: number): string => `${((l.filter((e) => Math.abs(e) < m).length / l.length) * 100).toFixed(0)} % within ${m}`, STEPS = [0.15, 0.3, 0.5, 1], shares = (l: number[]): string => STEPS.map((m) => share(l, m)).join(', ');
const len = (p: number[]): number => { let l = 0; for (let i = 2; i < p.length; i += 2) l += Math.hypot(p[i]! - p[i - 2]!, p[i + 1]! - p[i - 1]!); return l; }, point = (p: number[], s: number): [number, number] => { for (let i = 2; i < p.length; i += 2) { const d = Math.hypot(p[i]! - p[i - 2]!, p[i + 1]! - p[i - 1]!); if (s <= d) return [p[i - 2]! + ((p[i]! - p[i - 2]!) * s) / d, p[i - 1]! + ((p[i + 1]! - p[i - 1]!) * s) / d]; s -= d; } return [p[p.length - 2]!, p[p.length - 1]!]; };
type Spot = [number, string, number, number]; let errs: Spot[] = [], before: number[] = [], steep: Spot[] = [], at = oldAt;
const best = joinSquares(squares(TOL).land), standing = levels((x, z) => planeAt(best, NX, NZ, Math.min(Math.max((x - LAND.minX) / CELL, 0), NX - 1), Math.min(Math.max((z - LAND.minZ) / CELL, 0), NZ - 1)));
console.log(`${standing.bodies.length} buildings stand level, ${standing.bodies.reduce((n, b) => n + b.rings.length, 0)} outlines with ${standing.bodies.reduce((n, b) => n + b.rings.reduce((m, r) => m + r.length / 2, 0), 0)} corners`);
if (process.argv.includes('--show'))
  console.log(`level:\n${standing.bodies.map((b) => `  ${b.name}, stands at ${b.h}, zone ${b.low} to ${b.high}, up to ${b.top}`).join('\n')}\nleft on the land, because too much hangs on them or the map ends there:\n${standing.notes.map((n) => `  ${n}`).join('\n')}`);
for (const [file, tol] of [['landphone.json', TOL_PHONE], ['land.json', TOL]] as const) { // (the last one stays set, for the lists below)
  const { land, leaves } = squares(tol), full = joinSquares(land), out = baked(file); land.level = standing.bodies.map((b) => ({ ...b, name: b.name.split(':')[0]! })); const steps = fronts((x, z) => planeAt(full, NX, NZ, Math.min(Math.max((x - LAND.minX) / CELL, 0), NX - 1), Math.min(Math.max((z - LAND.minZ) / CELL, 0), NZ - 1)), standing.bodies); land.fronts = steps.list; await Bun.write(out, JSON.stringify(land)); const bytes = await Bun.file(out).bytes(); setLand(land); if (levelFull()) throw new Error('src/shared/level.ts has no room for all of them: LEVEL_ROOM'); console.log(steps.notes);
  console.log(`${out}: ${leaves.length} squares (${[160, 80, 40, 20].map((m) => `${leaves.filter((l) => l[2] * CELL === m).length} of ${m} m`).join(', ')}), ${land.step.length} heights over ${BASE} m, ${(bytes.length / 1024).toFixed(0)} KB, packed ${(Bun.gzipSync(bytes).length / 1024).toFixed(0)} KB`);
  at = (x: number, z: number): number => planeAt(full, NX, NZ, Math.min(Math.max((x - LAND.minX) / CELL, 0), NX - 1), Math.min(Math.max((z - LAND.minZ) / CELL, 0), NZ - 1)); errs = []; before = []; steep = [];
  for (const e of streets.edges) { if (e.elev || e.cls === 'service') continue; const L = len(e.pts); for (let s = 0; s <= L; s += 20) { const [x, z] = point(e.pts, s), k = cellOf(x, z); if (k >= 0 && !(mask[k]! & (TRACKS | WET)) && !byLine(x, z, 14)) { const g = sea(x, z) - landAt(x, z); if (!Number.isNaN(g)) { errs.push([at(x, z) - g, e.name, x, z]); before.push(oldAt(x, z) - g); } } if (s + 20 <= L) { const [a, b] = point(e.pts, s + 20); steep.push([Math.abs(at(a, b) - at(x, z)) / 20, e.name, x, z]); } } }
  console.log(`streets on open ground, ${errs.length} points: ${shares(errs.map((e) => e[0]))} m; with rise.json ${shares(before)} m`);
}

// ---- what is left of it
if (process.argv.includes('--show')) {
  const far = (l: Spot[], many: number, m: number): string => { const o: Spot[] = []; for (const q of l) { if (o.length >= many) break; if (o.every((p) => Math.hypot(p[2] - q[2], p[3] - q[3]) > m)) o.push(q); } return o.map((q) => `${q[0].toFixed(3)} ${q[1]} ${q[2].toFixed(0)} ${q[3].toFixed(0)}`).join(' | '); };
  console.log('largest errors:', far(errs.sort((a, b) => Math.abs(b[0]) - Math.abs(a[0])), 14, 120)); console.log('steepest:', far(steep.sort((a, b) => b[0] - a[0]), 14, 120));
  const lean: Spot[] = [], fronts: Spot[] = []; for (const b of buildings.buildings) { const o = b.outer, y: number[] = []; for (let i = 0; i < o.length; i += 2) y.push(at(o[i]!, o[i + 1]!)); lean.push([Math.max(...y) - Math.min(...y), b.name ?? '', o[0]!, o[1]!]); for (const e of b.frontage) { const j = (e + 1) % y.length, L = Math.hypot(o[j * 2]! - o[e * 2]!, o[j * 2 + 1]! - o[e * 2 + 1]!); if (L > 4) fronts.push([Math.abs(y[j]! - y[e]!) / L, b.name ?? '', o[e * 2]!, o[e * 2 + 1]!]); } }
  console.log('fronts over 3 %:', fronts.filter((f) => f[0] > 0.03).length, 'of', fronts.length, '|', far(fronts.sort((a, b) => b[0] - a[0]), 14, 40)); console.log('houses that lean by more than a metre:', lean.filter((l) => l[0] > 1).length, 'more than two:', lean.filter((l) => l[0] > 2).length, '|', far(lean.sort((a, b) => b[0] - a[0]), 16, 60));
  const slant = (r: readonly number[], f: (x: number, z: number) => number): string => { const y: number[] = []; for (let i = 0; i < r.length; i += 2) y.push(f(r[i]!, r[i + 1]!)); return (Math.max(...y) - Math.min(...y)).toFixed(2); };
  console.log('leaning of landmarks, now and before:', [...LANDMARKS].filter((d) => d.clear[0] && area(d.clear[0]) > 1500).map((d) => `${d.id} ${slant(d.clear[0]!, at)} ${slant(d.clear[0]!, oldAt)}`).join(' | '), '| pads', PADS.map((p) => `${slant(rect([p[0] + 15, p[1] + 15, p[2] - 15, p[3] - 15]), at)} ${slant(rect([p[0] + 15, p[1] + 15, p[2] - 15, p[3] - 15]), oldAt)}`).join(' | '));
  for (const d of streets.decks) if (d.kind === 'under' && !d.dive) { let low = Infinity, w = ''; for (const l of streets.rail) for (let i = 2; i < l.length; i += 2) { const L = Math.hypot(l[i]! - l[i - 2]!, l[i + 1]! - l[i - 1]!); for (let s = 0; s < L; s += 4) { const x = l[i - 2]! + ((l[i]! - l[i - 2]!) * s) / L, z = l[i - 1]! + ((l[i + 1]! - l[i - 1]!) * s) / L; if (inside(d.poly.outer, x, z) && -bedAt(x, z) < low) { low = -bedAt(x, z); w = `${x.toFixed(0)} ${z.toFixed(0)}`; } } } if (low < Infinity && low > 0) console.log(`rails below the street at ${w}: ${low.toFixed(2)} m`); }
  /** The three streets below the northern line: least height from street to rail within 9 m of a track, and the steepest 15 m. */
  for (const [name, x0, z0, x1, z1] of [['King', -3420, -300, -2960, -100], ['Queen', -3950, -640, -3640, -560], ['Dufferin', -3860, -800, -3800, -480]] as const) {
    let room = Infinity, w = '', grade = 0, g = ''; for (const e of streets.edges) { if (e.elev || !e.name.startsWith(name)) continue; const L = len(e.pts); for (let s = 0; s <= L; s += 3) { const [x, z] = point(e.pts, s); if (x < x0 || x > x1 || z < z0 || z > z1) continue;
      if (z < 0 && streets.rail.some((l) => { for (let i = 2; i < l.length; i += 2) { const a = l[i - 2]!, b = l[i - 1]!, c = l[i]! - a, d = l[i + 1]! - b, t = Math.max(0, Math.min(1, ((x - a) * c + (z - b) * d) / (c * c + d * d || 1))); if (Math.hypot(a + c * t - x, b + d * t - z) < 9) return true; } return false; })) { const r = bedAt(x, z); if (r < room) { room = r; w = `${x.toFixed(0)} ${z.toFixed(0)}`; } }
      if (s + 15 <= L) { const [a, b] = point(e.pts, s + 15), q = Math.abs(at(a, b) - at(x, z)) / 15; if (q > grade) { grade = q; g = `${x.toFixed(0)} ${z.toFixed(0)}`; } } } }
    console.log(`${name} below the tracks: ${room.toFixed(2)} m of room at ${w}, steepest ${(grade * 100).toFixed(1)} % at ${g}`);
  }
}
