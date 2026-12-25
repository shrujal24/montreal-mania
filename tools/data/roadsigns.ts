/**
 * Hangs the names of the streets at every crossing: which pole carries them or where a post of their own has to stand, which two streets, which
 * house number, which kind of sign. Run after supports.ts and before extras.ts; may be run again at any time.
 *
 *   bun tools/data/roadsigns.ts [--out dir] [--plan x,z,radius,file.svg]
 *
 * Writes roadsigns.json, and puts the posts into the furniture of streets.json (in place of the ones it put there before), so that walkers, dogs
 * and everything that is placed later know about them. Signals lose an arm that would hang over the pavement. House numbers are the City's address points.
 */
import { FRENCH } from '../../src/shared/french.ts';
import { SHEET } from '../../src/shared/sheets.ts';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rng } from '../../src/core/geo.ts';
import type { StreetsFile } from '../../src/shared/city-types.ts';
import { CURB_H, WORLD } from '../../src/shared/geo-ref.ts';
import { tramRoutes } from '../../src/sim/tracks.ts';
import type { ExtrasFile } from '../../src/world/extras-types.ts';
import { basketAt } from '../../src/world/planting.ts';
import { ACORN, ARM_SIGN as ARM, MODERN_H, NameForm, type NameSign, type Plate, type RoadSignsFile } from '../../src/world/roadsigns-types.ts';
import { flags } from '../lib/browser.ts';
import { baseName, bladeWidth, CHINESE, quarterAt, splitStreet } from '../signs/road-names.ts';
import { Corridor } from './extras/corridor.ts';
import { loadSite, ROOT, yawOf } from './extras/site.ts';
import { lineLen, PointGrid, pointAt, r2, r3 } from './streets-geom.ts';
import { readOsm } from './harbour-osm.ts';
import { doorKey } from '../signs/doors.ts';
import { hangCurb } from './curbside.ts';
import { hanger, TRAFFIC_POST, type Hanging } from './hanger.ts';
import { RuleMap, type RulesFile } from './rules.ts';
import { hangTraffic } from './traffic.ts';
import { hangTransit, linesOf, SUBWAY_POLE, type Called, type MapStop } from './transit.ts';
import { BAKED, listFor } from '../lib/where.ts';

const { f } = flags(), t0 = performance.now(), DATA = BAKED, POST = 'street_sign_pole';
const site = await loadSite({ signs: false }), { streets, land, road, solid } = site, R = rng(41_520);
// the survey calls the whole road West; east of Yonge its addresses are East
for (const e of streets.edges) if (e.name === 'Lake Shore Boulevard West' && (e.pts[0]! + e.pts[e.pts.length - 2]!) / 2 > 315) e.name = 'Lake Shore Boulevard East'; streets.streetNames = [...new Set(streets.edges.map((e) => e.name).filter(Boolean))].sort();
const way = new Corridor(tramRoutes(streets), 0.3, 0.15), extras = existsSync(join(DATA, 'extras.json')) ? ((await Bun.file(join(DATA, 'extras.json')).json()) as ExtrasFile) : null, wooden = new Set((extras?.wooden ?? []).map((w) => w[0]));
type V2 = [number, number];

// ---- signals: an arm that would hang over the pavement or end in a house stays off; the pole at the driver's far left carries its head itself ----
let arms0 = 0; for (const q of streets.signals) { const [x, z, yaw, , , arm = 2] = q, L = arm === 1 ? 2.3 : 4.2; if (arm && !road.inside(x + Math.cos(yaw) * L, z - Math.sin(yaw) * L)) { q[5] = 0; arms0++; } }

// ---- house numbers ------------------------------------------------------------------------------------------------------------------------
// the City's address points, the same list that gives the shops their numbers
const homes = new Map(readFileSync(listFor(join(ROOT, 'tools/data/shops-doors')), 'utf8').split('\n').filter((l) => l && l[0] !== '#').map((l) => { const [street, rest] = l.split('\t') as [string, string]; return [street, [...rest.matchAll(/(\d+)[^: ]*:(-?\d+),(-?\d+)/g)].map((m) => ({ n: m[1]!, x: Number(m[2]), z: Number(m[3]) }))] as const; }));
const osm = join(ROOT, 'data/raw/osm/Montreal.osm.pbf'), schools: V2[] = [], calls: MapStop[] = [], lines: Called[] = [];
if (existsSync(osm)) {
  const o = readOsm(osm, [WORLD.minX - 320, WORLD.minZ - 350, WORLD.maxX + 320, WORLD.maxZ + 40], (t, k) => t.amenity === 'school' || t.highway === 'bus_stop' || t.railway === 'tram_stop' || (k === 'r' && t.type === 'route' && linesOf(t).length > 0)), put = (x: number, z: number, t: Record<string, string>): void => { if (t.amenity === 'school' && x > WORLD.minX && x < WORLD.maxX && z > WORLD.minZ && z < WORLD.maxZ) schools.push([x, z]); if (t.highway === 'bus_stop' || t.railway === 'tram_stop') calls.push({ x, z, t }); };
  const mid = (p: number[]): V2 => { let x = 0, z = 0; for (let i = 0; i < p.length; i += 2) { x += p[i]!; z += p[i + 1]!; } return [x / (p.length / 2), z / (p.length / 2)]; };
  for (const r of o.routes) for (const [x, z] of r.stops) lines.push({ x, z, no: linesOf(r.tags) }); for (const p of o.points) put(p.x, p.z, p.tags); for (const w of o.ways) if (w.pts.length) put(...mid(w.pts), w.tags); for (const a of o.areas) if (a.rings[0]?.length) put(...mid(a.rings[0]), a.tags);
} else console.warn(`${osm} is missing: no school zones, and the stops have no lines`);
/** The house at the corner c on the street that leads away from it along d; `out` points from the street to the houses. */
function numberAt(name: string, c: V2, d: V2, out: V2): string {
  let best = '', bd = 1e9; for (const h of homes.get(doorKey(name)) ?? []) { const x = h.x - c[0], z = h.z - c[1], along = x * d[0] + z * d[1], side = x * out[0] + z * out[1]; if (along < -14 || along > 85 || side < -5 || side > 60) continue; const q = Math.abs(along - 6) + side * 0.35; if (q < bd) { bd = q; best = h.n; } } return best;
}

// ---- crossings ----------------------------------------------------------------------------------------------------------------------------
/** All carriageways of one street that leave a crossing in one direction. */
interface Arm { name: string; d: V2; a: number; big: boolean; edges: number[]; w: number }
const armsOf = (n: number): Arm[] => {
  const node = streets.nodes[n]!, out: Arm[] = [];
  for (const i of node.edges) {
    const e = streets.edges[i]!; if (!e.name || e.elev || e.cls === 'motorway') continue; const L = lineLen(e.pts), on = (s: number): V2 => { const p = pointAt(e.pts, e.a === n ? s : L - s); return [p.x, p.z]; }, p = on(Math.min(14, L * 0.4)), q = on(Math.min(48, L)), l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, d: V2 = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
    const big = e.cls === 'primary' || e.cls === 'secondary', twin = out.find((o) => o.name === e.name && o.d[0] * d[0] + o.d[1] * d[1] > 0.72); if (twin) { twin.edges.push(i); twin.big ||= big; twin.w += e.width; if (e.cls !== 'pedestrian') twin.d = d; } else out.push({ name: e.name, d, a: 0, big, edges: [i], w: e.width });
  }
  for (const o of out) o.a = Math.atan2(o.d[1], o.d[0]); return out.sort((p, q) => p.a - q.a);
};
interface Corner { n: number; p: V2; /** into the block */ m: V2; arms: [Arm, Arm] }
/** Metres from the middle of an arm to a point, less half its road. */
const beside = (o: Arm, x: number, z: number): number => { let d = 1e9; for (const i of o.edges) { const e = streets.edges[i]!; for (let k = 2; k < e.pts.length; k += 2) { const ax = e.pts[k - 2]!, az = e.pts[k - 1]!, ex = e.pts[k]! - ax, ez = e.pts[k + 1]! - az, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1))); d = Math.min(d, Math.hypot(x - ax - ex * t, z - az - ez * t) - e.width / 2); } } return d; };
/** Where two streets meet at a flat angle the line between them runs far along one of them before it finds a kerb: then the corner is the ground that is next to both. */
function nearBoth(n: number, p: V2, A: Arm, B: Arm, a0: number, da: number): V2 {
  const c = streets.nodes[n]!; let best = Math.max(beside(A, ...p), beside(B, ...p)), out = p; if (best < 15) return p; for (let a = a0 + 0.12; a < a0 + da - 0.12; a += 0.05) for (let t = 4; t < 46; t += 0.5) { const m: V2 = [Math.cos(a), Math.sin(a)], x = c.x + m[0] * t, z = c.z + m[1] * t; if (!land.inside(x, z) || road.inside(x, z) || !land.inside(x + m[0] * 0.6, z + m[1] * 0.6)) continue; const q = Math.max(beside(A, x, z), beside(B, x, z)); if (q < best - 0.2) { best = q; out = [x, z]; } } return out;
}
const cornersOf = (n: number): Corner[] => {
  const node = streets.nodes[n]!, arms = armsOf(n), out: Corner[] = []; if (new Set(arms.map((a) => baseName(a.name))).size < 2) return out;
  arms.forEach((A, i) => {
    const B = arms[(i + 1) % arms.length]!; if (A === B || baseName(A.name) === baseName(B.name)) return; let da = B.a - A.a; if (da <= 0) da += Math.PI * 2; if (da < 0.35 || da > 2.85) return;
    const a = A.a + da / 2, m: V2 = [Math.cos(a), Math.sin(a)]; for (let t = 2; t < 46; t += 0.2) { const x = node.x + m[0] * t, z = node.z + m[1] * t; if (land.inside(x, z) && !road.inside(x, z) && land.inside(x + m[0] * 0.6, z + m[1] * 0.6)) { out.push({ n, p: nearBoth(n, [x, z], A, B, A.a, da), m, arms: [A, B] }); break; } }
  });
  return out;
};

// ---- what is in the way of a plate ----------------------------------------------------------------------------------------------------------
/** Upright rods and boxes: x, z, radius, from, to. */
const things = new PointGrid<[r: number, y0: number, y1: number, of: string]>(4), stands = (x: number, z: number, r: number, y0: number, y1: number, of = ''): void => things.add(x, z, [r, y0, y1, of]);
const poleOf = { signal: (y: number) => 0.108 - 0.0047 * y, lamp: (y: number) => 0.158 - 0.0078 * y, wood: (y: number) => 0.172 - 0.0066 * y };
streets.signals.forEach(([x, z, yaw, , , arm = 2], i) => { const h = arm ? 3.72 : 3.95, nx = -Math.sin(yaw), nz = -Math.cos(yaw), of = `s${i}`; stands(x, z, 0.1, 0, arm ? 6.4 : 4.7, of); for (const o of [-0.17, 0, 0.17]) stands(x + nx * 0.36 - nz * o, z + nz * 0.36 + nx * o, 0.2, h - 0.62, h + 0.62, of); });
streets.lamps.forEach(([x, z, , kind], i) => { stands(x, z, kind === 1 ? 0.25 : 0.15, 0, kind === 1 ? 4.6 : 9, `l${i}`); const y = basketAt(x, z, kind); if (y) stands(x, z, 0.8, y - 0.85, y + 0.25); });
const TALL: Record<string, [number, number]> = { transit_shelter: [2.2, 2.75], hoarding: [1.2, 2.5], scaffold: [1.5, 9], subway_entrance: [2.6, 3.6], info_kiosk: [0.4, 2.7], stop_pole: [0.35, 3.1], patio_umbrella: [1.3, 2.7], umbrella_pink: [1.4, 2.8], umbrella_yellow: [1.4, 2.8], tower_crane: [2, 60], food_truck: [2.6, 3.2], hotdog_cart: [1.1, 2.6] };
for (const [id, x, z, yaw] of streets.furniture) if (id === 'signal_ped') { stands(x, z, 0.06, 0, 3.1); stands(x - Math.sin(yaw) * 0.22, z - Math.cos(yaw) * 0.22, 0.24, 2.2, 3); } else if (TALL[id]) stands(x, z, TALL[id]![0], 0, TALL[id]![1]);
for (const [x, z, h, crown] of streets.trees) { stands(x, z, 0.05 + h * 0.018, 0, h); stands(x, z, crown * 0.78, Math.max(2.3, h * 0.3), h); } for (const [x, z, r, y0, y1] of streets.pillars ?? []) stands(x, z, r, y0, y1);
/** Plates that hang already: from, to, heights. */
const hung: [ax: number, az: number, bx: number, bz: number, y0: number, y1: number][] = [];
const apart = (p: readonly number[], q: readonly number[]): number => { let d = 1e9; for (let i = 0; i <= 8; i++) { const x = p[0]! + ((p[2]! - p[0]!) * i) / 8, z = p[1]! + ((p[3]! - p[1]!) * i) / 8, ex = q[2]! - q[0]!, ez = q[3]! - q[1]!, t = Math.max(0, Math.min(1, ((x - q[0]!) * ex + (z - q[1]!) * ez) / (ex * ex + ez * ez || 1))); d = Math.min(d, Math.hypot(q[0]! + ex * t - x, q[1]! + ez * t - z)); } return d; };
/** May a plate reach from a pole at (x, z) along d, from `from` to `to` metres off its axis, between the heights y0 and y1? `own` = that pole. */
function open(x: number, z: number, d: V2, from: number, to: number, y0: number, y1: number, own: string): boolean {
  for (let s = from; s <= to + 0.05; s += 0.1) {
    const px = x + d[0] * s, pz = z + d[1] * s; if (!land.inside(px, pz) || road.inside(px, pz) || road.near(px, pz, 0.12).d < Infinity || way.body.at(px, pz) < 255 || solid.inside(px, pz) || solid.near(px, pz, 0.3).d < Infinity) return false;
    for (const q of things.within(px, pz, 5)) { const [r, a, b, of] = q.v; if (of === own && a === 0) continue; if (q.d < r + 0.06 && b > y0 - 0.04 && a < y1 + 0.04) return false; }
  }
  const me = [x + d[0] * from, z + d[1] * from, x + d[0] * to, z + d[1] * to]; for (const h of hung) if (Math.abs(h[0] - x) < 6 && Math.abs(h[1] - z) < 6 && h[5] > y0 - 0.05 && h[4] < y1 + 0.05 && apart(me, h) < 0.09) return false;
  return true;
}

// ---- hanging them -----------------------------------------------------------------------------------------------------------------------------
const art: string[] = [], index = new Map<string, number>(), order = (id: string): number => { let i = index.get(id); if (i === undefined) index.set(id, (i = art.push(id) - 1)); return i; };
const file: RoadSignsFile = { version: 1, attribution: SHEET.id === 'montreal' ? 'Streets and house numbers: Ville de Montréal, CC BY 4.0, and © OpenStreetMap contributors, ODbL' : 'Streets: City of Toronto, Open Government Licence – Toronto. House numbers: City of Toronto, Open Government Licence – Toronto', art, names: [], lamps: [] }, posts: StreetsFile['furniture'] = [], count: Record<string, number> = {}, tally = (k: string): void => { count[k] = (count[k] ?? 0) + 1; };
const h2 = (a: number, b: number): number => { const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return s - Math.floor(s); };

interface Hang { x: number; z: number; own: string; r(y: number): number; y: [number, number]; d: [V2, V2]; cost: number }
/** Best way to hang both plates of a corner on one pole. */
function onPole(c: Corner, x: number, z: number, own: string, r: (y: number) => number, w: [number, number], h: number, base: number, top: number): Hang | null {
  let best: Hang | null = null; const [A, B] = c.arms, gap = h + 0.04;
  for (const y of [base, base + 0.2, base + 0.4, base + 0.62, base + 1.85]) for (const [ya, yb, k] of [[y, y, 0], [y + gap, y, 0.5], [y, y + gap, 0.5]] as const) for (const [sa, sb, q] of [[1, 1, 0], [-1, 1, 1.6], [1, -1, 1.6], [-1, -1, 3]] as const) {
    if (Math.max(ya, yb) + h > top) continue; const cost = k + q + (y - base) * 1.2; if (best && cost >= best.cost) continue; const da: V2 = [A.d[0] * sa, A.d[1] * sa], db: V2 = [B.d[0] * sb, B.d[1] * sb], ra = r(ya - CURB_H) + 0.03, rb = r(yb - CURB_H) + 0.03;
    if (open(x, z, da, ra, ra + w[0], ya, ya + h, own) && open(x, z, db, rb, rb + w[1], yb, yb + h, own)) best = { x, z, own, r, y: [ya, yb], d: [da, db], cost };
  }
  return best;
}
const LOW = CURB_H + 2.6;
function hang(c: Corner, plan: { acorn: boolean; quarter: string }): boolean {
  const { n, p, m, arms } = c, signal = streets.nodes[n]!.signal, w = arms.map((a) => (plan.acorn ? 0.95 : bladeWidth(a.name))) as [number, number], h = plan.acorn ? 0.95 * ACORN.aspect : MODERN_H; let best: Hang | null = null, how = '';
  const offer = (q: Hang | null, far: number, k: string): void => { if (!q) return; q.cost += far; if (!best || q.cost < best.cost) { best = q; how = k; } };
  /** Is that pole at this corner, and not across one of the two streets? */
  const mine = (x: number, z: number): boolean => { const l = Math.hypot(x - p[0], z - p[1]); return l < 11 && (l < 0.5 || !road.crosses(p[0] + m[0] * 0.3, p[1] + m[1] * 0.3, x, z)); };
  if (signal) streets.signals.forEach(([x, z, , , , arm = 2], i) => { const far = Math.hypot(x - p[0], z - p[1]); if (far < 11 && mine(x, z)) offer(onPole(c, x, z, `s${i}`, poleOf.signal, w, h, LOW, arm ? 6.2 : 4.75), far * 0.35, 'on signals'); });
  streets.lamps.forEach(([x, z, , kind], i) => { if (kind !== 0) return; const far = Math.hypot(x - p[0], z - p[1]); if (far < 9 && mine(x, z)) offer(onPole(c, x, z, `l${i}`, wooden.has(i) ? poleOf.wood : poleOf.lamp, w, h, LOW, 5), far * 0.45 + (signal ? 1.2 : 0), wooden.has(i) ? 'on wooden poles' : 'on lamps'); });
  // a post of their own, right behind the corner
  const own: [number, number, number][] = []; for (let a = 0.4; a < 7; a += 0.4) for (let b = -6; b <= 6; b += 0.4) own.push([a, b, Math.hypot(a - 0.9, b)]); own.sort((a, b) => a[2] - b[2]);
  let tries = 0; for (const [a, b, off] of own) { const x = p[0] + m[0] * a - m[1] * b, z = p[1] + m[1] * a + m[0] * b, cost = off * 0.8 + (signal ? 2.6 : 1.5); if (best && cost > (best as Hang).cost) break; if (tries > 60) break; if (!mine(x, z) || !site.fits(x, z, 0.12, { lane: 0.2, wall: 0.25, kerb: 0.32 })) continue; tries++; offer(onPole(c, x, z, 'post', () => 0.03, w, h, LOW, CURB_H + 3.3), cost, 'on own posts'); }
  if (!best) return false; const q: Hang = best;
  if (q.own === 'post') { posts.push([POST, r3(q.x), r3(q.z), r2(R() * 6.28)]); site.claim(q.x, q.z, 0.3); stands(q.x, q.z, 0.04, 0, 3.4); } else if (q.own[0] === 'l') file.lamps.push(Number(q.own.slice(1)));
  arms.forEach((A, i) => {
    const y = q.y[i]!, d = q.d[i]!, r = q.r(y - CURB_H), yaw = yawOf(d[0], d[1]) + (R() - 0.5) * 0.05, B = arms[1 - i]!, side = Math.sign(B.d[0] * -A.d[1] + B.d[1] * A.d[0]) || 1, num = numberAt(A.name, p, A.d, [-A.d[1] * side, A.d[0] * side]), zh = CHINESE[A.name] && q.x < -540 && !plan.acorn ? CHINESE[A.name] : null, s = splitStreet(A.name), width = w[i]!;
    const name = order(FRENCH ? `plaque|${A.name}|${width}` : `${plan.acorn ? 'acorn' : 'name'}|${s.main}|${s.type}|${s.dir}|${width}`), top = FRENCH ? -1 : order(plan.acorn ? `cast|${plan.quarter}|${width}` : zh ? `zh|${zh}|${width}` : `top|${plan.quarter}|${width}`);
    file.names.push([plan.acorn ? NameForm.Acorn : NameForm.Modern, r3(q.x), r3(y), r3(q.z), r3(yaw), r3(r), width, r3(h), name, top, FRENCH ? '' : num]); hung.push([q.x + d[0] * r, q.z + d[1] * r, q.x + d[0] * (r + 0.03 + width), q.z + d[1] * (r + 0.03 + width), y, y + h]); tally(num ? 'with a house number' : 'without a house number'); tally(plan.acorn ? 'acorn signs' : 'modern signs');
  });
  tally(how); return true;
}

const seen = new PointGrid<string>(12), left: string[] = [];
streets.nodes.forEach((node, n) => {
  if (node.x < WORLD.minX + 4 || node.x > WORLD.maxX - 4 || node.z < WORLD.minZ + 4 || node.z > WORLD.maxZ - 4) return; const corners = cornersOf(n); if (!corners.length) return;
  const pair = [...new Set(armsOf(n).map((a) => baseName(a.name)))].sort().join(' × '); if ([...seen.within(node.x, node.z, 24)].some((q) => q.v === pair)) return; seen.add(node.x, node.z, pair); tally('crossings');
  const big = new Set(armsOf(n).filter((a) => a.big).map((a) => baseName(a.name))).size > 1, want = node.signal ? (big ? 4 : 2) : corners.length > 2 && corners.some((c) => c.arms.some((a) => a.w > 10.5)) ? 2 : 1;
  // the first anywhere, the second across the road from it
  const start = Math.floor(h2(node.x, node.z) * corners.length), list = corners.map((_, i) => corners[(start + i) % corners.length]!); if (list.length === 4) [list[1], list[2]] = [list[2]!, list[1]!];
  const q = quarterAt(node.x, node.z, corners[0]!.arms[0].name), minor = !corners.some((c) => c.arms.some((a) => a.big)), acorn = !FRENCH && h2(node.z, node.x) < q.acorn * (minor ? 1.3 : node.signal ? 0.45 : 0.9); let made = 0;
  for (const c of list) { if (made >= want) break; const own = quarterAt(c.p[0], c.p[1], c.arms[0].name).id; if (hang(c, { acorn, quarter: own })) made++; }
  if (!made) left.push(`${pair} at ${node.x.toFixed(0)}, ${node.z.toFixed(0)}`); else tally(`${made} of ${want}`);
});

// ---- the large ones on the arms of the signals ----------------------------------------------------------------------------------------------
const faced = new Set<string>();
streets.signals.forEach(([x, z, yaw, n, e, arm = 2]) => {
  if (arm !== 2 || faced.has(`${n},${e}`)) return; const E = streets.edges[e], arms = armsOf(n), mine = E?.name ? baseName(E.name) : '', way0 = arms.find((a) => a.edges.includes(e))?.d, over = arms.filter((a) => baseName(a.name) !== mine && (!way0 || Math.abs(a.d[0] * way0[0] + a.d[1] * way0[1]) < 0.75)), named = arms.some((a) => baseName(a.name) !== mine && a.big), cross = over.some((a) => a.big) ? over.filter((a) => a.big) : named ? over : []; /* not the street that goes on straight ahead under another name */ if (!E || !cross.length || !(E.cls === 'primary' || E.cls === 'secondary')) return;
  const names = new Set(cross.map((a) => baseName(a.name))); if (names.size > 1) return; const full = new Set(cross.map((a) => a.name)), name = full.size > 1 ? [...names][0]! : [...full][0]!, s = splitStreet(name), w = Math.min(1.75, 0.5 + bladeWidth(name)), nx = Math.cos(yaw), nz = -Math.sin(yaw);
  // (+x of the model runs along the arm) nothing of it may hang where a pantograph passes
  for (let u = ARM.u - w / 2 - 0.1; u <= ARM.u + w / 2 + 0.1; u += 0.1) if (way.pan.at(x + nx * u, z + nz * u) < 255) return; faced.add(`${n},${e}`);
  const px = x + nx * ARM.u, pz = z + nz * ARM.u; file.names.push([NameForm.Arm, r3(px), r3(CURB_H + ARM.y), r3(pz), r3(yaw), 0, r3(w), ARM.h, order(`arm|${s.main}|${s.type}|${s.dir}|${r3(w)}`), -1, '']); tally('on arms');
});

// ---- public transport ------------------------------------------------------------------------------------------------------------------------
file.transit = hangTransit({ site, way, map: calls, lines, posts, order, tally, stands });

// ---- signs for the traffic, then those for parking ------------------------------------------------------------------------------------------------
const law = (await Bun.file(join(import.meta.dir, 'rules.json')).json()) as RulesFile, rules = new RuleMap(streets, road), all: Hanging = { site, way, things, hung, apart, namePosts: posts.map((q) => [q[1], q[2]]), posts, lamps: file.lamps, wooden, poleOf, corners: cornersOf, schools, order, tally, R }, hook = hanger(all);
hangTraffic(all, hook, law, rules); hangCurb(all, hook, law, rules); file.plates = [...hook.plates, ...(streets.boards ?? []).map(([x, y, z, yaw, r, id]): Plate => [x, y, z, yaw, r, order(id)])]; if (streets.boards?.length) count['on the expressway'] = streets.boards.length; file.attribution = `${file.attribution}. ${law.source}`;

// ---- done ---------------------------------------------------------------------------------------------------------------------------------------
const notOurs = (q: StreetsFile['furniture'][number]): boolean => q[0] !== POST && q[0] !== TRAFFIC_POST && q[0] !== SUBWAY_POLE;
const dir = f.out ?? DATA, before = streets.furniture.length; streets.furniture = [...streets.furniture.filter(notOurs), ...posts];
const own = (await Bun.file(join(DATA, 'streets.json')).json()) as StreetsFile; own.furniture = [...own.furniture.filter(notOurs), ...posts]; own.signals = streets.signals; own.edges.forEach((e, i) => { e.name = streets.edges[i]!.name; }); own.streetNames = streets.streetNames; await Bun.write(join(dir, 'streets.json'), JSON.stringify(own)); const text = JSON.stringify(file); await Bun.write(join(dir, 'roadsigns.json'), text);
console.log(`road signs: ${Object.entries(count).map(([k, v]) => `${v} ${k}`).join(', ')}; ${art.length} pictures, ${(text.length / 1024).toFixed(0)} KB; furniture ${before} → ${own.furniture.length}; ${arms0} arms of signals taken off that did not reach over the road; ${((performance.now() - t0) / 1000).toFixed(1)} s`); if (left.length) console.log(`no room for a sign: ${left.join('; ')}`);

if (f.plan) { // a plan from above, for looking at it
  const [cx, cz, rad, to] = f.plan.split(',') as [string, string, string, string], X = Number(cx), Z = Number(cz), Q = Number(rad), S = 1400 / (2 * Q), P = (x: number, z: number) => `${((x - X + Q) * S).toFixed(1)},${((z - Z + Q) * S).toFixed(1)}`, near = (x: number, z: number) => Math.abs(x - X) < Q * 1.3 && Math.abs(z - Z) < Q * 1.3, ring = (r: number[]) => `M${Array.from({ length: r.length / 2 }, (_, i) => P(r[i * 2]!, r[i * 2 + 1]!)).join('L')}Z`, out: string[] = [];
  const polys = (l: { outer: number[]; holes?: number[][] }[], c: string) => out.push(`<path fill-rule="evenodd" fill="${c}" d="${l.flatMap((p) => [p.outer, ...(p.holes ?? [])]).map(ring).join('')}"/>`); polys(streets.sidewalk, '#c9c6bf'); polys(streets.plaza, '#d8cdb8'); polys(streets.grass, '#9db886'); polys(streets.road, '#6d6f73');
  for (const b of site.buildings) if (near(b.outer[0]!, b.outer[1]!) || near(b.outer[4] ?? 1e9, b.outer[5] ?? 1e9)) out.push(`<path fill="#8f8478" stroke="#444" d="${ring(b.outer)}"/>`); for (const l of streets.tram) { const q: string[] = []; for (let i = 0; i < l.length; i += 2) if (near(l[i]!, l[i + 1]!)) q.push(P(l[i]!, l[i + 1]!)); if (q.length > 1) out.push(`<polyline fill="none" stroke="#223" points="${q.join(' ')}"/>`); }
  const dot = (x: number, z: number, r: number, c: string) => { if (near(x, z)) out.push(`<circle cx="${P(x, z).split(',')[0]}" cy="${P(x, z).split(',')[1]}" r="${(r * S).toFixed(1)}" fill="${c}"/>`); }; for (const t of streets.trees) dot(t[0], t[1], t[3] * 0.78, 'rgba(60,120,50,.35)'); for (const l of streets.lamps) dot(l[0], l[1], 0.16, '#e0a000'); for (const q of streets.signals) dot(q[0], q[1], 0.16, '#d02020'); for (const q of streets.furniture) dot(q[1], q[2], 0.12, q[0] === POST ? '#0040ff' : '#777');
  for (const [form, x, y, z, yaw, r, w, , a, , num] of file.names) if (near(x, z)) { const dx = form === 2 ? Math.cos(yaw) : -Math.sin(yaw), dz = form === 2 ? -Math.sin(yaw) : -Math.cos(yaw), a0 = form === 2 ? -w / 2 : r + 0.03, a1 = form === 2 ? w / 2 : a0 + w, [ax, az] = P(x + dx * a0, z + dz * a0).split(','), [bx, bz] = P(x + dx * a1, z + dz * a1).split(','); out.push(`<line x1="${ax}" y1="${az}" x2="${bx}" y2="${bz}" stroke="${form === 2 ? '#8020c0' : form === 1 ? '#000' : '#1c50c0'}" stroke-width="${0.12 * S}"/><text x="${bx}" y="${bz}" font-size="13" fill="#000">${art[a]!.split('|').slice(1, 4).join(' ')} ${num} ${y.toFixed(1)}</text>`); }
  await Bun.write(to, `<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="1400"><rect width="1400" height="1400" fill="#e6e2da"/>${out.join('')}</svg>`);
}
