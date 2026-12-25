/**
 * The railway over King, Queen and Dufferin Street. Up to now both lines west of Strachan Avenue lay in a cut seven metres deep and every street crossed them on a bridge. The northern line
 * really climbs out of its cut and lies level with the land from about x -3100 on, and there the three streets dive below it. This script takes their bridges out of streets.json and lets the
 * tracks go over on one of their own; streets.ts and ways.ts do the same when everything is built anew. Beyond the
 * map the tracks of the same line come down to the land from the height that they have at the edge (ways.json).
 *
 *   LAND=fine bun tools/data/rail-west.ts [--dry] [--force]        after streets.ts and viaduct.ts; before supports.ts, fences.ts, extras.ts, roadsigns.ts and footholds.ts
 *
 * Belongs to the new land: without it (`RAIL_FINE` in src/shared/sheets.ts) the tracks have no height at which to cross. How high they lie says `bedAt`; `top` in the file is only the mean of it.
 * A second run changes nothing.
 */
import type { WaysFile } from '../../src/render/water/ways.ts';
import type { StreetsFile } from '../../src/shared/city-types.ts';
import { WAYS_END } from '../../src/shared/geo-ref.ts';
import { cutFloor, farBed, trackless } from '../../src/shared/rail-bends.ts';
import { GATE_X, VIADUCT_X, bedAt } from '../../src/shared/rail.ts';
import { RAIL_FINE } from '../../src/shared/sheets.ts';
import { NameForm, type RoadSignsFile } from '../../src/world/roadsigns-types.ts';
import { flags } from '../lib/browser.ts';
import { layLand } from '../lib/land.ts';
import { baked } from '../lib/where.ts';

/** Where the northern line lies out of its cut: west of Strachan Avenue and north of the southern line. */
const X = -2600, Z = -60;
/** Room that a streetcar with what stands on its roof and its wire need below a bridge, and the thickness of the one that carries the tracks (a floor hung between two girders, thinner than the slabs at the station: guessed). */
const ROOM = 4.05, SLAB = 0.8;

type Deck = StreetsFile['decks'][number]; type Streets = Pick<StreetsFile, 'decks' | 'rail'> & { edges: readonly { name?: string; width?: number; pts: readonly number[]; elev?: readonly number[] }[] };
const r2 = (v: number): number => Math.round(v * 100) / 100, all = (d: Deck, want: (v: number) => boolean, z = 0): boolean => d.poly.outer.every((v, i) => (i & 1) !== z || want(v));
const within = (r: readonly number[], x: number, z: number): boolean => { let c = false; for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) if (r[i + 1]! > z !== r[k + 1]! > z && x < ((r[k]! - r[i]!) * (z - r[i + 1]!)) / (r[k + 1]! - r[i + 1]!) + r[i]!) c = !c; return c; };
/** The decks with the tracks over the three streets. The land has to be there (`layLand`). */
export function tracksOver(s: Streets): { decks: Deck[]; carried: number; ends: number; tops: number; low: string[] } {
  const out: Deck[] = [], low: string[] = []; let carried = 0, ends = 0, tops = 0;
  const north = (d: Deck): boolean => all(d, (x) => x < X) && all(d, (z) => z < Z, 1), end = (d: Deck): boolean => all(d, (x) => x <= GATE_X + 0.01), mean = (d: Deck): number => { const o = d.poly.outer; let y = 0; for (let i = 0; i < o.length; i += 2) y += bedAt(o[i]!, o[i + 1]!); return r2((y * 2) / o.length); };
  for (const d of s.decks) {
    if (north(d) && d.kind === 'bridge') { if (end(d)) ends++; else carried++; continue; } // (the one at the end of the data hid where the tracks stop)
    if (north(d) && d.kind === 'under') { out.push(end(d) ? { ...d, kind: 'cut', top: mean(d) } : { ...d, kind: 'rail', top: mean(d), thickness: SLAB }); continue; }
    const bed = (d.kind === 'cut' || d.kind === 'under') && all(d, (x) => x < -2000) && !trackless(d, s.rail), top = bed ? mean(d) : d.top; // (what holds no track is the expressway in a cut of its own)
    if (top !== d.top) tops++; out.push(top === d.top ? d : { ...d, top });
  }
  for (const d of out) if (d.kind === 'rail' && north(d)) for (const e of s.edges) if (!e.elev) for (let i = 0; i + 3 < e.pts.length; i += 2) { // is there room for the street below?
    const ax = e.pts[i]!, az = e.pts[i + 1]!, dx = e.pts[i + 2]! - ax, dz = e.pts[i + 3]! - az, L = Math.hypot(dx, dz) || 1; for (let u = 0; u <= L; u += 4) for (const o of [-0.4, 0, 0.4]) { const w = (o * (e.width ?? 0)) / L, x = ax + (dx * u) / L - dz * w, z = az + (dz * u) / L + dx * w, free = bedAt(x, z) - SLAB; if (free < ROOM && within(d.poly.outer, x, z)) low.push(`${e.name ?? 'a street'} at ${x.toFixed(0)}, ${z.toFixed(0)}: ${free.toFixed(2)} m below the tracks`); }
  }
  return { decks: out, carried, ends, tops, low };
}

/** The columns below bridges over the railway (streets.piers of supports.ts): those of the bridges that are gone go as well, the others stand on the bed as it lies now. Says how many. */
export function footPiers(s: Pick<StreetsFile, 'piers' | 'decks' | 'rail'>): [gone: number, moved: number] {
  const over = s.decks.filter((d) => d.kind === 'bridge'), old = s.piers ?? [], floor = cutFloor(s), keep = old.filter(([x, z]) => over.some((d) => within(d.poly.outer, x, z))); let moved = 0;
  for (const p of keep) if (p[0] < VIADUCT_X) { const y = r2(floor(p[0], p[1])); if (p[3] !== y) { p[3] = y; moved++; } } if (keep.length !== old.length) s.piers = keep; return [old.length - keep.length, moved];
}

/** Is a place below the bridges and banks that carry the tracks in the west, or right beside them? No lamp and no pole for wires can stand there. */
export function belowTracks(s: Pick<StreetsFile, 'decks'>): (x: number, z: number) => boolean {
  const over = s.decks.filter((d) => RAIL_FINE && ((d.kind === 'rail' && all(d, (x) => x < VIADUCT_X)) || (d.kind === 'cut' && d.top > 1))), near = (x: number, z: number): boolean => over.some((d) => [[0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]].some(([a, b]) => within(d.poly.outer, x + a!, z + b!))); return near;
}
/** Street lamps are higher than the bridges and would stand through them. */
export function lampsOut(s: Pick<StreetsFile, 'lamps' | 'decks'>): number[] { const below = belowTracks(s), gone = s.lamps.flatMap(([x, z], i) => (below(x, z) ? [i] : [])); s.lamps = s.lamps.filter(([x, z]) => !below(x, z)); return gone; }

/** Signals below the bridges hang on their pole: an arm over the road would reach into the girders. */
export function armsOff(s: Pick<StreetsFile, 'signals' | 'decks'>): [x: number, z: number][] { const below = belowTracks(s), out: [number, number][] = []; for (const q of s.signals) if (q[5] !== 0 && below(q[0], q[1])) { q[5] = 0; out.push([q[0], q[1]]); } return out; }
/** The name signs count the lamps of streets.json, and one of them hung on each arm that is gone. Says how many go. */
export function signsAfter(r: Pick<RoadSignsFile, 'lamps' | 'names'>, lamps: readonly number[], arms: readonly (readonly [number, number])[]): number {
  const n = r.names.length; r.names = r.names.filter((q) => q[0] !== NameForm.Arm || !arms.some(([x, z]) => Math.hypot(q[1] - x, q[3] - z) < 3)); r.lamps = r.lamps.filter((i) => !lamps.includes(i)).map((i) => i - lamps.filter((k) => k < i).length); return n - r.names.length;
}

/** Beyond the map the northern line comes from as high as it lies at the edge down to the land there (public/data/ways.json, as ways.ts packs it). Says how many points moved. */
export function raiseNorth(w: WaysFile): number {
  let moved = 0; const MOST = 15;
  w.rail = w.rail.map((l) => {
    const p: number[][] = []; let x = 0, z = 0, y = 0; for (let i = 0; i < l.length; i += 4) p.push([(x += l[i]!), (z += l[i + 1]!), (y += l[i + 2]!), l[i + 3]!]); const u = w.unit, mine = (q: readonly number[]): boolean => q[0]! * u <= WAYS_END.west + 0.01 && q[1]! * u < -700 && q[1]! * u > -1450; if (!p.some(mine)) return l;
    const o: number[][] = []; for (const [i, q] of p.entries()) { const a = p[i - 1]; if (a && mine(a) && mine(q)) { const n = Math.ceil((Math.hypot(q[0]! - a[0]!, q[1]! - a[1]!) * u) / MOST - 0.02); for (let k = 1; k < n; k++) o.push([Math.round(a[0]! + ((q[0]! - a[0]!) * k) / n), Math.round(a[1]! + ((q[1]! - a[1]!) * k) / n), a[2]!, a[3]!]); } o.push(q.slice()); }
    for (const q of o) if (mine(q)) { const h = Math.round(farBed(q[0]! * u, q[1]! * u) / u); if (h !== q[2]) { q[2] = h; moved++; } }
    const r: number[] = []; let a = 0, b = 0, c = 0; for (const q of o) { r.push(q[0]! - a, q[1]! - b, q[2]! - c, q[3]!); [a, b, c] = q as [number, number, number]; } return r;
  });
  return moved;
}

if (import.meta.main) {
  const { f } = flags(), path = baked('streets.json'), s = (await Bun.file(path).json()) as StreetsFile; if (!RAIL_FINE) { console.log('rail-west.ts needs the new land: LAND=fine'); process.exit(1); } await layLand();
  const { decks, carried, ends, tops, low } = tracksOver(s); console.log(`railway in the west: ${carried} bridges of streets gone, the tracks go over instead; ${ends} at the end of the data; ${tops} pieces of the bed with their new height`);
  if (low.length) { console.log(`TOO LOW at ${low.length} places (${ROOM} m wanted), for example ${low.slice(0, 4).join('; ')}. Are the dips in the land file?`); if (!f.force) process.exit(1); }
  s.decks = decks; const [gone, moved0] = footPiers(s), lamps = lampsOut(s), arms = armsOff(s); console.log(`columns below bridges: ${gone} gone with their bridge, ${moved0} with their foot on the new bed; ${lamps.length} street lamps taken out from below the new bridges, ${arms.length} signals there without their arm`);
  if (!f.dry && carried + ends + tops + gone + moved0 + lamps.length + arms.length) await Bun.write(path, JSON.stringify(s));
  const hung = baked('roadsigns.json'); if (lamps.length + arms.length && (await Bun.file(hung).exists())) { const r = (await Bun.file(hung).json()) as RoadSignsFile, n = signsAfter(r, lamps, arms); if (!f.dry) await Bun.write(hung, JSON.stringify(r)); console.log(`name signs: ${n} gone with an arm; the lamps that carry one have their new numbers`); }
  const far = baked('ways.json'), w = (await Bun.file(far).json()) as WaysFile, moved = raiseNorth(w); console.log(`beyond the map: ${moved} points of the tracks with their new height`); if (!f.dry && moved) await Bun.write(far, JSON.stringify(w));
}
