/**
 * Where restaurants and bars put their tables out: the known ones of patios.tsv, and a share of the others on streets that are famous for it
 * (King Street West, Queen Street West, Baldwin, Kensington Market, The Esplanade, Front Street East, Queens Quay). Sidewalk patios keep 1.8 m free for
 * walkers, curb-lane cafés (CaféTO) stand only where no traffic, streetcar, bike, stop, hydrant or crossing is in the way.
 *
 *   bun tools/data/patios.ts [--out /abs/patios.json]     needs streets.json and buildings.json; run before extras.ts
 */
import { baked } from '../lib/where.ts';
import { join } from 'node:path';
import { rng } from '../../src/core/geo.ts';
import { CURB_H } from '../../src/shared/geo-ref.ts';
import type { PatiosFile } from '../../src/shared/patios-types.ts';
import { SHEET } from '../../src/shared/sheets.ts';
import { frontOf } from '../../src/shared/shops.ts';
import { F } from '../../src/sim/lanes.ts';
import { layRoads } from '../../src/sim/prebuilt.ts';
import { CHAIR, DECK, STOOL } from '../../src/models/props/patio.ts';
import { flags } from '../lib/browser.ts';
import { loadSite, ROOT } from './extras/site.ts';

const MTL = SHEET.id === 'montreal', { f } = flags(), site = await loadSite({ patios: false }), { streets, road, land, solid, claim, clear } = site, roads = layRoads(streets), net = roads.net;
const out: PatiosFile = { version: 1, things: {}, open: {}, shut: {}, festoons: [], seats: [], servers: [], solid: [], decks: [], places: [] };
const r2 = (v: number) => Math.round(v * 100) / 100;
const known = (await Bun.file(join(ROOT, MTL ? 'tools/data/patios-montreal.tsv' : 'tools/data/patios.tsv')).text()).split('\n').filter((l) => l && !l.startsWith('#')).map((l) => { const [name = '', , kind = 'auto', note = ''] = l.split('\t'); return { name, kind, note }; });

/** Streets with a name for it: the share of the food and drink places there that get one, and whether the curb lane is used. Stretch in x. */
const STREETS: { name: string; x?: [number, number]; share: number; curb: boolean }[] = MTL ? [
  { name: 'Rue Crescent', share: 0.95, curb: true }, { name: 'Rue Saint-Denis', share: 0.8, curb: true }, { name: 'Boulevard Saint-Laurent', share: 0.55, curb: true }, { name: 'Rue Prince-Arthur Est', share: 0.9, curb: false }, { name: 'Avenue Duluth Est', share: 0.8, curb: true },
  { name: 'Place Jacques-Cartier', share: 1, curb: false }, { name: 'Rue Saint-Paul Est', share: 0.7, curb: false }, { name: 'Rue Saint-Paul Ouest', share: 0.6, curb: false }, { name: 'Rue de la Commune Est', share: 0.8, curb: false }, { name: 'Rue de la Commune Ouest', share: 0.7, curb: false },
  { name: 'Rue Peel', share: 0.5, curb: true }, { name: 'Rue Bishop', share: 0.7, curb: true }, { name: 'Rue Mackay', share: 0.5, curb: true }, { name: 'Rue Stanley', share: 0.6, curb: true }, { name: 'Rue de la Montagne', share: 0.6, curb: true }, { name: 'Rue Sainte-Catherine Ouest', share: 0.4, curb: false }, { name: 'Rue Sainte-Catherine Est', share: 0.6, curb: false },
  { name: 'Rue Notre-Dame Ouest', share: 0.5, curb: true }, { name: 'Rue Émery', share: 0.8, curb: false }, { name: 'Rue Ontario Est', share: 0.4, curb: true }, { name: 'Rue Rachel Est', share: 0.5, curb: true }, { name: 'Rue McGill', share: 0.6, curb: true }, { name: 'Rue De La Gauchetière Ouest', share: 0.5, curb: false }, { name: 'Rue Milton', share: 0.6, curb: false },
] : [
  { name: 'King Street West', x: [-1150, -640], share: 0.95, curb: true }, { name: 'King Street West', share: 0.4, curb: true }, { name: 'Queen Street West', x: [-1400, -300], share: 0.7, curb: true },
  { name: 'Baldwin Street', share: 0.9, curb: true }, { name: 'Kensington Avenue', share: 0.8, curb: false }, { name: 'Augusta Avenue', share: 0.8, curb: true }, { name: 'The Esplanade', share: 0.9, curb: false },
  { name: 'Front Street East', share: 0.7, curb: false }, { name: 'Dundas Street West', x: [-1400, -500], share: 0.45, curb: true }, { name: 'John Street', share: 0.7, curb: false },
  { name: 'Queens Quay West', share: 0.5, curb: false }, { name: 'Church Street', share: 0.4, curb: true }, { name: 'Adelaide Street West', share: 0.25, curb: false }, { name: 'Duncan Street', share: 0.6, curb: false },
];
const lines = streets.edges.filter((e) => e.name && !e.elev);
/** Street that a door looks at. */
function streetOf(x: number, z: number, nx: number, nz: number): { name: string; d: number } {
  let name = '', d = 30;
  for (const e of lines) for (let i = 2; i < e.pts.length; i += 2) {
    const ax = e.pts[i - 2]!, az = e.pts[i - 1]!, dx = e.pts[i]! - ax, dz = e.pts[i + 1]! - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))), px = ax + dx * t - x, pz = az + dz * t - z, l = Math.hypot(px, pz);
    if (l < d && px * nx + pz * nz > l * 0.8) { d = l; name = e.name; }
  }
  return { name, d };
}

// what keeps decks away: stops, hydrants, crossings, bike stations; and the paths of cars, streetcars and bikes
const no: [number, number, number][] = [...streets.stops.filter((q) => q.kind !== 'subway').map((q): [number, number, number] => [q.x, q.z, 16]), ...streets.furniture.flatMap((q): [number, number, number][] => (q[0] === 'hydrant' ? [[q[1], q[2], 4]] : /^bike_/.test(q[0]) ? [[q[1], q[2], 2.5]] : [])), ...net.crossings.flatMap((q): [number, number, number][] => [[q.ax + q.dx * q.k0, q.az + q.dz * q.k0, 8], [q.ax + q.dx * q.k1, q.az + q.dz * q.k1, 8]])];
const paths = new Map<number, [number, number, number][]>(), key = (x: number, z: number) => Math.floor(x / 4) * 8192 + Math.floor(z / 4);
const note = (x: number, z: number, need: number) => { const k = key(x, z), l = paths.get(k); if (l) l.push([x, z, need]); else paths.set(k, [[x, z, need]]); };
for (let el = 0; el < net.nLanes; el++) if (!(net.flag[el]! & F.Elevated)) for (let i = net.p0[el]!; i < net.p0[el]! + net.pn[el]!; i++) note(net.X[i]!, net.Z[i]!, net.flag[el]! & F.Bike ? 0.9 : 1.2);
for (const l of streets.tram) for (let i = 2; i < l.length; i += 2) { const dx = l[i]! - l[i - 2]!, dz = l[i + 1]! - l[i - 1]!, m = Math.max(1, Math.ceil(Math.hypot(dx, dz))); for (let k = 0; k < m; k++) note(l[i - 2]! + (dx * k) / m, l[i - 1]! + (dz * k) / m, 1.75); }
const inLane = (x: number, z: number): boolean => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [px, pz, need] of paths.get(key(x + i * 4, z + j * 4)) ?? []) if (Math.hypot(px - x, pz - z) < need) return true; return false; };

interface Cand { name: string; kind: string; x: number; z: number; nx: number; nz: number; tx: number; tz: number; u0: number; u1: number; door: number; want: string; note: string; street: string; share: number; seed: number; wallD: number }
const cands: Cand[] = [];
for (const s of site.file.shops) {
  if (!['restaurant', 'bar', 'cafe', 'bakery', 'fastfood'].includes(s.kind) || /tim hortons|mcdonald|popeyes|subway|starbucks/i.test(s.name)) continue;
  const b = site.file.buildings[s.b]; if (!b || b.y0 > 1) continue; const fr = frontOf(b, s), st = streetOf(fr.door.x, fr.door.z, fr.nx, fr.nz), k = known.find((q) => s.name.startsWith(q.name));
  if (s.kind === 'fastfood' && !k) continue; const rule = STREETS.find((q) => q.name === st.name && (!q.x || (fr.door.x >= q.x[0] && fr.door.x <= q.x[1])));
  if (!k && !rule) continue; const seed = Math.abs(Math.round(fr.door.x * 131 + fr.door.z * 977)) + 1, door = (fr.door.x - fr.x) * fr.tx + (fr.door.z - fr.z) * fr.tz;
  const share = k ? 1 : rule!.share * (s.kind === 'fastfood' ? 0.2 : s.kind === 'cafe' || s.kind === 'bakery' ? 0.7 : 1) * (s.real ? 1 : 0.6);
  cands.push({ name: s.name, kind: s.kind, x: fr.x, z: fr.z, nx: fr.nx, nz: fr.nz, tx: fr.tx, tz: fr.tz, u0: -fr.width / 2, u1: fr.width / 2, door, want: k?.kind ?? 'auto', note: k?.note ?? '', street: st.name, share, seed, wallD: st.d });
}
cands.sort((a, b) => Number(!!b.note) - Number(!!a.note) || a.seed - b.seed);

let band = 1;
const put = (set: Record<string, number[][]>, id: string, x: number, y: number, z: number, yaw: number) => (set[id] ??= []).push([r2(x), r2(y), r2(z), r2(yaw)]);
const seat = (x: number, z: number, dx: number, dz: number, kind: 0 | 1 | 2, b: number) => out.seats.push({ x: r2(x), z: r2(z), yaw: r2(Math.atan2(-dx, -dz)), kind, band: b });

/** Places one table set; `t` = the direction its chairs face each other along. */
function table(model: 'two' | 'four' | 'high', x: number, z: number, tx: number, tz: number, R: () => number, umbrella: string): void {
  const yaw = Math.atan2(-tz, tx), y = CURB_H, d = model === 'high' ? STOOL : CHAIR; // (local x of the model lies along t)
  put(out.open, model, x, y, z, yaw); put(out.shut, `${model}_shut`, x, y, z, yaw); if (umbrella) { put(out.open, umbrella, x, y, z, yaw); put(out.shut, 'um_shut', x, y, z, yaw); }
  const at: [number, number][] = [[tx, tz], [-tx, -tz], ...(model === 'four' ? ([[-tz, tx], [tz, -tx]] as [number, number][]) : [])];
  at.forEach(([ax, az], i) => { if (i % 2 === 0) band++; seat(x + ax * d, z + az * d, -ax, -az, model === 'high' ? 1 : 0, band); });
}

function sidewalk(c: Cand, R: () => number): number {
  // how far the pavement is free: from the wall out until the road, metre by metre along the front
  const at = (u: number, v: number): [number, number] => [c.x + c.tx * u + c.nx * v, c.z + c.tz * u + c.nz * v];
  const open = (u: number, v: number, r: number): boolean => { const [x, z] = at(u, v); return land.inside(x, z) && !road.inside(x, z) && !solid.inside(x, z) && clear(x, z, r); };
  const known = !!c.note, lo = c.u0 - (known ? 3 : 0.3), hi = c.u1 + (known ? 3 : 0.3);
  for (const D of [3.1, 1.95, 1.2]) {
    // columns of the front where the patio and 1.8 m of way beyond it are free
    const ok: boolean[] = [], N = Math.floor((hi - lo) / 0.5);
    for (let i = 0; i <= N; i++) { const u = lo + i * 0.5; let fine = true; for (let v = 0.25; v <= D - 0.1 && fine; v += 0.45) fine = open(u, v, 0.15); for (let v = D + 0.3; v <= D + 1.75 && fine; v += 0.35) fine = open(u, v, 0.05); ok.push(fine); }
    let best: [number, number] = [0, 0]; for (let i = 0, a = 0; i <= N + 1; i++) if (i > N || !ok[i]) { if ((i - 1 - a) * 0.5 > best[1] - best[0]) best = [lo + a * 0.5, lo + (i - 1) * 0.5]; a = i + 1; }
    const [a, z] = best; if (z - a < 3.2) continue;
    const u0 = a + 0.1, u1 = Math.min(z - 0.1, u0 + 14), deep = D > 2.5, aisle = D > 1.5, pitch = deep ? 2.25 : 2.05, v = deep ? 1.95 : aisle ? D - 0.65 : 0.62;
    const model = deep ? 'four' : c.kind === 'bar' && !aisle ? 'high' : 'two', um = deep ? ['um_cream', 'um_navy', 'um_red', 'um_cream', 'um_yellow'][c.seed % 5]! : '';
    const spots: number[] = []; for (let u = u0 + pitch / 2; u <= u1 - pitch / 2 + 0.05; u += pitch) if (Math.abs(u - c.door) > (aisle ? 0.3 : 1.25) || aisle) spots.push(u + (u1 - u0 - Math.floor((u1 - u0) / pitch) * pitch) / 2);
    if (spots.length < 1 || (!aisle && spots.length < 2)) continue;
    const yaw = Math.atan2(-c.nx, -c.nz), before = out.seats.length;
    for (const u of spots) { const [x, z] = at(u, v); if (model === 'high' && R() < 0.15) continue; table(model, x, z, c.tx, c.tz, R, um); }
    // the rail on the street side and at the ends, with a way in opposite the door
    const way = Math.max(u0 + 0.7, Math.min(u1 - 0.7, c.door)), n = Math.max(2, Math.round((u1 - u0) / 1.5)), w = (u1 - u0) / n, planted = R() < 0.45;
    for (let i = 0; i < n; i++) { const u = u0 + (i + 0.5) * w; if (Math.abs(u - way) < w * 0.6) continue; const [x, z] = at(u, D); put(out.things, planted ? 'planter' : 'rail', x, CURB_H, z, yaw); }
    for (const u of [u0, u1]) if (D > 1.5) { const [x, z] = at(u, D - 0.78); put(out.things, 'rail', x, CURB_H, z, yaw + Math.PI / 2); }
    { const [x, z] = at(way + (way > (u0 + u1) / 2 ? -w * 0.55 : w * 0.55), D - 0.02); put(out.things, 'menu', x, CURB_H, z, yaw); }
    if (aisle) { const [x0, z0] = at(u0 + 0.5, 0.5), [x1, z1] = at(u1 - 0.5, 0.5); if (spots.length >= 2) out.servers.push([r2(x0), r2(z0), r2(x1), r2(z1)]); }
    for (const u of u1 - u0 > 6 ? [u0 + 0.3, u1 - 0.3] : [u1 - 0.3]) if (aisle) { const [x, z] = at(u, D - 0.3); put(out.things, 'heater', x, CURB_H, z, 0); }
    // bulbs: from post to post along the rail and back to the wall
    { const np = Math.max(1, Math.round((u1 - u0) / 4)), P = Array.from({ length: np + 1 }, (_, i) => at(u0 + ((u1 - u0) * i) / np, D)); for (const [x, z] of P) put(out.things, 'post', x, CURB_H, z, 0);
      P.forEach(([x, z], i) => { if (i < np) out.festoons.push([r2(x), 2.88, r2(z), r2(P[i + 1]![0]), 2.88, r2(P[i + 1]![1]), 0.16]); const [wx, wz] = at(u0 + ((u1 - u0) * i) / np, 0.04); out.festoons.push([r2(x), 2.88, r2(z), r2(wx), 3.0, r2(wz), 0.07]); }); }
    out.solid.push([[u0 - 0.1, 0], [u1 + 0.1, 0], [u1 + 0.1, D + 0.08], [u0 - 0.1, D + 0.08]].flatMap(([u, v]) => at(u!, v!).map(r2)));
    for (let u = u0; u <= u1; u += 0.6) for (let q = 0.3; q <= D; q += 0.6) { const [x, z] = at(u, q); claim(x, z, 0.45); }
    return out.seats.length - before;
  }
  return 0;
}

function curb(c: Cand, R: () => number): number {
  if (!STREETS.some((q) => q.name === c.street && q.curb)) return 0;
  // the kerb in front of the door: first step onto asphalt
  let kerb = 0; const edge = (u: number): number => { for (let v = 1; v < 14; v += 0.05) if (road.inside(c.x + c.tx * u + c.nx * v, c.z + c.tz * u + c.nz * v)) return v; return 0; };
  for (const n of [4, 3, 2]) for (const off of [0, -2.5, 2.5, -5, 5]) {
    const L = n * DECK.long, u0 = c.door + off - L / 2, ks = [0, 0.25, 0.5, 0.75, 1].map((t) => edge(u0 + L * t)); if (ks.some((k) => !k) || Math.max(...ks) - Math.min(...ks) > 0.2) continue;
    kerb = Math.max(...ks);
    const at = (u: number, v: number): [number, number] => [c.x + c.tx * u + c.nx * (kerb + v), c.z + c.tz * u + c.nz * (kerb + v)];
    let fine = true; for (let u = u0 - 0.6; u <= u0 + L + 0.6 && fine; u += 0.4) for (let v = 0.15; v <= DECK.wide + 0.1 && fine; v += 0.3) { const [x, z] = at(u, v); fine = road.inside(x, z) && !inLane(x, z) && !no.some(([px, pz, r]) => Math.hypot(px - x, pz - z) < r) && !out.decks.some(([px, pz]) => Math.hypot(px - x, pz - z) < 2); }
    if (!fine) continue;
    const yaw = Math.atan2(-c.nx, -c.nz), before = out.seats.length, um = R() < 0.6 ? ['um_cream', 'um_navy', 'um_red', 'um_yellow'][c.seed % 4]! : '';
    for (let i = 0; i < n; i++) { const [x, z] = at(u0 + (i + 0.5) * DECK.long, DECK.wide / 2); put(out.things, 'deck', x, CURB_H, z, yaw); }
    for (let u = u0 + 0.48; u < u0 + L - 0.3; u += 0.95) { const [x, z] = at(u, DECK.wide - 0.2); put(out.things, 'planter', x, CURB_H, z, yaw); }
    for (const u of [u0 + 0.2, u0 + L - 0.2]) { const [x, z] = at(u, DECK.wide - 0.82); put(out.things, 'planter', x, CURB_H, z, yaw + Math.PI / 2); }
    const nt = Math.floor((L - 0.6) / 1.95); for (let i = 0; i < nt; i++) { const [x, z] = at(u0 + L / 2 + (i - (nt - 1) / 2) * 1.95, 1.12); table('two', x, z, c.tx, c.tz, R, um); }
    { const [x0, z0] = at(u0 + 0.7, 0.3), [x1, z1] = at(u0 + L - 0.7, 0.3); out.servers.push([r2(x0), r2(z0), r2(x1), r2(z1)]); }
    { const np = Math.max(1, Math.round(L / 3.8)), P = Array.from({ length: np + 1 }, (_, i) => at(u0 + 0.08 + ((L - 0.16) * i) / np, DECK.wide - 0.2)); for (const [x, z] of P) put(out.things, 'post', x, CURB_H, z, 0);
      for (let i = 0; i < np; i++) out.festoons.push([r2(P[i]![0]), 2.86, r2(P[i]![1]), r2(P[i + 1]![0]), 2.86, r2(P[i + 1]![1]), 0.18]); }
    for (let u = u0; u <= u0 + L + 0.1; u += 1.2) { const [x, z] = at(u, DECK.wide / 2); out.decks.push([r2(x), r2(z), 1.6]); claim(x, z, 1.2); }
    return out.seats.length - before;
  }
  return 0;
}

for (const c of cands) {
  const R = rng(c.seed); if (R() > c.share) continue; if (c.wallD > 24) continue;
  if (out.places.some((p) => Math.hypot(p.x - c.x, p.z - c.z) < 5)) continue;
  let n = 0, kind = '';
  const tryCurb = () => { if (!n) { n = curb(c, R); if (n) kind = 'curb'; } }, trySide = () => { if (!n) { n = sidewalk(c, R); if (n) kind = 'sidewalk'; } };
  if (c.want === 'curb' || (c.want === 'auto' && R() < 0.55)) { tryCurb(); trySide(); } else { trySide(); if (c.want === 'auto') tryCurb(); }
  if (n) out.places.push({ name: c.name, x: Math.round(c.x), z: Math.round(c.z), kind, seats: n, ...(c.note ? { note: c.note } : {}) });
  else if (c.note) console.log(`no room for ${c.name} at ${c.x.toFixed(0)},${c.z.toFixed(0)} (${c.street || 'no street'})`);
}
await Bun.write(f.out ?? baked('patios.json'), JSON.stringify(out));
console.log(`${out.places.length} patios (${out.places.filter((p) => p.kind === 'curb').length} in the curb lane), ${out.seats.length} seats, ${out.servers.length} servers`);
for (const p of out.places) console.log(`${p.note ? '*' : ' '} ${p.name} ${p.x},${p.z} ${p.kind} ${p.seats}`);
