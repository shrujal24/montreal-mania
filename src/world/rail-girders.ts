/**
 * The bridges that carry the northern line over King, Queen and Dufferin Street: riveted plate girders along their edges, as high as a man's chest above the track, the whole street wide and without a
 * column. After photographs of the bridge at Queen and Dufferin from 1896 and 1899 (docs/credits/underpass.md). Deck, abutments and ballast come from ground.ts. Only with the new land, on which
 * these tracks lie above the streets (tools/data/rail-west.ts).
 */
import { Geo, type V3 } from '../core/geo.ts';
import { defineMaterial } from '../core/materials.ts';
import type { StreetsFile } from '../shared/city-types.ts';
import { VIADUCT_X, bedAt } from '../shared/rail.ts';
import { bends } from '../shared/rail-bends.ts';
import { RAIL_FINE } from '../shared/sheets.ts';

const STEEL = defineMaterial('girder.old', { color: [0.2, 0.185, 0.17], rough: 0.68, metal: 0.2, noSnow: true });
/** Lower and upper edge of a girder above the bed, half the width of its flanges, how far its web stands off the deck, and metres from one stiffener to the next. */
const LOW = -0.9, HIGH = 1.25, FLANGE = 0.2, OUT = 0.12, STEP = 1.7, TILE = 40;

const inRing = (r: readonly number[], x: number, z: number): boolean => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1]! > z !== r[j + 1]! > z && x < ((r[j]! - r[i]!) * (z - r[i + 1]!)) / (r[j + 1]! - r[i + 1]!) + r[i]!) c = !c; return c; };
/** Does this deck carry tracks over a street in the west? */
export const carries = (d: StreetsFile['decks'][number]): boolean => RAIL_FINE && d.kind === 'rail' && d.poly.outer.every((v, i) => i & 1 || v < VIADUCT_X);

export function railGirders(s: Pick<StreetsFile, 'decks'>): { x: number; z: number; lods: Geo[] }[] {
  const tiles = new Map<string, { x: number; z: number; lods: Geo[] }>(), beds = s.decks.filter((d) => d.kind === 'cut' || carries(d));
  for (const d of s.decks) if (carries(d)) for (const ring of [d.poly.outer, ...(d.poly.holes ?? [])]) for (let e = 0; e < ring.length; e += 2) {
    const ax = ring[e]!, az = ring[e + 1]!, bx = ring[(e + 2) % ring.length]!, bz = ring[(e + 3) % ring.length]!, L = Math.hypot(bx - ax, bz - az); if (L < 0.05) continue; const ux = (bx - ax) / L, uz = (bz - az) / L; let ox = uz, oz = -ux; const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    if (inRing(ring, mx + ox * 0.4, mz + oz * 0.4) !== (ring !== d.poly.outer)) { ox = -ox; oz = -oz; } if (beds.some((o) => o !== d && inRing(o.poly.outer, mx + ox * 0.4, mz + oz * 0.4))) continue; // where the bank goes on there is no girder
    // corners at every stiffener and wherever the bed bends
    const n = Math.max(1, Math.round(L / STEP)), at = new Set<number>(Array.from({ length: n + 1 }, (_, i) => (L * i) / n)), line = bends([ax, az, bx, bz]); for (let i = 2; i < line.length; i += 2) { const t = (line[i]! - ax) * ux + (line[i + 1]! - az) * uz; if (t > 0.05 && t < L - 0.05) at.add(t); else if (i > 2 && t < 0.05) break; }
    const stops = [...at].sort((p, q) => p - q), flip = ux * oz - uz * ox < 0;
    for (let i = 0; i + 1 < stops.length; i++) {
      const t0 = stops[i]!, t1 = stops[i + 1]!; if (t1 - t0 < 0.02) continue; const cx = ax + (ux * (t0 + t1)) / 2, cz = az + (uz * (t0 + t1)) / 2, key = `${Math.round(cx / TILE)},${Math.round(cz / TILE)}`; let tile = tiles.get(key); if (!tile) tiles.set(key, (tile = { x: Math.round(cx / TILE) * TILE, z: Math.round(cz / TILE) * TILE, lods: [new Geo(), new Geo(), new Geo()] }));
      const T = tile, P = (t: number, o: number, y: number): V3 => { const x = ax + ux * t, z = az + uz * t; return [x + ox * o - T.x, bedAt(x, z) + y, z + oz * o - T.z]; };
      T.lods.forEach((g, lod) => {
        g.use(STEEL); const face = (a: V3, b: V3, c: V3, e: V3): void => { if (flip) g.quad(b, a, e, c); else g.quad(a, b, c, e); }, w = FLANGE, band = (o: number, y: number, up: boolean): void => { const a = P(t0, o - w, y), b = P(t1, o - w, y), c = P(t1, o + w, y), q = P(t0, o + w, y); if (up) face(q, c, b, a); else face(a, b, c, q); };
        face(P(t0, OUT, LOW), P(t1, OUT, LOW), P(t1, OUT, HIGH), P(t0, OUT, HIGH)); face(P(t1, OUT - 0.02, LOW + 0.9), P(t0, OUT - 0.02, LOW + 0.9), P(t0, OUT - 0.02, HIGH), P(t1, OUT - 0.02, HIGH)); band(OUT, HIGH, true); if (lod === 2) return;
        for (const y of [LOW, HIGH - 0.045]) { face(P(t0, OUT + w, y), P(t1, OUT + w, y), P(t1, OUT + w, y + 0.045), P(t0, OUT + w, y + 0.045)); band(OUT, y, false); } band(OUT, LOW + 0.045, true); face(P(t1, OUT - w, HIGH - 0.045), P(t0, OUT - w, HIGH - 0.045), P(t0, OUT - w, HIGH), P(t1, OUT - w, HIGH));
        const k = Math.round((t0 * n) / L); if (Math.abs((k * L) / n - t0) > 0.01) return; for (const [t, up] of [[t0 + 0.012, false], [t0 - 0.012, true]] as const) { const a = P(t, OUT, LOW + 0.045), b = P(t, OUT + 0.15, LOW + 0.045), c = P(t, OUT + 0.15, HIGH - 0.045), q = P(t, OUT, HIGH - 0.045); if (up !== flip) g.quad(a, b, c, q); else g.quad(b, a, q, c); } face(P(t0 - 0.012, OUT + 0.15, LOW + 0.045), P(t0 + 0.012, OUT + 0.15, LOW + 0.045), P(t0 + 0.012, OUT + 0.15, HIGH - 0.045), P(t0 - 0.012, OUT + 0.15, HIGH - 0.045));
      });
    }
  }
  return [...tiles.values()];
}
