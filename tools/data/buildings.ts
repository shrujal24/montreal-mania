/**
 * Bakes public/data/buildings.json: the real massing of downtown Toronto, dressed for the procedural facade shader, with
 * street frontages and shopfronts.      bun tools/data/buildings.ts [--dry]
 *
 * City of Toronto 3-D models give the shapes, OpenStreetMap the names and uses, a hand-written table the landmarks, shops-lists.tsv the businesses.
 * Everything is deterministic; raw downloads are fetched once into data/raw/.
 */
import { renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BuildingsFile } from '../../src/shared/city-types.ts';
import { SEAM_X, worldGrid } from '../../src/shared/geo-ref.ts';
import { landAt } from '../../src/shared/land.ts';
import { SHEET, DOWNTOWN } from '../../src/shared/sheets.ts';
import { pointSeg, centroid } from './buildings-geom.ts';
import { massing, oneOwner } from './buildings-massing.ts';
import { loadOsm } from './buildings-osm.ts';
import { dress } from './buildings-dress.ts';
import { addMissing, correct, crop, flush, groundFloats, joinTowers, lowerKnown, openPassages, Survey25, varyRows, vetGuessed } from './buildings-repair.ts';
import { findFrontage, publicStreets, type Street } from './buildings-shops.ts';
import { businesses, layoutShops } from './shops-real.ts';
import { countEdges, slimCity, type Exposure } from './buildings-slim.ts';
import { ensureSources, models2026, OSM_PBF, parts2025, RAW } from './buildings-source.ts';
import { OsmIndex } from './buildings-tags.ts';
import { bakeHorizon } from './buildings-horizon.ts';
import { pleat } from './buildings-pleat.ts';
import { giveHalls, spreadHalls } from './buildings-halls.ts';
import { giveGrounds } from './buildings-landmarks.ts';
import { dropGone } from './gone.ts';
import { drawnByHand } from './buildings-hand.ts';
import { reshape } from './buildings-shapes.ts';
import { validate } from './buildings-validate.ts';
import { baked } from '../lib/where.ts';

const OUT = baked('buildings.json');
const HORIZON = baked('horizon.json');
/** Walls the renderer can afford, minus a few for the towers drawn by hand. */
const WALLS = SHEET.id === 'montreal' ? 80000 : 44800;
const ATTRIBUTION = SHEET.id === 'montreal' ? 'Building shapes: Ville de Montréal, Maquette 3D LOD2 2020, and storeys from the property roll (Creative Commons Attribution 4.0). Names, uses and outlines outside Ville-Marie: © OpenStreetMap contributors, Open Database License (ODbL). Businesses: © OpenStreetMap contributors (ODbL). Shops marked real:false stand empty in the simulation only.' : 'Building shapes: contains information licensed under the Open Government Licence – Toronto (City of Toronto, 3D Massing 2025 and 2026). Names and uses: © OpenStreetMap contributors, Open Database License (ODbL). Businesses: contains information licensed under the Open Government Licence – Toronto (food and personal service inspections, business licences, address points), © OpenStreetMap contributors (ODbL), Overture Maps Foundation (CDLA-Permissive-2.0). Shops marked real:false stand empty in the simulation only.';

/** Detail matters most within a street's width of where people walk. */
export function exposure(streets: Street[]): Exposure {
  const { cell: C, x0: X, z0: Z, w: N, h: H } = worldGrid(4, 120), D = new Float32Array(N * H).fill(99), col = (x: number) => Math.max(0, Math.min(N - 1, Math.floor((x - X) / C))), row = (z: number) => Math.max(0, Math.min(H - 1, Math.floor((z - Z) / C)));
  for (const s of streets) for (let i = 0; i + 3 < s.pts.length; i += 2) {
    const ax = s.pts[i]!, az = s.pts[i + 1]!, bx = s.pts[i + 2]!, bz = s.pts[i + 3]!;
    for (let j = row(Math.min(az, bz) - 50); j <= row(Math.max(az, bz) + 50); j++) for (let k = col(Math.min(ax, bx) - 50); k <= col(Math.max(ax, bx) + 50); k++) {
      const d = pointSeg(X + (k + 0.5) * C, Z + (j + 0.5) * C, ax, az, bx, bz).d;
      if (d < D[j * N + k]!) D[j * N + k] = d;
    }
  }
  return (x, z) => { const d = D[row(z) * N + col(x)]!; return d < 24 ? 1 : Math.max(0.35, 1 - (d - 24) / 30); };
}

export async function bake(log: (s: string) => void = console.log): Promise<{ file: BuildingsFile; keys: string[] }> {
  let t = performance.now();
  const step = (s: string) => { const n = performance.now(); log(`[${((n - t) / 1000).toFixed(1)} s] ${s}`); t = n; };
  await ensureSources();
  const osm = loadOsm(OSM_PBF, join(RAW, 'osm-crop.json')), idx = new OsmIndex(osm), streets = publicStreets(osm), s25 = new Survey25(parts2025());
  step(`map: ${idx.list.length} outlines, ${streets.length} streets`);
  const models = models2026(40);
  step(`${models.length} city models`);
  let blocks = massing(models, { index: idx });
  step(`massing: ${blocks.length} blocks, ${countEdges(blocks)} walls`);
  blocks = oneOwner(vetGuessed(blocks, idx, s25, log), (s) => Math.max(idx.cover(s), s25.at(s).cover), log);
  varyRows(blocks, idx, s25, log);
  blocks = groundFloats(blocks, idx, s25, log);
  blocks = addMissing(blocks, idx, s25, log); lowerKnown(blocks, idx, log);
  blocks = openPassages(blocks, osm, log);
  blocks = flush(crop(blocks, 40), log);
  step(`repaired: ${blocks.length} blocks, ${countEdges(blocks)} walls`);
  // each square has a budget of its own, or the houses of the west would coarsen downtown; what belongs to one property stays together
  const seen = exposure(streets), side = new Map<number, boolean>(); if (DOWNTOWN) for (const b of blocks) if (!side.has(b.prop)) side.set(b.prop, centroid(b.shape.outer)[0] < SEAM_X);
  blocks = flush((DOWNTOWN ? [false, true].map((w) => blocks.filter((b) => side.get(b.prop) === w)) : [blocks]).flatMap((l) => slimCity(l, WALLS - 60, seen, log)), log);
  step(`budget: ${blocks.length} blocks, ${countEdges(blocks)} walls`);
  joinTowers(blocks, idx, log); blocks = correct(blocks, idx, log);
  const { buildings, keys, upper, upperKeys } = dress(blocks, idx, streets, log); dropGone({ version: 1, attribution: '', buildings, shops: [] }, log, keys);
  const front = findFrontage(buildings, streets), { shops } = layoutShops(buildings, streets, front, businesses(log), log);
  step(`dressed: ${buildings.length} records, ${front.edges.length} street walls`);
  const file: BuildingsFile = { version: 1, attribution: ATTRIBUTION, buildings, shops }; pleat(buildings, keys, log); giveHalls(buildings, log); giveGrounds(file, log); buildings.push(...upper); keys.push(...upperKeys); if (DOWNTOWN) drawnByHand(file, keys, log); reshape(file, keys, log); settle(file, log); spreadHalls(file.buildings, log);
  return { file, keys };
}

/** Whoever builds at the bottom of a hollow stands on the land there and not at the height of the streets: the washroom in the Dog Bowl. The lowest corner counts, the slope covers the rest. */
export function settle(f: BuildingsFile, log: (s: string) => void): void {
  const cm = (v: number): number => Math.round(v * 100) / 100;
  for (const b of f.buildings) {
    let low = 0; for (let i = 0; i < b.outer.length; i += 2) low = Math.min(low, landAt(b.outer[i]!, b.outer[i + 1]!)); if (low > -0.4 || b.y0 > 0.5) continue;
    b.y0 = cm(b.y0 + low); b.y1 = cm(b.y1 + low); if (b.foot) b.foot = b.foot.map((y) => cm(y + low)); if (b.crest) b.crest = b.crest.map((v, i) => (i % 3 === 1 ? cm(v + low) : v)); log(`${b.osm ?? 'a house'} stands ${cm(-low)} m below the street`);
  }
}

if (import.meta.main) {
  const { file, keys } = await bake(), v = validate(file), text = JSON.stringify(file);
  console.log(v.stats);
  for (const w of v.warnings) console.log('warn ', w);
  for (const e of v.errors) console.log('ERROR', e);
  if (process.env.BAKE_KEYS) writeFileSync(process.env.BAKE_KEYS, JSON.stringify(keys));
  if (v.errors.length) process.exit(1);
  const horizon = JSON.stringify(bakeHorizon(file.buildings, console.log));
  if (process.argv.includes('--dry')) console.log(`dry run, ${((text.length + horizon.length) / 1e6).toFixed(2)} MB not written`);
  else for (const [to, body] of [[OUT, text], [HORIZON, horizon]] as const) { const tmp = `${to}.${process.pid}.tmp`; writeFileSync(tmp, body); renameSync(tmp, to); console.log(`wrote ${to}, ${(body.length / 1e6).toFixed(2)} MB`); }
}
