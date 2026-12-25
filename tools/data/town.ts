/**
 * Bakes the city around the modelled square: every house, shop and hall of the survey as a few boxes with a roof, and the streets between them.
 *
 *   bun tools/data/town.ts [--out dir]     data/raw/buildings/sh2025 + data/raw/osm/Montreal.osm.pbf + public/data/*.json → town.bin      (after harbour.ts; SHEET=midtown for another map)
 *
 * Contains information licensed under the Open Government Licence – Toronto; map data © OpenStreetMap contributors (ODbL). See docs/credits/harbour.md.
 * The file is gzipped; its layout is written down at the bottom and read by src/render/water/landmaps.ts.
 */
import { closeSync, openSync, readFileSync, readSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { AROUND, edges, within } from '../../src/shared/around.ts';
import { toWorld, WORLD } from '../../src/shared/geo-ref.ts';
import { DOWNTOWN, SHEET } from '../../src/shared/sheets.ts';
import { readOsm, type Tags } from './harbour-osm.ts';
import { baked, BAKED } from '../lib/where.ts';

const ROOT = join(import.meta.dir, '../..'), OUT = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1]! : BAKED, PBF = `${ROOT}/data/raw/osm/Montreal.osm.pbf`;
/** x0, z0, x1, z1 of what is baked. Closer than MARGIN to the square the buildings are modelled one by one. */
const BOX = edges(AROUND.plan), MARGIN = 38;
/** Out to here only large buildings, so that the towers of the skyline do not stand on an empty plain. */
const FAR = AROUND.far, MTL = SHEET.id === 'montreal', /** The map lies 0.75 m north of Toronto's own survey, which the modelled square is made from (middle of 1700 street pieces); Montréal's survey and the map agree. */ NORTH = MTL ? 0 : 0.75;
const t0 = performance.now(), log = (s: string) => console.log(`${((performance.now() - t0) / 1000).toFixed(1).padStart(5)} s  ${s}`);
const hash = (a: number, b: number, c = 0) => { let x = Math.imul(a ^ Math.imul(b, 0x9e3779b1) ^ Math.imul(c, 0x5bd1e995), 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16; return x >>> 0; }, share = (a: number, b: number, c = 0) => hash(a, b, c) / 4294967296;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

// ---- the survey ----------------------------------------------------------------------------------------------------
const R = 6378137, DEG = 180 / Math.PI, merc = (x: number, y: number) => toWorld((2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * DEG, (x / R) * DEG);
interface Part { /** mean height of the roof above the ground; the highest point is of no use, it includes trees */ h: number; rings: number[][]; x: number; z: number; area: number; box: number[] }
const areaOf = (r: number[]) => { let a = 0; for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length; a += r[i]! * r[j + 1]! - r[j]! * r[i + 1]!; } return Math.abs(a / 2); };
const boxOf = (r: number[]) => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < r.length; i += 2) { a = Math.min(a, r[i]!); c = Math.max(c, r[i]!); b = Math.min(b, r[i + 1]!); d = Math.max(d, r[i + 1]!); } return [a, b, c, d]; };
function survey(base: string): Part[] {
  const shp = readFileSync(`${base}.shp`), dv = new DataView(shp.buffer, shp.byteOffset, shp.byteLength), fd = openSync(`${base}.dbf`, 'r'), head = Buffer.alloc(32); readSync(fd, head, 0, 32, 0);
  const count = head.readUInt32LE(4), start = head.readUInt16LE(8), size = head.readUInt16LE(10), names = Buffer.alloc(start); readSync(fd, names, 0, start, 0); let at = 1, len = 0; // one column is enough
  for (let o = 32; names[o] !== 13; o += 32) { len = names[o + 16]!; if (names.toString('latin1', o, o + 10) === 'AVG_HEIGHT') break; at += len; }
  const table = Buffer.alloc(count * size); for (let got = 0; got < table.length;) got += readSync(fd, table, got, Math.min(1 << 26, table.length - got), start + got); closeSync(fd);
  const out: Part[] = [];
  for (let pos = 100, i = 0; pos < shp.byteLength; i++) {
    const p = pos + 8, type = dv.getInt32(p, true); pos = p + dv.getInt32(pos + 4, false) * 2; if (type !== 15 && type !== 5) continue;
    const [x, z] = merc((dv.getFloat64(p + 4, true) + dv.getFloat64(p + 20, true)) / 2, (dv.getFloat64(p + 12, true) + dv.getFloat64(p + 28, true)) / 2); if (!within(FAR, x, z)) continue;
    const n = dv.getInt32(p + 36, true), pts = dv.getInt32(p + 40, true), q = p + 44 + n * 4, rings: number[][] = [];
    for (let k = 0; k < n; k++) { const a = dv.getInt32(p + 44 + k * 4, true), b = k + 1 < n ? dv.getInt32(p + 48 + k * 4, true) : pts, r: number[] = []; for (let j = a; j < b - 1; j++) r.push(...merc(dv.getFloat64(q + j * 16, true), dv.getFloat64(q + j * 16 + 8, true))); if (r.length > 5) rings.push(r); }
    if (rings.length) out.push({ h: Number(table.toString('latin1', i * size + at, i * size + at + len)), rings, x, z, area: areaOf(rings[0]!), box: boxOf(rings[0]!) });
  }
  return out;
}
const parts = MTL ? [] : survey(`${ROOT}/data/raw/buildings/sh2025/3DMassingShapefile_2025_WGS84`); log(`${parts.length} parts of buildings`);

// ---- streets (expressways are in tools/data/ways.ts), and what the map says a building is -------------------------------------------------------------------
const WIDTH: Record<string, number> = { trunk: 14, trunk_link: 7, primary: 14.5, secondary: 14, tertiary: 11.5, residential: 8.5, unclassified: 8, living_street: 6, service: 4.5 };
const osm = readOsm(PBF, [BOX[0] - 200, BOX[1] - 200, BOX[2] + 200, BOX[3] + 200], (t, k) => k === 'w' && ((!!t.highway && !!WIDTH[t.highway]) || (!!t.building && t.building !== 'yes' && t.building !== 'no')));
for (const w of osm.ways) for (let i = 1; i < w.pts.length; i += 2) w.pts[i] = w.pts[i]! + NORTH;
/** kind: 0 street, 1 street with shops, 2 lane */
interface Line { id: number; w: number; kind: number; pts: number[] }
const lines: Line[] = osm.ways.filter((w) => w.tags.highway && WIDTH[w.tags.highway] && w.tags.area !== 'yes' && w.tags.tunnel !== 'yes' && w.tags.tunnel !== 'building_passage' && !w.tags.indoor && !/driveway|parking_aisle|drive-through|emergency_access/.test(w.tags.service ?? '')).map((w) => {
  const c = w.tags.highway!, one = w.tags.oneway === 'yes', lanes = Number(w.tags.lanes) || 0; return { id: w.id % 1e9, w: clamp(Number(w.tags.width) || (lanes > 1 && c !== 'residential' ? lanes * 3.3 + 1 : one && WIDTH[c]! > 10 && c !== 'trunk' ? WIDTH[c]! * 0.75 : WIDTH[c]!), 3.5, 26), kind: c === 'service' ? 2 : /^(primary|secondary|tertiary)$/.test(c) ? 1 : 0, pts: w.pts }; });
interface Seg { ax: number; az: number; dx: number; dz: number; l2: number; line: Line }
const SG = 64, segs = new Map<number, Seg[]>(), sg = (x: number, z: number) => Math.floor(x / SG) * 8192 + Math.floor(z / SG);
for (const line of lines) if (line.kind < 2) for (let i = 2; i < line.pts.length; i += 2) { const ax = line.pts[i - 2]!, az = line.pts[i - 1]!, dx = line.pts[i]! - ax, dz = line.pts[i + 1]! - az, s: Seg = { ax, az, dx, dz, l2: dx * dx + dz * dz || 1, line }; const n = Math.ceil(Math.sqrt(s.l2) / 40), had = new Set<number>(); for (let k = 0; k <= n; k++) had.add(sg(ax + (dx * k) / n, az + (dz * k) / n)); for (const k of had) { const l = segs.get(k); if (l) l.push(s); else segs.set(k, [s]); } }
/** Nearest street: distance to its middle, direction there. */
function street(x: number, z: number, most: number, only?: (l: Line) => boolean): { d: number; dx: number; dz: number; line: Line } | null {
  let best = most, r: ReturnType<typeof street> = null; const n = Math.ceil(most / SG);
  for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) for (const s of segs.get(sg(x + i * SG, z + j * SG)) ?? []) { if (only && !only(s.line)) continue; const t = clamp(((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.l2, 0, 1), ex = s.ax + s.dx * t - x, ez = s.az + s.dz * t - z, d = Math.hypot(ex, ez); if (d < best) { best = d; r = { d, dx: ex, dz: ez, line: s.line }; } }
  return r;
}
const named = new Map<number, { r: number[]; b: number[]; t: Tags }[]>();
for (const w of osm.ways) if (w.closed && w.tags.building) { const b = boxOf(w.pts); for (let j = Math.floor(b[1]! / SG); j <= Math.floor(b[3]! / SG); j++) for (let i = Math.floor(b[0]! / SG); i <= Math.floor(b[2]! / SG); i++) { const k = i * 8192 + j, l = named.get(k), e = { r: w.pts, b, t: w.tags }; if (l) l.push(e); else named.set(k, [e]); } }
const inRing = (r: number[], x: number, z: number) => { let c = false; for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) if (r[i + 1]! > z !== r[k + 1]! > z && x < ((r[k]! - r[i]!) * (z - r[i + 1]!)) / (r[k + 1]! - r[i + 1]!) + r[i]!) c = !c; return c; };
const tagsAt = (x: number, z: number): Tags | null => { for (const e of named.get(sg(x, z)) ?? []) if (x > e.b[0]! && x < e.b[2]! && z > e.b[1]! && z < e.b[3]! && inRing(e.r, x, z)) return e.t; return null; };
log(`${lines.length} streets, ${osm.ways.filter((w) => w.tags.building).length} buildings with a use`);
/** Land use from the picture that tools/data/harbour.ts made: 7 homes, 8 town, 9 works. */
const pic = await sharp(baked('harbour.png')).extractChannel(0).raw().toBuffer({ resolveWithObject: true }), [WX, WZ, WC, WW, WH] = AROUND.wide, useAt = (x: number, z: number) => { const i = Math.floor((x - WX) / WC), j = Math.floor((z - WZ) / WC); return i < 0 || j < 0 || i >= WW || j >= WH ? 0 : pic.data[j * pic.info.width + i]! >> 4; };
/** The survey ends at the city limits. Beyond them the houses come from the map, which has not all of them and seldom says how high they are. */
function mapped([x0, z0, x1, z1]: readonly [number, number, number, number]): Part[] {
  const found = readOsm(PBF, [x0, z0, x1, z1], (t, k) => k !== 'n' && !!t.building && t.building !== 'no'), size = (t: Tags, k: string) => Number.parseFloat(t[k] ?? '');
  return [...found.ways.filter((w) => w.closed).map((w) => ({ tags: w.tags, rings: [w.pts.slice(0, -2)] })), ...found.areas].filter((a) => (a.rings[0]?.length ?? 0) > 5).map(({ tags: t, rings }) => {
    for (const r of rings) for (let i = 1; i < r.length; i += 2) r[i] = r[i]! + NORTH; const b = boxOf(rings[0]!), area = areaOf(rings[0]!);
    return { h: size(t, 'height') || size(t, 'building:levels') * 3.1 + 1 || (/garage|shed|carport|roof/.test(t.building!) ? 3 : /apartments|hotel|office/.test(t.building!) ? 14 : area < 420 ? (MTL ? 9 /* most stand in rows of three storeys */ : 6.4) : MTL ? 9 : 7.5), rings, x: (b[0]! + b[2]!) / 2, z: (b[1]! + b[3]!) / 2, area, box: b };
  });
}
const extra = MTL ? mapped(FAR) : AROUND.bare ? mapped(AROUND.bare) : []; if (extra.length) log(`${extra.length} buildings beyond the city limits`);

// ---- who stands where: metre squares -------------------------------------------------------------------------------
const GW = FAR[2] - FAR[0] + 400, GH = FAR[3] - FAR[1] + 400, GX = FAR[0] - 200, GZ = FAR[1] - 200, owner = new Uint8Array(GW * GH);
/** Even-odd fill at the middles of the squares. */
function fill(rings: number[][], each: (k: number) => void): void {
  let a = 1e9, b = -1e9; for (const r of rings) for (let i = 1; i < r.length; i += 2) { a = Math.min(a, r[i]!); b = Math.max(b, r[i]!); } const cr: number[] = [];
  for (let j = Math.max(0, Math.floor(a - GZ)); j <= Math.min(GH - 1, Math.ceil(b - GZ)); j++) { const z = GZ + j + 0.5; cr.length = 0; for (const r of rings) for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) if (r[i + 1]! > z !== r[k + 1]! > z) cr.push(r[i]! + ((z - r[i + 1]!) * (r[k]! - r[i]!)) / (r[k + 1]! - r[i + 1]!)); cr.sort((p, q) => p - q);
    for (let q = 0; q + 1 < cr.length; q += 2) for (let i = Math.max(0, Math.ceil(cr[q]! - GX - 0.5)); i <= Math.min(GW - 1, Math.floor(cr[q + 1]! - GX - 0.5)); i++) each(j * GW + i); }
}
const file = async <T>(n: string) => JSON.parse(await Bun.file(baked(n)).text()) as T;
{
  const [near, far, port] = await Promise.all([file<{ buildings: { outer: number[]; y0: number }[] }>('buildings.json'), file<{ blocks: { outer: number[] }[] }>('horizon.json'), file<{ buildings: number[][] }>('harbour.json')]), mark = (k: number) => { owner[k] = 1; };
  for (const b of near.buildings) if (b.y0 < 1) fill([b.outer], mark); for (const b of far.blocks) fill([b.outer], mark);
  for (const b of port.buildings) { const x = b[2]! / 10, z = b[3]! / 10, r = [x, z]; for (let i = 4; i < b.length; i += 2) r.push(x + b[i]! / 10, z + b[i + 1]! / 10); fill([r], mark); }
}

// ---- outlines into boxes -------------------------------------------------------------------------------------------
type Rect = [u0: number, v0: number, u1: number, v1: number];
/** Direction most walls run in, 0 .. 90 degrees. */
function lie(rings: number[][]): number { let s = 0, c = 0; for (const r of rings) for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, dx = r[j]! - r[i]!, dz = r[j + 1]! - r[i + 1]!, l = Math.hypot(dx, dz); if (l < 0.05) continue; const a = Math.atan2(dz, dx) * 4; s += Math.sin(a) * l; c += Math.cos(a) * l; } const a = Math.atan2(s, c) / 4; return a < 0 ? a + Math.PI / 2 : a; }
/** The largest rectangles that fit, one after the other, in the frame turned by `a` about (x, z). */
function cut(p: Part, a: number, most: number, free: boolean): Rect[] {
  const c = Math.cos(a), s = Math.sin(a), step = p.area < 900 ? 0.4 : p.area < 6000 ? 0.8 : 1.6, loc = p.rings.map((r) => { const o: number[] = []; for (let i = 0; i < r.length; i += 2) { const x = r[i]! - p.x, z = r[i + 1]! - p.z; o.push(x * c + z * s, z * c - x * s); } return o; }), b = boxOf(loc[0]!);
  const w = Math.max(1, Math.round((b[2]! - b[0]!) / step)), h = Math.max(1, Math.round((b[3]! - b[1]!) / step)), du = (b[2]! - b[0]!) / w, dv = (b[3]! - b[1]!) / h, m = new Uint8Array(w * h), cr: number[] = []; let left = 0;
  for (let j = 0; j < h; j++) { const v = b[1]! + (j + 0.5) * dv; cr.length = 0; for (const r of loc) for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) if (r[i + 1]! > v !== r[k + 1]! > v) cr.push(r[i]! + ((v - r[i + 1]!) * (r[k]! - r[i]!)) / (r[k + 1]! - r[i + 1]!)); cr.sort((x, y) => x - y);
    for (let q = 0; q + 1 < cr.length; q += 2) for (let i = Math.max(0, Math.ceil((cr[q]! - b[0]!) / du - 0.5)); i <= Math.min(w - 1, Math.floor((cr[q + 1]! - b[0]!) / du - 0.5)); i++) {
      if (!free) { const u = b[0]! + (i + 0.5) * du, k = Math.floor(p.z + u * s + v * c - GZ) * GW + Math.floor(p.x + u * c - v * s - GX); if (owner[k]) continue; } m[j * w + i] = 1; left++; } }
  const all = left, out: Rect[] = [], tall = new Int32Array(w + 1), st = new Int32Array(w + 2);
  while (out.length < most && left > all * 0.05) {
    let best = 0, r: number[] = []; tall.fill(0);
    for (let j = 0; j < h; j++) { let n = 0; for (let i = 0; i <= w; i++) { const t = (tall[i] = i < w && m[j * w + i] ? tall[i]! + 1 : 0); while (n && tall[st[n - 1]!]! >= t) { const q = tall[st[--n]!]!, i0 = n ? st[n - 1]! + 1 : 0, area = q * (i - i0); if (area > best) { best = area; r = [i0, j - q + 1, i, j + 1]; } } st[n++] = i; } }
    const wide = (r[2]! - r[0]!) * du, deep = (r[3]! - r[1]!) * dv; if (best * du * dv < Math.max(4.5, p.area * 0.03) || (out.length && Math.min(wide, deep) < 1.2)) break;
    out.push([b[0]! + r[0]! * du, b[1]! + r[1]! * dv, b[0]! + r[2]! * du, b[1]! + r[3]! * dv]); left -= best; for (let j = r[1]!; j < r[3]!; j++) m.fill(0, j * w + r[0]!, j * w + r[2]!);
  }
  return out;
}

const ROOF = { Flat: 0, Gable: 1, Hip: 2, Lean: 3 } as const, KIND = { House: 0, Shop: 1, Block: 2, Hall: 3, Shed: 4 } as const;
/** `front`: the side that faces the street, 0 +u, 1 -u, 2 +v, 3 -v; ridges run along u. `next`: belongs to the same building as the box before it. */
interface Box { x: number; z: number; hu: number; hv: number; a: number; eaves: number; rise: number; roof: number; front: number; kind: number; next: boolean }
const boxes: Box[][] = [];
/** Adds a rectangle of the frame (x, z, a); `turn` lays the ridge across it. */
function put(to: Box[], p: Part, a: number, r: Rect, eaves: number, rise: number, roof: number, front: number, kind: number, turn = false): void {
  const u = (r[0] + r[2]) / 2, v = (r[1] + r[3]) / 2, c = Math.cos(a), s = Math.sin(a); let hu = (r[2] - r[0]) / 2, hv = (r[3] - r[1]) / 2, f = front, b = a;
  if (turn) { [hu, hv] = [hv, hu]; b += Math.PI / 2; f = [3, 2, 0, 1][front]!; } if (b >= Math.PI) { b -= Math.PI; f ^= 1; }
  to.push({ x: p.x + u * c - v * s, z: p.z + u * s + v * c, hu, hv, a: b, eaves: Math.max(2.2, eaves), rise: roof === ROOF.Flat ? 0 : rise, roof, front: f, kind, next: to.length > 0 });
}
/** Splits a rectangle into `n` equal pieces side by side along the street. */
const slices = (r: Rect, n: number, alongV: boolean): Rect[] => Array.from({ length: n }, (_, i) => { const t0 = i / n, t1 = (i + 1) / n; return alongV ? [r[0], r[1] + (r[3] - r[1]) * t0, r[2], r[1] + (r[3] - r[1]) * t1] : [r[0] + (r[2] - r[0]) * t0, r[1], r[0] + (r[2] - r[0]) * t1, r[3]]; });

const tally: Record<string, number> = {}, count = (k: string) => { tally[k] = (tally[k] ?? 0) + 1; };
for (const p of [parts, extra].flatMap((l) => l.sort((a, b) => b.h - a.h || b.area - a.area))) {
  const out = Math.max(WORLD.minX - p.x, p.x - WORLD.maxX, WORLD.minZ - p.z, p.z - WORLD.maxZ); const remote = !within(BOX, p.x, p.z); if (out < MARGIN || p.h < 1.8 || p.area < 9 || (remote && (p.area < 420 || p.h < 5) && p.h < 11) || (!DOWNTOWN && ((out > 4200 && p.h < 25) || p.h > 400 /* the CN Tower has a shape of its own, see src/render/water/works.ts */))) { count('left out'); continue; }
  let cells = 0, taken = 0; fill([p.rings[0]!], (k) => { cells++; if (owner[k]) taken++; }); if (taken > cells * 0.55) { count('stands already'); continue; }
  const a = lie(p.rings), t = tagsAt(p.x, p.z), b = t?.building ?? '', road = street(p.x, p.z, 90), use = useAt(p.x, p.z), seed = hash(Math.round(p.x * 2), Math.round(p.z * 2)), rnd = (k: number) => share(seed, k);
  // a shop stands right at the pavement of a busy street
  let near = 1e9; if (road && p.h > 3.6 && p.h < 15 && p.area < 1500) for (let i = 0; i < p.rings[0]!.length; i += 2) { const q = street(p.rings[0]![i]!, p.rings[0]![i + 1]!, 24, (l) => l.kind === 1); if (q) near = Math.min(near, q.d - q.line.w / 2); }
  const homely = /house|detached|terrace|residential|bungalow/.test(b), kind = p.area < 48 && p.h < 4.6 && !homely ? KIND.Shed : /garage|shed|outbuilding|carport/.test(b) && p.area < 160 ? KIND.Shed : /industrial|warehouse|hangar|school|church|hospital|university|college|public|civic|transportation|train|service|supermarket|sports|stadium|roof|parking/.test(b) ? (p.h > 13 && p.area > 300 ? KIND.Block : KIND.Hall) : /apartments|office|hotel|dormitory/.test(b) && p.area > 260 ? KIND.Block
    : near < 5.5 && !homely ? KIND.Shop : /retail|commercial/.test(b) ? KIND.Shop : p.h > 12.5 ? (p.area < 220 && p.h < 17 ? KIND.House : KIND.Block) : homely || (p.area < 520 && use !== 9) ? KIND.House : p.area < 2600 && use === 7 && p.h < 11 && p.rings[0]!.length > 40 ? KIND.House /* a long terrace */ : p.area < 520 && p.h > 9 ? KIND.Block : KIND.Hall;
  const rects = cut(p, a, remote ? 3 : kind === KIND.House ? (p.area > 420 ? 12 : 5) : kind === KIND.Shed ? 1 : p.area < 700 ? 5 : 9, taken < cells * 0.1); if (!rects.length) { count('too thin'); continue; } fill([p.rings[0]!], (k) => { owner[k] ||= 2; });
  // which side looks at the street
  const c = Math.cos(a), s = Math.sin(a), du = road ? road.dx * c + road.dz * s : 0, dv = road ? road.dz * c - road.dx * s : 1, front = Math.abs(du) > Math.abs(dv) ? (du > 0 ? 0 : 1) : dv > 0 ? 2 : 3, along = front < 2 /* the street runs along v */, list: Box[] = [], block = road ? hash(road.line.id, front < 2 ? 1 : 2) : seed;
  count(Object.keys(KIND)[kind]!);
  if (remote) rects.forEach((r) => put(list, p, a, r, p.h, 0, ROOF.Flat, front, kind === KIND.House || kind === KIND.Shed ? KIND.Hall : kind));
  else if (kind === KIND.House) {
    /** Houses in one row were built together, mostly. */ const style = share(rnd(1) < 0.78 ? block : seed, 77);
    rects.forEach((r, i) => {
      const wide = along ? r[3] - r[1] : r[2] - r[0], deep = along ? r[2] - r[0] : r[3] - r[1], main = i === 0 || (wide > 7.5 && deep > 7 && p.area > 420), before = !main && (front === 0 ? r[0] >= rects[0]![2] - 0.9 : front === 1 ? r[2] <= rects[0]![0] + 0.9 : front === 2 ? r[1] >= rects[0]![3] - 0.9 : r[3] <= rects[0]![1] + 0.9);
      if (!main) { // porch in front, kitchen wing at the back
        if (before && Math.min(wide, deep) < 3.4) put(list, p, a, r, clamp(p.h * 0.38, 2.7, 3.5), 0.5, ROOF.Lean, front, kind);
        else { const low = rnd(20 + i) < 0.28, e = low ? 3.4 : clamp(p.h * (0.74 + 0.2 * rnd(30 + i)), 2.8, 11); put(list, p, a, r, e, clamp(Math.min(wide, deep) * 0.3, 0.6, 2.2), rnd(40 + i) < 0.5 ? ROOF.Flat : ROOF.Hip, front, kind, (r[3] - r[1] > r[2] - r[0])); } return;
      }
      const units = wide < 8.8 ? 1 : wide < 15 ? 2 : Math.round(wide / 5.8);
      if (p.h < 4.8 && units < 3) { const q = clamp(Math.min(wide, deep) * 0.26, 1.2, 2.6); put(list, p, a, r, Math.max(2.5, p.h - q * 0.4), q, style < 0.6 ? ROOF.Hip : ROOF.Gable, front, kind, r[3] - r[1] > r[2] - r[0]); } // a bungalow
      else if (style < 0.36 && units < 3) { const q = clamp(Math.min(wide, deep) * (0.3 + 0.08 * rnd(3)), 1.8, 4); put(list, p, a, r, p.h * 1.05 - q * 0.42, q, ROOF.Hip, front, kind, r[3] - r[1] > r[2] - r[0]); }
      else if (style < 0.68) for (const [k, q] of slices(r, units, along).entries()) { const w = wide / units, up = clamp(w * (0.44 + 0.1 * share(block, 5)), 1.6, 4.4); put(list, p, a, q, p.h * 1.04 - up * 0.45 + (rnd(50 + k) - 0.5) * 0.5, up, ROOF.Gable, front, kind, !along); } // every house its own gable
      else if (style < 0.86) { const up = clamp(deep * 0.29, 1.8, 3.8); put(list, p, a, r, p.h * 1.05 - up * 0.45, up, ROOF.Gable, front, kind, along); } // one ridge along the street
      else for (const [k, q] of slices(r, units, along).entries()) put(list, p, a, q, p.h * 1.02 + (rnd(60 + k) - 0.5) * 0.6, 0, ROOF.Flat, front, kind);
    });
  } else if (kind === KIND.Shop) rects.forEach((r, i) => { const wide = along ? r[3] - r[1] : r[2] - r[0], units = i ? 1 : Math.max(1, Math.round(wide / 6.4)); if (i) put(list, p, a, r, p.h * (0.6 + 0.35 * rnd(20 + i)), 0, ROOF.Flat, front, kind); else for (const [k, q] of slices(r, p.area < 1300 ? units : 1, along).entries()) put(list, p, a, q, p.h * 1.05 + (units > 1 ? (rnd(60 + k) - 0.5) * 1.3 : 0), 0, ROOF.Flat, front, kind); });
  else if (kind === KIND.Shed) put(list, p, a, rects[0]!, clamp(p.h, 2.3, 4) - 0.3, 0.9, rnd(1) < 0.6 ? ROOF.Flat : ROOF.Gable, front, kind, rects[0]![3] - rects[0]![1] > rects[0]![2] - rects[0]![0]);
  else { const nave = /church/.test(b) && p.h > 6; rects.forEach((r, i) => { const long = r[2] - r[0] > r[3] - r[1]; if (nave && !i) { const up = clamp(Math.min(r[2] - r[0], r[3] - r[1]) * 0.42, 2, 7); put(list, p, a, r, p.h - up * 0.4, up, ROOF.Gable, front, kind, !long); } else put(list, p, a, r, nave ? p.h * 0.7 : p.h, 0, ROOF.Flat, front, kind); }); }
  boxes.push(list);
}
// the survey has no eye for garages; the map knows those along the lanes
for (const w of osm.ways) {
  if (!w.closed || !/^(garage|garages|shed|outbuilding|carport)$/.test(w.tags.building ?? '')) continue; const r = w.pts.slice(0, -2), area = areaOf(r), b = boxOf(r), x = (b[0]! + b[2]!) / 2, z = (b[1]! + b[3]!) / 2; if (r.length < 6 || area < 11 || area > 400 || !within(BOX, x, z) || Math.max(WORLD.minX - x, x - WORLD.maxX, WORLD.minZ - z, z - WORLD.maxZ) < MARGIN) continue;
  let cells = 0, taken = 0; fill([r], (k) => { cells++; if (owner[k]) taken++; }); if (!cells || taken > cells * 0.2) continue; const p: Part = { h: 3, rings: [r], x, z, area, box: b }, a = lie(p.rings), rect = cut(p, a, 1, true)[0]; if (!rect) continue; fill([r], (k) => { owner[k] = 2; });
  const long = rect[2] - rect[0] > rect[3] - rect[1], t = share(Math.round(x * 2), Math.round(z * 2)), list: Box[] = []; put(list, p, a, rect, 2.4 + 0.5 * t, 1, share(Math.round(x), Math.round(z), 3) < 0.55 ? ROOF.Flat : ROOF.Gable, 0, KIND.Shed, !long); boxes.push(list); count('Garage');
}
const total = boxes.reduce((n, l) => n + l.length, 0); log(`${boxes.length} buildings, ${total} boxes; ${Object.entries(tally).map(([k, v]) => `${k} ${v}`).join(', ')}`);

// ---- the file: numbers of one sort together, low bytes before high bytes, all of it gzipped ------------------------
/** Boxes come in squares of 256 m, so that neighbours in the city are neighbours in the file. */
const CELL = 256, cell = (l: Box[]) => Math.floor(l[0]!.z / CELL) * 1000 + Math.floor(l[0]!.x / CELL); boxes.sort((a, b) => cell(a) - cell(b) || a[0]!.x - b[0]!.x);
/** Steps of 20 cm in 16 bits reach 6.5 km. Around the other sheets there are towers farther off, up to 13 km: these come last, in steps of 40 cm, and the head says how many come before them. */
const close = DOWNTOWN ? boxes : boxes.filter((l) => within(BOX, l[0]!.x, l[0]!.z)), dense = close.reduce((n, l) => n + l.length, 0); if (!DOWNTOWN) boxes.splice(0, boxes.length, ...close, ...boxes.filter((l) => !within(BOX, l[0]!.x, l[0]!.z)));
const flat = boxes.flat(), planes: Uint8Array[] = [], bytes = (v: number[]) => { planes.push(Uint8Array.from(v, (q) => clamp(Math.round(q), 0, 255))); }, words = (v: number[]) => { const w = v.map((q) => Math.round(q) & 0xffff); planes.push(Uint8Array.from(w, (q) => q & 255), Uint8Array.from(w, (q) => q >> 8)); };
words(flat.map((b, i) => b.x * (i < dense ? 5 : 2.5))); words(flat.map((b, i) => b.z * (i < dense ? 5 : 2.5))); words(flat.map((b) => b.hu * 10)); words(flat.map((b) => b.hv * 10)); bytes(flat.map((b) => (b.a / Math.PI) * 256 > 255.5 ? 0 : (b.a / Math.PI) * 256)); words(flat.map((b) => b.eaves * 10)); bytes(flat.map((b) => b.rise * 20)); bytes(flat.map((b) => b.roof | (b.front << 2) | (b.kind << 4) | (b.next ? 128 : 0)));
/** Streets that leave the part whose ground is modelled; points in quarter metres, each relative to the one before. */
const RIM = 60, outside = (x: number, z: number) => x < WORLD.minX - RIM || x > WORLD.maxX + RIM || z < WORLD.minZ - RIM || z > WORLD.maxZ + RIM, thin = (p: number[], tol: number): number[] => { const n = p.length / 2; if (n < 3) return p; const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1; const go = (a: number, b: number) => { let far = tol, at = -1; const dx = p[b * 2]! - p[a * 2]!, dz = p[b * 2 + 1]! - p[a * 2 + 1]!, l = Math.hypot(dx, dz) || 1; for (let i = a + 1; i < b; i++) { const d = Math.abs((p[i * 2]! - p[a * 2]!) * dz - (p[i * 2 + 1]! - p[a * 2 + 1]!) * dx) / l; if (d > far) { far = d; at = i; } } if (at > 0) { keep[at] = 1; go(a, at); go(at, b); } }; go(0, n - 1); const o: number[] = []; for (let i = 0; i < n; i++) if (keep[i]) o.push(p[i * 2]!, p[i * 2 + 1]!); return o; };
const roads = lines.filter((l) => l.pts.some((v, i) => i % 2 === 0 && outside(v, l.pts[i + 1]!))).flatMap((l) => { const p = thin(l.pts, 0.5).map((v) => Math.round(v * 4)), o: { w: number; kind: number; p: number[] }[] = []; for (let i = 0; i < p.length - 2; i += 400) o.push({ w: l.w, kind: l.kind, p: p.slice(i, i + 402) }); return o; });
bytes(roads.map((r) => (Math.round(r.w * 2) << 2) | r.kind)); bytes(roads.map((r) => r.p.length / 2)); const steps = roads.flatMap((r) => r.p.map((v, i) => (i < 2 ? v : v - r.p[i - 2]!))); words(steps);
if (steps.some((v) => Math.abs(v) > 32767)) throw new Error('a street lies too far away for 16 bits');
const head = new Uint32Array([0x4e574f54, DOWNTOWN ? 1 : 2, flat.length, roads.length, steps.length, ...(DOWNTOWN ? [] : [dense])]), body = new Uint8Array(head.byteLength + planes.reduce((n, q) => n + q.length, 0)); body.set(new Uint8Array(head.buffer)); let o = head.byteLength; for (const q of planes) { body.set(q, o); o += q.length; }
const packed = Bun.gzipSync(body, { level: 9 }); await Bun.write(`${OUT}/town.bin`, packed); log(`${roads.length} streets with ${steps.length / 2} points; ${(body.length / 1024).toFixed(0)} KB, packed ${(packed.length / 1024).toFixed(0)} KB`);
if (process.argv.includes('--dump')) await Bun.write(process.argv[process.argv.indexOf('--dump') + 1]!, JSON.stringify({ boxes: flat, roads }));
