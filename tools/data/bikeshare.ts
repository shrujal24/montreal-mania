/**
 * Bike share stations where they really are, with their real number of docks: takes the docks that streets.ts strews along the kerbs out of
 * streets.json and puts whole stations in (src/models/props/station.ts): rows of steel plates with docks, some of them empty, a pay column and a
 * map panel. Nothing else in the file changes.
 *
 *   bun tools/data/bikeshare.ts [--again] [--dry] [--out /abs/streets.json]     after ramp-clear.ts and buildings.ts, before tram-room.ts: whatever is placed
 *                                                                              later sees the stations. Does nothing the second time, unless --again.
 *   bun tools/data/bikeshare.ts --fetch                                        renews the list bikeshare.tsv
 *
 * The points on the list are a few metres off. A row stands along the kerb closest to its point, at most SHIFT metres further along; in a parking lane
 * where the point lies in one; and in squares, away from any kerb, at the point itself. What does not fit gets shorter by whole plates or is left out.
 */
import { join } from 'node:path';
import { rng } from '../../src/core/geo.ts';
import type { StreetsFile } from '../../src/shared/city-types.ts';
import { toWorld, WORLD } from '../../src/shared/geo-ref.ts';
import { F } from '../../src/sim/lanes.ts';
import { layRoads } from '../../src/sim/prebuilt.ts';
import { Signals } from '../../src/sim/signals.ts';
import { Walk } from '../../src/sim/walk.ts';
import { flags } from '../lib/browser.ts';
import { loadSite } from './extras/site.ts';
import { Field, PointGrid, polysToSet, project, r3, yawOf } from './streets-geom.ts';
import { baked, listFor } from '../lib/where.ts';
import { SHEET } from '../../src/shared/sheets.ts';

const LIST = listFor(join(import.meta.dir, 'bikeshare')), PATH = baked('streets.json'), { f } = flags(), OURS = /^bike_(share|ebike|dock|kiosk|map|smart)$/;

// ---- the list ----
if (f.fetch) {
  const MTL = SHEET.id === 'montreal', url = MTL ? 'https://gbfs.velobixi.com/gbfs/en/station_information.json' : 'https://tor.publicbikesystem.net/ube/gbfs/v1/en/station_information', get = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; open-data-client)' } }); if (!get.ok) throw new Error(`${url}: ${get.status}`);
  const rows = ((await get.json()) as { data: { stations: { station_id: string; name: string; lat: number; lon: number; capacity: number; physical_configuration?: string }[] } }).data.stations.filter((s) => { const [x, z] = toWorld(s.lat, s.lon); return x > WORLD.minX && x < WORLD.maxX && z > WORLD.minZ && z < WORLD.maxZ; });
  const line = (s: (typeof rows)[0]) => [s.station_id, s.name.replace(/\s+/g, ' ').replace(/ ?- ?SMART ?$/, '').trim(), s.lat.toFixed(6), s.lon.toFixed(6), s.capacity, /^SMART/.test(s.physical_configuration ?? 'SMART') ? 'panel' : 'kiosk'].join('\t');
  if (MTL) for (const s of rows) { s.name = s.name.replace(/ ?\(.*\)$/, ''); s.physical_configuration = 'KIOSK'; }
  await Bun.write(LIST, `# ${MTL ? 'BIXI Montréal' : 'Bike Share Toronto'} stations on the map: number, name, latitude, longitude, docks, and whether a pay column stands there or only a panel. Made by tools/data/bikeshare.ts --fetch. ${MTL ? 'BIXI open data (GBFS), see docs/montreal.md' : 'Contains information licensed under the Open Government Licence – Toronto, see docs/credits/vehicles.md'}\n${rows.sort((a, b) => Number(a.station_id) - Number(b.station_id)).map(line).join('\n')}\n`);
  console.log(`${rows.length} stations with ${rows.reduce((n, s) => n + s.capacity, 0)} docks`); process.exit(0);
}
interface Station { id: number; name: string; x: number; z: number; docks: number; kiosk: boolean }
const stations = (await Bun.file(LIST).text()).split('\n').filter((l) => l && l[0] !== '#').map((l): Station => { const [id, name, lat, lon, docks, kind] = l.split('\t') as [string, string, string, string, string, string], [x, z] = toWorld(Number(lat), Number(lon)); return { id: Number(id), name, x, z, docks: Number(docks), kiosk: kind === 'kiosk' }; });

// ---- the ground ----
const streets = (await Bun.file(PATH).json()) as StreetsFile, old = streets.furniture.filter((q) => OURS.test(q[0]));
if (old.some((q) => q[0] !== 'bike_share') && !f.again) { console.log('the stations are there already'); process.exit(0); }
/** Metres: a slot on its plate, the plate under the map panel, plates of four slots. */
const SLOT = 0.75, END = 0.5, UNIT = 4;
/** Of a row, seen from the edge of the plate at the street: middle of the docks, middle of a bike, its rear tyre. */
const DOCK = 0.4, BIKE = 0.93, DEEP = 1.83;
/** The strip before the docks that nobody walks in either, see src/sim/walk.ts. */
const FRONT = 1.35;
/** Between kerb and plate: at the edge, or behind the row of trees and lamps where the pavement is wide. */
const KERBS = [0.32, 1.25, 1.9];
/** Free to walk behind the bikes; how far along a kerb a row may stand from its point; how far a bend may carry the kerb away from a plate, and turn from plate to plate. */
const WALK = 1.5, SHIFT = 12, SAG = 0.12, TURN = 0.11;
/** Width of a parking lane, as in src/sim/lanes.ts. */
const LANE = 2.3;
const site = await loadSite({ signs: false }), { road, land, grass, solid, pool, paths, crossing } = site, was = new Set(old.map((q) => `${q[1]},${q[2]}`)), trail = Field.lines((streets as StreetsFile & { trails?: number[][] }).trails ?? []);
const stops = new PointGrid<number>(16); for (const q of streets.stops) if (q.kind !== 'subway') stops.add(q.x, q.z, q.kind === 'streetcar' ? 13 : 8);
const own = new PointGrid<number>(4);
/** The simulation without the stations: its lanes, and how far to both sides of each footpath people can use the ground. */
const bare: StreetsFile = { ...streets, furniture: streets.furniture.filter((q) => !OURS.test(q[0])) }, { net } = layRoads(bare), walk = new Walk(bare, net, new Signals(bare, net, 1), site.buildings.filter((b) => b.y0 < 2.1 && b.y1 > 0.6).map((b) => b.outer));
const lanes = new PointGrid<number>(4); for (let i = 0; i < net.n; i++) if (!(net.flag[i]! & F.Elevated)) for (let k = net.p0[i]!; k < net.p0[i]! + net.pn[i]!; k++) lanes.add(net.X[k]!, net.Z[k]!, net.flag[i]! & F.Bike ? 0.5 : net.flag[i]! & F.Tram ? 1.65 : 1.2);
const ways = new PointGrid<number>(6); for (let e = 0; e < walk.nE; e++) if (walk.kind[e] !== 1 && !walk.shut[e]) for (let u = 0, L = walk.len[e]!; u <= L; u += 3) ways.add(walk.X[walk.A[e]!]! + walk.ux[e]! * u, walk.Z[walk.A[e]!]! + walk.uz[e]! * u, e);
/** What rows take from the footpaths already, across each. */
const taken = new Map<number, [number, number][]>();

/** A piece of a row: its corner at the street side, along the row, and away from the street. */
interface Plate { x: number; z: number; ux: number; uz: number; nx: number; nz: number; w: number }
/** Nothing stands in the rectangle a0…a1 along a plate and b0…b1 away from the street. */
const empty = (p: Plate, a0: number, a1: number, b0: number, b1: number): boolean => {
  const am = (a0 + a1) / 2, bm = (b0 + b1) / 2, x = p.x + p.ux * am + p.nx * bm, z = p.z + p.uz * am + p.nz * bm, R = Math.hypot(a1 - a0, b1 - b0) / 2;
  const hit = (q: { x: number; z: number }, r: number, side = r): boolean => { const a = Math.max(0, Math.abs((q.x - x) * p.ux + (q.z - z) * p.uz) - (a1 - a0) / 2), b = Math.max(0, Math.abs((q.x - x) * p.nx + (q.z - z) * p.nz) - (b1 - b0) / 2); return side === r ? Math.hypot(a, b) < r : a < r && b < side; };
  for (const q of site.used.within(x, z, R + 4.2)) if (!was.has(`${q.x},${q.z}`) && hit(q, q.v)) return false;
  for (const q of own.within(x, z, R + 3)) if (hit(q, q.v)) return false;
  for (const q of stops.within(x, z, R + 13)) if (hit(q, q.v, 1.5)) return false; // people get in and out there
  for (const q of crossing.within(x, z, R + 2.5)) if (hit(q, 2)) return false;
  return true;
};
/** Every spot of that rectangle, half a metre apart. */
const every = (p: Plate, a0: number, a1: number, b0: number, b1: number, ok: (x: number, z: number) => boolean): boolean => { const n = Math.max(1, Math.ceil((a1 - a0) / 0.5)), m = Math.max(1, Math.ceil((b1 - b0) / 0.5)); for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { const a = a0 + ((a1 - a0) * i) / n, b = b0 + ((b1 - b0) * j) / m; if (!ok(p.x + p.ux * a + p.nx * b, p.z + p.uz * a + p.nz * b)) return false; } return true; };
const open = (x: number, z: number): boolean => land.inside(x, z) && !road.inside(x, z) && !solid.inside(x, z) && !pool.inside(x, z);
/** Ground a plate may lie on: no lawn, no car park. */
const lots = new Field(polysToSet(streets.lot)), firm = (x: number, z: number): boolean => open(x, z) && !grass.inside(x, z) && !lots.inside(x, z);
/** Paths that lead across the row, from the street to a door say, stay free. */
const across = (p: Plate, b0: number, b1: number): boolean => { for (let a = 0; a <= p.w; a += 0.375) if (paths.crosses(p.x + p.ux * a + p.nx * b0, p.z + p.uz * a + p.nz * b0, p.x + p.ux * a + p.nx * b1, p.z + p.uz * a + p.nz * b1)) { const x = p.x + p.ux * a, z = p.z + p.uz * a; for (let b = b0; b <= b1; b += 0.25) { const q = paths.near(x + p.nx * b, z + p.nz * b, 0.2); if (q.seg < 0) continue; const s = paths.seg, i = q.seg * 4, dx = s[i + 2]! - s[i]!, dz = s[i + 3]! - s[i + 1]!, l = Math.hypot(dx, dz) || 1; if (Math.abs(dx * p.nx + dz * p.nz) / l > 0.6 && l > 1) return true; } } return false; };

/** Footpaths beside or under a plate, and what it takes from each: seen along the path, with half a person's width around it. */
const takes = (p: Plate, off: number): [number, [number, number]][] => {
  const seen = new Set<number>(), out: [number, [number, number]][] = [];
  for (const { v: e } of ways.within(p.x + (p.ux * p.w) / 2 + p.nx * (off + DEEP / 2), p.z + (p.uz * p.w) / 2 + p.nz * (off + DEEP / 2), p.w / 2 + 6)) {
    if (seen.has(e)) continue; seen.add(e); let s0 = 1e9, s1 = -1e9, l0 = 1e9, l1 = -1e9; const X = walk.X[walk.A[e]!]!, Z = walk.Z[walk.A[e]!]!, ux = walk.ux[e]!, uz = walk.uz[e]!;
    for (const a of [-0.5, p.w + 0.5]) for (const b of [off - FRONT, off + DEEP]) { const x = p.x + p.ux * a + p.nx * b - X, z = p.z + p.uz * a + p.nz * b - Z, s = x * ux + z * uz, l = z * ux - x * uz; s0 = Math.min(s0, s); s1 = Math.max(s1, s); l0 = Math.min(l0, l); l1 = Math.max(l1, l); }
    if (s1 > 0 && s0 < walk.len[e]! && l1 + 0.35 > walk.lo[e]! && l0 - 0.35 < walk.hi[e]!) out.push([e, [l0 - 0.35, l1 + 0.35]]);
  }
  return out;
};
/** With these plates down, people still get past on every footpath, or no worse than before. */
const walkable = (plates: Plate[], off: number): boolean => { const all = new Map<number, [number, number][]>(); for (const p of plates) for (const [e, q] of takes(p, off)) all.set(e, [...(all.get(e) ?? taken.get(e) ?? []), q]); for (const [e, l] of all) if (walk.gap(e, l) < Math.min(0.5, walk.gap(e, taken.get(e)))) return false; return true; };
/** The same for one plate, and nobody drives or cycles over it. */
const passable = (p: Plate, off: number): boolean => {
  const x = p.x + (p.ux * p.w) / 2 + p.nx * (off + DEEP / 2), z = p.z + (p.uz * p.w) / 2 + p.nz * (off + DEEP / 2);
  for (const q of lanes.within(x, z, p.w / 2 + 2.5)) if (Math.hypot(Math.max(0, Math.abs((q.x - x) * p.ux + (q.z - z) * p.uz) - p.w / 2), Math.max(0, Math.abs((q.x - x) * p.nx + (q.z - z) * p.nz) - DEEP / 2)) < q.v) return false;
  return walkable([p], off);
};
/** Clear of the cycle path along the harbour, which is up to 4 m wide. */
const noTrail = (p: Plate, off: number): boolean => { for (let a = 0; a <= p.w; a += p.w / 2) if (trail.near(p.x + p.ux * a + p.nx * (off + DEEP / 2), p.z + p.uz * a + p.nz * (off + DEEP / 2), DEEP / 2 + 2.2).d < Infinity) return false; return true; };

// ---- along kerbs ----
interface Kerb { p: number[]; s: number[]; L: number }
const kerbs = streets.road.flatMap((q) => [q.outer, ...(q.holes ?? [])]).map((r): Kerb => { const p = [...r, r[0]!, r[1]!], s = [0]; for (let i = 2; i < p.length; i += 2) s.push(s.at(-1)! + Math.hypot(p[i]! - p[i - 2]!, p[i + 1]! - p[i - 1]!)); return { p, s, L: s.at(-1)! }; });
const at = (k: Kerb, d: number): [number, number] => { d = ((d % k.L) + k.L) % k.L; let a = 0, b = k.s.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (k.s[m]! <= d) a = m; else b = m; } const t = (d - k.s[a]!) / (k.s[a + 1]! - k.s[a]! || 1); return [k.p[a * 2]! + (k.p[a * 2 + 2]! - k.p[a * 2]!) * t, k.p[a * 2 + 1]! + (k.p[a * 2 + 3]! - k.p[a * 2 + 1]!) * t]; };
/** The kerb closest to a point, and how far along it. */
const nearest = (x: number, z: number): { k: Kerb; d: number } => { let k = kerbs[0]!, d = 0, b = 1e9; for (const q of kerbs) { const p = project(q.p, x, z); if (p.d < b) { b = p.d; k = q; d = p.s; } } return { k, d }; };
/** A plate of width w whose edge is a chord of the kerb from d on, and where it ends; null where the kerb bends. */
const chord = (k: Kerb, d: number, w: number): { p: Plate; to: number } | null => {
  const [x, z] = at(k, d); let to = d + w; for (let i = 0; i < 5; i++) { const [a, b] = at(k, to); to += w - Math.hypot(a - x, b - z); } if (to - d > w * 1.02) return null;
  const [a, b] = at(k, to), ux = (a - x) / w, uz = (b - z) / w; for (let t = d + 0.25; t < to; t += 0.25) { const [q, r] = at(k, t); if (Math.abs((q - x) * uz - (r - z) * ux) > SAG) return null; }
  const m: [number, number] = [x + (ux * w) / 2, z + (uz * w) / 2], out = [1, -1].filter((s) => !road.inside(m[0] - uz * s * 0.4, m[1] + ux * s * 0.4) && road.inside(m[0] + uz * s * 0.4, m[1] - ux * s * 0.4)); return out.length === 1 ? { p: { x, z, ux, uz, nx: -uz * out[0]!, nz: ux * out[0]!, w }, to } : null;
};
const onPavement = (p: Plate, off: number): boolean => every(p, 0, p.w, 0.15, off + DEEP, firm) && every(p, 0, p.w, off + DEEP, off + DEEP + WALK, open) && empty(p, 0, p.w, off, off + DEEP + 0.9) && !across(p, off, off + DEEP) && noTrail(p, off) && passable(p, off);
/** Width of whatever lies between the kerb and the parking lane there, or -1 where nobody parks. */
const parking = (x: number, z: number): number => {
  let best = 99, off = -1; streets.edges.forEach((e, i) => { if (e.elev || e.cls === 'pedestrian') return; const q = project(e.pts, x, z); if (q.d >= best || q.d > e.width / 2 + 2) return; best = q.d; const mid = q.side > 0 ? net.layouts[i]!.parkR : net.layouts[i]!.parkL; off = Number.isNaN(mid) ? -1 : e.width / 2 - Math.abs(mid) - LANE / 2; });
  return off;
};
const inLane = (p: Plate, off: number): boolean => every(p, 0, p.w, -off - DEEP - 0.5, -0.15, (x, z) => road.inside(x, z)) && empty(p, 0, p.w, -off - DEEP - 0.3, -off - 0.1) && passable(p, -off - DEEP - 0.27);

/** Lay plates of the given widths along a kerb from d on; past whatever stands there, twice at most and by no more than 3 m. */
const lay = (k: Kerb, d: number, widths: number[], ok: (p: Plate) => boolean): { plates: Plate[]; from: number; to: number; gaps: number } | null => {
  const plates: Plate[] = []; let from = d, gaps = 0, gap = 0;
  for (const w of widths) {
    let c = chord(k, d, w), l = plates.at(-1);
    while (!c || !ok(c.p) || (l && !gap && l.ux * c.p.ux + l.uz * c.p.uz < Math.cos(TURN)) || (l && gap > 0 && gap < 0.45)) { if (!plates.length) return null; if (!gap && ++gaps > 2) return null; gap += 0.25; d += 0.25; if (gap > 3) return null; c = chord(k, d, w); }
    plates.push(c.p); d = c.to; gap = 0; l = c.p;
  }
  return { plates, from, to: d, gaps };
};
interface Found { plates: Plate[]; off: number; moved: number; score: number }
const search = (all: number, k: Kerb, d: number, off: number, ok: (p: Plate) => boolean, far = 0): Found | null => {
  let best: Found | null = null, top = -1e9; const known = new Map<string, boolean>(), free = (p: Plate): boolean => { const q = `${p.x.toFixed(2)},${p.z.toFixed(2)},${p.w}`; let v = known.get(q); if (v === undefined) known.set(q, (v = ok(p))); return v; };
  for (let n = all; n >= Math.min(all, 2 * UNIT); n -= n % UNIT || UNIT) {
    if (n - 3 <= top) break; const widths = [END, ...Array.from({ length: Math.ceil(n / UNIT) }, (_, i) => Math.min(UNIT, n - i * UNIT) * SLOT)], W = widths.reduce((a, b) => a + b, 0);
    for (let m = far ? W / 2 : 0; m <= SHIFT + far; m += 0.5) for (const g of m ? [m, -m] : [0]) for (const turn of [false, true]) { const l = lay(k, d + g - W / 2, turn ? widths.toReversed() : widths, free); if (!l) continue; const moved = Math.abs((l.from + l.to) / 2 - d); if (moved > SHIFT + far) continue; const score = n - moved * 0.3 - l.gaps * 1.5 - off; if (score > top && walkable(l.plates, off)) { top = score; best = { plates: turn ? l.plates.toReversed() : l.plates, off, moved, score }; } }
  }
  return best;
};

// ---- in squares ----
/** The longest row that stands free around the point, rather along the street or the walls than askew. */
const inSquare = (s: Station, all: number): Found | null => {
  const dirs: { a: number; off: number }[] = [], turn = (a: number, off: number): void => { for (const t of [0, 1]) { const b = (((a + (t * Math.PI) / 2) % Math.PI) + Math.PI) % Math.PI; if (!dirs.some((q) => Math.abs(Math.sin(q.a - b)) < 0.12)) dirs.push({ a: b, off }); } };
  const along = (seg: number[], i: number, off: number): void => { if (i >= 0) turn(Math.atan2(seg[i * 4 + 3]! - seg[i * 4 + 1]!, seg[i * 4 + 2]! - seg[i * 4]!), off); };
  // the straight pieces of the kerb to both sides, not the round corner between two streets
  const { k, d } = nearest(s.x, s.z); for (const g of [-5, -15, 5, -25, 15]) { const [x0, z0] = at(k, d + g), [x1, z1] = at(k, d + g + 10); if (Math.hypot(x1 - x0, z1 - z0) > 9.95) turn(Math.atan2(z1 - z0, x1 - x0), 0); }
  along(solid.seg, solid.near(s.x, s.z, 25).seg, 4); along(paths.seg, paths.near(s.x, s.z, 15).seg, 12); if (!dirs.length) turn(0, 0);
  const free = (p: Plate): boolean => every(p, -0.2, p.w + 0.2, -0.3, DEEP + 0.9, (x, z) => open(x, z) && paths.near(x, z, 0.35).d === Infinity) && every(p, 0, p.w, 0, DEEP, firm) && empty(p, 0, p.w, 0, DEEP) && noTrail(p, 0) && passable(p, 0);
  let best: Found | null = null, top = -1e9;
  for (let n = all; n >= Math.min(all, 2 * UNIT) && n > top; n -= n % UNIT || UNIT) for (const { a, off } of dirs) {
    const W = END + n * SLOT, ux = Math.cos(a), uz = Math.sin(a);
    spots: for (let r = 0; r <= SHIFT && n - off - r * 0.3 > top; r += 1) for (let i = 0; i < (r ? 12 : 1); i++) {
      const x = s.x + Math.cos((i * Math.PI) / 6) * r, z = s.z + Math.sin((i * Math.PI) / 6) * r, sides = [1, -1].map((q) => ({ q, d: paths.near(x - uz * q * 2, z + ux * q * 2, 20).d })).sort((p, q) => p.d - q.d); // the bikes come out on the side where people walk
      for (const { q } of sides) { const nx = -uz * q, nz = ux * q, p: Plate = { x: x - (ux * W) / 2 - nx, z: z - (uz * W) / 2 - nz, ux, uz, nx, nz, w: W }; if (!free(p)) continue; top = n - off - r * 0.3; best = { plates: [{ ...p, w: END }, { ...p, x: p.x + ux * END, z: p.z + uz * END, w: W - END }], off: 0, moved: r, score: top }; break spots; }
    }
  }
  return best;
};

// ---- stations ----
const out: StreetsFile['furniture'] = [], left: string[] = [], short: string[] = [], far: string[] = [], count = { pavement: 0, lane: 0, square: 0 }; let docks = 0, bikes = 0;
/** Put a row down; returns its docks. */
const build = ({ plates, off }: Found, kiosk: boolean, r: () => number, full: number): number => {
  const place = (id: string, p: Plate, a: number, b: number, yaw = yawOf(-p.nx, -p.nz)): void => { out.push([id, r3(p.x + p.ux * a + p.nx * (off + b)), r3(p.z + p.uz * a + p.nz * (off + b)), r3(yaw)]); };
  // the panel closes the row and shows its map to whoever comes along
  const end = plates[0]!, next = plates[1]!, sign = (next.x - end.x) * end.ux + (next.z - end.z) * end.uz > 0 ? -1 : 1; place(kiosk ? 'bike_map' : 'bike_smart', end, END / 2, DOCK, Math.atan2(-end.uz * sign, end.ux * sign));
  const slots = plates.slice(1).flatMap((p) => Array.from({ length: Math.round(p.w / SLOT) }, (_, i) => ({ p, a: (i + 0.5) * SLOT }))), pay = kiosk ? (sign < 0 ? 1 : slots.length - 2) : -1;
  slots.forEach(({ p, a }, i) => { if (i === pay) return place('bike_kiosk', p, a, DOCK); docks++; if (r() > full) return place('bike_dock', p, a, DOCK); bikes++; place(r() < 0.25 ? 'bike_ebike' : 'bike_share', p, a, BIKE); });
  for (const p of plates) for (const [e, q] of takes(p, off)) taken.set(e, [...(taken.get(e) ?? []), q]);
  for (const p of plates) for (let a = 0.4; a < p.w; a += 0.8) own.add(p.x + p.ux * a + p.nx * (off + DEEP / 2), p.z + p.uz * a + p.nz * (off + DEEP / 2), DEEP / 2 + WALK);
  return slots.length - (kiosk ? 1 : 0);
};
for (const s of stations.toSorted((a, b) => b.docks - a.docks || a.id - b.id)) {
  if (!s.docks) { left.push(`${s.name}: no docks on the list`); continue; }
  const near = road.near(s.x, s.z, 60), on = road.inside(s.x, s.z), wall = solid.inside(s.x, s.z), here = near.d === Infinity ? Infinity : on ? -near.d : near.d, all = s.docks + (s.kiosk ? 1 : 0), r = rng(s.id * 7919 + 13), full = 0.35 + 0.4 * r(); let row: Found | null = null, how: keyof typeof count = 'square', more: ((n: number, far: number) => Found | null) | null = null;
  if (here > 6 && !wall) { row = inSquare(s, all); more = (n) => inSquare(s, n); }
  if (!row && here <= 22) {
    const { k, d } = nearest(near.x, near.z), side = parking(near.x + (s.x - near.x) * 0.02, near.z + (s.z - near.z) * 0.02), lane = (n: number, far = 0): Found | null => (side >= 0 ? search(n, k, d, -side - DEEP - 0.27, (p) => inLane(p, side), far) : null);
    const walk = (n: number, far = 0): Found | null => { let q: Found | null = null; for (const off of KERBS) { const t = search(n, k, d, off, (p) => onPavement(p, off), far); if (t && (!q || t.score > q.score)) q = t; } return q; };
    for (const [f, name] of here < -1.2 ? ([[lane, 'lane'], [walk, 'pavement']] as const) : ([[walk, 'pavement'], [lane, 'lane']] as const)) { if (f === lane && here > 2.5) continue; row = f(all); if (row) { how = name; more = f; break; } }
  }
  if (!row) { left.push(`${s.name} (${s.docks} docks, ${wall ? 'inside a building' : here < 0 ? `${(-here).toFixed(1)} m into the street` : `${here.toFixed(1)} m from the kerb`})`); continue; }
  let made = build(row, s.kiosk, r, full); count[how]++; if (row.moved > 6) far.push(`${s.name} ${row.moved.toFixed(0)} m`);
  // big stations are two rows, or three
  for (let i = 0; i < 2 && s.docks - made >= 7; i++) { const q = more?.(Math.floor((s.docks - made + 1) / UNIT) * UNIT, 18); if (!q) break; made += build(q, false, r, full); }
  if (made < s.docks) short.push(`${s.name} ${made} of ${s.docks}`);
}
streets.furniture = [...streets.furniture.filter((q) => !OURS.test(q[0])), ...out];
console.log(`bike share: ${count.pavement + count.lane + count.square} of ${stations.length} stations (${count.pavement} on pavements, ${count.lane} in parking lanes, ${count.square} in squares) with ${docks} docks and ${bikes} bikes, in place of ${old.length} docks`);
if (short.length) console.log(`shorter than in reality: ${short.join('; ')}`); if (far.length) console.log(`moved along by more than 6 m: ${far.join('; ')}`); if (left.length) console.log(`left out: ${left.join('; ')}`);
if (!f.dry) await Bun.write(f.out ?? PATH, JSON.stringify(streets));
