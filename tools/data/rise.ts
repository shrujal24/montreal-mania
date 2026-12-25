/**
 * The lie of the land: public/data/rise.json, read by src/shared/rise.ts.
 *
 *   bun tools/data/rise.ts [--show]            (after streets.ts; SHEET=midtown for another map)
 *
 * Source: bare ground from laser scans of 2023 and 2024, HRDEM Mosaic, Natural Resources Canada (Open Government Licence – Canada,
 * https://open.canada.ca/data/dataset/0fe65119-e96e-4a57-8bfe-9d9245fba06b). Fetched once, a point every 14 m, into data/raw/rise.
 * Cuttings, building pits and embankments are not wanted here, the city has models of its own for them: so every height of the grid is that of a plane laid through the
 * ground around it, from which holes and heaps are left out. Water lies level: whatever cell of the grid touches it stays at the height of the shore.
 */
import { SHEET } from '../../src/shared/sheets.ts';
import type { StreetsFile } from '../../src/shared/city-types.ts';
import { WORLD } from '../../src/shared/geo-ref.ts';
import { LAND } from '../../src/shared/land-box.ts';
import { LAND_CELL, LAND_COLS, LAND_ROWS, type RiseFile } from '../../src/shared/rise.ts';
import { groundAt } from '../lib/ground.ts';
import { baked } from '../lib/where.ts';

/** Metres above the sea of the promenades along the harbour: the zero of our world. A map without a shore starts at its lowest place. */
const SHORE = SHEET.id === 'montreal' ? 11.5 : 76.6;
/** Reach of a plane (metres), and the steepest slope that is let through: our houses lean with the land, and nobody should see it. */
const REACH = 130, STEEP = 0.03;

const streets = (await Bun.file(baked('streets.json')).json()) as StreetsFile;
const inside = (r: readonly number[], x: number, z: number): boolean => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1]! > z !== r[j + 1]! > z && x < ((r[j]! - r[i]!) * (z - r[i + 1]!)) / (r[j + 1]! - r[i + 1]!) + r[i]!) c = !c; return c; };
const wet = (x: number, z: number): boolean => streets.lake.some((p) => inside(p.outer, x, z) && !(p.holes ?? []).some((h) => inside(h, x, z)));
const X = (i: number) => LAND.minX + i * LAND_CELL, Z = (j: number) => LAND.minZ + j * LAND_CELL, N = LAND_COLS * LAND_ROWS;

/** Cells that touch water. */
const water = new Uint8Array((LAND_COLS - 1) * (LAND_ROWS - 1));
for (let j = 0; j < LAND_ROWS - 1; j++) for (let i = 0; i < LAND_COLS - 1; i++) for (let k = 0; k < 256 && !water[j * (LAND_COLS - 1) + i]; k++) { const x = X(i) + ((k & 15) + 0.5) * 10, z = Z(j) + ((k >> 4) + 0.5) * 10; if (x < WORLD.maxX && z < WORLD.maxZ && wet(x, z)) water[j * (LAND_COLS - 1) + i] = 1; }

/** A plane through the ground around (x, z), asked again and again with less weight for what lies off it: its height there. */
function plane(x: number, z: number): number {
  const p: number[][] = []; for (let b = -17; b <= 17; b++) for (let a = -17; a <= 17; a++) { const dx = a * 20, dz = b * 20, h = groundAt(x + dx, z + dz); if (!Number.isNaN(h)) p.push([dx / 100, dz / 100, h, Math.exp(-(dx * dx + dz * dz) / (2 * REACH ** 2))]); }
  if (p.length < 60) return NaN; const s = p.map((q) => q[2]!).sort((a, b) => a - b); let [c, sx, sz] = [s[s.length >> 1]!, 0, 0];
  for (let round = 0; round < 14; round++) {
    const A = [[0, 0, 0, 0], [0, 4, 0, 0], [0, 0, 4, 0]]; // a little weight for level land, so that the plane does not tip over where one side is missing
    for (const [a, b, h, w0] of p as [number, number, number, number][]) { const off = h - c - sx * a - sz * b, w = w0 / (1 + (off / (round < 4 ? 3 : 1.2)) ** 2) ** 2, row = [1, a, b, h]; for (let i = 0; i < 3; i++) for (let k = 0; k < 4; k++) A[i]![k]! += w * row[i]! * row[k]!; }
    for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) if (k !== i) { const f = A[k]![i]! / A[i]![i]!; for (let q = i; q < 4; q++) A[k]![q]! -= f * A[i]![q]!; }
    [c, sx, sz] = [A[0]![3]! / A[0]![0]!, A[1]![3]! / A[1]![1]!, A[2]![3]! / A[2]![2]!];
  }
  return c;
}
const high = new Float64Array(N); for (let j = 0; j < LAND_ROWS; j++) for (let i = 0; i < LAND_COLS; i++) high[j * LAND_COLS + i] = plane(X(i), Z(j));
const lowest = Math.min(...[...high].filter((h) => !Number.isNaN(h))), base = lowest < SHORE + 5 ? SHORE : Math.floor(lowest);
const rise = Float64Array.from(high, (h) => (Number.isNaN(h) ? 0 : Math.max(0, h - base)));
/** A pond up on the hill is no shore. */
const atLake = (p: number, q: number): boolean => [0, 1, LAND_COLS, LAND_COLS + 1].some((o) => !(high[q * LAND_COLS + p + o]! > SHORE + 4));
let shore = 0; for (let j = 0; j < LAND_ROWS; j++) for (let i = 0; i < LAND_COLS; i++) if ([[0, 0], [-1, 0], [0, -1], [-1, -1]].some(([a, b]) => { const p = i + a!, q = j + b!; return p >= 0 && q >= 0 && p < LAND_COLS - 1 && q < LAND_ROWS - 1 && water[q * (LAND_COLS - 1) + p] && atLake(p, q); })) { rise[j * LAND_COLS + i] = 0; shore++; }
// nothing steeper than allowed: a step is worn down from above, so that the shore stays where it is
for (let round = 0, moved = 1; round < 400 && moved > 1e-3; round++) { moved = 0; for (let j = 0; j < LAND_ROWS; j++) for (let i = 0; i < LAND_COLS; i++) { let top = Infinity; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const p = i + a, q = j + b; if ((a || b) && p >= 0 && q >= 0 && p < LAND_COLS && q < LAND_ROWS) top = Math.min(top, rise[q * LAND_COLS + p]! + STEEP * LAND_CELL * Math.hypot(a, b)); } const o = j * LAND_COLS + i; if (rise[o]! > top) { moved = Math.max(moved, rise[o]! - top); rise[o] = top; } } }

const file: RiseFile = { cell: LAND_CELL, cols: LAND_COLS, rows: LAND_ROWS, base, cm: [...rise].map((h) => Math.round(h * 100)) }, out = baked('rise.json');
await Bun.write(out, JSON.stringify(file));
let steep = 0; for (let j = 0; j < LAND_ROWS; j++) for (let i = 0; i < LAND_COLS; i++) { const o = j * LAND_COLS + i; if (i) steep = Math.max(steep, Math.abs(rise[o]! - rise[o - 1]!) / LAND_CELL); if (j) steep = Math.max(steep, Math.abs(rise[o]! - rise[o - LAND_COLS]!) / LAND_CELL); }
const lowered = [...high].filter((h, o) => h - base - rise[o]! > 0.5).length;
console.log(`${out}: ${LAND_COLS} x ${LAND_ROWS} heights over ${base} m, 0 to ${Math.max(...rise).toFixed(1)} m, steepest ${(steep * 100).toFixed(1)} %; ${shore} heights lie at the water, ${lowered} are lower than measured by more than half a metre`);
if (process.argv.includes('--show')) for (const [name, q] of [['measured', high.map((h) => h - base)], ['kept', rise]] as const) { console.log(name); for (let j = 0; j < LAND_ROWS; j++) console.log(String(Math.round(Z(j))).padStart(6), Array.from({ length: LAND_COLS }, (_, i) => q[j * LAND_COLS + i]!.toFixed(0).padStart(4)).join('')); }
