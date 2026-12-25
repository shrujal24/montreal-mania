/**
 * Surface lots, parking garages and the entrances of the underground ones, where OpenStreetMap has them.
 *   bun tools/data/parking.ts        after streets.ts and buildings.ts
 */
import { baked } from '../lib/where.ts';
import { join } from 'node:path';
import type { BuildingsFile, MarkingRec, StreetsFile, Poly } from '../../src/shared/city-types.ts';
import type { ParkingFile } from '../../src/shared/parking-types.ts';
import { CURB_H, WORLD } from '../../src/shared/geo-ref.ts';
import { readOsm } from './harbour-osm.ts';

const ROOT = join(import.meta.dir, '../..'), load = async <T>(n: string): Promise<T> => (await Bun.file(baked(n)).json()) as T;
const streets = await load<StreetsFile>('streets.json'), built = await load<BuildingsFile>('buildings.json');
const osm = readOsm(join(ROOT, 'data/raw/osm/Montreal.osm.pbf'), [WORLD.minX, WORLD.minZ, WORLD.maxX, WORLD.maxZ], (t) => t.amenity === 'parking' || t.amenity === 'parking_entrance' || t.building === 'parking');
const r2 = (v: number): number => Math.round(v * 100) / 100;
let seed = 7; const rnd = (): number => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const inRing = (r: readonly number[], x: number, z: number): boolean => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1]! > z !== r[j + 1]! > z && x < ((r[j]! - r[i]!) * (z - r[i + 1]!)) / (r[j + 1]! - r[i + 1]!) + r[i]!) c = !c; return c; };
/** Rings painted into a bit map of 0.3 m cells: a test is then one look. */
const CELL = 0.3, W = Math.ceil((WORLD.maxX - WORLD.minX) / CELL), H = Math.ceil((WORLD.maxZ - WORLD.minZ) / CELL);
const boxed = (polys: { outer: number[]; holes?: number[][] }[]) => {
  const m = new Uint8Array(W * H);
  for (const p of polys) {
    const rows = new Map<number, number[]>();
    for (const r of [p.outer, ...(p.holes ?? [])]) for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) {
      const ax = r[k]!, az = r[k + 1]!, bx = r[i]!, bz = r[i + 1]!; if (az === bz) continue;
      const j0 = Math.max(0, Math.ceil((Math.min(az, bz) - WORLD.minZ) / CELL - 0.5)), j1 = Math.min(H - 1, Math.floor((Math.max(az, bz) - WORLD.minZ) / CELL - 0.5));
      for (let j = j0; j <= j1; j++) { const x = ax + ((bx - ax) * (WORLD.minZ + (j + 0.5) * CELL - az)) / (bz - az), l = rows.get(j); if (l) l.push(x); else rows.set(j, [x]); }
    }
    for (const [j, xs] of rows) { xs.sort((u, v) => u - v); for (let q = 0; q + 1 < xs.length; q += 2) { const i0 = Math.max(0, Math.round((xs[q]! - WORLD.minX) / CELL)), i1 = Math.min(W, Math.round((xs[q + 1]! - WORLD.minX) / CELL)); if (i1 > i0) m.fill(1, j * W + i0, j * W + i1); } }
  }
  return (x: number, z: number): boolean => { const i = Math.floor((x - WORLD.minX) / CELL), j = Math.floor((z - WORLD.minZ) / CELL); return i >= 0 && j >= 0 && i < W && j < H && m[j * W + i] === 1; };
};
let solids: Poly[] = [];
try { const { LANDMARKS } = await import('../../src/models/landmarks/index.ts'); solids = LANDMARKS.flatMap((d) => d.build().solid.map((outer) => ({ outer }))); } catch (e) { console.warn('landmarks left out', String(e).slice(0, 120)); }
const ground = built.buildings.filter((b) => b.y0 < 2.1 && b.y1 > 0.6);
const road = boxed(streets.road), house = boxed([...ground, ...solids]), grass = boxed(streets.grass), asphalt = boxed(streets.lot), walk = boxed(streets.sidewalk), trees = boxed(streets.trees.map((t) => ({ outer: Array.from({ length: 8 }, (_, i) => [t[0] + Math.cos(i * 0.785) * 2.2, t[1] + Math.sin(i * 0.785) * 2.2]).flat() })));

const out: ParkingFile = { version: 1, attribution: 'Parking © OpenStreetMap contributors (ODbL)', stalls: [], marks: [], things: [], garages: [] };
const line = (x0: number, z0: number, x1: number, z1: number, w = 0.1): void => void out.marks.push({ t: 0, p: [r2(x0), r2(z0), r2(x1), r2(z1)], w, y: CURB_H });
const blot = (x: number, z: number, a: number, len: number, w: number): void => void out.marks.push({ t: 15 as MarkingRec['t'], p: [r2(x - (Math.cos(a) * len) / 2), r2(z - (Math.sin(a) * len) / 2), r2(x + (Math.cos(a) * len) / 2), r2(z + (Math.sin(a) * len) / 2)], w: r2(w), y: CURB_H });

// ---- surface lots ----
const SW = 2.6, SL = 5.6, AISLE = 6, MOD = SL * 2 + AISLE;
const lots = osm.ways.filter((w) => w.closed && w.tags.amenity === 'parking' && !w.tags.building && !/underground|multi-storey|street_side|lane|on_kerb|rooftop/.test(w.tags.parking ?? ''));
let n = 0;
for (const w of lots) {
  const ring = w.pts.slice(0, -2), priv = /private|customers/.test(w.tags.access ?? '');
  const open = (x: number, z: number): boolean => inRing(ring, x, z) && (asphalt(x, z) || walk(x, z)) && !road(x, z) && !house(x, z) && !grass(x, z);
  let best: { s: [number, number, number, number, number][]; u: [number, number] } | null = null;
  const sides: [number, number][] = []; for (let i = 0; i < ring.length; i += 2) { const j = (i + 2) % ring.length, dx = ring[j]! - ring[i]!, dz = ring[j + 1]! - ring[i + 1]!; if (Math.hypot(dx, dz) > 8) sides.push([Math.hypot(dx, dz), Math.round((((Math.atan2(dz, dx) % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2)) * 60) / 60]); }
  const angles = [...new Set(sides.sort((a, b) => b[0] - a[0]).map((q) => q[1]))].slice(0, 3);
  for (const a of angles) for (const q of [a, a + Math.PI / 2]) {
    const ux = Math.cos(q), uz = Math.sin(q), vx = -uz, vz = ux; let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (let i = 0; i < ring.length; i += 2) { const u = ring[i]! * ux + ring[i + 1]! * uz, v = ring[i]! * vx + ring[i + 1]! * vz; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    for (const off of [0.35, 3.3, 6.3, MOD - 6]) {
      const s: [number, number, number, number, number][] = []; // u, v of the middle, nose along ±v
      for (let m = v0 + off - MOD; m < v1; m += MOD) for (const [v, dir] of [[m + SL / 2, -1], [m + SL + AISLE + SL / 2, 1]] as const) for (let u = u0 + 0.35 + SW / 2; u < u1; u += SW) {
        const P = (du: number, dv: number): [number, number] => [(u + du) * ux + (v + dv) * vx, (u + du) * uz + (v + dv) * vz];
        const fits = [[-1.2, -2.7], [1.2, -2.7], [1.2, 2.7], [-1.2, 2.7], [0, 0], [0, -dir * (SL / 2 + 2.5)]].every(([du, dv]) => open(...P(du!, dv!)));
        if (fits && !trees(...P(0, 0))) s.push([u, v, dir, ...P(0, 0)] as [number, number, number, number, number]);
      }
      if (!best || s.length > best.s.length) best = { s, u: [ux, uz] };
    }
  }
  if (!best || best.s.length < 4) continue; n++;
  const [ux, uz] = best.u, vx = -uz, vz = ux;
  for (const [, , dir, x, z] of best.s) {
    const dx = vx * dir, dz = vz * dir; // towards the nose
    for (const e of [-SW / 2, SW / 2]) line(x + ux * e - dx * SL / 2, z + uz * e - dz * SL / 2, x + ux * e + dx * SL / 2, z + uz * e + dz * SL / 2);
    out.stalls.push([r2(x), r2(z), r2(Math.atan2(-dx, -dz)), r2(rnd())]);
    out.things.push(['stop', r2(x + dx * 2.15), r2(z + dz * 2.15), r2(Math.atan2(-dx, -dz))]);
    if (rnd() < 0.7) blot(x + dx * (0.6 + rnd()), z + dz * (0.6 + rnd()), rnd() * 6.3, 0.4 + rnd() * 0.9, 0.35 + rnd() * 0.6); // oil under the engines
    if (rnd() < 0.07) blot(x - dx * (3 + rnd() * 2) + ux * (rnd() - 0.5) * 3, z - dz * (3 + rnd() * 2) + uz * (rnd() - 0.5) * 3, Math.atan2(uz, ux), 2 + rnd() * 4, 1.8 + rnd() * 1.4); // patches
  }
  // what stands about: where no stall is, at the edge
  const free = (x: number, z: number, r: number): boolean => [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].every(([a, b]) => open(x + a!, z + b!)) && !best!.s.some((s) => Math.hypot(s[3] - x, s[4] - z) < r + 2.2) && !out.things.some((t) => t[0] !== 'stop' && Math.hypot(t[1] - x, t[2] - z) < 3);
  const ends = [...best.s].sort((p, q) => p[0] - q[0]);
  const beside = (s: (typeof ends)[number], side: number, r: number): [number, number, number] | null => { for (let d = 2; d < 7; d += 0.5) { const x = s[3] + ux * side * d, z = s[4] + uz * side * d; if (free(x, z, r)) return [r2(x), r2(z), r2(Math.atan2(ux * side, uz * side))]; } return null; };
  const putAt = (id: string, from: typeof ends, side: number, r: number): void => { for (const s of from) { const p = beside(s, side, r); if (p) return void out.things.push([id, ...p]); } };
  if (!priv) { putAt('paymachine', ends, -1, 0.5); putAt('lotsign', [...ends].reverse(), 1, 0.4); if (best.s.length > 30) putAt('hut', [...ends].reverse(), 1, 1.1); }
  const lamps = Math.min(4, Math.ceil(best.s.length / 30)); for (let i = 0; i < lamps; i++) putAt('lamp', i & 1 ? [...ends].reverse() : ends.slice(Math.floor((i / 2) * 7)), i & 1 ? 1 : -1, 0.3);
  if (best.s.length > 12) for (let i = 0; i < 2; i++) putAt('snowpile', ends.slice(Math.floor(rnd() * ends.length)), i ? 1 : -1, 1.6);
  // the way in: where the asphalt meets the carriageway, the kerb is lowered
  let gate: [number, number, number, number] | null = null;
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length, dx = ring[j]! - ring[i]!, dz = ring[j + 1]! - ring[i + 1]!, L = Math.hypot(dx, dz); if (L < 7) continue;
    for (let t = 3.5; t < L - 3; t += 2) for (const side of [1, -1]) {
      const x = ring[i]! + (dx / L) * t, z = ring[i + 1]! + (dz / L) * t, nx = (-dz / L) * side, nz = (dx / L) * side; let d = 0; while (d < 7 && !road(x + nx * d, z + nz * d)) d += 0.25;
      if (d < 7 && d > 0 && (!gate || d < gate[0]) && !house(x + nx * d * 0.5, z + nz * d * 0.5) && road(x + nx * (d + 0.3) + (dx / L) * 3, z + nz * (d + 0.3) + (dz / L) * 3)) gate = [d, x + nx * d, z + nz * d, Math.atan2(-nx, -nz)];
    }
  }
  if (gate) out.things.push(['dropkerb', r2(gate[1]), r2(gate[2]), r2(gate[3])]);
}

// ---- garages and the ways down ----
/** The nearest wall of a house: foot of the perpendicular and the yaw that looks out of it. */
function wall(x: number, z: number, reach: number): [number, number, number] | null {
  let best: [number, number, number] | null = null, at = reach;
  for (const b of ground) for (let i = 0, r = b.outer; i < r.length; i += 2) {
    const j = (i + 2) % r.length, dx = r[j]! - r[i]!, dz = r[j + 1]! - r[i + 1]!, L = Math.hypot(dx, dz); if (L < 7) continue;
    const t = Math.max(3.4, Math.min(L - 3.4, ((x - r[i]!) * dx + (z - r[i + 1]!) * dz) / L)), px = r[i]! + (dx / L) * t, pz = r[i + 1]! + (dz / L) * t, d = Math.hypot(px - x, pz - z); if (d >= at) continue;
    let nx = -dz / L, nz = dx / L; if (inRing(r, px + nx * 0.5, pz + nz * 0.5)) { nx = -nx; nz = -nz; }
    if ([1, 3.5].some((o) => [-2.6, 0, 2.6].some((s) => house(px + nx * o + (dx / L) * s, pz + nz * o + (dz / L) * s)))) continue;
    at = d; best = [r2(px), r2(pz), r2(Math.atan2(-nx, -nz))];
  }
  return best;
}
const entries = osm.points.filter((p) => p.tags.amenity === 'parking_entrance' && p.tags.parking !== 'surface');
for (const w of osm.ways) {
  if (!w.closed || !(w.tags.parking === 'multi-storey' || w.tags.building === 'parking')) continue;
  const ring = w.pts.slice(0, -2), id = `w${w.id}`, recs = built.buildings.filter((b) => b.osm === id); if (!recs.length) continue;
  const top = Math.max(...recs.map((b) => b.y1)), levels = Math.max(2, Math.min(9, Math.round(+(w.tags['building:levels'] ?? '') || top / 3)));
  const near = entries.find((p) => inRing(ring, p.x, p.z) || ring.some((_, i) => !(i & 1) && Math.hypot(ring[i]! - p.x, ring[i + 1]! - p.z) < 15));
  let cx = 0, cz = 0; for (let i = 0; i < ring.length; i += 2) { cx += (ring[i]! * 2) / ring.length; cz += (ring[i + 1]! * 2) / ring.length; }
  const gx = near?.x ?? cx, gz = near?.z ?? cz;
  out.garages.push({ ring: ring.map(r2), levels, osm: id, gate: wall(gx, gz, 80) });
}
let ways = 0;
for (const p of entries) {
  const g = wall(p.x, p.z, 14); if (!g || out.things.some((t) => t[0].startsWith('portal') && Math.hypot(t[1] - g[0], t[2] - g[1]) < 7.5) || out.garages.some((q) => q.gate && Math.hypot(q.gate[0] - g[0], q.gate[1] - g[1]) < 9)) continue;
  out.things.push([/Toronto Parking Authority/.test(p.tags.operator ?? p.tags.name ?? '') ? 'portal_p' : 'portal', ...g]); ways++;
  let d = 0; const nx = -Math.sin(g[2]), nz = -Math.cos(g[2]); while (d < 12 && !road(g[0] + nx * d, g[1] + nz * d)) d += 0.25;
  if (d > 0.3 && d < 12) out.things.push(['dropkerb', r2(g[0] + nx * d), r2(g[1] + nz * d), g[2]]);
}
const text = JSON.stringify(out); await Bun.write(baked('parking.json'), text);
console.log(`lots ${n}/${lots.length}, stalls ${out.stalls.length}, marks ${out.marks.length}, garages ${out.garages.length}, ways down ${ways}/${entries.length}, things ${out.things.length}, ${(text.length / 1024) | 0} kB`);
