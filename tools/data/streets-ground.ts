/**
 * Ground surfaces. Kerbs, water's edge, laneways and parking lots are the City's surveyed outlines; squares, lawns, pools and
 * boardwalks come from OpenStreetMap. Every class at kerb height is cut out of the ones below it, so nothing overlaps:
 * pool > boardwalk > plaza > grass > lot > sidewalk.
 */
import { CURB_H, WORLD } from '../../src/shared/geo-ref.ts';
import { HEADS } from '../../src/shared/slips.ts';
import type { BuildingsFile, Poly } from '../../src/shared/city-types.ts';
import { CUT_H, DIVE, DIVE_LINES, GATE_X, OPEN_X, RAIL_H, VIADUCT_X, bedAt, bedLines, diveAt, diving } from '../../src/shared/rail.ts';
import { GONE_IDS } from './gone.ts';
import type { Bent } from './streets-gardiner.ts';
import { DECK_H, FAR_REACH, REACH, type Network, type Survey } from './streets-graph.ts';
import { TRAM } from './streets-tracks.ts';
import { assemble, isClosed, wayLine, type Osm, type Tags } from './streets-osm.ts';
import type { Tracks } from './streets-rail.ts';
import { AVENUE, AVENUE_LAWNS, MEDIAN_LAWNS, MEDIAN_POOLS } from '../../src/models/landmarks/beds.ts';
import { Field, SC, buffer, closing, diff, disc, dropSmall, inter, lineLen, offset, opening, pieces, pointAt, polySet, polysToSet, project, r2, rect, resample, reverse, setArea, shoelace, simplifyLine, tidy, toPolys, union, type Line, type Paths } from './streets-geom.ts';
import { APRON as HALL_APRON } from '../../src/models/landmarks/uoft-circle-plan.ts';
import { DOWNTOWN, downtown, onSheet, SHEET } from '../../src/shared/sheets.ts';
import { AROUND } from '../../src/shared/around.ts';

/** Lawns that the map leaves out, as rings: the garden of Campbell House; the middle of University Avenue from Queen to Armoury Street, a building site until the Ontario Line runs. Paths and houses are cut out of them as everywhere. */
const LAWNS: Line[] = downtown([[-376.9, -551, -339.3, -551, -339.3, -595, -361.2, -595, -361.2, -580.2, -376.9, -580.2], ...MEDIAN_LAWNS, ...AVENUE_LAWNS]);

export { RAIL_H };
export const FLY_H = 6.2;

export interface Area { id: string; tags: Tags; set: Paths }
/** Closed ways and multipolygons whose tags pass. */
export function areas(o: Osm, want: (t: Tags) => boolean): Area[] {
  const out: Area[] = [], inRel = new Set<number>();
  for (const r of o.rels) {
    if (r.tags.type !== 'multipolygon' || !want(r.tags)) continue;
    const ways = (role: (s: string) => boolean) => assemble(o, r.members.filter((m) => m.t === 1 && role(m.role)).map((m) => m.ref)).rings;
    const outer = ways((s) => s !== 'inner'), inner = ways((s) => s === 'inner');
    if (!outer.length) continue;
    r.members.forEach((m) => { if (m.t === 1) inRel.add(m.ref); });
    out.push({ id: `r${r.id}`, tags: r.tags, set: diff(polySet(outer.map((q) => [q])), polySet(inner.map((q) => [q]))) });
  }
  for (const w of o.ways) if (isClosed(w) && want(w.tags) && !(inRel.has(w.id) && !w.tags.building && Object.keys(w.tags).length < 2)) { const p = wayLine(o, w, true); if (p.length >= 6) out.push({ id: `w${w.id}`, tags: w.tags, set: polySet([[p]]) }); }
  return out;
}
const lvl = (t: Tags): number => Number(t.layer ?? 0) || Number(t.level?.split(';')[0] ?? 0) || 0;
/** On a roof, a bridge or indoors. A bare `layer` says little: the towers' plazas carry it because of the shops below them. */
const aboveGround = (t: Tags): boolean => Number(t.level?.split(';')[0] ?? 0) > 0 || t.bridge === 'yes' || t.location === 'roof' || t.location === 'rooftop' || t.location === 'indoor' || t.indoor === 'yes' || Number(t.min_height ?? 0) > 2.4;
const below = (t: Tags): boolean => lvl(t) < 0 || t.location === 'underground' || t.tunnel === 'yes';
/** King's College Circle and the squares around it lie on the ground; the map puts them one layer down because of the walks that cross them. */
const campus = (t: Tags): boolean => !DOWNTOWN && t.highway === 'pedestrian' && t.layer === '-1' && !t.level && !t.tunnel && !t.location;

/** Footprints of everything standing on the ground (canopies and bridges between buildings excluded). */
export function footprints(o: Osm): Paths {
  const b = areas(o, (t) => !!t.building && t.building !== 'no' && t.building !== 'roof' && t.building !== 'carport' && t.building !== 'construction' && !below(t) && !(Number(t.min_height ?? 0) > 2.4) && !(Number(t['building:min_level'] ?? 0) > 0) && t.location !== 'roof').filter((a) => !GONE_IDS.has(a.id));
  return tidy(union(...b.map((a) => a.set)), 0.05, 4);
}

/** Walls at street level in buildings.json, which know the newest towers better than the survey does. */
export function walls(b: BuildingsFile): Paths {
  return tidy(union(polySet(b.buildings.filter((q) => q.y0 < 2.4 && q.tier !== 1).map((q) => [q.outer, ...(q.holes ?? [])]))), 0.05, 1);
}

/** The path along the harbour that belongs to cyclists. */
export const isWaterfrontTrail = (t: Tags): boolean => /Waterfront Recreational Trail|Martin Goodman/.test(`${t.name ?? ''} ${t.alt_name ?? ''}`);
/** Asphalt cycle paths beside the street, with their half width. */
function cyclePaths(o: Osm, bridges = false): Paths {
  const out: Paths[] = [];
  for (const w of o.ways) {
    const t = w.tags, trail = isWaterfrontTrail(t);
    if (!(t.highway === 'cycleway' || (t.highway === 'path' && t.bicycle === 'designated' && t.surface === 'asphalt')) || isClosed(w) || t.tunnel === 'yes' || (aboveGround(t) && !trail)) continue;
    if (t.surface && !/asphalt|concrete/.test(t.surface)) continue;
    if (bridges && !(trail && t.bridge === 'yes')) continue;
    const l = wayLine(o, w); if (l.length >= 4) out.push(buffer([l], bridges ? 2.6 : trail ? 1.85 : t.oneway === 'yes' ? 0.95 : 1.5, 'square'));
  }
  return union(...out);
}

export interface Ground {
  road: Paths; sidewalk: Paths; plaza: Paths; grass: Paths; lot: Paths; lake: Paths; pool: Paths; boardwalk: Paths; islands: Paths; land: Paths;
  /** Where the streetcars have the ground to themselves. */ row: Paths;
  buildings: Paths; parks: Area[];
  /** Asphalt cycle paths at kerb height, part of `lot`. */ trail: Paths;
  /** Empty building sites, part of `lot`; one set each. */ sites: Paths[];
}

const box = (m: number): Paths => rect(WORLD.minX - m, WORLD.minZ - m, WORLD.maxX + m, WORLD.maxZ + m);

/** Those rings of a set that can matter at another: their boxes meet. A ring further off changes nothing there, and a city has thousands. */
function by(set: Paths, at: Paths, reach = 1): Paths {
  const box = (p: Paths[number]): [number, number, number, number] => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const q of p) { if (q.x < a) a = q.x; if (q.x > c) c = q.x; if (q.y < b) b = q.y; if (q.y > d) d = q.y; } return [a, b, c, d]; };
  const r = reach * SC, w = at.map(box).reduce((s, q) => [Math.min(s[0], q[0]), Math.min(s[1], q[1]), Math.max(s[2], q[2]), Math.max(s[3], q[3])], [Infinity, Infinity, -Infinity, -Infinity]);
  return set.filter((p) => { const q = box(p); return q[0] <= w[2] + r && q[2] >= w[0] - r && q[1] <= w[3] + r && q[3] >= w[1] - r; });
}

/** Kerb-to-kerb surface: the survey, plus what aerial photography could not see (Lake Shore under the Gardiner). */
export function carriageway(o: Osm, net: Network, sv: Survey, tr: Tracks, buildings: Paths): { road: Paths; row: Paths } {
  const bare: Line[][] = [], extra: Paths[] = [];
  for (const i of net.bare) { const e = net.edges[i]!; extra.push(buffer([e.pts], e.width / 2, 'butt')); bare.push([e.pts]); }
  // laneways end at the walls of whatever was built over them since; what is cut off from every street is a yard, not a lane
  const core = union(...net.edges.filter((e) => !e.elevated).map((e) => buffer([e.pts], e.width / 2 + 1, 'butt'))), solid = diff(offset(buildings, 0.03, 'miter'), core);
  const lanes = opening(diff(sv.lane, solid), 0.9, 'miter'), street = union(sv.street, sv.bay);
  const open = diff(street, opening(inter(street, solid), 1.6, 'miter')); // (a wall may stand a little over the kerb: the two sources differ by that much)
  const touching = new Set(pieces(union(lanes, open)).filter((p) => setArea(inter(p, by(open, p))) > 1).flatMap((p) => p)), reached = [...touching];
  const surveyed = union(open, inter(lanes, reached)), known = new Field(surveyed);
  net.edges.forEach((e, i) => {
    if (e.elevated) { // the foot of a ramp lies on the ground
      let run: Line = [];
      e.elev!.forEach((v, k) => {
        const x = e.pts[k * 2]!, z = e.pts[k * 2 + 1]!, on = v < 1.1;
        if (on) run.push(x, z);
        // once it is on the surveyed street there is nothing to add
        if (on && known.inside(x, z) && run.length > 2 && known.inside(run[run.length - 4]!, run[run.length - 3]!)) run = run.length === 4 ? [x, z] : (extra.push(buffer([run.slice(0, -2)], e.width / 2, 'butt')), [x, z]);
        if ((!on || k === e.elev!.length - 1) && run.length) { if (run.length >= 4) extra.push(buffer([run], e.width / 2, 'butt')); run = []; }
      });
    } else if (!net.bare.has(i) && e.cls !== 'pedestrian') { // slip lanes the survey draws a little differently
      const q = resample(e.pts, 3); let out = 0; for (let k = 0; k < q.length; k += 2) if (!known.inside(q[k]!, q[k + 1]!)) out++;
      if (out > 0) extra.push(buffer([e.pts], Math.min(e.width / 2, (e.fwd + e.back) * 1.7), 'butt'));
    }
  });
  let road = union(surveyed, ...extra);
  // round the corners the buffered pieces make with their neighbours
  const fillets: Paths[] = [];
  for (const i of net.bare) { const e = net.edges[i]!; for (const n of [net.nodes[e.a]!, net.nodes[e.b]!]) { if (n.rim || n.edges.length < 3) continue; const local = inter(road, disc(n.x, n.z, 34)); fillets.push(inter(closing(local, 5, 'round'), disc(n.x, n.z, 26))); } }
  road = union(road, ...fillets);
  // streetcar reservation: the strip under each track wherever it leaves the street
  // (the loops at Victoria and Dundas and at McCaul Street go through the ground floor of a building; buildings-repair.ts opens the passage)
  const strips = tr.tram.map((t) => buffer([t], 1.55, 'butt')), gone = diff(offset(buildings, 0.4), ...o.ways.filter((w) => TRAM.want(w.tags) && (w.tags.tunnel === 'building_passage' || w.tags.note === 'McCaul Loop')).map((w) => buffer([wayLine(o, w).map((v, i) => (i & 1 ? v + TRAM.shift : v))], 2.6, 'square')));
  const row = dropSmall(opening(diff(closing(union(...strips), 0.75), road, gone), 0.6), 40, 2);
  road = union(road, row, diff(union(...tr.tram.map((t) => buffer([t], 1.25, 'butt'))), gone)); // (no kerb and no island lies across the rails)
  road = closing(road, 0.24);           // hairline gaps between survey pieces
  road = opening(road, 0.6, 'round');   // slivers and spikes
  road = dropSmall(tidy(inter(road, box(REACH)), 0.07), 25, 1.2);
  return { road, row: inter(row, box(REACH)) };
}

export function ground(o: Osm, net: Network, sv: Survey, tr: Tracks, built: Paths = []): Ground {
  const near = box(REACH), buildings = union(footprints(o), built), { road, row } = carriageway(o, net, sv, tr, buildings);

  // --- water. Close by: every slip as surveyed. Far away: one simplified shoreline that land and water share.
  const HZ = 7000, big = rect(-HZ, WORLD.minZ, HZ, 9000);
  const slips = tidy(inter(sv.water, near), 0.08, 6);
  // the survey stops at the city limit in the lake; beyond it there is only water
  const sea = SHEET.id === 'montreal' ? inter(sv.water, big) : union(inter(sv.water, big), diff(rect(-HZ, 3600, HZ, 9000), inter(diff(big, sv.water), rect(-HZ, 3500, 6000, 6200))));
  const farLand = tidy(opening(diff(big, sea), 4), 3, 900), water = diff(big, farLand, near), farWater = inter(water, offset(opening(water, 2), 2.5, 'miter')); // (without slivers along the frame)
  const heads = polySet(HEADS.map(([x0, z0, x1, z1]) => [[x0, z0, x1, z0, x1, z1 + 1, x0, z1 + 1]])); // decks over the heads of the slips are no land (shared/slips.ts)
  let lake = dropSmall(closing(union(slips, AROUND.own ? farWater : [], heads), 0.3, 'miter'), 30, 12); // (a sheet inland gets all that lies around it from tools/data/harbour.ts)
  const land = union(diff(near, lake), road, cyclePaths(o, true)); // Queens Quay and the trail beside it bridge the heads of the slips

  // --- narrow land sticking out into the harbour is a pier or a dock, not pavement
  const woodAreas = areas(o, (t) => !aboveGround(t) && ((t.surface === 'wood' && (t.highway === 'pedestrian' || t.man_made === 'pier' || t.area === 'yes')) || (t.man_made === 'pier' && !!t.area)));
  const woodLines: Paths[] = [];
  for (const w of o.ways) {
    if (isClosed(w) || aboveGround(w.tags) && !/Wave Deck|wavedeck/i.test(w.tags.name ?? '')) continue;
    const pier = w.tags.man_made === 'pier', wood = w.tags.surface === 'wood' && /^(footway|path|pedestrian)$/.test(w.tags.highway ?? '');
    if (!pier && !wood) continue;
    const l = wayLine(o, w); if (l.length < 4) continue;
    const half = (Number(w.tags.width) || (pier ? (w.tags.floating === 'yes' ? 1.6 : 2.6) : 3.6)) / 2;
    woodLines.push(buffer([l], half, 'butt', 'miter'));
  }
  const spits = opening(inter(diff(land, opening(land, 3.2, 'miter')), offset(lake, 14)), 0.5);
  const timber = tidy(inter(union(...woodAreas.map((a) => a.set), ...woodLines, spits), near), 0.06, 3);
  let boardwalk = dropSmall(tidy(diff(timber, road, buildings), 0.05), 4, 0.6);

  // --- cycle paths, and building sites that nothing stands on yet (their fence leaves people a pavement)
  const trail = dropSmall(tidy(opening(diff(inter(cyclePaths(o), land), offset(road, 0.6), boardwalk, buildings), 0.75), 0.04), 30, 0.5);
  const sites = areas(o, (t) => t.landuse === 'construction' && !below(t)).flatMap((a) => {
    const free = tidy(opening(diff(inter(a.set, by(land, a.set)), offset(by(road, a.set, 8), 3.4), offset(by(buildings, a.set, 4), 0.8), offset(by(trail, a.set, 4), 1.5), by(boardwalk, a.set)), 4, 'miter'), 0.35, 260);
    return setArea(free) > setArea(a.set) * 0.45 ? pieces(free).filter((p) => setArea(p) > 260) : [];
  });
  const fixed = union(trail, ...sites);

  // --- squares
  const plazaAreas = areas(o, (t) => !aboveGround(t) && (!below(t) || campus(t)) && t.surface !== 'grass' && t.surface !== 'wood' && !t.building && ((t.highway === 'pedestrian' && (t.area === 'yes' || t.type === 'multipolygon')) || t.place === 'square' || t.leisure === 'plaza'));
  const pool0 = areas(o, (t) => !aboveGround(t) && !below(t) && (t.natural === 'water' || t.amenity === 'fountain' || !!t.water) && t.water !== 'basin' && t.leisure !== 'swimming_pool' && !t.building);
  const pool = dropSmall(tidy(diff(inter(union(...pool0.map((a) => a.set), polySet(MEDIAN_POOLS.map((l) => [l]))), land), road, offset(lake, 1), buildings), 0.05), 6, 0.5);
  boardwalk = diff(boardwalk, pool);

  // --- lawns: mapped grass, plus parks whose inside is not mapped in detail (minus their paths)
  const green = areas(o, (t) => !aboveGround(t) && !below(t) && !t.building && (t.landuse === 'grass' || t.landuse === 'flowerbed' || t.landuse === 'meadow' || t.landuse === 'village_green' || t.natural === 'wood' || t.natural === 'scrub' || t.natural === 'grassland' || t.natural === 'shrubbery' || t.natural === 'wetland' || t.leisure === 'garden' || t.man_made === 'planter' || (t.leisure === 'pitch' && t.surface === 'grass') || t.leisure === 'dog_park'));
  // an island in the road: a bed there keeps the outline the map gives it, unless a path runs right through it; what is called a garden on University Avenue is one of the planters of beds.ts
  const isles = polySet(toPolys(road).flatMap((p) => (p.holes ?? []).filter((h) => Math.abs(shoelace(h)) < 3200).map((h) => [h]))), walled = polySet(AVENUE.map((p) => [p.ring])), walls1 = offset(walled, 1.2, 'miter');
  const planted = (a: Area): boolean => a.tags.leisure === 'garden' && setArea(inter(a.set, by(walls1, a.set))) > setArea(a.set) * 0.3;
  const greenSet = union(...green.filter((a) => !planted(a)).map((a) => a.set)), lawnSet = union(...green.filter((a) => a.tags.leisure !== 'dog_park' && a.tags.leisure !== 'pitch').map((a) => a.set));
  const parks = areas(o, (t) => t.leisure === 'park' && !aboveGround(t) && !below(t));
  const paths: Line[][] = [[], []];
  for (const w of o.ways) if (/^(footway|path|cycleway|pedestrian|steps|service|living_street)$/.test(w.tags.highway ?? '') && !isClosed(w) && !below(w.tags) && !aboveGround(w.tags) && w.tags.indoor !== 'yes') { const l = wayLine(o, w); if (l.length >= 4) paths[w.tags.highway === 'pedestrian' || w.tags.highway === 'service' ? 1 : 0]!.push(l); }
  const pathSet = union(buffer(paths[0]!, 1.35, 'round'), buffer(paths[1]!, 2.4, 'round'));
  const lawns: Paths[] = [];
  for (const p of parks) {
    const a = setArea(p.set), mapped = setArea(inter(p.set, by(lawnSet, p.set))), name = p.tags.name ?? '';
    const paved = /square|plaza|beach/i.test(name) && name !== 'Clarence Square';
    if (!paved && (mapped < a * 0.22 || /Wetland/.test(name)) && setArea(inter(p.set, by(isles, p.set))) < a * 0.5) lawns.push(p.set);
  }
  const plaza0 = union(...plazaAreas.map((a) => a.set), polySet(onSheet('queenspark', [[[...HALL_APRON]]])));
  const laid = union(greenSet, polySet(LAWNS.map((l) => [l]))), onIsle = diff(inter(laid, isles), offset(walled, 0.35, 'miter'), offset(road, 0.5), boardwalk, pool, buildings, fixed), deep = offset(onIsle, -0.6, 'miter');
  const through = deep.length ? paths.flat().filter((l) => setArea(inter(buffer([l], 0.05), deep)) > 0.15) : [];
  let grass = diff(union(laid, diff(union(...lawns), plaza0)), isles, pathSet, road, offset(road, 0.25), boardwalk, pool, buildings, fixed);
  grass = dropSmall(tidy(opening(inter(grass, land), 0.35), 0.07), 4, 1.5);
  grass = union(grass, dropSmall(tidy(diff(onIsle, buffer(through, 1.1)), 0.04), 4, 1.5), walled);

  let plaza = diff(inter(plaza0, land), grass, road, boardwalk, pool, fixed);
  plaza = dropSmall(tidy(opening(plaza, 0.4), 0.06), 25, 1.5);
  plaza = diff(plaza, grass, road, boardwalk, pool, fixed);

  let lot = diff(inter(sv.lot, land), sv.walk, offset(road, 0.02), grass, plaza, boardwalk, pool);
  lot = dropSmall(tidy(opening(lot, 0.7), 0.08), 25, 3);
  lot = diff(union(lot, fixed), road, grass, plaza, boardwalk, pool);

  // whatever is left is pavement; slivers of it go to the surface they cling to
  const kinds = { boardwalk, plaza, grass, lot };
  {
    const rest = diff(land, road, grass, plaza, lot, boardwalk, pool);
    let thin = diff(rest, opening(rest, 0.14, 'miter')).filter((p) => Math.abs(setArea([p])) > 0.004);
    for (const k of ['boardwalk', 'plaza', 'grass', 'lot'] as const) { if (!thin.length) break; const take = inter(thin, offset(kinds[k], 0.3, 'miter')); if (!take.length) continue; kinds[k] = union(kinds[k], take); thin = diff(thin, take); }
  }
  for (const k of ['boardwalk', 'plaza', 'grass', 'lot'] as const) kinds[k] = dropSmall(kinds[k], 1.05, 0.01); // crumbs go to the pavement too
  ({ boardwalk, plaza, grass, lot } = kinds);
  let sidewalk = dropSmall(diff(land, road, grass, plaza, lot, boardwalk, pool), 0.02);
  // piers and wave decks get solid sides like the quays, so the water stops at them too
  lake = dropSmall(diff(lake, road, boardwalk, sidewalk), 30, 1);
  // corners too small to be water, lawn or square end up as pavement
  sidewalk = union(sidewalk, dropSmall(diff(near, road, sidewalk, grass, plaza, lot, boardwalk, pool, lake), 0.02));

  // --- the far shore: islands, the airport, Port Lands and the western beaches, as low green land
  const shore = union(offset(tidy(inter(sea, rect(-HZ, 0, HZ, 6400)), 6), 420), rect(-HZ, 1300, HZ, 6400));
  const islands = !AROUND.own ? [] : diff(dropSmall(inter(inter(diff(farLand, near), shore), rect(-HZ + 200, 250, HZ - 200, 6400)), 900, 900), lake);
  return { road, sidewalk, plaza, grass, lot, lake, pool, boardwalk, islands, land, row, buildings, parks, trail, sites };
}

// ---------------------------------------------------------------- decks

export interface Deck { kind: 'expressway' | 'rail' | 'footbridge' | 'cut' | 'under' | 'bridge'; poly: Poly; top: number; thickness: number; dive?: 1 | 2 }
/** Thickness of what crosses the railway cut. */
const SPAN_T = 1.15;
/** East of Blue Jays Way a square with trees lies over the tracks, as far as the stadium's north gate. */
const SQUARE = [-912, 236, -857, 240, -850, 254, -833, 260, -830, 288, -920, 288];

/** `built`: footprints that stand on the ground; the cut keeps clear of the big ones. */
export function decks(net: Network, sv: Survey, tr: Tracks, built: Paths = []): Deck[] {
  const far = box(FAR_REACH), out: Deck[] = [];
  const push = (kind: Deck['kind'], set: Paths, top: number, thickness: number, min = 20, dive?: 1 | 2) => { for (const poly of toPolys(set, min)) out.push({ kind, poly, top, thickness, ...(dive ? { dive } : {}) }); };

  // Gardiner: both carriageways as surveyed (the strip between them is open to the sky), without the ramps
  // (a ramp belongs to the deck as long as it is level with it; from there on it is a ribbon along its edge)
  const level: Paths[] = [], main = net.edges.filter((e) => e.elev && e.cls === 'motorway'), off = Math.max(-9000, ...main.flatMap((e) => e.elev!.flatMap((v, k) => (/Gardiner/.test(e.name) && v < DECK_H - 0.02 ? [e.pts[k * 2]!] : [])))); // (from its last column on to the west it is a ribbon as well)
  for (const e of net.edges) if (e.cls === 'motorway' && e.elev) { let run: Line = []; e.elev.forEach((v, k) => { if (v > DECK_H - 0.02) run.push(e.pts[k * 2]!, e.pts[k * 2 + 1]!); if ((v <= DECK_H - 0.02 || k === e.elev!.length - 1) && run.length) { if (run.length >= 4) level.push(inter(buffer([run], e.width / 2 + 2, 'butt'), sv.ramps)); run = []; } }); }
  push('expressway', dropSmall(tidy(opening(closing(diff(inter(union(sv.gardiner, ...level), far), rect(-9000, -2000, off, 2000)), 0.3), 1.5), 0.12), 60, 6), DECK_H, 1.7);

  // Railway: everything the tracks and platforms cover. Solid embankment between streets, a bridge slab over each street.
  const bed = tidy(opening(closing(union(...tr.rail.map((l) => buffer([l], 2.7, 'butt'))), 9), 3), 0.25, 200);
  // where the expressway passes below a street beside the railway they lie in one cut
  const sunk = union(...main.flatMap((e) => { const out: Paths[] = []; let run: Line = []; e.elev!.forEach((v, k) => { if (v < 1e-6) run.push(e.pts[k * 2]!, e.pts[k * 2 + 1]!); if ((v >= 1e-6 || k === e.elev!.length - 1) && run.length) { if (run.length >= 4 && Math.min(...e.elev!) < -1) out.push(buffer([run], e.width / 2 + 1, 'butt')); run = []; } }); return out; }));
  const corridor = inter(sunk.length ? closing(union(bed, sunk), 6) : bed, far), under = streetsUnder(net, corridor), high = inter(corridor, rect(VIADUCT_X, -2000, 4000, 2000));
  push('rail', tidy(inter(high, under), 0.05), RAIL_H, 1.2);
  push('rail', tidy(diff(high, under), 0.05), RAIL_H, RAIL_H + CURB_H);
  // West of Simcoe Street it goes down into its cut, in slices along which the slope does not change; there the streets are the ones on the bridge. (Large buildings stand beside it; where one hangs over a track supports.ts opens it.)
  const low = tidy(diff(inter(corridor, rect(-9000, -2000, VIADUCT_X, 2000)), diff(offset(dropSmall(built, 400), 0.4, 'miter'), buffer(tr.rail, 2))), 0.05, 20), over = union(under, rect(-9000, -2000, GATE_X, 2000), polySet([[SQUARE]])), spans = inter(low, over), open = diff(low, over), xs = [-9000, ...bedLines(-9000, VIADUCT_X), VIADUCT_X];
  // The fly-under of the Bathurst Yard: its tracks have a trench of their own in there, and between its two mouths a tunnel below the bed of the others.
  const down = diving(tr), way = tidy(buffer([...tr.rail.filter((_, i) => down[i]), ...tr.low], DIVE.half), 0.03), within = (x0: number, x1: number): Paths => inter(way, rect(x0, -2000, x1, 2000)), pit = tr.low.length ? union(within(DIVE.down, DIVE.west), within(DIVE.east, DIVE.up)) : [];
  const slices = (at: number[], kinds: [Deck['kind'], Paths][], depth: (x: number) => number, dive?: 1 | 2): void => { for (let i = 1; i < at.length; i++) { const strip = rect(at[i - 1]!, -2000, at[i]!, 2000), top = r2(depth((Math.max(at[i - 1]!, WORLD.minX - FAR_REACH) + at[i]!) / 2)); for (const [kind, set] of kinds) push(kind, inter(set, strip), top, 0.3, 0.05, dive); } };
  slices(xs, [['cut', diff(open, pit)], ['under', diff(spans, pit)]], bedAt);
  if (pit.length) { const at = [DIVE.down, ...DIVE_LINES, ...bedLines(DIVE.down, DIVE.up), DIVE.west, DIVE.east, DIVE.up].sort((a, b) => a - b), deep = (x: number): number => bedAt(x) - diveAt(x); slices(at, [['cut', inter(open, pit)], ['under', inter(spans, pit)]], deep, 1); push('under', within(DIVE.west, DIVE.east), r2(deep((DIVE.west + DIVE.east) / 2)), 0.3, 0.05, 2); }
  push('bridge', spans, 0, SPAN_T);
  return out;
}

/** Where the railway lies lower than the land there is no other ground. */
export const openCut = (dk: Deck[]): Paths => union(...dk.filter((d) => d.kind === 'cut' && d.poly.outer.every((v, i) => i & 1 || v < OPEN_X + 0.02)).map((d) => polysToSet([d.poly])));

/** The full width of every street that passes beneath the railway, sidewalks included. */
export function streetsUnder(net: Network, corridor: Paths): Paths {
  const f = new Field(corridor), out: Paths[] = [];
  for (const e of net.edges) {
    if (e.elevated) continue;
    const q = resample(e.pts, 3); let hit = false;
    for (let i = 0; i < q.length && !hit; i += 2) hit = f.inside(q[i]!, q[i + 1]!);
    if (hit) out.push(buffer([e.pts], e.width / 2 + 4.6, 'butt'));
  }
  return union(...out);
}

const GRADE = 0.055, STEEP = 0.075;
/** Height of the expressway where it passes below a street beside the railway: a hand's width over the bed of the tracks, and room for a lorry under the bridge. */
const SUNK_H = CUT_H + 0.4;
type Edge = Network['edges'][number];
/**
 * Where a ramp meets the street. The map joins it to the middle of the street; in truth a lane peels off the side first and
 * climbs once it has left the asphalt. Moves the lines aside and returns the metres at street level at either end.
 */
function peel(net: Network, sv: Survey): Map<Edge, [number, number]> {
  const streets = net.edges.filter((e) => !e.elevated && e.cls !== 'pedestrian'), rampF = new Field(sv.ramps), out = new Map<Edge, [number, number]>(), STEP = 2;
  for (const e of net.edges) {
    if (!e.elevated) continue; const flat: [number, number] = [e.foot?.[0] ?? 0, e.foot?.[1] ?? 0]; out.set(e, flat); if (e.cls !== 'motorway') continue;
    for (const end of [0, 1] as const) {
      if (!net.nodes[end ? e.b : e.a]!.ground) continue;
      const p = end ? reverse(e.pts) : e.pts, L = lineLen(p), n = Math.floor(Math.min(160, L * 0.8) / STEP), gap: { o: number; room: number }[] = [];
      for (let i = 0; i <= n; i++) { // the street it runs along: how far to the right of it, and how far it would have to be
        const q = pointAt(p, i * STEP); let best = { o: 0, room: -1 }, bd = 14;
        for (const g of streets) { const c = project(g.pts, q.x, q.z); if (c.d - g.width / 2 > bd || c.s < 0.01 || c.s > lineLen(g.pts) - 0.01) continue; const t = pointAt(g.pts, c.s); if (Math.abs(t.dx * q.dx + t.dz * q.dz) < 0.8) continue; bd = c.d - g.width / 2; best = { o: (q.x - c.x) * -q.dz + (q.z - c.z) * q.dx, room: (g.width + e.width) / 2 + 0.6 }; }
        gap.push(i * STEP * GRADE > 4.5 && rampF.inside(q.x, q.z) ? { o: 0, room: -1 } : best);
      }
      let side = 0; gap.forEach((q, i) => { if (q.room > 0 && i * STEP > 8) side += Math.sign(q.o) * Math.min(3, Math.abs(q.o)); }); side = Math.sign(side) || 1;
      const need = gap.map((q) => Math.max(0, q.room - side * q.o)), raw = need.map((v, i) => Math.min(v, i * STEP * 0.28)), w = raw.map((v, i) => { if (!i) return 0; let a = 0, c = 0; for (let k = -4; k <= 4; k++) { const u = raw[i + k] ?? (i + k < 0 ? 0 : raw[n]!), z = 5 - Math.abs(k); a += u * z; c += z; } return Math.max(v * 0.5, a / c); });
      let on = -1; need.forEach((v, i) => { if (i * STEP < 60 && v - w[i]! > 0.6) on = i; }); flat[end] = Math.max(flat[end]!, Math.min(L * 0.5, (on + 1) * STEP));
      if (w.every((v) => v < 0.05)) continue;
      const moved: Line = []; for (let i = 0; i <= n; i++) { const q = pointAt(p, i * STEP); moved.push(q.x - q.dz * side * w[i]!, q.z + q.dx * side * w[i]!); }
      let run = 0; for (let k = 0; k < p.length; k += 2) { if (k) run += Math.hypot(p[k]! - p[k - 2]!, p[k + 1]! - p[k - 1]!); if (run > n * STEP + 1) moved.push(p[k]!, p[k + 1]!); }
      const line = simplifyLine(moved, 0.06); e.pts = end ? reverse(line) : line;
    }
  }
  return out;
}
/** Height of a ramp above its last column, and the least it runs on the ground before the street it leads to. */
const BENT_H = 4.6, APRON = 14;
/**
 * Where ramps touch the ground. The City keeps a record of every column of theirs, and behind the last one a ramp comes down on an embankment: from
 * there it needs BENT_H of height, and whatever way is left it runs on the ground. Raises the level stretches in `flat`, across as many edges as it
 * takes, and returns the grade for those that have less way than that.
 */
function landings(net: Network, bents: readonly Bent[], flat: Map<Edge, [number, number]>): Map<Edge, [number, number]> {
  const { nodes, edges } = net, grade = new Map<Edge, [number, number]>(), rows = new Map<string, Bent[]>(), rest = new Map<Edge, [number, number]>();
  for (const b of bents) if (!/^436/.test(b.id)) { const k = b.id.replace(/\d+$/, ''), l = rows.get(k); if (l) l.push(b); else rows.set(k, [b]); }
  edges.forEach((e, ei) => {
    if (!e.elevated || e.cls !== 'motorway') return;
    for (const end of [0, 1] as const) {
      if (!nodes[end ? e.b : e.a]!.ground) continue;
      // from the street up to the expressway, always along the ramp that goes straight on
      const way: { e: Edge; from: number; end: 0 | 1 }[] = [{ e, from: 0, end }]; let far = lineLen(e.pts), at = end ? e.a : e.b, last = ei;
      while (!nodes[at]!.ground && way.length < 5) { const next = nodes[at]!.edges.find((i) => i !== last && edges[i]!.elevated && edges[i]!.cls === 'motorway' && !/Gardiner/.test(edges[i]!.name) && (edges[i]!.a === at) === !end); if (next === undefined) break; const g = edges[next]!; way.push({ e: g, from: far, end }); far += lineLen(g.pts); at = end ? g.a : g.b; last = next; }
      let first = Infinity;
      for (const l of rows.values()) {
        const on = l.map((b) => { let d = Infinity; for (const w of way) { const c = project(w.e.pts, b.x, b.z); if (c.d < w.e.width / 2 + 2.5) d = Math.min(d, w.from + (w.end ? lineLen(w.e.pts) - c.s : c.s)); } return d; }); // a row of columns belongs to the ramp that most of them carry; others it only straddles
        if (on.filter((d) => d < Infinity).length > l.length * 0.6) first = Math.min(first, ...on);
      }
      const f = flat.get(e)!, was = f[end]; const foot = e.foot?.[end] ?? 0; let s0 = Math.max(was, foot > 4 ? foot + 24 : Math.min(APRON, lineLen(e.pts) * 0.2)); /* (across a wide mouth it also has the crosswalk and the stop bars to pass) */ if (first < Infinity) { s0 = Math.max(s0, first - BENT_H / GRADE); (grade.get(e) ?? grade.set(e, [0, 0]).get(e)!)[end] = Math.max(GRADE, Math.min(STEEP, BENT_H / Math.max(1, first - s0))); }
      for (const w of way) { const L = lineLen(w.e.pts), own = Math.min(s0 - w.from, L); if (own <= 0) break; const r = rest.get(w.e) ?? rest.set(w.e, [Infinity, Infinity]).get(w.e)!; r[w.end] = Math.min(r[w.end], own); }
    }
  });
  for (const [e, r] of rest) for (const end of [0, 1] as const) if (r[end] < Infinity) flat.get(e)![end] = Math.max(flat.get(e)![end], r[end]);
  return grade;
}
/**
 * Heights of the expressway, its ramps and the Lake Shore flyover. Streets are 0, the expressway 9 m; a ramp stays up as long
 * as a normal grade allows and then comes down, across as many edges as it takes, or where its last column stands.
 */
export function elevations(net: Network, sv: Survey, bents: readonly Bent[] = []): void {
  const { nodes, edges } = net, up = edges.filter((e) => e.elevated), h = nodes.map(() => Infinity), fixed = nodes.map(() => false);
  const flat = peel(net, sv), own = new Map([...flat].map(([e, f]) => [e, f.slice()])), grade = landings(net, bents, flat), ground = (n: number) => nodes[n]!.ground;
  // as much steeper as it takes to arrive on the deck where a ramp that climbs from the start would
  const steep = (e: Edge, end: 0 | 1): number => grade.get(e)?.[end] || Math.min(STEEP, DECK_H / Math.max(1, DECK_H / GRADE - (own.get(e)![end]! - (e.foot?.[end] ?? 0))));
  let x0 = Infinity, x1 = -Infinity; for (const p of sv.flyover) for (const q of p) { x0 = Math.min(x0, q.x / 100); x1 = Math.max(x1, q.x / 100); }
  // West of its last column the expressway comes down to the land and passes below the first street that crosses it, as Dufferin Street does; from there on it stays beside the tracks.
  const lane = up.filter((e) => /Gardiner/.test(e.name)), x2 = Math.min(Infinity, ...bents.filter((b) => /^436/.test(b.id)).map((b) => b.x)) - 5; let x3 = -Infinity;
  for (const g of edges) if (!g.elevated && g.cls !== 'pedestrian') for (const e of lane) for (let s = 0, L = lineLen(e.pts); s < L; s += 4) { const p = pointAt(e.pts, s); if (p.x > x2 - 40 || p.x < x3) continue; if (project(g.pts, p.x, p.z).d < g.width / 2 + 2) x3 = Math.max(x3, p.x + 10); }
  const falls = x2 < Infinity && x3 > -Infinity && (DECK_H - SUNK_H) / (x2 - x3) < 0.06, sunk = (x: number): number => (falls ? DECK_H + (SUNK_H - DECK_H) * smooth((x2 - x) / (x2 - x3)) : DECK_H); let zero = x2; if (falls) { let a = x3, b = x2; for (let k = 0; k < 40; k++) { zero = (a + b) / 2; if (sunk(zero) > 0) b = zero; else a = zero; } console.log(`expressway: down from x ${x2.toFixed(0)}, level with the land at ${zero.toFixed(0)}, ${SUNK_H.toFixed(1)} m from ${x3.toFixed(0)} on, ${(((DECK_H - SUNK_H) / (x2 - x3)) * 100).toFixed(1)} % on average`); }
  const fly = (x: number): number => FLY_H * smooth(Math.min((x - x0 - 64) / 100, (x1 - x - 4) / 190)); // (in the west a lane runs along its foot)
  for (const e of up) for (const n of [e.a, e.b]) {
    if (nodes[n]!.ground) { h[n] = 0; fixed[n] = true; }
    else if (e.cls !== 'motorway') { h[n] = fly(nodes[n]!.x); fixed[n] = true; }
    else if (/Gardiner/.test(e.name) || nodes[n]!.rim) { if (!fixed[n]) { h[n] = sunk(nodes[n]!.x); fixed[n] = true; } }
  }
  // a ramp that runs into the flyover, or leaves it, lies on its level where the two roadways touch
  const touch = (e: Edge, g: Edge, end: 0 | 1): number => { const L = lineLen(e.pts); let on = 0; for (let s = 0; s < L * 0.6; s++) { const p = pointAt(e.pts, end ? L - s : s); if (project(g.pts, p.x, p.z).d > (g.width + e.width) / 2 + 0.3) break; on = s; } return on; };
  for (const e of up) if (e.cls === 'motorway') for (const g of up) if (g.cls !== 'motorway') for (const end of [0, 1] as const) if ([g.a, g.b].includes(end ? e.b : e.a)) flat.get(e)![end] = Math.max(flat.get(e)![end], touch(e, g, end));
  for (let again = true; again;) {
    again = false;
    for (const e of up) { const [m0, m1] = flat.get(e)!, L = lineLen(e.pts) - m0 - m1; for (const [p, q, end] of [[e.a, e.b, 0], [e.b, e.a, 1]] as const) { const rise = Math.max(0, L) * (ground(p) ? steep(e, end) : GRADE); if (!fixed[q] && h[p]! + rise < h[q]! - 1e-6) { h[q] = Math.min(DECK_H, h[p]! + rise); again = true; } } }
  }
  // where a ramp parts and one branch goes down while the other stays up, both stay level until they lie beside each other
  nodes.forEach((n, ni) => { if (n.ground) return; for (const end of [0, 1] as const) { const l = n.edges.map((i) => edges[i]!).filter((e) => e.elevated && e.cls === 'motorway' && !/Gardiner/.test(e.name) && (end ? e.b : e.a) === ni); if (l.length !== 2) continue; const far = l.map((e) => Math.min(DECK_H, h[end ? e.a : e.b]!)); if (Math.abs(far[0]! - far[1]!) < 2) continue; l.forEach((e, k) => { flat.get(e)![end] = Math.max(flat.get(e)![end], Math.min(lineLen(e.pts) * 0.35, touch(e, l[1 - k]!, end) + 4)); }); } });
  // between the expressway and the streets there is no room for one road above another: a ramp that cuts across the flyover does so on its level
  const crossing = (e: Edge, L: number): { s: number; w: number; y: number } | null => {
    if (e.cls === 'motorway') for (const g of up) if (g.cls !== 'motorway' && ![g.a, g.b].some((n) => n === e.a || n === e.b)) for (let s = 20; s < L - 20; s++) {
      const p = pointAt(e.pts, s), q = project(g.pts, p.x, p.z), t = pointAt(g.pts, q.s), sin = Math.abs(p.dx * t.dz - p.dz * t.dx); if (q.d < 0.6 && sin > 0.5) return { s, w: g.width / 2 / sin + 6, y: fly(p.x) };
    }
    return null;
  };
  for (const e of up) {
    if (falls && e.cls === 'motorway' && (lane.includes(e) || (nodes[e.a]!.x < x3 && nodes[e.b]!.x < x3))) { // corners where it bends or meets the land
      const q: Line = [], el: number[] = [], put = (x: number, z: number): void => { q.push(x, z); const y = sunk(x); el.push(Math.abs(y) < 0.004 ? 0 : y); }; put(e.pts[0]!, e.pts[1]!);
      for (let k = 2; k < e.pts.length; k += 2) { const ax = e.pts[k - 2]!, az = e.pts[k - 1]!, bx = e.pts[k]!, bz = e.pts[k + 1]!, n = Math.ceil(Math.abs(bx - ax) / 8), cut: number[] = []; for (const x of [x2, zero, x3]) if ((x - ax) * (x - bx) < 0) cut.push((x - ax) / (bx - ax)); if (Math.min(ax, bx) < x2 && Math.max(ax, bx) > x3) for (let i = 1; i < n; i++) if (!cut.some((t) => Math.abs(t - i / n) * n < 0.4)) cut.push(i / n); for (const t of cut.sort((u, v) => u - v)) if (t > 0.001 && t < 0.999) put(ax + (bx - ax) * t, az + (bz - az) * t); put(bx, bz); }
      e.pts = q; e.elev = el; continue;
    }
    const L = lineLen(e.pts), [m0, m1] = flat.get(e)!, ha = Math.min(DECK_H, h[e.a]!), hb = Math.min(DECK_H, h[e.b]!), at: number[] = [0], q: Line = []; let el: number[] = [];
    if (m0) { for (let s = 6; s < m0 - 3; s += 6) at.push(s); at.push(m0); }
    const run = Math.max(0, L - m0 - m1), n = run < 1 ? 0 : Math.max(2, Math.round(run / 6)); for (let i = 1; i <= n; i++) at.push(m0 + (run * i) / n);
    if (m1) { for (let s = L - m1 + 6; s < L - 3; s += 6) at.push(s); at.push(L); }
    const g = Math.max(GRADE, (Math.abs(ha - hb) / Math.max(1, run)) * 1.12), ga = ground(e.a) ? Math.max(g, steep(e, 0)) : g, gb = ground(e.b) ? Math.max(g, steep(e, 1)) : g, last = at.length - 1;
    for (const s of at) { const p = pointAt(e.pts, s); q.push(p.x, p.z); el.push(e.cls !== 'motorway' ? fly(p.x) : Math.min(DECK_H, Math.max(ha, hb) < DECK_H - 1 ? Math.max(ha, hb) : DECK_H, ha + ga * Math.max(0, s - m0), hb + gb * Math.max(0, L - m1 - s))); }
    const c = crossing(e, L), i0 = c ? at.findIndex((s) => s >= c.s) : -1;
    if (c && Math.abs(el[i0]! - c.y) < 2) el = el.map((y, i) => { const s = at[i]!, d = Math.abs(s - c.s) - c.w; return d < 0 ? c.y : s < c.s ? Math.min(y, c.y + ga * d) : Math.min(c.y, hb + ((c.y - hb) * Math.max(0, L - m1 - s)) / (L - m1 - c.s - c.w)); });
    if (e.cls === 'motorway') for (let k = 0; k < 3; k++) el = el.map((v, i) => (i === 0 || i === last || (m0 && at[i]! <= m0) || (m1 && at[i]! >= L - m1) ? v : (el[i - 1]! + v * 2 + el[i + 1]!) / 4)); // round off the breaks
    if (el.every((v) => v === el[0])) { e.elev = new Array(e.pts.length / 2).fill(el[0]!); continue; }
    e.pts = q; e.elev = el;
  }
  // Lake Shore under the expressway is hidden from the air, its line is a guess: it makes room for ramps that stand beside it
  for (const i of net.bare) {
    const g = edges[i]!, L = lineLen(g.pts), n = Math.floor(L / 3), w: number[] = []; if (g.elevated || L < 30) continue;
    for (let k = 0; k <= n; k++) { const q = pointAt(g.pts, (L * k) / n); let best = 0; for (const e of up) { const c = project(e.pts, q.x, q.z); if (c.d > (g.width + e.width) / 2 + 0.6) continue; const K = e.elev!.length - 1, len = lineLen(e.pts); let run = 0, y = e.elev![K]!; for (let j = 1; j <= K; j++) { const l = Math.hypot(e.pts[j * 2]! - e.pts[j * 2 - 2]!, e.pts[j * 2 + 1]! - e.pts[j * 2 - 1]!); if (c.s <= run + l) { y = e.elev![j - 1]! + ((e.elev![j]! - e.elev![j - 1]!) * (c.s - run)) / (l || 1); break; } run += l; } if (y < 0.3 || y > 6.2 || c.s < 0.01 || c.s > len - 0.01) continue; const t = pointAt(e.pts, c.s); if (Math.abs(t.dx * q.dx + t.dz * q.dz) < 0.8) continue; const o = (q.x - c.x) * -q.dz + (q.z - c.z) * q.dx, need = Math.sign(o || 1) * Math.min(3, (g.width + e.width) / 2 + 0.6 - Math.abs(o)); if (Math.abs(need) > Math.abs(best)) best = need; } w.push(best); }
    if (w.every((v) => Math.abs(v) < 0.05)) continue; const soft = w.map((v, k) => { let a = 0, c = 0; for (let j = -7; j <= 7; j++) { a += (w[k + j] ?? 0) * (8 - Math.abs(j)); c += 8 - Math.abs(j); } const m = a / c; return (Math.abs(m) > Math.abs(v) ? m : v * 0.6 + m * 0.4) * Math.min(1, Math.min(k, n - k) / 5); });
    g.pts = simplifyLine(soft.flatMap((v, k) => { const q = pointAt(g.pts, (L * k) / n); return [q.x - q.dz * v, q.z + q.dx * v]; }), 0.06);
  }
}
/** Straight grade with softened ends. */
const smooth = (t: number): number => { t = Math.max(0, Math.min(1, t)); const k = 0.12; return t < k ? (t * t) / (2 * k * (1 - k)) : t > 1 - k ? 1 - ((1 - t) * (1 - t)) / (2 * k * (1 - k)) : (t - k / 2) / (1 - k); };

