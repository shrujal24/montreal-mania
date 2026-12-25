/**
 * The city beyond the modelled square, for the skyline seen from the lake and from the CN Tower: plain blocks from the
 * city-wide 2025 survey. Silhouettes only: one outline, one height, one colour per block.
 */
import { SHEET } from '../../src/shared/sheets.ts';
import type { BuildingRec, RGB } from '../../src/shared/city-types.ts';
import { WORLD } from '../../src/shared/geo-ref.ts';
import { asOuter, bounds, centroid, despike, fromRings, hash32, isSimple, rasterize, ringArea, simplifyRing, subtract, type Grid, type Ring, type Shape } from './buildings-geom.ts';
import { farParts } from './buildings-source.ts';

export interface HorizonBlock { outer: number[]; /** Roof above y = 0, terrain rise included; walls start at 0. */ y1: number; wall: RGB }
export interface HorizonFile { version: 1; attribution: string; blocks: HorizonBlock[] }

/** How far out, how tall, how many. */
const REACH = 5000, MIN_H = 25, MOST = 1500;
/** buildings.json covers the square and this margin. */
const EDGE = 40;
const G: Grid = { x0: WORLD.minX - REACH - 200, z0: WORLD.minZ - REACH - 200, c: 4, w: Math.ceil((WORLD.sizeX + 2 * REACH + 400) / 4), h: Math.ceil((WORLD.sizeZ + REACH + 1400) / 4) };

const GLASS: RGB[] = [[158, 170, 176], [142, 156, 164], [174, 183, 185], [130, 146, 155], [188, 193, 193], [122, 135, 143], [150, 164, 162]];
const SLAB: RGB[] = [[188, 179, 162], [174, 163, 146], [199, 192, 179], [162, 143, 122], [150, 118, 98], [181, 170, 156]];
const BRICK: RGB[] = [[138, 94, 76], [170, 147, 116], [150, 121, 100], [124, 92, 78]];
const PRECAST: RGB[] = [[193, 187, 175], [178, 172, 162], [160, 156, 150], [204, 200, 191]];

function wallFor(h: number, plan: boolean, slender: number, seed: number): RGB {
  const t = (hash32(seed, 5) % 1000) / 1000, from = (l: RGB[]) => l[hash32(seed, 9) % l.length]!;
  if (plan) return from(t < 0.86 ? GLASS : PRECAST);
  if (slender > 1.9 && h > 32 && h < 85) return from(t < 0.72 ? SLAB : t < 0.86 ? BRICK : GLASS);
  if (h > 95) return from(t < 0.76 ? GLASS : PRECAST);
  if (h > 38) return from(t < 0.42 ? GLASS : t < 0.72 ? SLAB : t < 0.88 ? PRECAST : BRICK);
  return from(t < 0.42 ? BRICK : t < 0.74 ? PRECAST : GLASS);
}

/** Long side over short side of the smallest box around a ring. */
function slenderness(r: Ring): number {
  let best = Infinity, out = 1;
  for (let i = 0; i < r.length; i += 2) {
    const j = (i + 2) % r.length, L = Math.hypot(r[j]! - r[i]!, r[j + 1]! - r[i + 1]!);
    if (L < 2) continue;
    const dx = (r[j]! - r[i]!) / L, dz = (r[j + 1]! - r[i + 1]!) / L;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let k = 0; k < r.length; k += 2) { const u = r[k]! * dx + r[k + 1]! * dz, v = r[k + 1]! * dx - r[k]! * dz; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const a = (u1 - u0) * (v1 - v0);
    if (a < best) { best = a; out = Math.max(u1 - u0, v1 - v0) / Math.max(1, Math.min(u1 - u0, v1 - v0)); }
  }
  return out;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Our square is flat; beyond it the land climbs from its edge as it really does: 15 m to Bloor, 50 m to St. Clair. */
function terrain(land: [number, number, number][]): (x: number, z: number) => number {
  const cache = new Map<number, number>();
  const height = (x: number, z: number) => {
    const key = Math.round(x / 100) * 1000 + Math.round(z / 100);
    let v = cache.get(key);
    if (v === undefined) {
      let sum = 0, all = 0;
      for (const [a, b, e] of land) { const w = Math.exp(-((a - x) ** 2 + (b - z) ** 2) / (2 * 260 ** 2)); sum += w * e; all += w; }
      cache.set(key, (v = all > 1e-6 ? sum / all : 77)); // nothing around but water
    }
    return v;
  };
  return (x, z) => clamp(height(x, z) - height(clamp(x, WORLD.minX, WORLD.maxX), clamp(z, WORLD.minZ, WORLD.maxZ)), 0, 90);
}

export function bakeHorizon(near: BuildingRec[], log: (s: string) => void): HorizonFile {
  const { parts, ground } = farParts(REACH), rise = terrain(ground), owner = new Int32Array(G.w * G.h).fill(-1);
  const box: Shape = { outer: asOuter([WORLD.minX - EDGE, WORLD.minZ - EDGE, WORLD.maxX + EDGE, WORLD.minZ - EDGE, WORLD.maxX + EDGE, WORLD.maxZ + EDGE, WORLD.minX - EDGE, WORLD.maxZ + EDGE]), holes: [] };
  for (const b of near) if (b.y0 < 1) rasterize(G, [b.outer], (k) => { owner[k] = -2; });

  const all = parts.filter((p) => p.h >= MIN_H).flatMap((p) => fromRings(p.rings).map((s) => ({ ...p, ring: s.outer, area: ringArea(s.outer) }))).filter((p) => p.area >= 40)
    .sort((a, b) => b.h - a.h || b.area - a.area || a.ring[0]! - b.ring[0]! || a.ring[1]! - b.ring[1]!);
  const kept: { h: number; y1: number; plan: boolean; ring: Ring; area: number; site: number; score: number }[] = [];
  let twice = 0;
  for (const p of all) {
    const [x0, z0, x1, z1] = bounds(p.ring), [x, z] = centroid(p.ring);
    const out = Math.hypot(Math.max(WORLD.minX - x, 0, x - WORLD.maxX), Math.max(WORLD.minZ - z, 0, z - WORLD.maxZ));
    if (out > REACH) continue;
    // the survey files many towers two or three times: whoever stands on taller ground already taken is a copy or a base
    const cells: number[] = [], claims = new Map<number, number>();
    let taken = 0;
    rasterize(G, [p.ring], (k) => { cells.push(k); const o = owner[k]!; if (o !== -1) { taken++; claims.set(o, (claims.get(o) ?? 0) + 1); } });
    if (!cells.length || taken > cells.length * 0.6) { twice++; continue; }
    let rings: Ring[] = [p.ring];
    if (x1 > WORLD.minX - EDGE && x0 < WORLD.maxX + EDGE && z1 > WORLD.minZ - EDGE && z0 < WORLD.maxZ + EDGE) rings = subtract([{ outer: p.ring, holes: [] }], [box]).map((s) => s.outer);
    // base and tower of one building share a colour, so that walls in one plane cannot flicker
    const mate = [...claims].filter(([o]) => o >= 0).sort((a, b) => b[1] - a[1] || a[0] - b[0])[0], site = mate && mate[1] > cells.length * 0.08 ? kept[mate[0]]!.site : hash32(Math.round(x), Math.round(z));
    for (const r of rings) {
      const area = ringArea(r);
      if (area < 60) continue;
      const id = kept.length;
      for (const k of cells) if (owner[k] === -1) owner[k] = id;
      kept.push({ h: p.h, y1: p.h + rise(x, z), plan: p.plan, ring: r, area, site, score: ((p.h - 14) * Math.sqrt(area)) / (1 + out / 5000) });
    }
  }

  const best = kept.slice().sort((a, b) => b.score - a.score || a.ring[0]! - b.ring[0]!).slice(0, MOST), looks = new Map<number, RGB>();
  const blocks: HorizonBlock[] = [];
  for (const p of best.sort((a, b) => b.h - a.h || a.ring[0]! - b.ring[0]!)) {
    let r = simplifyRing(p.ring, 1.8, 2.5);
    if (r.length < 6 || !isSimple(r) || Math.abs(ringArea(r) - p.area) > p.area * 0.2) r = simplifyRing(p.ring, 0.8, 1);
    r = asOuter(despike(r)).map((v) => Math.round(v * 10) / 10);
    if (r.length < 6 || !isSimple(r)) continue;
    let wall = looks.get(p.site);
    if (!wall) looks.set(p.site, (wall = wallFor(p.h, p.plan, slenderness(r), p.site)));
    blocks.push({ outer: r, y1: Math.round(p.y1 * 10) / 10, wall });
  }
  log(`horizon: ${all.length} parts over ${MIN_H} m, ${twice} filed twice or already modelled, ${blocks.length} of ${kept.length} blocks kept, ${blocks.reduce((a, b) => a + b.outer.length / 2, 0)} walls, tallest ${Math.max(...best.map((b) => b.h))} m`);
  return { version: 1, attribution: SHEET.id === 'montreal' ? 'Outlines © OpenStreetMap contributors (ODbL).' : 'Contains information licensed under the Open Government Licence – Toronto (City of Toronto, 3D Massing 2025).', blocks };
}
