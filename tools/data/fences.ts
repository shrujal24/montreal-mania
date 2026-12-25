/**
 * Fences, railings, chains, board fences and garden walls: public/data/fences.json.
 *
 *   bun tools/data/fences.ts [--out /abs/dir]     after roadsigns.ts (its posts are in the way), before extras.ts (which keeps clear of the fences)
 *
 * A fence stands where somebody has seen it: where OpenStreetMap has it (less what fences-seen.ts leaves out, and with the lots it adds), and on the parapets
 * of the railway. Schools, car parks, playgrounds, vacant land and back lanes have none only because of what they are; building sites get their hoarding from
 * streets-sites.ts. No fence crosses a street, a lane, a driveway or a walking line; where a path goes through it there is an opening with a gate that stands open.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { bedAt } from '../../src/shared/rail.ts';
import { carries } from '../../src/world/rail-girders.ts';
import { bends } from '../../src/shared/rail-bends.ts';
import { CURB_H, WORLD } from '../../src/shared/geo-ref.ts';
import { landAt } from '../../src/shared/land.ts';
import { fenceKind, grounded, SOLID_KINDS, type FenceLine, type FencesFile } from '../../src/world/fences-types.ts';
import { flags } from '../lib/browser.ts';
import { loadSite, ROOT } from './extras/site.ts';
import { baked } from '../lib/where.ts';
import { LEFT_OUT_IDS, LOTS } from './fences-seen.ts';
import { readOsm, type Tags } from './harbour-osm.ts';
import type { HomesFile } from '../../src/world/homes-types.ts';
import { Elevated } from '../../src/world/ramps.ts';
import { Field, offset, PointGrid, polySet, r2, simplifyLine } from './streets-geom.ts';
import { downtown, onSheet, SHEET } from '../../src/shared/sheets.ts';

const { f } = flags(), t0 = performance.now(), site = await loadSite({ fences: false, yards: true }), { streets, road, solid, paths, land, grass, pool, clear } = site;
type V2 = [number, number];
const houses = new Field(polySet(site.buildings.filter((b) => b.y0 < 2.1 && b.y1 > 0.6).map((b) => [b.outer])));
const h2 = (a: number, b: number): number => { const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return s - Math.floor(s); };
const inRing = (r: readonly number[], x: number, z: number): boolean => { let c = false; for (let i = 0, n = r.length, j = n - 2; i < n; j = i, i += 2) { const zi = r[i + 1]!, zj = r[j + 1]!; if (zi > z !== zj > z && x < ((r[j]! - r[i]!) * (z - zi)) / (zj - zi) + r[i]!) c = !c; } return c; };
const areaOf = (r: readonly number[]): number => { let s = 0; for (let i = 0, n = r.length / 2; i < n; i++) { const j = (i + 1) % n; s += r[i * 2]! * r[j * 2 + 1]! - r[j * 2]! * r[i * 2 + 1]!; } return s / 2; };
const count: Record<string, number> = {}, tally = (k: string, n = 1): void => { count[k] = (count[k] ?? 0) + n; };

// ---- the map ------------------------------------------------------------------------------------------------------------------------------
/** That map lies this much north of the city's survey. */ const SHIFT = 0.75;
const osm = readOsm(join(ROOT, 'data/raw/osm/Montreal.osm.pbf'), [WORLD.minX - 60, WORLD.minZ - 60, WORLD.maxX + 60, WORLD.maxZ + 60], (t) => !!t.barrier || ['parking', 'school', 'kindergarten', 'childcare'].includes(t.amenity!) || ['playground', 'dog_park', 'park', 'garden', 'pitch'].includes(t.leisure!) || ['religious', 'churchyard', 'brownfield', 'cemetery'].includes(t.landuse!) || t.highway === 'service');
const moved = (p: readonly number[]): number[] => p.map((v, i) => (i & 1 ? v + SHIFT : v));
const zones = [...osm.ways.filter((w) => w.closed && !w.tags.barrier && !w.tags.highway).map((w) => ({ tags: w.tags, ring: moved(w.pts) })), ...osm.areas.map((a) => ({ tags: a.tags, ring: moved(a.rings[0] ?? []) }))].filter((a) => a.ring.length > 7);
const useOf = (t: Tags): string => t.amenity ?? t.leisure ?? t.landuse ?? '', zoneAt = (x: number, z: number, use: RegExp): boolean => zones.some((a) => use.test(useOf(a.tags)) && inRing(a.ring, x, z));
/** Ways for cars onto a lot; aisles inside it do not matter. */
const drives = Field.lines(osm.ways.filter((w) => w.tags.highway === 'service').map((w) => moved(w.pts)));
/** Landmarks bring their own: Union Station (between its columns), Osgoode Hall, Campbell House, the garden of the brewery in the roundhouse, the lot beside the record man. */
const OWN: readonly [number, number, number, number][] = downtown([[-52, 178, 0, 181], [-296, -672, -152, -543], [-384, -602, -334, -545], [-545, 440, -400, 575], [355, -962, 372, -928]]), owned = (x: number, z: number): boolean => OWN.some(([a, b, c, d]) => x > a && x < c && z > b && z < d);

/** Walls of stone that the map does not call so: the court of Hart House. */
const STONE = onSheet<readonly [number, number, number, number]>('queenspark', [[-250, 466, -122, 545]]), stony = (x: number, z: number): boolean => STONE.some(([a, b, c, d]) => x > a && x < c && z > b && z < d);

/** Car parks as tools/data/parking.ts has laid them out, if it has run: stalls, what stands about, and where the kerb is lowered. */
const parking = (await Bun.file(baked('parking.json')).json().catch(() => null)) as { stalls: number[][]; things: [string, number, number, number][] } | null;
const stalls = new PointGrid<number[]>(4), stuff = new PointGrid<number>(3), ways = new PointGrid<number[]>(6), ROOM: Record<string, number> = { hut: 1.25, paymachine: 0.5, lotsign: 0.45, lamp: 0.4 };
for (const s of [...(parking?.stalls ?? []), ...(streets.yards?.stalls ?? [])]) stalls.add(s[0]!, s[1]!, s); for (const [id, x, z, yaw] of parking?.things ?? []) if (id === 'dropkerb') { const nx = -Math.sin(yaw), nz = -Math.cos(yaw); for (let d = -1; d <= 11; d += 1) ways.add(x - nx * d, z - nz * d, [nx, nz]); } else if (ROOM[id]) stuff.add(x, z, ROOM[id]!);
/** On a stall, in a hut, or across the way in. */
const parked = (x: number, z: number): '' | 'drive' | 'thing' => {
  for (const q of ways.within(x, z, 3.2)) { const [nx, nz] = q.v as [number, number]; if (Math.abs((x - q.x) * nz - (z - q.z) * nx) < 3.1 && Math.abs((x - q.x) * nx + (z - q.z) * nz) < 0.6) return 'drive'; }
  for (const q of stalls.within(x, z, 3.2)) { const c = Math.cos(q.v[2]!), s = Math.sin(q.v[2]!), dx = x - q.x, dz = z - q.z; if (Math.abs(dx * c - dz * s) < 1.33 && Math.abs(dx * s + dz * c) < 2.83) return 'thing'; } for (const q of stuff.within(x, z, 1.3)) if (Math.hypot(q.x - x, q.z - z) < q.v) return 'thing'; return '';
};

// ---- laying a line -----------------------------------------------------------------------------------------------------------------------
const file: FencesFile = { version: 1, attribution: SHEET.id === 'montreal' ? 'Fences: © OpenStreetMap contributors, ODbL 1.0, and rules of our own. Ground: Ville de Montréal, CC BY 4.0' : 'Fences: © OpenStreetMap contributors, ODbL 1.0, and rules of our own. Ground: City of Toronto, Open Government Licence – Toronto', runs: [], solids: [], hedges: [] }, taken = new PointGrid<number>(3), STEP = 0.2;
type Want = FenceLine;
let lines = 0;
const emit = (w: Want, ax: number, az: number, bx: number, bz: number): void => {
  const L = Math.hypot(bx - ax, bz - az); if (L < 0.25) return; for (let u = 0; u <= L; u += 0.5) taken.add(ax + ((bx - ax) * u) / L, az + ((bz - az) * u) / L, lines); tally(w.what, L);
  if (w.kind === 'hedge') { file.hedges.push([ax, az, bx, bz].map(r2)); return; } const s = SOLID_KINDS.indexOf(w.kind as never); if (s >= 0) file.solids.push([s, r2(w.h), r2(ax), r2(az), r2(bx), r2(bz), r2(w.seed ?? h2(ax, bz))]); else { // on a hill a line is halved until every piece keeps to the land
    const kind = fenceKind(w.kind), up = (x: number, z: number): number => CURB_H + landAt(x, z), lay = (ax: number, az: number, bx: number, bz: number): void => {
      const a = up(ax, az), b = up(bx, bz), mx = (ax + bx) / 2, mz = (az + bz) / 2, bends = [0.25, 0.5, 0.75].some((t) => Math.abs(up(ax + (bx - ax) * t, az + (bz - az) * t) - a - (b - a) * t) > 0.03);
      if (bends && Math.hypot(bx - ax, bz - az) > 3) { lay(ax, az, mx, mz); lay(mx, mz, bx, bz); } else file.runs.push([kind, r2(w.h), r2(ax), r2(a), r2(az), r2(bx), r2(b), r2(bz)]);
    }; lay(ax, az, bx, bz);
  }
};
/** Front gardens and steps of houses have fences and hedges of their own (homes.json, written by `extras.ts --first`). */
const homes = (await Bun.file(baked('homes.json')).json().catch(() => null)) as HomesFile | null, gardens = homes?.yards.length ? new Field(offset(polySet(homes.yards.map((y) => [y])), 0.25)) : null;
/** Why nothing can stand here: '' = it can. */
const against = (w: Want, x: number, z: number): string => {
  if (x < WORLD.minX + 1.5 || x > WORLD.maxX - 1.5 || z < WORLD.minZ + 1.5 || z > WORLD.maxZ - 1.5 || owned(x, z)) return 'edge'; if (solid.inside(x, z)) return 'house'; if (gardens?.inside(x, z)) return 'garden'; if (road.inside(x, z) || road.near(x, z, w.kerb ?? 0.2).d < Infinity || !land.inside(x, z)) return 'road'; if (pool.inside(x, z)) return 'pool';
  if (w.yard && !openInside(w, x, z)) return 'tight'; if (w.path !== 0 && paths.near(x, z, w.path ?? 0.8).d < Infinity) return 'path'; if (w.drive && drives.near(x, z, w.drive).d < Infinity) return 'drive'; const lies = parked(x, z); if (lies) return lies; if (!clear(x, z, 0.03)) return 'thing'; for (const q of taken.within(x, z, w.near ?? 0.7)) if (q.v !== lines) return 'fence'; return '';
};
/** A yard, and not the strip before a house front: looks to all sides that lie inside the ring. */
function openInside(w: Want, x: number, z: number): boolean { let n = 0; for (let a = 0; a < 16; a++) { const c = Math.cos((a / 16) * Math.PI * 2), s = Math.sin((a / 16) * Math.PI * 2); if (!inRing(w.line, x + c * 0.8, z + s * 0.8)) continue; let ok = true; for (let t = 1; t <= w.yard!; t += 1) if (houses.inside(x + c * t, z + s * t)) { ok = false; break; } if (ok) n++; } return n >= 5; }
/** Puts a fence along a line wherever there is room; returns how many metres stand. */
function lay(w: Want): number {
  lines++; const l = simplifyLine(w.closed ? [...w.line, w.line[0]!, w.line[1]!] : w.line, 0.12), P: V2[] = [], at: number[] = []; let s = 0; for (let i = 0; i < l.length; i += 2) { if (i) s += Math.hypot(l[i]! - l[i - 2]!, l[i + 1]! - l[i - 1]!); P.push([l[i]!, l[i + 1]!]); at.push(s); }
  const total = s, n = Math.ceil(total / STEP); if (total < 1 || n < 3) return 0; let seg = 0; const spot = (u: number): V2 => { seg = Math.min(seg, P.length - 2); while (seg > 0 && u < at[seg]!) seg--; while (seg < P.length - 2 && u > at[seg + 1]!) seg++; const t = Math.max(0, Math.min(1, (u - at[seg]!) / (at[seg + 1]! - at[seg]! || 1))); return [P[seg]![0] + (P[seg + 1]![0] - P[seg]![0]) * t, P[seg]![1] + (P[seg + 1]![1] - P[seg]![1]) * t]; };
  const why = Array.from({ length: n + 1 }, (_, i) => against(w, ...spot((i * total) / n)));
  if (w.door && !why.some((y) => y === 'path' || y === 'drive')) { // a gate at the spot next to a walking line
    let best = -1, bd = 40; for (let i = 8; i < n - 8; i++) { if (why.slice(i - 6, i + 7).some(Boolean)) continue; const d = paths.near(...spot((i * total) / n), 40).d; if (d < bd) { bd = d; best = i; } } if (best > 0) for (let i = best - 3; i <= best + 3; i++) why[i] = 'path';
  }
  let laid = 0; const spans: [number, number][] = []; for (let i = 0; i <= n; ) { if (why[i]) { i++; continue; } let j = i; while (j < n && !why[j + 1]) j++; if (((j - i) * total) / n >= (w.min ?? 1.6)) spans.push([(i * total) / n, (j * total) / n]); i = j + 1; }
  // up to the wall where a house ends it
  for (const q of spans) { for (const e of [0, 1] as const) { const dir = e ? 1 : -1; for (let k = 1; k <= 8; k++) { const u = q[e] + dir * 0.1; if (u < 0 || u > total) break; const p = spot(u), y = against(w, ...p); if (y && y !== 'house') break; q[e] = u; if (y === 'house') break; } } }
  spans.forEach(([a, b], i) => {
    laid += b - a; let u = a; for (let k = 1; k < P.length && u < b - 1e-6; k++) { if (at[k]! <= u + 1e-6) continue; const v = Math.min(b, at[k]!), p = spot(u + 1e-4), q = v === at[k] ? P[k]! : spot(v); emit(w, p[0], p[1], q[0], q[1]); u = v; }
    const next = spans[i + 1]; if (!next || !w.gate) return; const g0 = b, g1 = next[0], wide = g1 - g0, gap = why.slice(Math.ceil((g0 * n) / total), Math.floor((g1 * n) / total) + 1); if (wide < 1.1 || wide > 8 || gap.some((y) => y !== 'path' && y !== 'drive' && y !== '')) return;
    const A = spot(g0), B = spot(g1), ux = (B[0] - A[0]) / wide, uz = (B[1] - A[1]) / wide, turn = w.closed ? (areaOf(w.line) > 0 ? 1 : -1) : 1, ix = -uz * turn, iz = ux * turn; // (points inwards)
    if (wide < 3.4) { const g = Math.min(1.3, wide * 0.62), c = Math.cos(1.75), s = Math.sin(1.75), dx = ux * c + ix * s, dz = uz * c + iz * s, x = A[0] + dx * g, z = A[1] + dz * g; if (!solid.inside(x, z) && !road.inside(x, z) && [0.5, 1].every((q) => paths.near(A[0] + dx * g * q, A[1] + dz * g * q, 0.35).d === Infinity)) { emit({ ...w, kind: w.gate, what: 'gates' }, A[0], A[1], x, z); tally('gates by paths'); } }
    else { const room = Math.min(wide, b - a, 6.5), o = 0.13, x0 = A[0] + ix * o, z0 = A[1] + iz * o, back = spot(b - room); if (room > 2.4 && Math.abs((A[0] - back[0]) * ux + (A[1] - back[1]) * uz - room) < 0.05) { emit({ ...w, kind: w.gate, what: 'gates' }, back[0] + ix * o, back[1] + iz * o, x0, z0); tally('sliding gates'); } }
  });
  return laid;
}

// ---- lines of others: every file in tools/data/fence-lines exports `lines: FenceLine[]` -----------------------------------------------------------------
const more = join(import.meta.dir, 'fence-lines'); if (existsSync(more)) for (const name of [...new Bun.Glob('*.ts').scanSync(more)].sort()) for (const w of ((await import(join(more, name))) as { lines?: FenceLine[] }).lines ?? []) lay(w);

// ---- what is mapped ----------------------------------------------------------------------------------------------------------------------
const lenOf = (p: readonly number[]): number => { let s = 0; for (let i = 2; i < p.length; i += 2) s += Math.hypot(p[i]! - p[i - 2]!, p[i + 1]! - p[i - 1]!); return s; };
/** Shifts a line sideways, up to `most`, to where most of it can stand: lines on platforms and along kerbs are off by a foot. */
function settle(w: Want, most: number): Want {
  const score = (l: number[]): number => { let ok = 0, n = 0; for (let i = 2; i < l.length; i += 2) { const L = Math.hypot(l[i]! - l[i - 2]!, l[i + 1]! - l[i - 1]!); for (let u = 0.25; u < L; u += 0.5, n++) if (!against(w, l[i - 2]! + ((l[i]! - l[i - 2]!) * u) / L, l[i - 1]! + ((l[i + 1]! - l[i - 1]!) * u) / L)) ok++; } return n ? ok / n : 0; };
  const l = w.line, L = Math.hypot(l[l.length - 2]! - l[0]!, l[l.length - 1]! - l[1]!); let best = score(l), out = l; if (L < 2 || best > 0.9) return w; const nx = -(l[l.length - 1]! - l[1]!) / L, nz = (l[l.length - 2]! - l[0]!) / L;
  for (let o = 0.15; o <= most + 1e-6; o += 0.15) for (const s of [-1, 1]) { const m = l.map((v, i) => v + (i & 1 ? nz : nx) * o * s), q = score(m); if (q > best + 0.12) { best = q; out = m; } } return { ...w, line: out };
}
const railish = (x: number, z: number): boolean => streets.decks.some((d) => (d.kind === 'cut' || d.kind === 'rail') && [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6], [0, 14], [0, -14]].some(([a, b]) => inRing(d.poly.outer, x + a!, z + b!)));
for (const w of osm.ways.filter((q) => q.tags.barrier && !LEFT_OUT_IDS.has(q.id)).sort((a, b) => lenOf(b.pts) - lenOf(a.pts))) {
  const t = w.tags, b = t.barrier!, p = moved(w.pts), k = Math.floor(p.length / 4) * 2, x = p.length > 4 ? p[k]! : (p[0]! + p[2]!) / 2, z = p.length > 4 ? p[k + 1]! : (p[1]! + p[3]!) / 2, type = t.fence_type ?? (/railing|iron|patio/i.test(t.note ?? '') ? 'bars' : ''), tall = parseFloat(t.height ?? '') || 0, near = (re: RegExp): boolean => (w.closed && re.test(useOf(t))) || [[0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]].some(([a, c]) => zoneAt(x + a!, z + c!, re)), base = { line: w.closed ? p.slice(0, -2) : p, closed: w.closed };
  if (b === 'hedge') { lay({ ...base, kind: 'hedge', h: tall || 1, path: 0.7, near: 0.5, what: 'mapped hedges' }); continue; }
  if (b === 'wall') { lay(settle({ ...base, kind: /stone|concrete/.test(t.material ?? '') || near(/park|garden/) || stony(x, z) ? 'wall_stone' : 'wall_brick', h: Math.min(tall || 1, 1.6), path: 0.8, what: 'mapped walls' }, 0.9)); continue; }
  if (b === 'rope' || (b === 'fence' && type === 'chain') || b === 'chain') { lay({ ...base, kind: 'sag', h: 0.85, path: 0.8, what: 'mapped chains' }); continue; } if (b !== 'fence') continue;
  const platform = type === 'railing' && !near(/park|garden/), want = ((): Pick<Want, 'kind' | 'h' | 'gate'> | null => {
    if (type === 'barbed_wire' && !near(/school/)) return { kind: 'chain-barbs', h: 2.1, gate: 'gate' }; if (/wood|slatted/.test(type) || t.material === 'wood') return tall && tall < 1.3 ? { kind: 'fence_board_low', h: tall } : { kind: 'fence_board', h: 1.8 };
    if (w.closed && t.landuse === 'flowerbed') return { kind: 'iron', h: 0.55 }; if (/chain_link|temporary|barbed/.test(type)) return near(/pitch/) ? { kind: 'chain', h: 3, gate: 'gate' } : { kind: 'chain', h: 1.8, gate: 'gate' }; if (/railing|bars|metal|handrail/.test(type)) return platform ? { kind: 'platform', h: 1.1 } : { kind: 'iron', h: tall && tall < 2.2 ? tall : 1.1 };
    if (w.closed && lenOf(p) < 28) return { kind: 'iron', h: 0.55 }; /* round a flower bed */ if (near(/dog_park/)) return { kind: 'chain-black', h: 1.4, gate: 'gate-black' }; if (near(/religious|churchyard|cemetery/)) return { kind: 'iron-points', h: 1.5 }; if (railish(x, z)) return { kind: 'chain-barbs', h: 2.1, gate: 'gate' }; if (near(/playground|kindergarten|childcare/)) return { kind: 'chain-black', h: 1.2, gate: 'gate-black' };
    if (near(/pitch/)) return { kind: 'chain', h: 2.4 }; /* round a playing field */ if (near(/school|park|garden/) || grass.inside(x, z)) return { kind: 'iron', h: 1.1 }; return null; // the map does not say what it is, and nothing round it does
  })();
  if (!want) { tally('mapped, but not what it is: left out', lenOf(p)); continue; }
  lay(settle({ ...base, ...want, path: platform ? 0.35 : 0.8, drive: platform ? 0 : 2, kerb: platform ? 0.12 : 0.2, what: `mapped ${want.kind}` }, platform ? 1.8 : 0.9));
}

// ---- empty lots with a fence -------------------------------------------------------------------------------------------------------------------
for (const { osm: id, kind, h } of LOTS) { const w = osm.ways.find((q) => q.id === id); if (w) lay({ kind, h, line: moved(w.pts), closed: true, drive: 2.6, gate: 'gate', door: true, what: 'empty lots with a fence' }); }

// ---- the railway: on the parapets of its cut, of the bridges over it and of its viaduct ---------------------------------------------------------------
{
  const up = new Elevated(streets), D = streets.decks, of = (k: string) => D.filter((d) => d.kind === k), any = (l: typeof D, x: number, z: number): boolean => l.some((d) => inRing(d.poly.outer, x, z)), cuts = of('cut'), closed = [...cuts, ...of('under'), ...of('rail')], T = 0.3, chain = fenceKind('chain');
  const put = (h: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, what: string): void => { // where no house stands on the wall
    const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 0.4)); let from = -1; for (let i = 0; i <= n; i++) { const t = (i + 0.5) / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, ok = i < n && x > WORLD.minX && x < WORLD.maxX && !houses.inside(x, z); if (ok && from < 0) from = i / n; if (!ok && from >= 0) { const to = i / n; if ((to - from) * L > 1.2) { const p = (q: number): number[] => [r2(ax + (bx - ax) * q), r2(ay + (by - ay) * q), r2(az + (bz - az) * q)]; file.runs.push([chain, h, ...p(from), ...p(to)]); tally(what, (to - from) * L); } from = -1; } }
  };
  for (const [list, kind] of [[cuts, 'cut'], [of('bridge'), 'bridge'], [of('rail'), 'rail']] as const) for (const d of list) for (const ring of [d.poly.outer, ...(d.poly.holes ?? [])].map(kind === 'bridge' ? (r) => r : bends)) for (let i = 0, n = ring.length / 2; i < n; i++) {
    const j = (i + 1) % n, x0 = ring[i * 2]!, z0 = ring[i * 2 + 1]!, x1 = ring[j * 2]!, z1 = ring[j * 2 + 1]!, L = Math.hypot(x1 - x0, z1 - z0); if (L < 0.05) continue; const nx = -(z1 - z0) / L, nz = (x1 - x0) / L, px = (x0 + x1) / 2 + nx * 1.4 * T, pz = (z0 + z1) / 2 + nz * 1.4 * T; if (kind === 'bridge' ? !any(cuts, px, pz) : any(closed.filter((q) => q !== d), px, pz) || (kind === 'rail' && carries(d))) continue; // (the bridges in the west have girders instead, src/world/rail-girders.ts)
    if (kind === 'cut' && [0.1, 0.3, 0.5, 0.7, 0.9].some((t) => up.road(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, 0, null, 0, 0.5))) continue; // (the expressway comes down there)
    const a: V2 = [x0 - nx * T * 0.5, z0 - nz * T * 0.5], b: V2 = [x1 - nx * T * 0.5, z1 - nz * T * 0.5], y = (x: number, z: number): number => (kind === 'cut' ? Math.max(bedAt(x, z) + 0.5, 1.2) : kind === 'bridge' ? 1.2 : d.top + 0.5) - 0.01; put(kind === 'rail' || y(x0, z0) > 3.2 ? 1.2 : 1.8, a[0], y(x0, z0), a[1], b[0], y(x1, z1), b[1], `railway, ${kind}`);
  }
}

// ---- checks ------------------------------------------------------------------------------------------------------------------------------
const meet = (a: readonly number[], b: readonly number[]): boolean => { const o = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number): number => (bx - ax) * (cz - az) - (bz - az) * (cx - ax), [p, q, r, s] = a as [number, number, number, number], [t, u, v, w] = b as [number, number, number, number]; return o(p, q, r, s, t, u) * o(p, q, r, s, v, w) < 0 && o(t, u, v, w, p, q) * o(t, u, v, w, r, s) < 0; };
const ground = [...file.runs.filter(grounded).map((q) => [q[2]!, q[4]!, q[5]!, q[7]!]), ...file.solids.map((q) => q.slice(2, 6)), ...file.hedges], faults: string[] = []; { const cell = new PointGrid<number>(8); ground.forEach((g, i) => { const L = Math.hypot(g[2]! - g[0]!, g[3]! - g[1]!); for (let u = 0; u <= L; u += 4) cell.add(g[0]! + ((g[2]! - g[0]!) * u) / (L || 1), g[1]! + ((g[3]! - g[1]!) * u) / (L || 1), i); }); const cross = (a: number[], what: string): void => { const L = Math.hypot(a[2]! - a[0]!, a[3]! - a[1]!), seen = new Set<number>(); for (let u = 0; u <= L + 4; u += 4) { const t = Math.min(1, u / (L || 1)); for (const q of cell.within(a[0]! + (a[2]! - a[0]!) * t, a[1]! + (a[3]! - a[1]!) * t, 7)) if (!seen.has(q.v)) { seen.add(q.v); if (meet(a, ground[q.v]!)) faults.push(`${what} crosses a fence at ${ground[q.v]!.slice(0, 2).map(Math.round)}`); } } };
  for (const e of streets.walkEdges) { const a = streets.walkNodes[e.a]!, b = streets.walkNodes[e.b]!; cross([a.x, a.z, b.x, b.z], 'walking line'); } for (const e of streets.edges) if (!e.elev) for (let i = 2; i < e.pts.length; i += 2) cross([e.pts[i - 2]!, e.pts[i - 1]!, e.pts[i]!, e.pts[i + 1]!], 'street'); for (const t of streets.tram) for (let i = 2; i < t.length; i += 2) cross([t[i - 2]!, t[i - 1]!, t[i]!, t[i + 1]!], 'streetcar'); }
const path = f.out ? join(f.out, 'fences.json') : baked('fences.json'), text = JSON.stringify(file); await Bun.write(path, text);
console.log(`${path}: ${(text.length / 1024).toFixed(0)} KB in ${((performance.now() - t0) / 1000).toFixed(1)} s; ${file.runs.length} runs, ${file.solids.length} solid lines, ${file.hedges.length} hedges; metres: ${Object.entries(count).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(', ')}`); for (const q of [...new Set(faults)].slice(0, 20)) console.log('  FAULT', q); if (faults.length) console.log(`${faults.length} faults`);
