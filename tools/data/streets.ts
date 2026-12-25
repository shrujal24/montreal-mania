/**
 * Bakes the streets of downtown Toronto into public/data/streets.json.
 *
 *   bun tools/data/streets.ts                       build, validate, write
 *   bun tools/data/streets.ts --maps /abs/dir       also draw the checking maps
 *   bun tools/data/streets.ts --out /abs/file.json  write there instead, whatever the validator says
 *
 * Sources: OpenStreetMap (ODbL) and City of Toronto open data; see docs/credits/streets.md. Downloads are cached in data/raw.
 * If public/data/buildings.json exists its walls keep people, props and laneways out of the buildings (bake that file first).
 */
import { LAND_FINE, SHEET } from '../../src/shared/sheets.ts';
import { layLand } from '../lib/land.ts';
import { tracksOver } from './rail-west.ts';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BuildingsFile, Poly, RoadEdge, StreetsFile } from '../../src/shared/city-types.ts';
import { AVENUE } from '../../src/models/landmarks/beds.ts';
import { CURB_H, WORLD } from '../../src/shared/geo-ref.ts';
import { insideAny } from '../../src/world/rings.ts';
import { flags } from '../lib/browser.ts';
import { GONE, stalls } from './gone.ts';
import { ROOT, city } from './streets-fetch.ts';
import { Field, diff, dropSmall, inter, lineLen, offset, pointAt, polySet, r2, r3, roundLine, tidy, toPolys, union, type Paths } from './streets-geom.ts';
import { FAR_REACH, REACH, buildGraph, crossingLines, measure, openMedians, survey, type Network } from './streets-graph.ts';
import { align } from './streets-gardiner.ts';
import { areas, decks, elevations, ground, openCut, walls } from './streets-ground.ts';
import { loadOsm, wayLine } from './streets-osm.ts';
import { crosswalks } from './streets-cross.ts';
import { clearParking, furnish, ownTracks, paint, yields } from './streets-paint.ts';
import { place } from './streets-place.ts';
import { reservations, trackBeside, trackCover, trackMiddle, tracks } from './streets-rail.ts';
import { apron, realStairs, subwayStairs } from './streets-sites.ts';
import { trails } from './streets-trail.ts';
import { sunk, validate } from './streets-validate.ts';
import { walkNetwork } from './streets-walk.ts';
import { baked } from '../lib/where.ts';

/** Things the shared schema has no field for; readers that do not know them can ignore them. */
export interface Extras { notes: string[]; /** beach sand, lying on top of `sidewalk` */ sand: Poly[]; /** fenced building sites (part of `lot`): nobody walks in */ sites: Poly[]; /** middle lines of the cycle trail along the harbour */ trails: number[][] }

const NOTES = [
  'One node per real intersection, also where a street with a median crosses; such streets are two one-way edges between the same nodes.',
  'pts[1] and pts[n-2] of an edge lie on the junction mouth (kerb line of the crossed street); the stretch before them is inside the junction.',
  'A streetcar reservation separate from the car lanes (Spadina, Queens Quay) is its own edge: cls "pedestrian", tram true. Cars must not use it.',
  'Cross-section kerb to kerb: left kerb | cycle 1.7 | parking 2.3 | lanes b→a | yellow | lanes a→b | parking 2.3 | cycle 1.7 | right kerb. Remaining width is shared equally by the lanes.',
  'Mid-block pedestrian signals are nodes where a single street passes: two edges, or four where the street is divided (the node lies between the carriageways).',
  'Elevated edges carry elev, metres above the street at each point. decks hold everything that is level with the expressway (9 m); where elev lies between 0 and 9 the ramp or the Lake Shore flyover is a ribbon along its edge, e.width wide, and nothing else describes it.',
  'Extra keys: sand = beaches, lying on top of sidewalk polygons; sites = outlines of the building sites behind the hoardings, wound like all rings: make them solid, a hoarding by itself only blocks its middle.',
  'lot also holds the asphalt cycle path along the harbour. Walking paths cross it but do not follow it. trails = its middle lines as [x, z, …], from west to east.',
  'Rail decks with thickness > top are solid embankment; the thin ones are bridges over streets. West of Simcoe Street the railway goes down into a cut: decks of kind cut (open), under (below a street) and bridge (that street); heights from src/shared/rail.ts, `top` is only the middle of the piece.',
  'Ground polygons reach 60 m past the world square, decks and tracks 240 m, lake and island shores several kilometres.',
];

/** Collision outlines of the modelled landmarks: people and props keep clear of them. `bare`: ground that only props keep clear of. `clear`: where they replace the buildings of the map. */
async function landmarks(): Promise<{ solid: Paths; bare: Paths; clear: number[][] }> {
  try { const { LANDMARKS } = await import('../../src/models/landmarks/index.ts'), set = (r: number[][]) => polySet(r.filter((q) => q.length >= 6).map((q) => [q])); return { solid: union(...LANDMARKS.map((d) => set(d.build().solid))), bare: union(...LANDMARKS.map((d) => set(d.bare ?? []))), clear: LANDMARKS.flatMap((d) => d.clear) }; } catch (e) { console.warn('  landmark models left out:', String(e).slice(0, 160)); return { solid: [], bare: [], clear: [] }; }
}

/** `built`: the buildings as they will stand; without them OpenStreetMap's footprints have to do. `solid`: outlines of landmark models. `pits`: holes in the ground. `bare`: no trees and furniture there. `clear`: buildings with their middle in there are replaced by landmarks. */
export async function bake(log: (s: string) => void = () => {}, built?: BuildingsFile, solid: Paths = [], pits: Paths = [], bare: Paths = [], clear: number[][] = []): Promise<{ file: StreetsFile & Extras; net: Network }> {
  let t = performance.now(); const lap = (s: string) => { log(`${s.padEnd(12)} ${((performance.now() - t) / 1000).toFixed(1)} s`); t = performance.now(); };
  const osm = await loadOsm(), sv = await survey(), tr = await tracks(osm, REACH, FAR_REACH), parks = stalls(CURB_H); sv.lot = union(sv.lot, polySet(GONE.flatMap((q) => (q.lot ? [[q.lot]] : [])))); lap('sources');
  const g = await buildGraph(osm, sv); openMedians(g, sv);
  // streetcars run where a two-way street has tracks along its middle; a few one-way streets have rails, but no service
  for (const e of g.edges) if (!e.elevated) { e.tram = e.back > 0 && trackCover(e.pts, tr.tram, 3.2) > 0.6; e.rails = e.tram || trackCover(e.pts, tr.tram, 5) > 0.15; }
  const net = measure(g, sv, trackMiddle(tr.tram), trackBeside(tr.tram), crossingLines(osm));
  ownTracks(net, osm.ways.filter((w) => w.tags.highway === 'cycleway').map((w) => wayLine(osm, w)).filter((l) => l.length >= 4)); furnish(net); reservations(net, tr.tram); const bents = (await city('bridge')).filter((b) => /Bent/.test(b.props.STR_USE ?? '')).map((b) => ({ id: b.props.STR_ID ?? '', x: b.pts![0]![0]!, z: b.pts![0]![1]! })); align(net, sv, bents, new Set(osm.ways.filter((w) => w.tags.bridge === 'yes').map((w) => w.id))); elevations(net, sv, bents); lap('graph');
  const land = ground(osm, net, sv, tr, built ? walls(built) : []), laid = decks(net, sv, tr, built ? union(walls({ ...built, buildings: built.buildings.filter((b) => !insideAny(clear, b.outer)) }), solid) : solid); await layLand(); const dk = LAND_FINE ? tracksOver({ decks: laid, rail: tr.rail, edges: net.edges }).decks : laid, hole = openCut(dk); for (const k of ['road', 'sidewalk', 'plaza', 'grass', 'lot', 'boardwalk', 'pool'] as const) { land[k] = dropSmall(diff(land[k], hole), 0.02); if (pits.length && k !== 'road') land[k] = diff(land[k], pits); } lap('ground');
  const roadF = new Field(land.road); clearParking(net, roadF); const walks = crosswalks(net, roadF, (ei, end) => yields(net, ei, end)), marks = paint(net, new Field(offset(land.road, -0.35)), walks); lap('paint');
  // real stairs take the place of the closed ones around them
  const real = realStairs(), stairs = [...subwayStairs(osm, net, land, walks).filter((q) => !real.some((r) => Math.hypot(r.x - q.x, r.z - q.z) < 45)), ...real], walk = walkNetwork(osm, net, land, dk, sv.lane, walks, stairs, union(solid, polySet(AVENUE.map((p) => [p.ring])))); lap('walk'); // (nobody walks through the low beds of University Avenue either)
  const put = await place(osm, net, land, walk, dk, tr.tram, walks, { stairs, landmarks: union(solid, bare, ...real.map(apron)), ...(built ? { built } : {}) }); lap('placement');

  // nothing stands or walks in the water: the shore of the map and that of its other sources differ by a metre or two, and the hoarding on the islands goes along it
  { const wet = new Field(offset(union(land.lake, land.pool), 0.3)), dry = (x: number, z: number): boolean => !wet.inside(x, z), n = put.furniture.length + put.lamps.length + put.trees.length, w = walk.edges.length; land.lot = dropSmall(diff(land.lot, land.lake), 0.02);
    put.furniture = put.furniture.filter((q) => dry(q[1], q[2])); put.lamps = put.lamps.filter((q) => dry(q[0], q[1])); put.trees = put.trees.filter((q) => dry(q[0], q[1]));
    walk.edges = walk.edges.filter((e) => { if (e.kind === 1) return true; const p = walk.nodes[e.a]!, q = walk.nodes[e.b]!, k = Math.max(2, Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 1.5)); for (let i = 0; i <= k; i++) if (!dry(p.x + ((q.x - p.x) * i) / k, p.z + ((q.z - p.z) * i) / k)) return false; return true; });
    lap(`out of the water: ${n - put.furniture.length - put.lamps.length - put.trees.length} things, ${w - walk.edges.length} footpaths`); }

  const sand = tidy(diff(inter(union(...areas(osm, (t) => t.natural === 'sand' || t.natural === 'beach' || t.surface === 'sand').map((a) => a.set)), land.sidewalk), land.buildings), 0.05, 4);

  const polys = (s: Paths, min: number): Poly[] => toPolys(s, min);
  const edges: RoadEdge[] = net.edges.map((e) => ({
    a: e.a, b: e.b, pts: roundLine(e.pts), width: r2(e.width), fwd: e.fwd, back: e.back, cls: e.cls, name: e.name, tram: e.tram, bike: e.bike, parking: e.parking, ...(e.elev ? { elev: e.elev.map(r2) } : {}),
  }));
  const nodes = net.nodes.map((n) => ({ x: r2(n.x), z: r2(n.z), signal: n.signal, edges: n.edges }));
  // ramps that leave an expressway, with the number and the names that the map gives them, and where a ramp parts into two (no number, but a place further on that tells which is which)
  const fast = new Set(osm.ways.filter((w) => w.tags.highway === 'motorway').flatMap((w) => w.refs)), exits = osm.ways.flatMap((w): NonNullable<StreetsFile['exits']> => { const t = w.tags, to = t.destination ?? t['destination:street']; if (t.highway !== 'motorway_link' || !t['junction:ref'] || !to || !fast.has(w.refs[0]!)) return []; const l = wayLine(osm, w); return l.length >= 4 && l[0]! > WORLD.minX - REACH && l[0]! < WORLD.maxX + REACH && l[1]! > WORLD.minZ && l[1]! < WORLD.maxZ ? [[r2(l[0]!), r2(l[1]!), t['junction:ref'], to]] : []; });
  const links = osm.ways.filter((w) => w.tags.highway === 'motorway_link'), starts = new Map<number, number>(), stops = new Set(links.map((w) => w.refs[w.refs.length - 1]!)); for (const w of links) starts.set(w.refs[0]!, (starts.get(w.refs[0]!) ?? 0) + 1);
  for (const w of links) { const to = w.tags.destination ?? w.tags['destination:street'], n = w.refs[0]!; if (!to || fast.has(n) || starts.get(n)! < 2 || !stops.has(n)) continue; const l = wayLine(osm, w); if (l.length < 4 || l[0]! < WORLD.minX || l[0]! > WORLD.maxX || l[1]! < WORLD.minZ || l[1]! > WORLD.maxZ) continue; const p = pointAt(l, Math.min(45, lineLen(l) * 0.8)); exits.push([r2(l[0]!), r2(l[1]!), '', to, r2(p.x), r2(p.z)]); }
  const file: StreetsFile & Extras = {
    version: 1,
    attribution: SHEET.id === 'montreal' ? 'Streets © OpenStreetMap contributors (ODbL). Roads, pavements, trees, lights and benches: Ville de Montréal (Creative Commons Attribution 4.0).' : 'Streets © OpenStreetMap contributors (ODbL). Contains information licensed under the Open Government Licence – Toronto.',
    notes: NOTES,
    nodes, edges,
    walkNodes: walk.nodes.map((n) => ({ x: r2(n.x), z: r2(n.z) })), walkEdges: walk.edges,
    road: polys(land.road, 1), sidewalk: polys(land.sidewalk, 0.02), plaza: polys(land.plaza, 1), grass: [...polys(land.grass, 1), ...polys(land.islands, 100)], lot: polys(land.lot, 1),
    lake: polys(land.lake, 10), pool: polys(land.pool, 1), boardwalk: polys(land.boardwalk, 1), decks: dk,
    markings: [...marks, ...parks.marks].map((m) => ({ ...m, p: m.t >= 4 ? [r2(m.p[0]!), r2(m.p[1]!), r3(m.p[2]!), r3(m.p[3]!)] : roundLine(m.p) })),
    tram: tr.tram.map(roundLine), rail: tr.rail.map(roundLine), low: tr.low.map(roundLine),
    trees: put.trees.map(([x, z, h, r, s]) => [r2(x), r2(z), Math.round(h * 10) / 10, Math.round(r * 10) / 10, s]),
    lamps: put.lamps.map(([x, z, y, k]) => [r2(x), r2(z), r2(y), k]), signals: put.signals.map(([x, z, y, n, e]) => [r2(x), r2(z), r2(y), n, e]),
    furniture: put.furniture.map(([k, x, z, y]) => [k, r2(x), r2(z), r2(y)]), stops: put.stops.map((s) => ({ ...s, x: r2(s.x), z: r2(s.z), yaw: r2(s.yaw) })),
    exits, flags: put.flags, stalls: parks.places.map(([x, z, y]) => [r2(x), r2(z), r2(y)]),
    sand: polys(sand, 4), sites: land.sites.flatMap((q) => polys(q, 200)), trails: trails(osm, roadF, WORLD.maxX + REACH),
    streetNames: [...new Set(edges.map((e) => e.name).filter(Boolean))].sort(),
  };
  return { file, net };
}

if (import.meta.main) {
  const { f } = flags(), out = baked('streets.json'), tmp = `${out}.${process.pid}.tmp`;
  const bp = baked('buildings.json'), built = existsSync(bp) ? (JSON.parse(readFileSync(bp, 'utf8')) as BuildingsFile) : undefined;
  const pits = await sunk(), { solid, bare, clear } = await landmarks(), { file } = await bake((s) => console.log(' ', s), built, solid, pits, bare, clear), text = JSON.stringify(file);
  const v = validate(JSON.parse(text) as StreetsFile, built, 6, pits);
  console.log(v.stats, `${(text.length / 1048576).toFixed(2)} MB`);
  for (const w of v.warnings) console.log('  warning', w);
  for (const e of v.errors) console.log('  ERROR', e);
  if (f.out) { writeFileSync(f.out, text); console.log('wrote', f.out); if (f.maps) await import('./streets-map.ts').then((m) => m.drawAll(f.maps!, file)); process.exit(0); }
  if (v.errors.length && f.force !== 'true') { mkdirSync(join(ROOT, 'data/raw/streets'), { recursive: true }); const p = join(ROOT, 'data/raw/streets/rejected.json'); writeFileSync(p, text); console.log(`not published; the rejected version is in ${p}`); process.exit(1); }
  writeFileSync(tmp, text); renameSync(tmp, out); console.log('wrote', out);
  if (f.maps) await import('./streets-map.ts').then((m) => m.drawAll(f.maps!, file));
}
