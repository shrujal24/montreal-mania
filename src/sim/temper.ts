/**
 * The angry driver: a very rare one who drives far too fast, sits on the bumper of whoever is ahead and leans on the horn. Red lights, people on the road and the room he needs to stop
 * count for him as for everybody else. Who it is follows from the number of the car.
 */
import { VT } from './types.ts';

/** One car in so many. */ export const ONE_IN = 170;
const CARS = new Set<number>([VT.Sedan, VT.Hatch, VT.Suv, VT.Taxi, VT.Pickup, VT.Van, VT.Electric, VT.Crossover, VT.Supercar, VT.SuperGt, VT.Fastback, VT.Wagon]);
const mix = (n: number, k: number): number => { let h = Math.imul(n ^ 0x51ed270b, 0x85ebca6b) ^ Math.imul(k + 0x165667b1, 0xc2b2ae35); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };
export const angry = (id: number, type: number, oneIn = ONE_IN): boolean => CARS.has(type) && mix(id, 1) * oneIn < 1;
/** How he drives: so many times the speed that is allowed, seconds and metres behind the one ahead, acceleration and braking that he finds normal. */
export const temper = (id: number): { pace: number; T: number; s0: number; amax: number; bcom: number } => ({ pace: 1.4 + 0.2 * mix(id, 2), T: 0.55 + 0.15 * mix(id, 3), s0: 1.2 + 0.3 * mix(id, 4), amax: 3 + 0.6 * mix(id, 5), bcom: 3 });
/** Seconds between two honks of a burst, how many honks, and how long he holds back afterwards. */
export const burst = (id: number, n: number): { gap: number; honks: number; rest: number } => { const r = mix(id, 20 + n); return { gap: r < 0.4 ? 0.3 : 0.42, honks: 1 + Math.floor(mix(id, 60 + n) * 4), rest: 5 + 11 * mix(id, 100 + n) }; };
/** Sideways acceleration in bends and braking towards them, m/s². */ export const DARING = { side: 2.8, ease: 2.2 } as const;
