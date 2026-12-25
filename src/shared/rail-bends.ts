import { WAYS_END } from './geo-ref.ts';
import { bedAt } from './rail.ts';
import { RAIL_STEP } from './rail-heights.ts';
import { landStops } from './rise.ts';
import { RAIL_FINE } from './sheets.ts';

/** An outline of the railway with one more point wherever its bed bends: the bed follows the land (`bedAt` in rail.ts), so walls and fences along it need corners there. Without the new land the outline stays as it is. */
export function bends(ring: number[]): number[] {
  if (!RAIL_FINE) return ring; const out: number[] = [];
  for (let i = 0; i < ring.length; i += 2) {
    const x0 = ring[i]!, z0 = ring[i + 1]!, x1 = ring[(i + 2) % ring.length]!, z1 = ring[(i + 3) % ring.length]!, L = Math.hypot(x1 - x0, z1 - z0), at = landStops(x0, z0, x1, z1); out.push(x0, z0);
    if (L < 0.2) continue; for (let x = Math.ceil(Math.min(x0, x1) / RAIL_STEP) * RAIL_STEP; x < Math.max(x0, x1); x += RAIL_STEP) at.push((x - x0) / (x1 - x0));
    let last = 0; for (const t of at.sort((a, b) => a - b)) if ((t - last) * L > 0.05 && (1 - t) * L > 0.05) { out.push(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t); last = t; }
  }
  return out;
}

/** Beyond the map the northern line climbs on by so much for every metre to the west (as over its last 300 m on the map), until it lies level with the land. */
const CLIMB = 0.01;
/** Height of the northern line's bed at a place beyond the western edge of the map, above the land there. */
export const farBed = (x: number, z: number): number => Math.max(0, bedAt(x, z) + CLIMB * (WAYS_END.west - x));
/** Is this place on the northern line beyond the map? */
export const farNorth = (x: number, z: number): boolean => RAIL_FINE && x < WAYS_END.west && z < -700;
const within = (r: readonly number[], x: number, z: number): boolean => { let c = false; for (let a = 0, b = r.length - 2; a < r.length; b = a, a += 2) if (r[a + 1]! > z !== r[b + 1]! > z && x < ((r[b]! - r[a]!) * (z - r[a + 1]!)) / (r[b + 1]! - r[a + 1]!) + r[a]!) c = !c; return c; };
/** Is this a piece of cut in the west with no track in it? Then it belongs to the expressway, which dives below Dufferin Street there. */
export function trackless(d: { kind: string; poly: { outer: readonly number[] } }, rail: readonly (readonly number[])[]): boolean {
  const r = d.poly.outer; if ((d.kind !== 'cut' && d.kind !== 'under') || !r.every((v, i) => i & 1 || v < -2000)) return false; let x0 = Infinity, x1 = -Infinity; for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]!); x1 = Math.max(x1, r[i]!); }
  for (const l of rail) for (let i = 0; i + 3 < l.length; i += 2) { const ax = l[i]!, az = l[i + 1]!, dx = l[i + 2]! - ax, dz = l[i + 3]! - az; if (Math.max(ax, ax + dx) < x0 || Math.min(ax, ax + dx) > x1) continue; const n = Math.ceil(Math.hypot(dx, dz) / 3) || 1; for (let k = 0; k <= n; k++) if (within(r, ax + (dx * k) / n, az + (dz * k) / n)) return false; } // (a small piece may lie between two points of a track)
  return true;
}
/** Height of the floor of the cuts at a place: the bed of the tracks, or the deeper floor below the expressway. */
export function cutFloor(s: { decks: readonly { kind: string; poly: { outer: readonly number[] } }[]; rail: readonly (readonly number[])[] }): (x: number, z: number) => number {
  const dry = RAIL_FINE ? s.decks.filter((d) => trackless(d, s.rail)) : []; return (x, z) => bedAt(x, dry.some((d) => within(d.poly.outer, x, z)) ? undefined : z);
}
