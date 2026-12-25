/** Mixes the colours of parked cars, whoever chose their places. */
import { hueOf } from '../shared/paint.ts';
import { VT } from './types.ts';
import { Buckets, hash2, hypot } from './util.ts';

/** Vehicles whose paint their owners chose. */
export const PRIVATE: ReadonlySet<number> = new Set([VT.Sedan, VT.Hatch, VT.Suv, VT.Pickup, VT.Electric, VT.Crossover, VT.Fastback, VT.Wagon]);

/** Whoever would stand beside one of the same colour draws again. One in five does not mind: twins happen, rows of them do not. */
export function mixColours(x: number[], z: number[], type: number[], tint: number[]): void {
  const near = new Buckets(x, z, x.length, 8), hue = (i: number) => hueOf(type[i] === VT.Pickup, tint[i]!);
  for (let i = 0; i < x.length; i++) {
    if (!PRIVATE.has(type[i]!) || hash2(i, 4071) < 0.2) continue; const twin = () => { const h = hue(i); return near.some(x[i]!, z[i]!, 7.4, (k) => k < i && PRIVATE.has(type[k]!) && hypot(x[k]! - x[i]!, z[k]! - z[i]!) < 7.4 && hue(k) === h); };
    for (let n = 1; n < 5 && twin(); n++) tint[i] = hash2(i * 8 + n, 4077);
  }
}
