/**
 * How high the railway really lies west of the viaduct: src/shared/rail-heights.ts, read by `bedAt` in src/shared/rail.ts.
 *
 *   bun tools/data/rail-heights.ts [--show]      (after streets.ts, when tracks have moved)
 *
 * Source: tools/lib/ground.ts, laser scans, asked at every track. West of Bathurst Street there are two lines, each with heights of its own: the median over its tracks, then a smooth
 * curve through these, as rails have no kinks. East of it the survey is no use under the ballpark, below bridges and in the fly-under: there the numbers in KNOWN were read off
 * track by track and checked by eye.
 */
import type { StreetsFile } from '../../src/shared/city-types.ts';
import { groundAt } from '../lib/ground.ts';
import { baked } from '../lib/where.ts';

const X0 = -4240, STEP = 20, N = 193, streets = (await Bun.file(baked('streets.json')).json()) as StreetsFile, X = (k: number) => X0 + k * STEP;
/** x and height above the sea, where both lines run side by side. */
const KNOWN: readonly (readonly [number, number])[] = [[-1800, 77], [-1760, 76.8], [-1720, 76.75], [-1680, 76.8], [-1640, 77], [-1560, 77.3], [-1480, 77.4], [-1400, 77.4], [-1320, 77.4], [-1240, 77.5], [-1160, 77.9], [-1080, 78.1], [-1000, 78.3], [-960, 78.4], [-880, 78.8], [-800, 79.4], [-760, 80.2], [-720, 80.9], [-680, 81], [-640, 80.9], [-600, 81], [-560, 81.1], [-520, 81.2], [-480, 81.4], [-440, 81.7], [-400, 81.75]];
/**
 * A train is up to 4.9 m high and a bridge a metre thick, so the rails lie at least 6 m below the street over them. The survey has a little less below these two bridges of the southern line:
 * x and the height the rails must not pass there.
 */
const ROOM: readonly (readonly [number, number])[] = [[-2553, 79.86], [-3850, 82.57]];

const med = (a: number[]): number => { const s = a.filter((v) => !Number.isNaN(v)).sort((p, q) => p - q); return s.length ? s[s.length >> 1]! : NaN; };
const lines = (x: number): [number[], number[]] | null => { const o: number[] = []; for (const l of streets.rail) for (let i = 2; i < l.length; i += 2) { const a = l[i - 2]!, b = l[i]!; if (a !== b && (a - x) * (b - x) <= 0) o.push(l[i - 1]! + ((x - a) / (b - a)) * (l[i + 1]! - l[i - 1]!)); } if (o.length < 2) return null; o.sort((a, b) => a - b); let c = 0, gap = 0; for (let i = 1; i < o.length; i++) if (o[i]! - o[i - 1]! > gap) { gap = o[i]! - o[i - 1]!; c = i; } return [o.slice(0, c), o.slice(c)]; };
/** A smooth curve through points (x, height, weight): its bends cost, a point far off it counts less and less. */
function curve(p: readonly (readonly [number, number, number])[]): number[] {
  let h = new Float64Array(N).fill(80), rob = p.map(() => 1);
  for (let round = 0; round < 8; round++) {
    const A = Array.from({ length: N }, () => new Float64Array(N + 1)), add = (k: number[], c: number[], v: number, w: number): void => { for (let a = 0; a < k.length; a++) { for (let b = 0; b < k.length; b++) A[k[a]!]![k[b]!]! += w * c[a]! * c[b]!; A[k[a]!]![N]! += w * c[a]! * v; } };
    p.forEach(([x, y, w], q) => { const g = Math.min(N - 1.001, Math.max(0, (x - X0) / STEP)), i = Math.floor(g), t = g - i; add([i, i + 1], [1 - t, t], y, w * rob[q]!); }); for (let k = 1; k < N - 1; k++) add([k - 1, k, k + 1], [1, -2, 1], 0, 60);
    for (let c = 0; c < N; c++) { let best = c; for (let r = c + 1; r < N; r++) if (Math.abs(A[r]![c]!) > Math.abs(A[best]![c]!)) best = r; [A[c], A[best]] = [A[best]!, A[c]!]; for (let r = c + 1; r < N; r++) { const f = A[r]![c]! / A[c]![c]!; if (f) for (let k = c; k <= N; k++) A[r]![k]! -= f * A[c]![k]!; } }
    const y = new Float64Array(N); for (let r = N - 1; r >= 0; r--) { let s = A[r]![N]!; for (let k = r + 1; k < N; k++) s -= A[r]![k]! * y[k]!; y[r] = s / A[r]![r]!; } h = y;
    rob = p.map(([x, v]) => { const g = Math.min(N - 1.001, Math.max(0, (x - X0) / STEP)), i = Math.floor(g), d = v - (h[i]! + (h[i + 1]! - h[i]!) * (g - i)); return 1 / (1 + (d / 0.6) ** 2) ** 2; });
  }
  return [...h];
}
const table = [0, 1].map((side) => {
  const p: [number, number, number][] = KNOWN.map(([x, y]) => [x, y, 6]); for (let k = 0; k < N && X(k) < -1840; k++) { const l = lines(X(k)); const v = l ? med(l[side]!.map((z) => groundAt(X(k), z))) : NaN; if (!Number.isNaN(v)) p.push([X(k), v, 1]); }
  let h = curve(p); if (side) for (let round = 0; round < 6; round++) { let over = 0; for (const [x, top] of ROOM) { const g = (x - X0) / STEP, i = Math.floor(g), y = h[i]! + (h[i + 1]! - h[i]!) * (g - i); if (y > top + 0.01) { over++; for (let k = 0; k < N; k++) { const d = Math.abs(X(k) - x), t = Math.max(0, 1 - Math.max(0, d - 20) / 170); h[k]! -= (y - top) * t * t * (3 - 2 * t); } } } if (!over) break; }
  return h;
});
const places = [0, 1].map((side) => Array.from({ length: Math.floor((N - 1) / 5) + 1 }, (_, q) => { const l = lines(Math.max(-4170, X(q * 5))); const z = l && X(q * 5) < -1790 ? l[side]! : l ? [...l[0], ...l[1]] : [270]; return Math.round((z[0]! + z[z.length - 1]!) / 2); }));
const list = (a: number[]): string => { const o: string[] = []; for (let i = 0; i < a.length; i += 20) o.push('  ' + a.slice(i, i + 20).join(', ') + ','); return o.join('\n'); };
const text = `/** Made by tools/data/rail-heights.ts, do not edit. Heights of the railway west of the viaduct in centimetres above the sea, every ${STEP} m from x = ${X0}: laser scans of 2023 and 2024, HRDEM Mosaic, Natural Resources Canada. */
export const RAIL_X0 = ${X0}, RAIL_STEP = ${STEP};
/** The northern line, over King, Queen and Dufferin Street. East of Bathurst Street both are one. */
export const RAIL_NORTH: readonly number[] = [
${list(table[0]!.map((v) => Math.round(v * 100)))}
];
/** The southern line, past the Exhibition. */
export const RAIL_SOUTH: readonly number[] = [
${list(table[1]!.map((v) => Math.round(v * 100)))}
];
/** Where the middle of each line lies, z every ${STEP * 5} m. */
export const RAIL_NORTH_Z: readonly number[] = [
${list(places[0]!)}
], RAIL_SOUTH_Z: readonly number[] = [
${list(places[1]!)}
];
`;
await Bun.write(Bun.fileURLToPath(new URL('../../src/shared/rail-heights.ts', import.meta.url)), text);
let steep = 0; for (const t of table) for (let k = 1; k < N; k++) steep = Math.max(steep, Math.abs(t[k]! - t[k - 1]!) / STEP); console.log(`rail-heights.ts: 2 x ${N} heights, steepest ${(steep * 100).toFixed(2)} %`);
if (process.argv.includes('--show')) for (let k = 0; k < N; k += 5) { const l = lines(X(k)); const v = l?.map((g) => med(g.map((z) => groundAt(X(k), z)))); console.log(X(k), 'N', table[0]![k]!.toFixed(2), v?.[0]?.toFixed(1), 'z', places[0]![k / 5], ' S', table[1]![k]!.toFixed(2), v?.[1]?.toFixed(1), 'z', places[1]![k / 5]); }
