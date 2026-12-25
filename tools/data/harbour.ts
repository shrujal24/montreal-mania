/**
 * Bakes the land around the harbour: islands, airport, port lands, beaches and the city beyond the modelled square.
 *
 *   bun tools/data/harbour.ts [--out dir]     data/raw/osm/Montreal.osm.pbf + public/data/streets.json → harbour.png, harbour.json      (SHEET=midtown for another map)
 *
 * The picture holds two grey maps of land cover, one above the other; grey = class × 16, plus 4 just outside the shore. The file holds outlines, buildings,
 * trees, lamps and piers in decimetres. Map data © OpenStreetMap contributors (ODbL), see docs/credits/harbour.md.
 */
import { BAKED } from '../lib/where.ts';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { Clipper, ClipType, FillRule } from 'clipper2-ts';
import { AROUND, edges, within } from '../../src/shared/around.ts';
import { toWorld, WORLD } from '../../src/shared/geo-ref.ts';
import { DOWNTOWN, downtown, SHEET } from '../../src/shared/sheets.ts';

const MONTREAL = SHEET.id === 'montreal';
import type { StreetsFile } from '../../src/shared/city-types.ts';
import { readOsm, type Area, type Tags } from './harbour-osm.ts';
import { baked } from '../lib/where.ts';

const ROOT = join(import.meta.dir, '../..'), OUT = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1]! : BAKED;
const C = { Water: 0, Grass: 1, Wood: 2, Meadow: 3, Sand: 4, Paved: 5, Road: 6, Homes: 7, Town: 8, Works: 9, Rail: 10, Path: 11, Marsh: 12, Lawn: 13, Roof: 14, Tarmac: 15 } as const;
const { wide: WIDE, fine: FINE } = AROUND, FINE_BOX = edges(FINE), PBF = `${ROOT}/data/raw/osm/Montreal.osm.pbf`;
/** The square, and the strip around it for which the street data is still complete. */
const RIM = 60, HOLE = [WORLD.minX - RIM, WORLD.minZ - RIM, WORLD.maxX + RIM, WORLD.maxZ + RIM] as const;
const t0 = performance.now(), log = (s: string) => console.log(`${((performance.now() - t0) / 1000).toFixed(1).padStart(5)} s  ${s}`);

const KEYS = ['landuse', 'natural', 'leisure', 'aeroway', 'highway', 'railway', 'building', 'man_made', 'amenity', 'power', 'waterway'];
const osm = readOsm(PBF, [WIDE[0], WIDE[1], WIDE[0] + WIDE[2] * WIDE[3], WIDE[1] + WIDE[2] * WIDE[4]], (t, k) => (k === 'n' ? t.natural === 'tree' || t.highway === 'street_lamp' || !!t['seamark:type'] || t.aeroway === 'gate' || t.aeroway === 'parking_position' : KEYS.some((q) => q in t)));
const streets = JSON.parse(await Bun.file(baked('streets.json')).text()) as StreetsFile, horizon = JSON.parse(await Bun.file(baked('horizon.json')).text()) as { blocks: { outer: number[] }[] };
log(`${osm.ways.length} ways, ${osm.areas.length} areas, ${osm.points.length} points`);

// ---- outlines of the land ------------------------------------------------------------------------------------------
type P = { x: number; y: number };
const SC = 100, path = (r: number[]): P[] => { const o: P[] = []; for (let i = 0; i < r.length; i += 2) o.push({ x: Math.round(r[i]! * SC), y: Math.round(r[i + 1]! * SC) }); return o; }, ring = (p: P[]): number[] => p.flatMap((q) => [q.x / SC, q.y / SC]);
const lake = streets.lake.reduce((a, b) => (box(a.outer)[2] - box(a.outer)[0] > box(b.outer)[2] - box(b.outer)[0] ? a : b), { outer: [0, 0, 0, 0, 0, 0] });
function box(r: number[]): [number, number, number, number] { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < r.length; i += 2) { a = Math.min(a, r[i]!); c = Math.max(c, r[i]!); b = Math.min(b, r[i + 1]!); d = Math.max(d, r[i + 1]!); } return [a, b, c, d]; }
const areaOf = (r: number[]) => { let a = 0; for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length; a += r[i]! * r[j + 1]! - r[j]! * r[i + 1]!; } return a / 2; };
const LB = box(lake.outer), n = lake.outer.length / 2, onRim = (i: number) => { const x = lake.outer[i * 2]!, z = lake.outer[i * 2 + 1]!; return x < LB[0] + 0.5 || x > LB[2] - 0.5 || z > LB[3] - 0.5; };
const eastward = (r: number[]): number[] => { if (r[0]! <= r[r.length - 2]!) return r; const o: number[] = []; for (let i = r.length - 2; i >= 0; i -= 2) o.push(r[i]!, r[i + 1]!); return o; };
// how it goes on beyond the data, by the eye of a map: Etobicoke to Burlington, and the Beaches to Oshawa
const west = ([[43.609, -79.488], [43.583, -79.535], [43.55, -79.582], [43.505, -79.615], [43.44, -79.665], [43.39, -79.71], [43.32, -79.795]] as const).map(([a, b]) => toWorld(a, b)), east = ([[43.673, -79.279], [43.69, -79.25], [43.705, -79.235], [43.735, -79.195], [43.745, -79.18], [43.775, -79.135], [43.81, -79.09], [43.82, -79.0], [43.86, -78.93], [43.865, -78.82]] as const).map(([a, b]) => toWorld(a, b));
const FAR = 70000, clip = (op: ClipType, a: number[][], b: number[][], rule = FillRule.EvenOdd): number[][] => (Clipper.booleanOp(op, a.map(path) as any, b.map(path) as any, rule) as unknown as P[][]).map(ring), rect = (a: number, b: number, c: number, d: number) => [a, b, c, b, c, d, a, d];
/** All land north of a shoreline that runs from west to east. */
const north = (coast: number[]): number[] => {
  log(`coast from ${coast.slice(0, 2).map(Math.round)} to ${coast.slice(-2).map(Math.round)}, ${coast.length / 2} points`);
  const wl = west.filter(([x]) => x < coast[0]! - 300), el = east.filter(([x]) => x > coast[coast.length - 2]! + 300); return [...wl.slice().reverse().flat(), ...coast, ...el.flat(), FAR, el[el.length - 1]![1], FAR, -FAR, -FAR, -FAR, -FAR, wl[wl.length - 1]![1]];
};
/** What is dry, for the picture: the mainland, its islands; and the outlines without the square, one ring each. */
interface Dry { main: number[][]; isles: number[][]; land: number[][] }
/** Downtown the shoreline is the part of the lake's ring that does not run along the edge of the data. */
function bySurvey(): Dry {
  let s0 = 0; for (let i = 0; i < n; i++) if (onRim(i) && !onRim((i + 1) % n)) { s0 = i; break; }
  const coast: number[] = []; for (let i = 0; i <= n; i++) { const k = (s0 + i) % n; coast.push(lake.outer[k * 2]!, lake.outer[k * 2 + 1]!); if (i > 1 && onRim(k)) break; }
  const main = north(eastward(coast)), clipped = clip(ClipType.Difference, [main], [rect(...HOLE)], FillRule.NonZero);
  return { main: [main], isles: lake.holes ?? [], land: [...clipped, ...(lake.holes ?? []).filter((h) => { const b = box(h); return b[1] > HOLE[1] && !(b[0] > HOLE[0] && b[2] < HOLE[2] && b[3] < HOLE[3]); })].filter((r) => Math.abs(areaOf(r)) > 60) };
}
/** The other sheets take it from the map, which knows all of it from Oakville to Ajax. Where the square itself stands at the water the shore has to go on without a step: there it is the survey's, as in its streets. */
function byMap(): Dry {
  const near = (x: number, z: number) => Math.max(HOLE[0] - x, x - HOLE[2], HOLE[1] - z, z - HOLE[3]) < 6000;
  /** Fine as far as it can be looked at closely, coarse along the rest of the lake. */
  const thin = (r: number[], closed: boolean): number[] => { if (closed) return simplify(r, near(r[0]!, r[1]!) ? 1.2 : 12, true); const out: number[] = []; let run: number[] = [], was = near(r[0]!, r[1]!); for (let i = 0; i < r.length; i += 2) { const now = near(r[i]!, r[i + 1]!); run.push(r[i]!, r[i + 1]!); if (now === was && i < r.length - 2) continue; out.push(...simplify(run, was ? 1.2 : 12, false).slice(out.length ? 2 : 0)); run = [r[i]!, r[i + 1]!]; was = now; } return out; };
  const [shore, ...rest] = readOsm(PBF, [-1e6, -1e6, 1e6, 1e6], (t, k) => k === 'r' && t.natural === 'water' && t.name === 'Lake Ontario').areas[0]!.rings.sort((a, b) => b.length - a.length) as [number[], ...number[][]];
  const own = AROUND.own ? [rect(...AROUND.own)] : [], all = clip(ClipType.Union, clip(ClipType.Difference, [north(thin(eastward(shore), false)), ...rest.map((r) => thin(r, true)).filter((r) => r.length > 5)], own), own.length ? clip(ClipType.Difference, own, [lake.outer, ...(lake.holes ?? [])]) : [], FillRule.NonZero);
  // the ground is drawn as rings without holes, and the square may lie in the middle of it: so it comes in two halves
  const land = [rect(-FAR, -FAR, 0, FAR), rect(0, -FAR, FAR, FAR)].flatMap((half) => clip(ClipType.Difference, clip(ClipType.Intersection, all, [half]), [rect(...HOLE)])).filter((r) => areaOf(r) > 60);
  return { main: all, isles: all.filter((r) => areaOf(r) > 0 && areaOf(r) < 3e7), land };
}
/** Montréal: the river with its islands, made by tools/montreal/water.py. Land comes in strips without holes; `CUTS` are the lines between them, no shore. */
const river = MONTREAL ? (JSON.parse(await Bun.file(`${ROOT}/data/raw/montreal/water.json`).text()) as Dry & { cuts: number[] }) : null, CUTS = river?.cuts ?? [0];
const { main, isles, land } = river ?? (DOWNTOWN ? bySurvey() : byMap());
log(`${land.length} pieces of land, largest ${land.map((r) => Math.abs(areaOf(r)) / 1e6).sort((a, b) => b - a).slice(0, 4).map((v) => v.toFixed(2))} km²`);

// ---- land cover ----------------------------------------------------------------------------------------------------
class Map8 {
  readonly d: Uint8Array;
  constructor(readonly x0: number, readonly z0: number, readonly cell: number, readonly w: number, readonly h: number) { this.d = new Uint8Array(w * h); }
  /** Even-odd fill of a set of rings, sampled at texel centres. */
  fill(rings: number[][], c: number, only?: (old: number) => boolean): void {
    let a = 1e9, b = -1e9; for (const r of rings) for (let i = 1; i < r.length; i += 2) { a = Math.min(a, r[i]!); b = Math.max(b, r[i]!); }
    const j0 = Math.max(0, Math.floor((a - this.z0) / this.cell)), j1 = Math.min(this.h - 1, Math.ceil((b - this.z0) / this.cell)), cr: number[] = [];
    for (let j = j0; j <= j1; j++) {
      const z = this.z0 + (j + 0.5) * this.cell; cr.length = 0;
      for (const r of rings) for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) if (r[i + 1]! > z !== r[k + 1]! > z) cr.push(r[i]! + ((z - r[i + 1]!) * (r[k]! - r[i]!)) / (r[k + 1]! - r[i + 1]!));
      cr.sort((p, q) => p - q);
      for (let q = 0; q + 1 < cr.length; q += 2) { const i0 = Math.max(0, Math.ceil((cr[q]! - this.x0) / this.cell - 0.5)), i1 = Math.min(this.w - 1, Math.floor((cr[q + 1]! - this.x0) / this.cell - 0.5)); for (let i = i0; i <= i1; i++) { const o = j * this.w + i; if (!only || only(this.d[o]!)) this.d[o] = c; } }
    }
  }
  line(p: number[], width: number, c: number, only?: (old: number) => boolean): void {
    const r = Math.max(width / 2, this.cell * 0.5);
    for (let i = 2; i < p.length; i += 2) {
      const ax = p[i - 2]!, az = p[i - 1]!, dx = p[i]! - ax, dz = p[i + 1]! - az, l2 = dx * dx + dz * dz || 1, i0 = Math.max(0, Math.floor((Math.min(ax, ax + dx) - r - this.x0) / this.cell)), i1 = Math.min(this.w - 1, Math.ceil((Math.max(ax, ax + dx) + r - this.x0) / this.cell)), j0 = Math.max(0, Math.floor((Math.min(az, az + dz) - r - this.z0) / this.cell)), j1 = Math.min(this.h - 1, Math.ceil((Math.max(az, az + dz) + r - this.z0) / this.cell));
      for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) { const x = this.x0 + (k + 0.5) * this.cell - ax, z = this.z0 + (j + 0.5) * this.cell - az, t = Math.max(0, Math.min(1, (x * dx + z * dz) / l2)), ex = x - dx * t, ez = z - dz * t; if (ex * ex + ez * ez <= r * r) { const o = j * this.w + k; if (!only || only(this.d[o]!)) this.d[o] = c; } }
    }
  }
  at(x: number, z: number): number { const i = Math.floor((x - this.x0) / this.cell), j = Math.floor((z - this.z0) / this.cell); return i < 0 || j < 0 || i >= this.w || j >= this.h ? -1 : this.d[j * this.w + i]!; }
}
/** Class of an area by its tags, and how late it is painted. */
const cover = (t: Tags): [number, number] | null => {
  const l = t.landuse, na = t.natural, le = t.leisure, a = t.aeroway;
  if (a === 'aerodrome') return [C.Lawn, 1.5]; if (a === 'apron' || a === 'helipad') return [C.Paved, 6];
  if (l === 'residential') return [C.Homes, 1]; if (l === 'commercial' || l === 'retail' || l === 'institutional' || l === 'education' || l === 'fairground') return [C.Town, 1.2];
  if (l === 'industrial' || l === 'port' || l === 'harbour' || l === 'depot' || t.man_made === 'wastewater_plant' || t.power === 'plant' || t.power === 'substation' || l === 'construction' || l === 'brownfield' || l === 'greenfield' || l === 'landfill') return [C.Works, 1.3]; if (l === 'railway') return [C.Rail, 1.4];
  if (le === 'park' || le === 'garden' || le === 'common' || le === 'dog_park' || le === 'nature_reserve' || l === 'grass' || l === 'recreation_ground' || l === 'cemetery' || l === 'village_green' || l === 'allotments') return [C.Grass, l === 'grass' ? 3.2 : 2];
  if (l === 'meadow' || na === 'grassland' || na === 'heath') return [C.Meadow, 3]; if (le === 'golf_course' || le === 'pitch' || le === 'playground') return [C.Lawn, 3.4];
  if (na === 'scrub') return [C.Meadow, 3.6]; if (na === 'wetland') return [C.Marsh, 3.7]; if (na === 'wood' || l === 'forest') return [C.Wood, 3.8]; if (na === 'sand' || na === 'beach' || na === 'shingle' || na === 'bare_rock') return [C.Sand, 3.9];
  if (na === 'water') return [C.Water, 4]; if (t.amenity === 'parking') return [C.Paved, 5]; if (t.highway === 'pedestrian' || t['area:highway']) return [C.Paved, 5.2]; return null;
};
const WIDTH: Record<string, number> = { motorway: 24, motorway_link: 9, trunk: 20, trunk_link: 9, primary: 17, secondary: 15, tertiary: 12, residential: 8.5, unclassified: 8, living_street: 6, service: 5, pedestrian: 5, footway: 2.6, cycleway: 3.2, path: 2, track: 3 };
const areas: { a: Area; c: number; o: number }[] = [];
for (const a of [...osm.areas, ...osm.ways.filter((w) => w.closed).map((w): Area => ({ tags: w.tags, rings: [w.pts] }))]) { if (a.tags.building || (a.tags.highway && a.tags.area !== 'yes' && a.tags.highway !== 'pedestrian')) continue; const c = cover(a.tags); if (c && !(c[0] === C.Water && Math.abs(areaOf(a.rings[0]!)) > 4e5)) areas.push({ a, c: c[0], o: c[1] }); } // the lake itself comes from its outline
areas.sort((p, q) => p.o - q.o || Math.abs(areaOf(q.a.rings[0]!)) - Math.abs(areaOf(p.a.rings[0]!)));
const roofs = [...osm.ways.filter((w) => w.closed && w.tags.building && w.tags.building !== 'no').map((w) => ({ r: w.pts, t: w.tags })), ...osm.areas.filter((a) => a.tags.building && a.tags.building !== 'no').map((a) => ({ r: a.rings[0]!, t: a.tags }))];
const maps = [WIDE, FINE].map(([x, z, cell, w, h]) => new Map8(x, z, cell, w, h)), plots: Uint8Array[] = [], bleed = [new Set<number>(), new Set<number>()];
maps.forEach((m, fine) => {
  m.fill(main, C.Town); for (const h of isles) m.fill([h], C.Grass); const dry = (old: number) => old !== C.Water;
  for (const q of areas) m.fill(q.a.rings, q.c, dry);
  for (const q of areas) if (q.a.tags.aeroway === 'aerodrome') m.fill(q.a.rings, C.Lawn, (o) => o === C.Grass || o === C.Meadow); // mown, and nothing may grow there
  plots[fine] = m.d.slice(); // what the ground is where the roofs come
  if (!fine) for (const q of roofs) { const a = Math.abs(areaOf(q.r)); if (a > 500) m.fill([q.r], C.Roof, dry); }
  for (const w of osm.ways) { const h = w.tags.highway, r = w.tags.railway; if (w.tags.tunnel === 'yes' || w.tags.indoor) continue;
    if (r === 'rail' || r === 'light_rail') m.line(w.pts, 5, C.Rail, dry); else if (w.tags.aeroway === 'runway' && !w.closed) m.line(w.pts, Number(w.tags.width) || 45, C.Tarmac, dry); else if (w.tags.aeroway === 'taxiway' && !w.closed) m.line(w.pts, Number(w.tags.width) || 18, C.Tarmac, dry);
    else if (h && WIDTH[h] && !w.closed) { const wd = Number(w.tags.width) || WIDTH[h]!; if (fine) m.line(w.pts, wd * 0.5, wd < 3.5 ? C.Path : C.Road, wd < 3.5 ? (o) => o !== C.Water && o !== C.Road && o !== C.Wood : dry); else if (wd >= 11 || (DOWNTOWN && wd >= 8 && w.pts[1]! > 250)) m.line(w.pts, wd, C.Road, dry); } }
  if (fine) for (const q of roofs) m.fill([q.r], C.Roof, dry);
  // the outline cuts the shore exactly, so the picture may run on into the lake; ponds stay water
  const lakeAt = new Map8(m.x0, m.z0, m.cell, m.w, m.h); lakeAt.fill(main, 1); for (const h of isles) lakeAt.fill([h], 1);
  for (let pass = 0; pass < (fine ? 6 : 3); pass++) { const grow: number[] = []; for (let j = 1; j < m.h - 1; j++) for (let i = 1; i < m.w - 1; i++) { const o = j * m.w + i; if (lakeAt.d[o]) continue; for (const k of [o - 1, o + 1, o - m.w, o + m.w]) if (lakeAt.d[k]) { grow.push(o, m.d[k] === C.Water || m.d[k] === C.Roof ? C.Grass : m.d[k]!); break; } } for (let g = 0; g < grow.length; g += 2) { m.d[grow[g]!] = grow[g + 1]!; lakeAt.d[grow[g]!] = 1; bleed[fine]!.add(grow[g]!); } }
  const tally = new Map<number, number>(); for (const v of m.d) tally.set(v, (tally.get(v) ?? 0) + 1); log(`${fine ? 'fine' : 'wide'} map: ` + Object.entries(C).map(([k, v]) => `${k} ${(((tally.get(v) ?? 0) / m.d.length) * 100).toFixed(1)}%`).join(' '));
});
const [wide, fine] = maps as [Map8, Map8], coverAt = (x: number, z: number) => { const f = fine.at(x, z); return f >= 0 ? f : wide.at(x, z); };
const plotAt = (x: number, z: number) => { const k = fine.at(x, z) >= 0 ? 1 : 0, m = maps[k]!, i = Math.floor((x - m.x0) / m.cell), j = Math.floor((z - m.z0) / m.cell); return i < 0 || j < 0 || i >= m.w || j >= m.h ? -1 : plots[k]![j * m.w + i]!; };

/** Smallest honest PNG: 8-bit grey, "up" filter. */
function png(w: number, h: number, d: Uint8Array): Uint8Array {
  const crcT = new Uint32Array(256).map((_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; }), crc = (b: Uint8Array) => { let c = 0xffffffff; for (const v of b) c = crcT[(c ^ v) & 255]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, body: Uint8Array) => { const o = new Uint8Array(12 + body.length), v = new DataView(o.buffer); v.setUint32(0, body.length); o.set([...type].map((c) => c.charCodeAt(0)), 4); o.set(body, 8); v.setUint32(8 + body.length, crc(o.subarray(4, 8 + body.length))); return o; };
  const raw = new Uint8Array((w + 1) * h); for (let j = 0; j < h; j++) { raw[j * (w + 1)] = 2; for (let i = 0; i < w; i++) raw[j * (w + 1) + 1 + i] = (d[j * w + i]! - (j ? d[(j - 1) * w + i]! : 0)) & 255; }
  const head = new Uint8Array(13), v = new DataView(head.buffer); v.setUint32(0, w); v.setUint32(4, h); head[8] = 8; const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9, memLevel: 9 })), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}
const PW = Math.max(WIDE[3], FINE[3]), PH = WIDE[4] + FINE[4], pic = new Uint8Array(PW * PH);
maps.forEach((m, k) => { for (let j = 0; j < m.h; j++) for (let i = 0; i < m.w; i++) pic[(j + (k ? WIDE[4] : 0)) * PW + i] = m.d[j * m.w + i]! * 16 + (bleed[k]!.has(j * m.w + i) ? 4 : 0); });
const file = png(PW, PH, pic); await Bun.write(`${OUT}/harbour.png`, file); log(`picture ${PW} × ${PH}, ${(file.length / 1024).toFixed(0)} KB`);

// ---- things that stand on the land ---------------------------------------------------------------------------------
const mid = (r: number[]) => { const b = box(r); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] as const; }, inHole = (x: number, z: number) => x > HOLE[0] && x < HOLE[2] && z > HOLE[1] && z < HOLE[3];
const inRing = (r: number[], x: number, z: number) => { let c = false; for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) if (r[i + 1]! > z !== r[k + 1]! > z && x < ((r[k]! - r[i]!) * (z - r[i + 1]!)) / (r[k + 1]! - r[i + 1]!) + r[i]!) c = !c; return c; };
const dm = (v: number) => Math.round(v * 10);
/** Keeps the corners that matter; tolerance in metres. */
function simplify(r: number[], tol: number, closed: boolean): number[] {
  let p = r.slice(); if (closed && Math.hypot(p[0]! - p[p.length - 2]!, p[1]! - p[p.length - 1]!) < 0.05) p = p.slice(0, -2); const m = p.length / 2; if (m < 5) return p;
  const keep = new Uint8Array(m), far = (a: number, b: number) => { let best = -1, bd = tol; const ax = p[a * 2]!, az = p[a * 2 + 1]!, q = b % m, dx = p[q * 2]! - ax, dz = p[q * 2 + 1]! - az, l = Math.hypot(dx, dz) || 1; for (let i = a + 1; i < b; i++) { const k = i % m, d = l < 0.01 ? Math.hypot(p[k * 2]! - ax, p[k * 2 + 1]! - az) : Math.abs((p[k * 2]! - ax) * dz - (p[k * 2 + 1]! - az) * dx) / l; if (d > bd) { bd = d; best = i; } } if (best >= 0) { keep[best % m] = 1; far(a, best); far(best, b); } };
  if (closed) { let o = 1, od = 0; for (let i = 1; i < m; i++) { const d = Math.hypot(p[i * 2]! - p[0]!, p[i * 2 + 1]! - p[1]!); if (d > od) { od = d; o = i; } } keep[0] = keep[o] = 1; far(0, o); far(o, m); } else { keep[0] = keep[m - 1] = 1; far(0, m - 1); }
  const out: number[] = []; for (let i = 0; i < m; i++) if (keep[i]) out.push(p[i * 2]!, p[i * 2 + 1]!); return out;
}
const taken = horizon.blocks.map((b) => ({ r: b.outer, b: box(b.outer) })), mean = (r: number[]) => { let x = 0, z = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]!; z += r[i + 1]!; } return [(x * 2) / r.length, (z * 2) / r.length] as const; };
/** The skyline beyond the square already has a building here, or a tower that stands on this one's plan. */
const stands = (r: number[]) => { const a = box(r); return taken.some((q) => { if (q.b[0] > a[2] || q.b[2] < a[0] || q.b[1] > a[3] || q.b[3] < a[1]) return false; for (const [p, o] of [[r, q.r], [q.r, r]] as const) { if (inRing(o, ...mean(p))) return true; for (let i = 0; i < p.length; i += 2) if (inRing(o, p[i]!, p[i + 1]!)) return true; } return false; }); };
const MARKS = [[-3486, 1187, 26], [-1397, 3447, 10], [-1932, 1349, 9], [-364, 2940, 12], [-3438, 1076, 30]] as const; // modelled by hand
/** 0 cottage, 1 shed or hangar, 2 glass and offices, 3 brick, 4 tank or silo. Then height and outline in decimetres, the outline relative to its first point. */
const buildings: number[][] = [];
for (const { r, t } of downtown(roofs)) { // (the other sheets have no harbour: tools/data/town.ts makes all their houses)
  const [x, z] = mid(r), a = Math.abs(areaOf(r)); if (z < 250 || x < -5400 || x > 5800 || a < 28 || inHole(x, z) || stands(r) || t.location === 'underground' || t.man_made === 'chimney' || t.man_made === 'lighthouse' || MARKS.some(([a, b, c]) => Math.hypot(x - a, z - b) < c)) continue;
  const b = t.building!, isle = z > 1080 && x > -2600 && x < 2000, h0 = parseFloat(t.height ?? ''), lv = parseFloat(t['building:levels'] ?? ''), round = t.man_made === 'storage_tank' || t.man_made === 'silo' || t.man_made === 'bunker_silo' || /silo|storage_tank/.test(b);
  const kind = round ? 4 : Math.hypot(x + 3450, z - 1193) < 12 /* the foyer of the Cinesphere */ ? 1 : /hangar|industrial|warehouse|shed|garage|boathouse|service|roof/.test(b) || (a > 700 && plotAt(x, z) === C.Works) ? 1 : /apartments|hotel|dormitory/.test(b) ? 3 : /house|cabin|cottage|residential|detached|terrace/.test(b) || (isle && a < 260) ? 0 : /commercial|office|terminal|retail|train_station|transportation|exhibition|sports|stadium/.test(b) || t.aeroway === 'terminal' || a > 1400 ? 2 : 3;
  const h = /Hearn/.test(t.name ?? '') ? 42 : h0 > 1 ? h0 : lv > 0 ? lv * 3.3 + 1 : kind === 4 ? 14 : kind === 0 ? 5.5 + (Math.abs(Math.round(x * 7 + z * 3)) % 20) / 10 : kind === 1 ? (a > 900 ? 10.5 : 4.5) : kind === 2 ? 9 : a > 500 ? 8 : 6;
  let q = simplify(r, a < 400 ? 0.5 : 1, true); if (q.length < 6) continue; if (areaOf(q) > 0) { const e: number[] = []; for (let i = q.length - 2; i >= 0; i -= 2) e.push(q[i]!, q[i + 1]!); q = e; }
  buildings.push([kind, dm(h), dm(q[0]!), dm(q[1]!), ...q.slice(2).map((v, i) => dm(v) - dm(q[i & 1]!))]);
}
const flat = (list: { x: number; z: number }[]) => list.sort((p, q) => p.z - q.z || p.x - q.x).flatMap((p) => [dm(p.x), dm(p.z)]), near = (p: { x: number; z: number }) => (DOWNTOWN ? p.z > 200 && p.x > -5400 && p.x < 5800 : within(AROUND.trees, p.x, p.z)) && !inHole(p.x, p.z);
const trees = flat(osm.points.filter((p) => p.tags.natural === 'tree' && near(p))), lamps = flat(osm.points.filter((p) => p.tags.highway === 'street_lamp' && near(p) && (DOWNTOWN || within(FINE_BOX, p.x, p.z))));
/** Width, then points. */
const piers = osm.ways.filter((w) => w.tags.man_made === 'pier' && !w.closed && near({ x: w.pts[0]!, z: w.pts[1]! })).map((w) => [dm(Number(w.tags.width) || 2.2), ...simplify(w.pts, 0.4, false).map(dm)]), decks = osm.ways.filter((w) => w.tags.man_made === 'pier' && w.closed && near({ x: w.pts[0]!, z: w.pts[1]! })).map((w) => simplify(w.pts, 0.4, true).map(dm)).filter((r) => r.length > 5);
const runways = downtown(osm.ways).filter((w) => w.tags.aeroway === 'runway' && !w.closed && w.tags.disused !== 'yes' && w.tags.abandoned !== 'yes').map((w) => ({ name: w.tags.ref ?? '', width: Number(w.tags.width) || 45, pts: simplify(w.pts, 1, false).map(dm) }));
const taxi = downtown(osm.ways).filter((w) => w.tags.aeroway === 'taxiway' && !w.closed).map((w) => simplify(w.pts, 0.6, false).map(dm)), at2 = (f: (t: Tags) => unknown) => osm.points.filter((p) => f(p.tags) && (DOWNTOWN ? p.z > 250 : near(p))).map((p) => [dm(p.x), dm(p.z), p.tags]) as [number, number, Tags][];
/** Where the nose wheel stops (x, z) and the heading in degrees (0 = east, 90 = south); the lead-in line ends near the gate of the same number. */
const gates = downtown(osm.ways).filter((w) => w.tags.aeroway === 'parking_position' && w.tags.ref && w.pts.length > 3).map((w) => { const p = w.pts, n = p.length, g = osm.points.find((q) => q.tags.aeroway === 'gate' && q.tags.ref === w.tags.ref), flip = g && Math.hypot(p[0]! - g.x, p[1]! - g.z) < Math.hypot(p[n - 2]! - g.x, p[n - 1]! - g.z), [ax, az, bx, bz] = flip ? [p[2]!, p[3]!, p[0]!, p[1]!] : [p[n - 4]!, p[n - 3]!, p[n - 2]!, p[n - 1]!]; return [dm(bx), dm(bz), Math.round((Math.atan2(bz - az, bx - ax) * 180) / Math.PI)]; }), small = at2((t) => t.aeroway === 'parking_position' && !t.ref).map(([x, z]) => [x, z]).flat();
/** Lanes of the islands: 0 asphalt, 1 paved path, 2 boardwalk, 3 gravel; width; first point, then steps. */
const lanes = osm.ways.filter((w) => w.tags.highway && WIDTH[w.tags.highway] && !(w.closed && w.tags.area === 'yes') && w.tags.tunnel !== 'yes' && !w.tags.indoor && w.pts.some((v, i) => i % 2 === 0 && within(FINE_BOX, v, w.pts[i + 1]!))).map((w) => {
  const wd = Math.min(Number(w.tags.width) || WIDTH[w.tags.highway!]!, 14), sf = w.tags.surface ?? '', k = /wood|boardwalk/.test(sf) ? 2 : /gravel|sand|ground|dirt|unpaved|earth|grass|woodchips/.test(sf) || w.tags.highway === 'track' || (w.tags.highway === 'path' && !sf) ? 3 : wd < 4.2 ? 1 : 0, q = simplify(w.pts, 0.25, false).map(dm); return [k, dm(wd), q[0]!, q[1]!, ...q.slice(2).map((v, i) => v - q[i]!)]; });
const buoys = at2((t) => /^buoy/.test(t['seamark:type'] ?? '')).flatMap(([x, z, t]) => [x, z, /lateral/.test(t['seamark:type']!) ? 1 : 0]), moorings = at2((t) => t['seamark:type'] === 'mooring').flatMap(([x, z]) => [x, z]);
/** What the bank looks like at each corner: 0 cut edge without a bank, 1 wall, 2 piled rock, 3 beach. */
const cut = (r: number[], i: number) => { const x = r[i]!, z = r[i + 1]!; return (DOWNTOWN ? Math.abs(x) > 6999 || z < LB[1] - 900 : CUTS.some((c) => Math.abs(x - c) < 0.06) || Math.max(HOLE[0] - x, x - HOLE[2], HOLE[1] - z, z - HOLE[3]) > 4500) || Math.abs(x - HOLE[0]) < 0.6 || Math.abs(x - HOLE[2]) < 0.6 || Math.abs(z - HOLE[1]) < 0.6 || Math.abs(z - HOLE[3]) < 0.6; };
const outlines = land.map((r0) => { const huge = Math.abs(areaOf(r0)) > 5e7, r = huge ? r0 : simplify(r0, 0.35, true), ccw = areaOf(r) < 0 ? r : (() => { const e: number[] = []; for (let i = r.length - 2; i >= 0; i -= 2) e.push(r[i]!, r[i + 1]!); return e; })();
  const bank: number[] = []; for (let i = 0; i < ccw.length; i += 2) { const x = ccw[i]!, z = ccw[i + 1]!; if (cut(ccw, i)) { bank.push(0); continue; } let sand = 0, hard = 0; for (let k = 0; k < 12; k++) { const a = (k * Math.PI) / 6, c = coverAt(x + Math.cos(a) * 9, z + Math.sin(a) * 9); if (c === C.Sand) sand++; if (c === C.Paved || c === C.Road || c === C.Works || c === C.Town || c === C.Roof) hard++; } bank.push(sand > 1 ? 3 : hard > 2 || (DOWNTOWN && x > -2520 && x < -1080 && z < 1420 && z > 1080) ? 1 : 2); }
  return { p: ccw.map(dm), bank: bank.join('') }; });
const text = JSON.stringify({ version: 1, attribution: 'Map data © OpenStreetMap contributors, ODbL', land: outlines, buildings, trees, lamps, piers, decks, runways, taxi, stands: gates, small, buoys, moorings, lanes }); await Bun.write(`${OUT}/harbour.json`, text);
const part = (v: unknown) => `${(JSON.stringify(v).length / 1024).toFixed(0)} KB`; log(`file ${(text.length / 1024).toFixed(0)} KB: land ${part(outlines)}, ${buildings.length} buildings ${part(buildings)}, ${trees.length / 2} trees ${part(trees)}, ${lamps.length / 2} lamps ${part(lamps)}, ${piers.length} piers and ${decks.length} decks ${part([piers, decks])}, runways ${runways.map((r) => `${r.name} ${r.width} m`).join(', ')}, ${taxi.length} taxiways, ${gates.length} + ${small.length / 2} stands, ${buoys.length / 3} buoys, ${moorings.length / 2} moorings, ${lanes.length} lanes ${part(lanes)}`);
log('kinds: ' + [0, 1, 2, 3, 4].map((k) => buildings.filter((b) => b[0] === k).length).join(' ') + ', bank kinds: ' + [0, 1, 2, 3].map((k) => outlines.reduce((n, o) => n + [...o.bank].filter((c) => c === String(k)).length, 0)).join(' '));
