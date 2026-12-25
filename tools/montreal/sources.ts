/**
 * What tools/data/buildings-source.ts hands out, for Montréal: the city's 3D model of Ville-Marie (tools/montreal/fetch_models.py), the houses beyond it
 * from OpenStreetMap with the storeys of the property roll (heights.py), and the tall buildings around the map from OpenStreetMap.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { toWorld, WORLD } from '../../src/shared/geo-ref.ts';
import type { FarPart, Model, Part25 } from '../data/buildings-source.ts';
import { groundAt } from '../lib/ground.ts';

const RAW = resolve(import.meta.dir, '../../data/raw/montreal'), read = <T>(f: string): T => { const p = join(RAW, f); if (!existsSync(p)) throw new Error(`${p} is missing: see tools/montreal/README.md`); return JSON.parse(readFileSync(p, 'utf8')) as T; };
interface Raw extends Pick<Model, 'faces' | 'cut'> { id: string; base: number; foot: number[][] }
interface Near { raw: Raw; key: string; box: [number, number, number, number]; top: number }
let all: Near[] | null = null;
/** The model measures heights from the lowest point it knows of a building, usually 2.7 m below the surveyed ground. Where that point lies far too deep (a cellar on a slope, or one model of several houses on Mount Royal that starts at the river), what is too much comes off again, face by face. */
const DEEP = 2.7, settle = (raw: Raw): Raw => {
  const over = (r: readonly number[]): number => { let g = Infinity; for (let i = 0; i < r.length; i += 2) g = Math.min(g, groundAt(r[i]!, r[i + 1]!)); return Number.isFinite(g) ? g - raw.base : DEEP; }, all = Math.min(...(raw.foot.length ? raw.foot : [raw.faces[0]!.rings[0]!]).map(over)), wide = raw.faces.some((q) => over(q.rings[0]!) > 25); if (all < 5 && !wide) return raw;
  return { ...raw, faces: raw.faces.map((q) => { const d = Math.max(0, (wide ? over(q.rings[0]!) : all) - DEEP), low = Math.min(d, Math.max(0, q.hi - 3)); return { ...q, c: q.c - low, lo: q.lo - low, hi: q.hi - low }; }) };
};
const near = (): Near[] => (all ??= readdirSync(join(RAW, 'models')).filter((f) => f.endsWith('.json')).sort().flatMap((f) => read<Raw[]>(`models/${f}`).flatMap((given, i): Near[] => { const raw = settle(given);
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, top = 0; for (const q of raw.faces) { top = Math.max(top, q.hi); const r = q.rings[0]!; for (let k = 0; k < r.length; k += 2) { x0 = Math.min(x0, r[k]!); x1 = Math.max(x1, r[k]!); z0 = Math.min(z0, r[k + 1]!); z1 = Math.max(z1, r[k + 1]!); } }
  return [{ raw, key: `M${f.slice(0, 4)}/${i}`, box: [x0, z0, x1, z1], top }];
})));

export function models(margin: number): Model[] {
  return near().filter(({ box: b, top }) => top > 2 && b[2] > WORLD.minX - margin && b[0] < WORLD.maxX + margin && b[3] > WORLD.minZ - margin && b[1] < WORLD.maxZ + margin)
    .map(({ raw, key, box }, id): Model => ({ id: id + 1, key, detailed: raw.faces.length > 400, faces: raw.faces.filter((q) => q.hi >= 0.6), cut: raw.cut, box, parts: raw.faces.length }));
}
/** Every house once, with its greatest height: the model where there is one, else the map. */
export function parts(): Part25[] {
  const out: Part25[] = near().filter(({ box: b }) => b[2] > WORLD.minX - 60 && b[0] < WORLD.maxX + 60 && b[3] > WORLD.minZ - 60 && b[1] < WORLD.maxZ + 60).flatMap(({ raw, top }) => raw.foot.map((r): Part25 => ({ h: top, rings: [r] })));
  return [...out, ...read<Part25[]>('osm-parts.json')];
}
const metres = (v = ''): number => Number.parseFloat(v.replace(',', '.')) || 0;
export function far(reach: number): { parts: FarPart[]; ground: [number, number, number][] } {
  const out: FarPart[] = [], inside = (x: number, z: number) => x > WORLD.minX - reach && x < WORLD.maxX + reach && z > WORLD.minZ - reach && z < WORLD.maxZ + reach;
  for (const { raw, top } of near()) if (top >= 22) for (const q of raw.faces) if (q.hi >= 22 && q.area > 60) out.push({ h: q.hi, plan: false, rings: [q.rings[0]!] });
  for (const e of read<{ elements: { tags: Record<string, string>; geometry: { lat: number; lon: number }[] }[] }>('osm_far.json').elements) {
    const h = metres(e.tags.height) || metres(e.tags['building:levels']) * 3.1 + 2, ring = e.geometry.slice(0, -1).flatMap((g) => toWorld(g.lat, g.lon)).map((v) => Math.round(v * 100) / 100); if (h >= 22 && ring.length >= 6 && inside(ring[0]!, ring[1]!)) out.push({ h, plan: false, rings: [ring] });
  }
  return { parts: out, ground: [] };
}
