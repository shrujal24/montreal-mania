// writes src/drive/cabins/family-hull.ts: how high each body is over a grid of (distance from the middle, z)
const root = Bun.fileURLToPath(new URL('../../src/', import.meta.url)), { buildVehicle } = await import(root + 'models/vehicles/index.ts'); const { CABINS } = await import(root + 'models/vehicles/kit/cabins.ts');
const X = [0, 0.3, 0.5, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9], Z0 = -1.7, DZ = 0.1, NZ = 42; let out = '';
for (const k of ['sedan', 'hatch', 'suv', 'tallhatch']) { const g = buildVehicle(k as any).lods[0], P = g.pos, I = g.idx, W = (CABINS as any)[k].shell[0];
  const top = (x: number, z: number) => { let best = 0; for (let t = 0; t < I.length; t += 3) { const a = I[t]! * 3, b = I[t + 1]! * 3, c = I[t + 2]! * 3; const y0 = P[a]!, y1 = P[b]!, y2 = P[c]!, z0 = P[a + 2]!, z1 = P[b + 2]!, z2 = P[c + 2]!, d = (y1 - y0) * (z2 - z0) - (y2 - y0) * (z1 - z0); if (Math.abs(d) < 1e-10) continue; const u = ((x - y0) * (z2 - z0) - (y2 - y0) * (z - z0)) / d, v = ((y1 - y0) * (z - z0) - (x - y0) * (z1 - z0)) / d; if (u < 0 || v < 0 || u + v > 1) continue; best = Math.max(best, P[a + 1]! + u * (P[b + 1]! - P[a + 1]!) + v * (P[c + 1]! - P[a + 1]!)); } return best; };
  void W; const rows = Array.from({ length: NZ }, (_, j) => X.map((x) => { const l = [[0.006, 0], [0.011, 0.007], [0.003, -0.008]].map(([a, b]) => top(x + a!, Z0 + j * DZ + b!)).sort((p, q) => p - q); return l[2]! - l[0]! > 0.1 ? l[2]! : l[1]!; })); // aerials and door mirrors are no walls
  const flat = rows.map((r, j) => r.map((v, i) => { const n = [rows[Math.max(0, j - 1)]![i]!, v, rows[Math.min(NZ - 1, j + 1)]![i]!], m = [rows[Math.max(0, j - 2)]![i]!, rows[Math.min(NZ - 1, j + 2)]![i]!]; let q = v; if (i === 0) q = Math.min(q, r[1]! + 0.004); if (X[i]! >= 0.75) { const s = [...m, ...n].sort((a, b) => a - b)[2]!; if (q > s + 0.02) q = s; } return Math.max(0, Math.floor(q * 200)); }));
  out += `  ${k}: [${flat.map((r) => `[${r.join(', ')}]`).join(', ')}],\n`; }
await Bun.write(root + 'drive/cabins/family-hull.ts', `/**
 * How high the bodies of the everyday cars are, so that nothing of their insides comes out: seats, doors and pillars are built from a few straight lines, while the sheet metal around them
 * bends in at the corners, and for a moment after getting out one sees the car from outside with its inside still there. Measured on the finished bodies (without aerials and door mirrors),
 * in steps of 5 mm: rows from z = ${Z0} on, every ${DZ} m, columns at the distances from the middle in ACROSS; 0 = no car there.
 */
import type { Geo } from '../../core/geo.ts';

const ACROSS = [${X.join(', ')}] as const, FROM = ${Z0}, STEP = ${DZ};
export type Hull = readonly (readonly number[])[];
export const HULL = {
${out}} satisfies Record<string, Hull>;

const heightAt = (h: Hull, x: number, z: number): number => {
  const v = Math.min(h.length - 1.001, Math.max(0, (z - FROM) / STEP)), j = Math.floor(v), f = v - j; let i = 0; while (i < ACROSS.length - 2 && ACROSS[i + 1]! < x) i++;
  const e = Math.min(1, (x - ACROSS[i]!) / (ACROSS[i + 1]! - ACROSS[i]!)), a = h[j]!, b = h[j + 1]!, row = (r: readonly number[]): number => (r[i]! * (1 - e) + r[i + 1]! * e) * 0.005, p = row(a), q = row(b); return p * (1 - f) + q * f;
};
/** Where the glass or the metal in front comes down to the height y, that far from the middle: how far forwards a pillar may stand. */
export function frontAt(h: Hull, x: number, y: number): number { let z = FROM; while (z < 0.4 && heightAt(h, x, z) < y) z += 0.004; return z; }
/**
 * Brings back whatever lies outside the body: straight down, inwards or towards the middle of the car, whichever is least (a little is always taken downwards, so that neighbours go the same way). The black edges of the glass (material edge) may come closer to the sheet
 * metal than the trim in front of them, so that both keep their order where they are pressed against it.
 */
export function within(g: Geo, h: Hull, edge: number): Geo {
  const p = g.pos;
  for (let i = 0; i < p.length; i += 3) {
    const x = Math.abs(p[i]!), y = p[i + 1]!, z = p[i + 2]!, need = y + (g.mat[i / 3] === edge ? 0.004 : 0.014), over = need - heightAt(h, x, z); if (over <= 0) continue;
    const to = Math.sign(0.4 - z), far = Math.min(0.3, over < 0.25 ? over : 1); let inn = 0, along = 0; while (inn < far && inn < x && need > heightAt(h, x - inn, z)) inn += 0.003; while (along < far && need > heightAt(h, x, z + to * along)) along += 0.003;
    if (over < 0.05 || (over < 0.25 && ((over <= inn && over <= along) || Math.min(inn, along) > 0.06))) p[i + 1] = y - over; else if (inn <= along && inn < x && (inn < 0.06 || over > 0.25)) p[i] = Math.sign(p[i]!) * (x - inn); else p[i + 2] = z + to * along;
  }
  return g;
}
`);
