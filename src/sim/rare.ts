/**
 * What one turns round for: a supercar. One vehicle in some two hundred by day, more of them where people go to be seen, on warm evenings and at weekends, and none at
 * all as soon as there is snow or salt on the road. Everything here is drawn from the number of a vehicle or of a parking space and never from the random sequence of the
 * traffic, so all others drive and stand exactly as they would without it.
 */
import type { Ctx } from './ctx.ts';
import type { Doors } from './doors.ts';
import type { Traffic } from './traffic.ts';
import { VT } from './types.ts';
import { clamp01, hash2, hypot, smooth } from './util.ts';

export const EXOTIC: ReadonlySet<number> = new Set([VT.Supercar, VT.SuperGt]);
/** Whose place one of them may take: an ordinary private car. */
const PLAIN: ReadonlySet<number> = new Set([VT.Sedan, VT.Hatch, VT.Suv]);
/** Share of the private cars, which are six in ten of all that drive, on a warm dry day in an ordinary street. */
const SHARE = 0.026;

/** Streets one drives along to be seen; Yorkville lies on the midtown sheet of the map. */
const SCENE = /^(Yorkville Avenue|Cumberland Street|Hazelton Avenue|Bay Street|King Street West)$/;
/** The Entertainment District: from Spadina to University, from Richmond to Front. Only on the sheet with King Street West on it do these numbers mean anything. */
const CLUBS = { x0: -1140, x1: -240, z0: -490, z1: 200 };
export const scene = (street: string, x: number, z: number): number => (SCENE.test(street) || (/^(Richmond|Adelaide|Wellington|Front|John|Peter|Blue Jays|Mercer|Duncan|Simcoe)/.test(street) && x > CLUBS.x0 && x < CLUBS.x1 && z > CLUBS.z0 && z < CLUBS.z1) ? 1 : 0);

/** With snow or salt about they stay in the garage. */
export const garaged = (c: Ctx): boolean => c.snow > 0.01 || c.snowCover > 0.01 || c.temp < 1;
/** Chance that a private car starting here now is one of them. */
function share(c: Ctx, place: number): number {
  const warm = smooth(4, 17, c.temp), evening = Math.max(smooth(16.5, 19, c.hour), 1 - smooth(1, 2.5, c.hour)), free = c.date >= 0 && (c.weekday === 0 || c.weekday === 6 || (c.weekday === 5 && c.hour > 16)) ? 1 : 0;
  return SHARE * (0.4 + 0.6 * warm) * (1 - 0.6 * clamp01(c.rain * 2)) * (1 + place * (0.3 + warm * (0.7 * evening + 0.4 * free)));
}
/** So many of one model at a time are enough: one supercar, a few of the others. */
const MOST: Partial<Record<number, number>> = { [VT.Supercar]: 1, [VT.SuperGt]: 3, [VT.Fastback]: 3 };
export const enough = (type: number, tr: Pick<Traffic, 'hi' | 'alive' | 'type'>): boolean => { let n = MOST[type] ?? 1e9; for (let v = 0; v < tr.hi; v++) if (tr.alive[v] && tr.type[v] === type && --n <= 0) return true; return false; };
/** What starts instead of `type`. */
export function rare(type: number, tr: Pick<Traffic, 'nextId' | 'hi' | 'alive' | 'type'>, c: Ctx, street: string, x: number, z: number): number {
  if (!PLAIN.has(type)) return type; const id = tr.nextId, r = hash2(id, 7717);
  if (r >= SHARE * 2.4 || r >= share(c, scene(street, x, z))) return type;
  const t = hash2(id, 7718) < 0.25 && !garaged(c) ? VT.Supercar : VT.SuperGt; return enough(t, tr) ? type : t;
}

const pcg = (v: number): number => { const s = (Math.imul(v, 747796405) + 2891336453) >>> 0, w = Math.imul((s >>> ((s >>> 28) + 4)) ^ s, 277803737) >>> 0; return ((w >>> 22) ^ w) >>> 0; };
/**
 * The number by which a vehicle is drawn. How dirty it is, all of it from the paint to the tyres, hangs on that number (`soilOf` in wear.wgsl), so nine in ten of these
 * cars pass on to the next one until it says "just washed". Their plates and drivers come from it as well, and stay the same for as long as the car is there.
 */
export function washed(type: number, id: number): number {
  if (!EXOTIC.has(type) || id % 10 === 7) return id;
  for (let k = 0; k < 40; k++) { const q = id + k * 1009, key = Math.floor(Math.fround((q * 0.61803) % 1) * 16777216); if (pcg((key + Math.imul(201, 0x9e3779b9)) >>> 0) < 0.5 * 2 ** 32) return q; }
  return id;
}

/** Parking spaces along the streets, the first `n`: now and then one stands outside a hotel or where the clubs are, hardly ever anywhere else, and never two close together. */
export function parkRare(n: number, X: ArrayLike<number>, Z: ArrayLike<number>, type: Uint8Array, doors: Doors | null | undefined, seed: number): void {
  const at: number[] = [], hotels: number[] = []; if (doors) for (let d = 0; d < doors.n; d++) if (doors.hotel[d]) hotels.push(d);
  for (let i = 0; i < n; i++) {
    const r = hash2(i, seed + 7719); if (r > 0.11 || !PLAIN.has(type[i]!)) continue; const x = X[i]!, z = Z[i]!;
    const odds = hotels.some((d) => hypot(doors!.x[d]! - x, doors!.z[d]! - z) < 55) ? 0.11 : x > CLUBS.x0 - 900 && x < CLUBS.x1 && z > CLUBS.z0 && z < CLUBS.z1 ? 0.025 : 0.012;
    if (r > odds || at.some((k) => hypot(X[k]! - x, Z[k]! - z) < 90)) continue; at.push(i); type[i] = hash2(i, seed + 7720) < 0.35 ? VT.Supercar : VT.SuperGt;
  }
}
