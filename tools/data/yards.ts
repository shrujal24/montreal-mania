/**
 * The ground between the houses: front gardens, back yards and courts. The surveys know kerbs, sidewalks and parking lots; what lies behind the sidewalk is plain pavement in
 * streets.json. Three witnesses tell what is really there:
 *
 *  - the City's land cover of 2018 (trees, grass, bare earth, paving; satellite and laser),
 *  - Ontario's air photo of April 2023 in infrared, red and green: lawns are green by then, trees are still bare, so it sees the ground below the crowns,
 *  - Sentinel-2 in August 2026, too coarse for a garden, but it knows what has been built or planted since.
 *
 * They are downloaded by region-fetch.ts, sources in docs/credits/region.md. Out of it come lawns, asphalt yards and paved courts that lie on top of that pavement, a file for each square
 * of the map (src/world/yards.ts). Reads what buildings.ts, streets.ts, parking.ts and patios.ts have written, so run it again after any of them, and before `extras.ts --first`, which
 * lays out the front gardens on these lawns:
 *
 *   bun tools/data/yards.ts [--dry] [--out folder]
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { FacadeStyle, type BuildingRec, type BuildingsFile, type Poly, type StreetsFile, type Yards } from '../../src/shared/city-types.ts';
import { WORLD } from '../../src/shared/geo-ref.ts';
import { TAKEN } from '../../src/models/landmarks/beds.ts';
import { LANDMARKS } from '../../src/models/landmarks/index.ts';
import { landAt } from '../../src/shared/land.ts';
import { STATION_BEDS } from '../../src/models/landmarks/stations-plan.ts';
import { RISING } from '../../src/models/props/rising-plan.ts';
import { hash2 } from '../../src/sim/util.ts';
import { BAKED } from '../lib/where.ts';
import { BAY, groundFloor, openings } from '../../src/world/backs.ts';
import type { PlacedShop } from '../../src/world/fronts.ts';
import { glazedGround, planLobbies } from '../../src/world/lobbies.ts';
import { SQUARES, YARD_MARK, YARD_THINGS, YARD_UNIT, unpackYards, yardFile } from '../../src/world/yards.ts';
import { Field, PointGrid, SC, buffer, closing, diff, disc, dropSmall, fromPath, inter, offset, opening, pieces, polySet, polysToSet, rect, resample, setArea, shoelace, tidy, toPath, toPolys, union, yawOf, type Line, type Paths } from './streets-geom.ts';
import { REACH, survey, type Survey } from './streets-graph.ts';
import { isClosed, loadOsm, wayLine, type Osm, type Tags } from './streets-osm.ts';
import { areas, walls } from './streets-ground.ts';
import { landCover } from './region-cover.ts';
import { PHOTO, nearPhoto, onPhoto, photoBox, squares, utm, type Frame } from './region-frame.ts';
import { cityTrees } from './region-trees.ts';
import { DOWNTOWN, downtown, SHEET } from '../../src/shared/sheets.ts';

const RAW = join(import.meta.dir, '../../data/raw/region'), CELL = 0.5;

// ---------------------------------------------------------------- what is seen from above

export interface Seen { /** land cover */ cover: Uint8Array; /** infrared, red, green of April 2023 */ ir: Uint8Array; r: Uint8Array; g: Uint8Array; /** (infrared − red) / (infrared + red) in August 2026, × 127 + 128 */ now: Uint8Array }

export async function seen(f: Frame): Promise<Seen> {
  const n = f.w * f.h, out: Seen = { cover: landCover(RAW, f), ir: new Uint8Array(n), r: new Uint8Array(n), g: new Uint8Array(n), now: new Uint8Array(n) }; if (SHEET.id === 'montreal') return unseen(out);
  const { side, x0, z0 } = PHOTO.square, tiles = squares('square', f).map(([a, b]) => ({ a, b, file: join(RAW, 'photo-square', `${a}_${b}.png`) }));
  const gone = tiles.some((t) => !existsSync(t.file)); if (gone && DOWNTOWN) throw new Error('pictures from above are missing: run bun tools/data/region-fetch.ts first'); if (gone) await coarsely(f, out);
  for (const { a, b, file } of gone ? [] : tiles) {
    const i0 = Math.max(0, Math.ceil((x0 + a * side - f.x0) / f.cell - 0.5)), i1 = Math.min(f.w, Math.ceil((x0 + (a + 1) * side - f.x0) / f.cell - 0.5)), j0 = Math.max(0, Math.ceil((z0 + b * side - f.z0) / f.cell - 0.5)), j1 = Math.min(f.h, Math.ceil((z0 + (b + 1) * side - f.z0) / f.cell - 0.5)); if (i1 <= i0 || j1 <= j0) continue;
    const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true }), { box } = photoBox('square', a, b), W = info.width, H = info.height, K = info.channels, at = (i: number, j: number) => { const [e, m] = onPhoto(f.x0 + (i + 0.5) * f.cell, f.z0 + (j + 0.5) * f.cell); return [((e - box[0]) / (box[2] - box[0])) * W - 0.5, ((box[3] - m) / (box[3] - box[1])) * H - 0.5] as const; };
    const [ax, ay] = at(i0, j0), [bx, by] = at(i1 - 1, j0), [cx, cy] = at(i0, j1 - 1), wi = Math.max(1, i1 - 1 - i0), hj = Math.max(1, j1 - 1 - j0); // over 340 m the grid of the photo is straight to a millimetre
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) { const s = (i - i0) / wi, t = (j - j0) / hj, u = ax + (bx - ax) * s + (cx - ax) * t, v = ay + (by - ay) * s + (cy - ay) * t, p = Math.max(0, Math.min(W - 2, Math.floor(u))), q = Math.max(0, Math.min(H - 2, Math.floor(v))), k = u - p, l = v - q, o = (q * W + p) * K, d = o + W * K, mix = (c: number) => (data[o + c]! * (1 - k) + data[o + K + c]! * k) * (1 - l) + (data[d + c]! * (1 - k) + data[d + K + c]! * k) * l, z = j * f.w + i; out.ir[z] = mix(0); out.r[z] = mix(1); out.g[z] = mix(2); }
  }
  const band = async (b: string) => { const m = await Bun.file(join(RAW, `s2-summer-${b}.json`)).json() as { e0: number; n0: number; res: number; w: number; h: number }; return { ...m, d: new Uint16Array(await Bun.file(join(RAW, `s2-summer-${b}.bin`)).arrayBuffer()) }; }, red = await band('B04'), ir = await band('B08');
  const S = 20, nx = Math.ceil(f.w / S) + 1, nz = Math.ceil(f.h / S) + 1, coarse = new Float32Array(nx * nz); for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const [e, m] = utm(f.x0 + i * S * f.cell, f.z0 + j * S * f.cell), o = Math.floor((red.n0 - m) / red.res) * red.w + Math.floor((e - red.e0) / red.res), a = ir.d[o]!, b = red.d[o]!; coarse[j * nx + i] = (a - b) / (a + b + 1); }
  for (let j = 0; j < f.h; j++) for (let i = 0; i < f.w; i++) { const u = i / S, v = j / S, p = Math.floor(u), q = Math.floor(v), k = u - p, l = v - q, o = q * nx + p; out.now[j * f.w + i] = Math.max(0, Math.min(255, 128 + 127 * ((coarse[o]! * (1 - k) + coarse[o + 1]! * k) * (1 - l) + (coarse[o + nx]! * (1 - k) + coarse[o + nx + 1]! * k) * l))); }
  return out;
}

/** Montréal without pictures from above: what the map of the ground calls tree or grass is green, all the rest is paved. */
function unseen(out: Seen): Seen {
  for (let o = 0; o < out.cover.length; o++) { const c = out.cover[o]!, soft = c === 1 || c === 2; out.ir[o] = c === 2 ? 150 : c === 1 ? 105 : 90; out.r[o] = 90; out.g[o] = 90; out.now[o] = soft ? 204 : 134; } return out;
}

/** Another sheet, for which the sharp pictures were never fetched: the coarse ones of the same flight, 1.6 m a pixel. Lawns of a few metres are found in them, narrow strips are not. */
async function coarsely(f: Frame, out: Seen): Promise<void> {
  const S = 20, pics = new Map<string, Promise<{ rgb: Buffer; ir: Buffer; w: number; h: number; k: number }>>(), grey = async (n: string) => sharp(join(RAW, 'photo-near', n)).raw().toBuffer({ resolveWithObject: true });
  const load = (i: number, j: number) => { const k = `${i}_${j}`; let p = pics.get(k); if (!p) pics.set(k, p = (async () => { const a = await grey(`${k}-rgb.jpg`), b = await sharp(join(RAW, 'photo-near', `${k}-nir.jpg`)).greyscale().raw().toBuffer({ resolveWithObject: true }); if (a.info.width !== b.info.width || a.info.height !== b.info.height) throw new Error(`two sizes: ${k}`); return { rgb: a.data, ir: b.data, w: a.info.width, h: a.info.height, k: a.info.channels }; })()); return p; };
  for (let j0 = 0; j0 < f.h; j0 += S) for (let i0 = 0; i0 < f.w; i0 += S) { // over a few metres the grid of the photo is straight
    const at = (i: number, j: number) => nearPhoto(...onPhoto(f.x0 + (i + 0.5) * f.cell, f.z0 + (j + 0.5) * f.cell)), o = at(i0, j0), a = at(i0 + 1, j0), b = at(i0, j0 + 1), p = await load(o.i, o.j), whole = a.i === o.i && a.j === o.j && b.i === o.i && b.j === o.j, ux = whole ? a.u - o.u : 0, uy = whole ? a.v - o.v : 0, vx = whole ? b.u - o.u : 0, vy = whole ? b.v - o.v : 0;
    for (let j = j0; j < Math.min(f.h, j0 + S); j++) for (let i = i0; i < Math.min(f.w, i0 + S); i++) {
      const u = o.u + (i - i0) * ux + (j - j0) * vx - 0.5, v = o.v + (i - i0) * uy + (j - j0) * vy - 0.5, x = Math.max(0, Math.min(p.w - 2, Math.floor(u))), y = Math.max(0, Math.min(p.h - 2, Math.floor(v))), s = Math.max(0, Math.min(1, u - x)), t = Math.max(0, Math.min(1, v - y)), q = y * p.w + x, z = j * f.w + i, mix = (d: Buffer, k: number, c: number) => (d[q * k + c]! * (1 - s) + d[(q + 1) * k + c]! * s) * (1 - t) + (d[(q + p.w) * k + c]! * (1 - s) + d[(q + p.w + 1) * k + c]! * s) * t;
      out.ir[z] = mix(p.ir, 1, 0); out.r[z] = mix(p.rgb, p.k, 0); out.g[z] = mix(p.rgb, p.k, 1);
    }
  }
}

/** Calls `put` for every pixel whose middle lies in the set. */
export function raster(f: Frame, set: Paths, put: (o: number) => void): void {
  const rows: number[][] = Array.from({ length: f.h }, () => []); for (const p of set) for (let i = 0, k = p.length - 1; i < p.length; k = i++) {
    let ax = p[k]!.x / SC, az = p[k]!.y / SC, bx = p[i]!.x / SC, bz = p[i]!.y / SC; if (az === bz) continue; if (az > bz) { [ax, bx] = [bx, ax]; [az, bz] = [bz, az]; } const m = (bx - ax) / (bz - az);
    for (let j = Math.max(0, Math.ceil((az - f.z0) / f.cell - 0.5)); j < Math.min(f.h, (bz - f.z0) / f.cell - 0.5); j++) rows[j]!.push(ax + (f.z0 + (j + 0.5) * f.cell - az) * m);
  }
  rows.forEach((xs, j) => { xs.sort((a, b) => a - b); for (let q = 0; q + 1 < xs.length; q += 2) for (let i = Math.max(0, Math.ceil((xs[q]! - f.x0) / f.cell - 0.5)); i < Math.min(f.w, (xs[q + 1]! - f.x0) / f.cell - 0.5); i++) put(j * f.w + i); });
}
/** Mean over about `s` metres, counting only the places marked in `use`, and carried on a little beyond them. */
function soften(d: Float32Array, use: Uint8Array, f: Frame, s: number): Float32Array {
  const { w, h } = f, r = Math.ceil((s * 2.4) / f.cell), k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-(((i - r) * f.cell) ** 2) / (2 * s * s))), a = new Float32Array(w * h), m = new Float32Array(w * h), out = new Float32Array(w * h).fill(-1);
  for (let j = 0; j < h; j++) for (let i = 0, o = j * w; i < w; i++, o++) { if (!use[o]) continue; const v = d[o]!; for (let q = Math.max(-r, -i), e = Math.min(r, w - 1 - i); q <= e; q++) { a[o + q]! += v * k[q + r]!; m[o + q]! += k[q + r]!; } }
  for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) { let v = 0, n = 0; for (let q = Math.max(-r, -j), e = Math.min(r, h - 1 - j); q <= e; q++) { const o = (j + q) * w + i; if (!m[o]) continue; v += a[o]! * k[q + r]!; n += m[o]! * k[q + r]!; } if (n > 0.05) out[j * w + i] = v / n; }
  return out;
}
/** Outlines of everything above 0 (marching squares between the middles of the pixels), inside to the left. */
export function outline(d: Float32Array, f: Frame): Paths {
  const { w, h } = f; for (let i = 0; i < w; i++) d[i] = d[(h - 1) * w + i] = -1; for (let j = 0; j < h; j++) d[j * w] = d[j * w + w - 1] = -1; // what runs over the edge of the picture would leave its outline open
  const next = new Map<number, number>(), at = (id: number): [number, number] => { const o = id >> 1, i = o % w, j = (o / w) | 0, p = o + (id & 1 ? w : 1), t = d[o]! / (d[o]! - d[p]!); return [f.x0 + (i + 0.5 + (id & 1 ? 0 : t)) * f.cell, f.z0 + (j + 0.5 + (id & 1 ? t : 0)) * f.cell]; };
  for (let j = 0; j < h - 1; j++) for (let i = 0, o = j * w; i < w - 1; i++, o++) {
    const a = d[o]! > 0 ? 1 : 0, b = d[o + 1]! > 0 ? 2 : 0, c = d[o + w + 1]! > 0 ? 4 : 0, e = d[o + w]! > 0 ? 8 : 0, q = a | b | c | e; if (!q || q === 15) continue;
    const T = o * 2, R = (o + 1) * 2 + 1, B = (o + w) * 2, L = o * 2 + 1, go = (p: number, r: number) => next.set(p, r); // sides of the cell: top, right, bottom, left
    if (q === 1) go(T, L); else if (q === 2) go(R, T); else if (q === 3) go(R, L); else if (q === 4) go(B, R); else if (q === 6) go(B, T); else if (q === 7) go(B, L); else if (q === 8) go(L, B); else if (q === 9) go(T, B); else if (q === 11) go(R, B); else if (q === 12) go(L, R); else if (q === 13) go(T, R); else if (q === 14) go(L, T);
    else { const joined = d[o]! + d[o + 1]! + d[o + w]! + d[o + w + 1]! > 0; if (q === 5) { if (joined) { go(T, R); go(B, L); } else { go(T, L); go(B, R); } } else if (joined) { go(L, T); go(R, B); } else { go(R, T); go(L, B); } } // two corners that touch across the middle
  }
  const rings: Line[] = []; while (next.size) { const first = next.keys().next().value as number, r: Line = []; for (let id = first; ;) { r.push(...at(id)); const n = next.get(id); next.delete(id); if (n === undefined || n === first) break; id = n; } if (r.length > 8) rings.push(r); }
  return union(rings.map(toPath)); // the lines run around ground one way and around holes the other, so a lawn inside a yard inside a ring of gardens counts again
}

/** The bare part of ball fields. The photo of April 2023 leaves no doubt: its index of green is below 0.1 there and above 0.3 on the grass around it. */
function infields(fields: Paths, s: Seen, f: Frame): Paths {
  return pieces(fields).flatMap((p) => {
    const l = p.flat(), side = (v: number[], o: number, n: number): [number, number] => [Math.max(0, Math.floor((Math.min(...v) / SC - o) / f.cell) - 6), Math.min(n, Math.ceil((Math.max(...v) / SC - o) / f.cell) + 6)], [i0, i1] = side(l.map((q) => q.x), f.x0, f.w), [j0, j1] = side(l.map((q) => q.y), f.z0, f.h), c: Frame = { x0: f.x0 + i0 * f.cell, z0: f.z0 + j0 * f.cell, cell: f.cell, w: i1 - i0, h: j1 - j0 }, d = new Float32Array(c.w * c.h), use = new Uint8Array(c.w * c.h);
    raster(c, p, (o) => { const q = (j0 + Math.floor(o / c.w)) * f.w + i0 + (o % c.w), a = s.ir[q]!, b = s.r[q]!; use[o] = 1; d[o] = 0.14 - (a - b) / (a + b + 8); }); return outline(soften(d, use, c, 0.8), c);
  });
}

/** Evidence for something that grows (above 0) against paving, in every place of the frame. */
export function grown(s: Seen): Float32Array {
  const CLASS = [0, 0.1, 1.7, 0.5, -3, -0.6, -2.2, -1.5, 1.7], out = new Float32Array(s.cover.length), clamp = (v: number, a: number) => Math.max(-a, Math.min(a, v));
  for (let o = 0; o < out.length; o++) { const ir = s.ir[o]!, r = s.r[o]!, now = (s.now[o]! - 128) / 127; out[o] = CLASS[s.cover[o]!]! + clamp(18 * ((ir - r) / (ir + r + 8) - 0.05), 2.4) + clamp(4 * (now - 0.3), 0.9); } return out;
}

// ---------------------------------------------------------------- what the maps know

interface Known {
  /** ground at kerb height that has no surface of its own; it runs on under the houses */ rest: Paths; walls: Paths; /** streets without the laneways */ street: Paths; /** surveyed sidewalks */ walk: Paths;
  /** where people walk and where something stands that needs hard ground */ firm: Paths; /** laneways, driveways and parking lots: where cars come from */ cars: Paths; /** places of parked cars, with the way between them */ stalls: Paths; /** ground with a surface of its own */ other: Paths; /** lawns and car parks of streets.json, which playgrounds, dog runs and building sites may cover */ park: Paths; asphalt: Paths; /** as the map has them */ given: Record<'sand' | 'gravel' | 'runs' | 'hard' | 'turf' | 'diamonds', Paths>; courts: { ring: Line; sport: string }[]; /** not even a court: the railway, landmarks */ off: Paths; /** where nothing grows: landmarks have a floor of their own around them */ hall: Paths; /** below the expressway */ deck: Paths; rail: Paths; road: Paths;
}
/** What of the furniture stands on hard ground, with its radius. */
const HARD: Record<string, number> = { patio_set: 1.7, patio_umbrella: 1.5, bike_dock: 1.1, bike_kiosk: 1.1, bike_map: 1.1, bike_ring: 0.8, transit_shelter: 2.6, hotdog_cart: 2, food_truck: 4.2, subway_entrance: 4.5, info_kiosk: 1.4, mailbox: 0.7, utility_box: 0.9 };
/** Sports grounds of artificial turf that the map does not call so; an infrared picture takes them for paving. */
const CARPETS = new Set(['Back Campus Fields']);
/** Lines of the map that somebody walks or drives along at the level of the street. */
const lines = (o: Osm, kinds: RegExp): Line[] => o.ways.filter((w) => kinds.test(w.tags.highway ?? '') && !isClosed(w) && !(Number(w.tags.layer ?? 0) || Number(w.tags.level?.split(';')[0] ?? 0)) && w.tags.tunnel !== 'yes' && w.tags.bridge !== 'yes' && w.tags.indoor !== 'yes' && w.tags.location !== 'underground').map((w) => wayLine(o, w)).filter((l) => l.length >= 4);

/** Ground whose use says what it is made of. A building site counts as one as long as less than half of it is built over in our data; the others are finished here. */
function mapped(o: Osm, built: Paths): Pick<Known, 'given' | 'courts'> {
  const flat = (t: Tags): boolean => !t.building && t.location !== 'roof' && !(Number(t.layer ?? 0) || Number(t.level?.split(';')[0] ?? 0)) && t.indoor !== 'yes', set = (want: (t: Tags) => boolean): Paths => union(...areas(o, (t) => flat(t) && want(t)).map((a) => a.set)), firm = /asphalt|concrete|paving|acrylic|tartan|synthetic|hard/, ball = /basketball|tennis|pickleball|hockey|multi|badminton|volleyball|skateboard/;
  const rising = polySet(RISING.filter((r) => r.foot.length).map((r) => [r.foot])), sites = areas(o, (t) => t.landuse === 'construction').filter((a) => setArea(inter(a.set, built)) < setArea(a.set) * 0.5 || setArea(inter(a.set, rising)) > 50).map((a) => a.set), hard = (t: Tags): boolean => t.leisure === 'pitch' && (firm.test(t.surface ?? '') || (!t.surface && ball.test(t.sport ?? '')));
  return {
    given: { sand: set((t) => t.leisure === 'playground'), gravel: union(...sites, set((t) => (t.landuse === 'brownfield' && t.surface !== 'asphalt') || t.leisure === 'dog_park' || (/gravel|compacted|pebble/.test(t.surface ?? '') && !t.highway))), runs: set((t) => t.leisure === 'dog_park'), hard: set(hard), diamonds: set((t) => t.leisure === 'pitch' && !hard(t) && /baseball|softball/.test(t.sport ?? '')), turf: set((t) => (t.leisure === 'pitch' && !hard(t) && t.sport !== 'baseball') || (!DOWNTOWN && CARPETS.has(t.name ?? ''))) },
    courts: areas(o, (t) => flat(t) && hard(t)).map((a) => ({ ring: toPolys(a.set)[0]?.outer ?? [], sport: a.tags.sport ?? '' })).filter((c) => c.ring.length >= 8),
  };
}

function known(o: Osm, sv: Survey, s: StreetsFile, b: BuildingsFile, parked: number[][], patios: { decks?: number[][]; solid?: number[][]; seats?: { x: number; z: number }[] }): Known {
  const node = (i: number) => s.walkNodes[i]!, wide = new Map<number, Line[]>(); for (const e of s.walkEdges) { const k = Math.round(Math.max(1.8, Math.min(4, e.width + 0.4)) * 2), l = wide.get(k), p = [node(e.a).x, node(e.a).z, node(e.b).x, node(e.b).z]; if (l) l.push(p); else wide.set(k, [p]); }
  const things = [...s.furniture.flatMap(([id, x, z]) => (HARD[id] ? [disc(x, z, HARD[id]!, 10)] : [])), ...(patios.decks ?? []).map(([x, z, r]) => disc(x!, z!, r! + 0.8, 10)), ...(patios.seats ?? []).map(({ x, z }) => disc(x, z, 1, 8)), polySet((patios.solid ?? []).map((r) => [r]))], drives = lines(o, /^service$/);
  return {
    rest: polysToSet(s.sidewalk), walls: walls(b), street: union(sv.street, sv.bay), walk: sv.walk, road: polysToSet(s.road),
    firm: union(buffer(lines(o, /^(footway|path|cycleway|steps)$/), 1.35, 'round'), buffer(lines(o, /^(pedestrian|service|living_street)$/), 2.4, 'round'), ...[...wide].map(([k, l]) => buffer(l, k / 4, 'round')), ...things),
    cars: union(sv.lane, polysToSet(s.lot), buffer(drives, 1.5)), other: polysToSet([...s.plaza, ...s.grass, ...s.lot, ...s.boardwalk, ...s.pool, ...s.lake, ...(s.sand ?? [])]), park: polysToSet(s.grass), asphalt: polysToSet(s.lot), ...mapped(o, walls(b)),
    stalls: closing(polySet(parked.map(([x, z, yaw]) => { const c = Math.cos(yaw!), n = Math.sin(yaw!), at = (u: number, v: number) => [x! + c * u + n * v, z! - n * u + c * v]; return [[...at(-1.45, -3), ...at(1.45, -3), ...at(1.45, 3), ...at(-1.45, 3)]]; })), 3.2),
    off: union(offset(polysToSet(s.decks.filter((d) => d.kind === 'rail' || d.kind === 'cut').map((d) => d.poly)), 0.6), polySet(LANDMARKS.flatMap((d) => d.build().solid).filter((r) => r.length >= 6).map((r) => [r])), polySet([...TAKEN, ...downtown(STATION_BEDS)].map((r) => [r]))),
    hall: offset(polySet(LANDMARKS.flatMap((d) => d.clear).filter((r) => r.length >= 6).map((r) => [r])), 0.4), deck: offset(polysToSet(s.decks.filter((d) => d.kind === 'expressway').map((d) => d.poly)), 1.5), rail: polysToSet(s.decks.filter((d) => d.kind === 'rail' || d.kind === 'cut').map((d) => d.poly)),
  };
}

/** The front of a house: where it begins, its direction, the way out, its length. */
interface Front { x: number; z: number; ux: number; uz: number; nx: number; nz: number; L: number }
/** A door to the ground outside: its middle at the foot of the wall, the way out, how wide the path is and how far it may go. */
interface Door { x: number; z: number; nx: number; nz: number; wide: number; far: number }
/** Doors that ask for a path, the pavement in front of shops, and the ground before a building's front, where no car parks. */
function doorsOf(built: BuildingsFile): { doors: Door[]; shops: Paths; fore: Paths; gardens: Front[] } {
  const doors: Door[] = [], gardens: Front[] = [], shops: Line[][] = [], fore: Line[][] = [], sold = new Map<string, PlacedShop[]>(); built.shops.forEach((s, i) => { const k = `${s.b}:${s.e}`, l = sold.get(k), q = { s, i, b: built.buildings[s.b]! }; if (l) l.push(q); else sold.set(k, [q]); });
  built.buildings.forEach((b: BuildingRec, bi) => {
    if (b.tier !== 0 || b.y0 >= 1) return; const r = b.outer, n = r.length / 2, home = b.style === FacadeStyle.BrickHouse, lobby = glazedGround(b) ? planLobbies(b, (e) => sold.get(`${bi}:${e}`)) : null, turn = shoelace(r) > 0 ? 1 : -1;
    for (let e = 0; e < n; e++) {
      const j = (e + 1) % n, x = r[e * 2]!, z = r[e * 2 + 1]!, dx = r[j * 2]! - x, dz = r[j * 2 + 1]! - z, L = Math.hypot(dx, dz); if (L < 0.8) continue; const ux = dx / L, uz = dz / L, nx = uz * turn, nz = -ux * turn, front = b.frontage.includes(e), own = sold.get(`${bi}:${e}`);
      const door = (u: number, wide: number, far: number) => doors.push({ x: x + ux * u, z: z + uz * u, nx, nz, wide, far }), strip = (u0: number, u1: number, deep: number): Line => [x + ux * u0 - nx * 0.2, z + uz * u0 - nz * 0.2, x + ux * u1 - nx * 0.2, z + uz * u1 - nz * 0.2, x + ux * u1 + nx * deep, z + uz * u1 + nz * deep, x + ux * u0 + nx * deep, z + uz * u0 + nz * deep];
      for (const { s } of own ?? []) shops.push([strip(s.u0, s.u1, 3)]); if (front && !home) fore.push([strip(0, L, 12)]); if (front && home && !own && L > 2) gardens.push({ x, z, ux, uz, nx, nz, L });
      for (const l of lobby?.get(e) ?? []) if (l.door >= 0) door(l.u0 + l.door, 2.6, 26); if (own) continue; const g = home && front ? null : groundFloor(b, e, L, front); /* (the path to the front door of a house belongs to its garden: extras/homes.ts) */ if (g) for (const o of openings(b, g)) if (o.kind === BAY.Door) door((o.u0 + o.u1) / 2, home ? 1.1 : 1.5, 8);
    }
  });
  return { doors, shops: union(polySet(shops)), fore: union(polySet(fore)), gardens };
}

// ---------------------------------------------------------------- lawns and courts

/** The squares of the map from east to west; the outermost ones go on as far as the streets do. */
interface Square { x0: number; z0: number; x1: number; z1: number }
const MANY = SQUARES, SIDE = SHEET.id === 'montreal' ? (WORLD.maxX - WORLD.minX) / MANY : WORLD.maxZ - WORLD.minZ, MAP: Square[] = Array.from({ length: MANY }, (_, k) => ({ x0: k === MANY - 1 ? WORLD.minX - REACH : WORLD.maxX - (k + 1) * SIDE, x1: k ? WORLD.maxX - k * SIDE : WORLD.maxX + REACH, z0: WORLD.minZ - REACH, z1: WORLD.maxZ + REACH }));
/** A house stands on every lawn around it: holes that lie below its walls are no use to anybody. */
function fill(set: Paths, solid: Paths): Paths {
  const holes = set.filter((p) => setArea([p]) < 0), open = opening(diff(union(...holes.map((p) => [[...p].reverse()] as Paths)), solid), 0.05), box = (p: Paths[number]) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const q of p) { a = Math.min(a, q.x); b = Math.min(b, q.y); c = Math.max(c, q.x); d = Math.max(d, q.y); } return [a, b, c, d] as const; }, seen_ = open.map((p) => box(p));
  const keep = new Set(holes.filter((p) => { const [a, b, c, d] = box(p); return seen_.some((q) => q[0] >= a - 1 && q[1] >= b - 1 && q[2] <= c + 1 && q[3] <= d + 1); })); return set.filter((p) => setArea([p]) > 0 || keep.has(p));
}

/** A set cut into squares of 64 m. To ask thousands of small pieces how much of them lies in the roads of the whole map, each is held against the squares around it only. */
class Tiles {
  private readonly cells = new Map<string, Paths>(); private static readonly SIDE = 64;
  constructor(set: Paths, box: Paths) {
    const S = Tiles.SIDE, [x0, z0, x1, z1] = Tiles.reach(box), cut = (part: Paths, a: number, b: number, c: number, d: number): void => {
      if (!part.length) return; if (c - a === 1 && d - b === 1) { this.cells.set(`${a},${b}`, part); return; } const wide = c - a >= d - b, m = wide ? (a + c) >> 1 : (b + d) >> 1;
      for (const [p, q, r, t] of wide ? [[a, b, m, d], [m, b, c, d]] as const : [[a, b, c, m], [a, m, c, d]] as const) cut(inter(part, rect(p * S, q * S, r * S, t * S)), p, q, r, t);
    }; cut(set, x0, z0, x1, z1);
  }
  /** Columns and rows of the squares that a set touches: from, up to but not with. */
  private static reach(p: Paths): [number, number, number, number] { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const l of p) for (const q of l) { a = Math.min(a, q.x); b = Math.min(b, q.y); c = Math.max(c, q.x); d = Math.max(d, q.y); } const S = Tiles.SIDE * SC; return [Math.floor(a / S), Math.floor(b / S), Math.floor(c / S) + 1, Math.floor(d / S) + 1]; }
  /** How many m² of a piece lie in the set. */
  shared(p: Paths): number { const [a, b, c, d] = Tiles.reach(p); let sum = 0; for (let i = a; i < c; i++) for (let j = b; j < d; j++) { const cell = this.cells.get(`${i},${j}`); if (cell) sum += setArea(inter(p, cell)); } return sum; }
}

/** Rubble that no map knows of yet: the old east wing of St. Michael's Hospital, pulled down. */
const RUBBLE: [number, number][] = downtown([[472, -690]]);
interface Ground { grass: Paths; lot: Paths; paved: Paths; sand: Paths; gravel: Paths; /** how green the satellite sees a place in August 2026, 0 … 1 */ green: (x: number, z: number) => number }
async function layOut(q: Square, k: Known, d: ReturnType<typeof doorsOf>, lap: (s: string) => void): Promise<Ground> {
  const M = 8, f: Frame = { x0: q.x0 - M, z0: q.z0 - M, cell: CELL, w: Math.round((q.x1 - q.x0 + 2 * M) / CELL), h: Math.round((q.z1 - q.z0 + 2 * M) / CELL) }, box = rect(q.x0 - M, q.z0 - M, q.x1 + M, q.z1 + M), here = (a: Paths) => inter(a, box), s = await seen(f); lap('pictures');
  const rest = diff(here(k.rest), here(k.off), offset(here(k.road), 0.12), offset(here(k.other), 0.03)), stalls = here(k.stalls), deck = here(k.deck), solid = here(k.walls), open = diff(rest, solid), side = closing(here(k.walk), 0.3), strip = diff(offset(here(k.street), 2.2), offset(side, 3)); // a street without a surveyed sidewalk still has one, as wide as usual
  const firm = union(side, strip, here(k.firm), here(d.shops)); lap('firm ground');
  const use = new Uint8Array(f.w * f.h); raster(f, open, (o) => { use[o] = 1; }); raster(f, union(side, strip), (o) => { use[o] = 0; }); const signs = grown(s), drawn = tidy(outline(soften(signs, use, f, 0.8), f), 0.2); lap('outlines');
  // what the map knows comes first. Sand and gravel thin out over the ground around them, so they end at walls and need width. Tidying moves a line by up to 0.3 m: whatever it must not touch is cut off again afterwards
  const loose = (what: Paths, on: Paths, r: number, least: number): Paths => diff(dropSmall(tidy(opening(diff(inter(here(what), on), solid, firm, here(k.off), offset(here(k.road), 0.4), stalls), r), 0.25), least, 6), solid), park = here(k.park);
  // the ground lays both flat, so there is none where the land is not: in the Dog Bowl of Trinity Bellwoods Park and on the hill of Canoe Landing Park they would hang in the air or lie below the lawn
  const level = (p: Paths): boolean => { let flat = true; raster(f, p, (o) => { if (flat && Math.abs(landAt(f.x0 + ((o % f.w) + 0.5) * CELL, f.z0 + (Math.floor(o / f.w) + 0.5) * CELL)) > 0.03) flat = false; }); return flat; };
  let sand = union(loose(k.given.sand, union(rest, park), 1, 40), loose(infields(here(k.given.diamonds), s, f), union(rest, park), 2, 150)); const slope = pieces(sand).filter((p) => !level(p)); if (slope.length) sand = diff(sand, slope.flat()); let gravel = loose(k.given.gravel, diff(union(rest, park, here(k.asphalt)), sand), 1.2, 60);
  // Some of it is a meadow. A site where nobody has begun is green on the photo of April 2023 and for the satellite of August 2026, trees and all. A dog run is judged by the ground between the trees: worn grass in the big parks, gravel in the small fenced ones; where crowns hide all of it the map is right
  const runs = here(k.given.runs), meadow = pieces(gravel).filter((p) => { if (!level(p)) return true; const run = setArea(inter(p, runs)) > setArea(p) * 0.5; let all = 0, now = 0, clear = 0, green = 0; raster(f, p, (o) => { all++; now += s.now[o]!; if (run && s.cover[o] === 1) return; clear++; if (signs[o]! > 0) green++; }); return run ? clear > all * 0.2 && green > clear * 0.8 : green > all * 0.5 && (now / all - 128) / 127 > 0.4; });
  if (meadow.length) { gravel = diff(gravel, meadow.flat()); lap(`${meadow.length} dog runs and sites are meadows, ${(setArea(meadow.flat()) / 1e4).toFixed(1)} ha`); }
  const hard = dropSmall(diff(inter(here(k.given.hard), rest), solid, firm, sand, gravel), 40);
  // the rest runs on a little way below the walls: a straight line there can be a rough one
  const under = diff(rest, offset(solid, -0.5, 'miter'), sand, gravel), bare = diff(under, firm, hard); let grass = dropSmall(tidy(opening(inter(union(drawn, here(k.given.turf)), diff(bare, stalls, here(k.hall), deck)), 0.5), 0.3), 6, 4); grass = diff(grass, firm, stalls, sand, gravel);
  // the front garden of a house goes from wall to pavement and is either green or paved: extras/homes.ts puts its fence along that edge
  { const ground = new Field(bare), give: Line[][] = [], take: Line[][] = []; for (const { x, z, ux, uz, nx, nz, L } of d.gardens) {
    if (x < f.x0 + 9 || z < f.z0 + 9 || x > f.x0 + f.w * CELL - 9 || z > f.z0 + f.h * CELL - 9) continue; const deep: number[] = []; let all = 0, green = 0;
    for (let u = 0.25; u < L; u += 0.5) { let o = 0.1; for (; o < 9; o += 0.25) { const X = x + ux * u + nx * o, Z = z + uz * u + nz * o; if (!ground.inside(X, Z)) break; all++; if (signs[Math.floor((Z - f.z0) / CELL) * f.w + Math.floor((X - f.x0) / CELL)]! > 0) green++; } deep.push(o); }
    deep.sort((a, b) => a - b); const D = deep[Math.floor(deep.length * 0.85)] ?? 0; if (D < 0.9 || D > 8.9 || all < 24) continue; const at = (u: number, o: number) => [x + ux * u + nx * o, z + uz * u + nz * o]; (green > all * 0.42 ? give : take).push([[...at(-0.05, -0.55), ...at(L + 0.05, -0.55), ...at(L + 0.05, D + 0.3), ...at(-0.05, D + 0.3)]]);
  }
  grass = union(diff(grass, polySet(take)), inter(polySet(give), diff(bare, stalls, here(k.hall), deck))); lap(`${give.length} green front gardens, ${take.length} paved ones`); }
  // from every door that opens onto a lawn a path leads to the next hard ground, straight on
  const lawn = new Field(grass), wall = new Field(solid), ways: Line[][] = [];
  for (const { x, z, nx, nz, wide, far } of d.doors) {
    if (x < f.x0 || z < f.z0 || x > f.x0 + f.w * CELL || z > f.z0 + f.h * CELL) continue; const on = (t: number) => lawn.inside(x + nx * t, z + nz * t), shut = (t: number) => wall.inside(x + nx * t, z + nz * t); if (!on(0.6)) continue; let t = 0.6; while (t < far && on(t) && !shut(t)) t += 0.25;
    const through = t < far && !shut(t), to = through ? t + 0.3 : 1.6, h = (through ? wide : wide + 0.5) / 2, at = (o: number, u: number) => [x + nz * o + nx * u, z - nx * o + nz * u]; ways.push([[...at(-h, -0.6), ...at(h, -0.6), ...at(h, to), ...at(-h, to)]]);
  }
  grass = dropSmall(tidy(diff(grass, polySet(ways)), 0.05), 3, 2);
  // what was green in 2023 and is not in August 2026 has become a building site or a court since
  const gone = pieces(grass).filter((p) => { if (setArea(p) < 250) return false; let n = 0, sum = 0; raster(f, p, (o) => { n++; sum += s.now[o]!; }); return n > 0 && (sum / n - 128) / 127 < 0.17; }); if (gone.length) grass = diff(grass, gone.flat()); lap(`lawns, ${ways.length} garden paths, ${gone.length} lawns that are none any more`);
  // paved ground that cars can reach is asphalt; courts without a way in, and what lies before the front of a building, keep their slabs
  const near = new Tiles(union(offset(here(k.cars), 0.8), deck), box), asphalt = pieces(dropSmall(tidy(opening(diff(bare, offset(grass, 0.02), diff(here(d.fore), stalls, deck)), 1.3), 0.3), 40, 8)).filter((p) => near.shared(p) > 1).flat(), lot = union(inter(diff(asphalt, grass, firm), bare), hard); lap('asphalt');
  let paved = diff(dropSmall(tidy(opening(diff(bare, offset(union(grass, lot), 0.02)), 1.2), 0.3), 30, 6), grass, lot, firm, sand, gravel);
  // nobody lays stones beside the railway, nor where a house has just been pulled down
  const rail = new Field(here(k.rail)), along = (p: Paths, what: Field, r: number): number => { const t = resample([...fromPath(p[0]!), ...fromPath(p[0]!).slice(0, 2)], 2); let n = 0; for (let i = 0; i < t.length; i += 2) if (what.near(t[i]!, t[i + 1]!, r).d < r) n++; return (n * 2) / t.length; };
  const waste = pieces(diff(paved, solid)).filter((p) => setArea(p) > 120 && (RUBBLE.some(([x, z]) => new Field(p).inside(x, z)) || (along(p, rail, 2) > 0.15 && along(p, wall, 0.6) < 0.2))).flat(), stony = dropSmall(inter(tidy(opening(waste, 1.2), 0.25), waste), 60, 6); if (stony.length) { gravel = union(gravel, stony); paved = diff(paved, stony); }
  const seam = rect(q.x0, q.z0, q.x1, q.z1); lap('courts');
  return { grass: inter(fill(inter(grass, rest), solid), seam), lot: inter(fill(lot, solid), seam), paved: inter(fill(inter(paved, rest), solid), seam), sand: inter(sand, seam), gravel: inter(gravel, seam), green: (x, z) => { const i = Math.floor((x - f.x0) / CELL), j = Math.floor((z - f.z0) / CELL); return i < 0 || j < 0 || i >= f.w || j >= f.h ? 0 : (s.now[j * f.w + i]! - 128) / 127; } };
}

// ---------------------------------------------------------------- what stands there

type Furnished = Pick<Yards, 'things' | 'stalls' | 'lines' | 'trees'>;
/** Tubs and benches in the courts along the street, cars in the asphalt yards, something to climb on in the sand, lines and rings on the ball courts. */
function furnish(g: Ground, k: Known, d: ReturnType<typeof doorsOf>, s: StreetsFile, built: BuildingsFile, q: Square, city: Float32Array | null): Furnished {
  const out: Furnished = { things: [], stalls: [], lines: [], trees: [] }, box = rect(q.x0 - 9, q.z0 - 9, q.x1 + 9, q.z1 + 9), here = (a: Paths) => inter(a, box), solid = here(k.walls), wall = new Field(solid), home = new Field(polySet(built.buildings.filter((b) => b.style === FacadeStyle.BrickHouse && b.y0 < 2.1).map((b) => [b.outer]))), curb = new Field(offset(here(k.street), 5)), keep = new Field(here(k.stalls)), deck = new Field(here(k.deck)), pitch = new Field(here(k.given.hard));
  const paths = Field.lines(s.walkEdges.map((e) => { const a = s.walkNodes[e.a]!, b = s.walkNodes[e.b]!; return [a.x, a.z, b.x, b.z]; })), doors = new PointGrid<number>(8), used = new PointGrid<number>(6); for (const p of d.doors) doors.add(p.x + p.nx, p.z + p.nz, 1);
  for (const [x, z] of s.trees) used.add(x, z, 0.4); for (const [x, z] of [...s.lamps, ...s.signals]) used.add(x, z, 0.3); for (const [id, x, z] of s.furniture) if (!/manhole|pigeon|gull/.test(id)) used.add(x, z, HARD[id] ?? 0.7); for (const [x, z, r] of s.pillars ?? []) used.add(x, z, r + 0.2);
  const by = (x: number, z: number, r: number): boolean => { for (const p of used.within(x, z, r + 4.5)) if (p.d < r + p.v) return true; return false; }, clear = (x: number, z: number, r: number): boolean => !wall.inside(x, z) && wall.near(x, z, r + 0.1).d >= r + 0.1 && paths.near(x, z, r + 0.9).d >= r + 0.9 && !doors.any(x, z, r + 1.8) && !by(x, z, r + 0.35) && !keep.inside(x, z);
  const put = (id: string, x: number, z: number, yaw: number, r: number): void => { out.things.push([id, x, z, yaw]); used.add(x, z, r); };

  // The tree inventory behind streets.json only knows the trees on public land. The City's map has the others too, each with its height; those that the satellite still sees come in
  if (city) {
    const near = new PointGrid<number>(12); for (const [x, z, , , sp] of s.trees) near.add(x, z, sp); const firm = new Field(union(here(k.road), here(polysToSet([...s.lot, ...s.plaza, ...s.boardwalk, ...s.pool, ...s.lake])), offset(here(polysToSet(s.decks.map((e) => e.poly))), 1), g.gravel, here(k.off)));
    for (let i = 0; i < city.length; i += 3) {
      const x = city[i]!, z = city[i + 1]!, h = Math.min(26, city[i + 2]!); if (x < q.x0 || x >= q.x1 || z < q.z0 || z >= q.z1 || x < WORLD.minX || x > WORLD.maxX || z < WORLD.minZ || z > WORLD.maxZ || h < 3 || g.green(x, z) < 0.17 || near.any(x, z, 3.6) || firm.inside(x, z) || firm.near(x, z, 0.7).d < 0.7 || wall.inside(x, z) || paths.near(x, z, 1.5).d < 1.5 || doors.any(x, z, 2) || by(x, z, 0.5)) continue;
      const w = wall.near(x, z, 6).d; if (w < 1.2) continue; const kin = near.nearest(x, z, 60), t = hash2(Math.round(x * 5), Math.round(z * 5)), sp = t < 0.5 && kin ? kin.v : Math.floor(t * 9.99) % 5; out.trees.push([x, z, h, Math.min(6.5, 0.32 * h, Math.min(6, w) + 1.6), sp]); near.add(x, z, sp); used.add(x, z, 0.4);
    }
  }

  for (const c of pieces(diff(g.paved, solid))) {
    const size = setArea(c); if (size < 90) continue; const P = new Field(c), ring = fromPath(c[0]!), p = resample([...ring, ring[0]!, ring[1]!], 1), rim: { x: number; z: number; nx: number; nz: number; at: 'street' | 'wall' | '' }[] = []; let street = 0, walls_ = 0, homes = 0;
    for (let i = 0; i + 3 < p.length; i += 2) { const dx = p[i + 2]! - p[i]!, dz = p[i + 3]! - p[i + 1]!, L = Math.hypot(dx, dz); if (L < 0.4) continue; const x = (p[i]! + p[i + 2]!) / 2, z = (p[i + 1]! + p[i + 3]!) / 2; let nx = -dz / L, nz = dx / L; if (!P.inside(x + nx * 0.3, z + nz * 0.3)) { nx = -nx; nz = -nz; } const w = wall.near(x, z, 0.4).d < 0.4, at = w ? 'wall' : curb.inside(x - nx * 0.5, z - nz * 0.5) ? 'street' : ''; if (at === 'street') street++; if (w) { walls_++; if (home.near(x, z, 0.5).d < 0.5) homes++; } rim.push({ x, z, nx, nz, at }); }
    if (street < 4 || homes > walls_ * 0.4) continue; const h = hash2(Math.round(ring[0]! * 3), Math.round(ring[1]! * 3)), gap = { street: 5.5 + 4 * h, wall: 10 + 7 * ((h * 7.3) % 1) }, since = { street: gap.street * 0.6, wall: gap.wall * 0.5 };
    for (const m of rim) { if (!m.at || (m.at === 'street' ? h > 0.72 : (h * 3.1) % 1 > 0.42)) continue; since[m.at]++; if (since[m.at] < gap[m.at]) continue; const tub = m.at === 'street', o = tub ? 1.05 : 0.62, x = m.x + m.nx * o, z = m.z + m.nz * o, r = tub ? 0.62 : 0.5; if (!P.inside(x, z) || P.near(x, z, 0.5).d < 0.5 || !clear(x, z, r)) continue; put(tub ? 'planter' : 'bench', x, z, yawOf(m.nx, m.nz), tub ? 0.7 : 0.95); since[m.at] = 0; }
    // a larger square gets islands: a tub with a bench on either side
    if (size > 380 && walls_ > rim.length * 0.2) { let best = 0, isles = 0, a = 0; for (let i = 0; i < ring.length; i += 2) { const j = (i + 2) % ring.length, dx = ring[j]! - ring[i]!, dz = ring[j + 1]! - ring[i + 1]!, l = Math.hypot(dx, dz); if (l > best) { best = l; a = Math.atan2(dz, dx); } } const ux = Math.cos(a), uz = Math.sin(a), us: number[] = [], vs: number[] = []; for (let i = 0; i < ring.length; i += 2) { us.push(ring[i]! * ux + ring[i + 1]! * uz); vs.push(ring[i + 1]! * ux - ring[i]! * uz); }
      const step = 11 + 4 * h; for (let u = Math.min(...us) + step / 2; u < Math.max(...us); u += step) for (let v = Math.min(...vs) + step / 2; v < Math.max(...vs); v += step) { const x = u * ux - v * uz, z = u * uz + v * ux; if (isles > 3 || hash2(Math.round(x * 3), Math.round(z * 3)) < 0.35 || !P.inside(x, z) || P.near(x, z, 3.2).d < 3.2 || !clear(x, z, 1.9)) continue; isles++; put('planter', x, z, yawOf(ux, uz), 0.7); for (const w of size > 1200 ? [-1, 1] : [hash2(Math.round(x), Math.round(z)) < 0.5 ? -1 : 1]) put('bench', x - uz * 1.28 * w, z + ux * 1.28 * w, yawOf(-uz * w, ux * w), 0.95); } }
  }

  // rows of cars, in the direction and at the place where most of them fit, as in parking.ts. In a small yard only a few come, and nobody has painted lines
  for (const c of pieces(diff(g.lot, solid))) {
    const size = setArea(c); if (size < 200 || setArea(inter(c, here(k.deck))) > size * 0.25) continue; const P = new Field(c), ring = fromPath(c[0]!), SW = 2.65, SL = 5.6, MOD = SL * 2 + 6; let best: { s: [number, number, number, number][]; ux: number; uz: number } | null = null;
    const sides: [number, number][] = []; for (let i = 0; i < ring.length; i += 2) { const j = (i + 2) % ring.length, dx = ring[j]! - ring[i]!, dz = ring[j + 1]! - ring[i + 1]!, L = Math.hypot(dx, dz); if (L > 6) sides.push([L, Math.round((((Math.atan2(dz, dx) % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2)) * 60) / 60]); }
    for (const a of [...new Set(sides.sort((m, n) => n[0] - m[0]).map((m) => m[1]))].slice(0, 2)) for (const t of [a, a + Math.PI / 2]) {
      const ux = Math.cos(t), uz = Math.sin(t); let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (let i = 0; i < ring.length; i += 2) { const u = ring[i]! * ux + ring[i + 1]! * uz, v = ring[i + 1]! * ux - ring[i]! * uz; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      for (const off of [0.35, 3.3, 6.3, MOD - 6]) { const list: [number, number, number, number][] = []; for (let m = v0 + off - MOD; m < v1; m += MOD) for (const [v, dir] of [[m + SL / 2, -1], [m + MOD - SL / 2, 1]] as const) for (let u = u0 + 0.4 + SW / 2; u < u1; u += SW) {
        const at = (du: number, dv: number): [number, number] => [(u + du) * ux - (v + dv) * uz, (u + du) * uz + (v + dv) * ux], [x, z] = at(0, 0); if (!P.inside(x, z) || pitch.inside(x, z) || ![[-1.25, -2.75], [1.25, -2.75], [1.25, 2.75], [-1.25, 2.75], [0, -dir * (SL / 2 + 2.6)]].every(([du, dv]) => P.inside(...at(du!, dv!)))) continue;
        if (paths.near(x, z, 2.2).d < 2.2 || doors.any(x, z, 3.2) || deck.inside(x, z) || keep.inside(x, z) || keep.near(x, z, 1.6).d < 1.6 || [-1.8, 0, 1.8].some((e) => by(...at(0, e), 1.25))) continue; list.push([x, z, dir, u]); }
        if (!best || list.length > best.s.length) best = { s: list, ux, uz }; }
    }
    if (!best || best.s.length < 2) continue; const { ux, uz } = best, painted = size > 800 && best.s.length >= 10;
    for (const [x, z, dir] of best.s) { const dx = -uz * dir, dz = ux * dir, r = hash2(Math.round(x * 10), Math.round(z * 10)); if (!painted && r > 0.7) continue; out.stalls.push([x, z, yawOf(dx, dz), painted ? r : 0.25 + r]); for (const e of [-1.8, 0, 1.8]) used.add(x + dx * e, z + dz * e, 1.1); if (painted) for (const e of [-SW / 2, SW / 2]) out.lines.push([x + ux * e - dx * SL / 2, z + uz * e - dz * SL / 2, x + ux * e + dx * SL / 2, z + uz * e + dz * SL / 2]); }
  }

  const field = here(k.given.diamonds); for (const c of pieces(g.sand)) {
    if (setArea(inter(c, field)) > setArea(c) * 0.5) continue; // nobody climbs about on a ball field
    if (FURNISHED.some(([x, z]) => new Field(c).inside(x, z))) continue;
    const P = new Field(c), ring = fromPath(c[0]!), xs = ring.filter((_, i) => !(i & 1)), zs = ring.filter((_, i) => i & 1), spots: [number, number, number][] = []; for (let x = Math.min(...xs); x < Math.max(...xs); x += 0.7) for (let z = Math.min(...zs); z < Math.max(...zs); z += 0.7) if (P.inside(x, z)) { const e = P.near(x, z, 6).d; if (e > 1.3 && !by(x, z, 1.2)) spots.push([x, z, Math.min(6, e)]); }
    spots.sort((m, n) => n[2] - m[2]); let tower: [number, number] | null = null;
    const fit = (id: string, ends: [number, number][], r: number, off: number): boolean => { for (const [x, z] of spots) { if (tower && Math.hypot(tower[0] - x, tower[1] - z) < off) continue; const first = Math.floor(hash2(Math.round(x), Math.round(z)) * 8); for (let t = 0; t < 8; t++) { const yaw = ((first + t) % 8) * 0.7854, C = Math.cos(yaw), N = Math.sin(yaw); if (ends.every(([u, v]) => { const X = x + C * u + N * v, Z = z - N * u + C * v; return P.inside(X, Z) && !by(X, Z, 0.3); })) { put(id, x, z, yaw, r); if (!tower) tower = [x, z]; return true; } } } return false; };
    if (fit('play_tower', [[-0.9, 0], [0.9, 0], [0, 3.4], [0, -2]], 2, 0)) fit('play_swings', [[-2, -1.9], [2, -1.9], [2, 1.9], [-2, 1.9]], 2.2, 5.2);
    let n = 0, last = 0; const p = resample([...ring, ring[0]!, ring[1]!], 1); for (let i = 0; i + 3 < p.length && n < 3; i += 2) { if (++last < 6) continue; const dx = p[i + 2]! - p[i]!, dz = p[i + 3]! - p[i + 1]!, L = Math.hypot(dx, dz) || 1; let nx = -dz / L, nz = dx / L; if (!P.inside(p[i]! + nx * 0.3, p[i + 1]! + nz * 0.3)) { nx = -nx; nz = -nz; } const x = p[i]! - nx * 0.75, z = p[i + 1]! - nz * 0.75; if (!clear(x, z, 0.55)) continue; put('bench', x, z, yawOf(nx, nz), 0.95); n++; last = -4; }
  }

  // ball courts: the lines of the game in the middle of the ground the map gives them
  const lot = new Field(g.lot); for (const { ring, sport } of k.courts) {
    let best = 0, ux = 1, uz = 0; for (let i = 0; i < ring.length; i += 2) { const j = (i + 2) % ring.length, dx = ring[j]! - ring[i]!, dz = ring[j + 1]! - ring[i + 1]!, l = Math.hypot(dx, dz); if (l > best) { best = l; ux = dx / l; uz = dz / l; } } const us: number[] = [], vs: number[] = []; for (let i = 0; i < ring.length; i += 2) { us.push(ring[i]! * ux + ring[i + 1]! * uz); vs.push(ring[i + 1]! * ux - ring[i]! * uz); }
    const cu = (Math.min(...us) + Math.max(...us)) / 2, cv = (Math.min(...vs) + Math.max(...vs)) / 2, U = Math.max(...us) - Math.min(...us), V = Math.max(...vs) - Math.min(...vs), at = (u: number, v: number): [number, number] => [(cu + u) * ux - (cv + v) * uz, (cu + u) * uz + (cv + v) * ux]; if (![[0, 0], [U * 0.3, V * 0.3], [-U * 0.3, V * 0.3], [U * 0.3, -V * 0.3], [-U * 0.3, -V * 0.3]].every(([u, v]) => lot.inside(...at(u!, v!)))) continue;
    const line = (a: number, b: number, c: number, e: number): void => void out.lines.push([...at(a, b), ...at(c, e)]), frame = (a: number, b: number): void => { line(-a, -b, a, -b); line(-a, b, a, b); line(-a, -b, -a, b); line(a, -b, a, b); };
    if (/tennis/.test(sport)) { const a = Math.min(11.885, U / 2 - 0.6), b = Math.min(5.485, V / 2 - 0.5); frame(a, b); for (const w of [-1, 1]) { line(-a, b * 0.75 * w, a, b * 0.75 * w); line(a * 0.539 * w, -b * 0.75, a * 0.539 * w, b * 0.75); } line(-a * 0.539, 0, a * 0.539, 0); }
    else if (/basketball|multi/.test(sport)) { const a = Math.min(14, U / 2 - 1), b = Math.min(7.5, V / 2 - 0.4); frame(a, b); line(0, -b, 0, b); for (let i = 0; i < 20; i++) line(Math.cos(i * 0.31416) * 1.8, Math.sin(i * 0.31416) * 1.8, Math.cos((i + 1) * 0.31416) * 1.8, Math.sin((i + 1) * 0.31416) * 1.8); for (const w of [-1, 1]) { line(w * a, -2.45, w * (a - 5.8), -2.45); line(w * a, 2.45, w * (a - 5.8), 2.45); line(w * (a - 5.8), -2.45, w * (a - 5.8), 2.45); const [x, z] = at(w * (a + 0.35), 0); if (!by(x, z, 0.3)) put('ball_hoop', x, z, yawOf(-ux * w, -uz * w), 0.4); } }
    else if (/pickleball/.test(sport)) { const n = Math.max(1, Math.floor(U / 8.5)); for (let i = 0; i < n; i++) { const m = ((i + 0.5) / n - 0.5) * U, b = Math.min(6.7, V / 2 - 0.4); for (const w of [-1, 1]) { line(m + 3.05 * w, -b, m + 3.05 * w, b); line(m - 3.05, b * w, m + 3.05, b * w); line(m - 3.05, 2.13 * w, m + 3.05, 2.13 * w); line(m, 2.13 * w, m, b * w); } } }
  }
  const mine = (x: number, z: number): boolean => x >= q.x0 && x < q.x1 && z >= q.z0 && z < q.z1; return { things: out.things.filter((t) => mine(t[1], t[2])), stalls: out.stalls.filter((t) => mine(t[0], t[1])), lines: out.lines.filter((t) => mine(t[0], t[1])), trees: out.trees };
}

/** Playgrounds that a landmark furnishes itself: the beds in the yards of the Canoe Landing Campus. */
const FURNISHED: readonly (readonly [number, number])[] = downtown([[-1350.4, 507.5], [-1316, 478]]);
/** The lists of polygons in as few bytes as unpackYards can read. */
function pack(y: Ground, e: Furnished, q: Square): Uint8Array {
  const cx = (q.x0 + q.x1) / 2, cz = (q.z0 + q.z1) / 2, out = new DataView(new ArrayBuffer(1 << 24)); let o = 12; out.setUint32(0, YARD_MARK, true); out.setFloat32(4, cx, true); out.setFloat32(8, cz, true);
  const grid = (r: Line): number[] => { const p: number[] = []; for (let i = 0; i < r.length; i += 2) { const x = Math.round((r[i]! - cx) * YARD_UNIT), z = Math.round((r[i + 1]! - cz) * YARD_UNIT), n = p.length; if (n && p[n - 2] === x && p[n - 1] === z) continue; if (n > 3 && (p[n - 2]! - p[n - 4]!) * (z - p[n - 1]!) === (p[n - 1]! - p[n - 3]!) * (x - p[n - 2]!) && (x - p[n - 2]!) * (p[n - 2]! - p[n - 4]!) + (z - p[n - 1]!) * (p[n - 1]! - p[n - 3]!) > 0) p.length -= 2; p.push(x, z); } while (p.length > 2 && p[0] === p[p.length - 2] && p[1] === p[p.length - 1]) p.length -= 2; return p; };
  for (const set of [y.grass, y.lot, y.paved, y.sand, y.gravel]) {
    const list = toPolys(set, 1).map((p) => [p.outer, ...(p.holes ?? [])].map(grid).filter((r, i) => r.length >= 6 || i === 0)).filter((p) => p[0]!.length >= 6); out.setUint32(o, list.length, true); o += 4;
    for (const rings of list) { out.setUint16(o, rings.length, true); o += 2; for (const r of rings) {
      out.setUint16(o, r.length / 2, true); out.setInt16(o + 2, r[0]!, true); out.setInt16(o + 4, r[1]!, true); o += 6;
      for (let i = 2; i < r.length; i += 2) { const dx = r[i]! - r[i - 2]!, dz = r[i + 1]! - r[i - 1]!; if (Math.abs(dx) < 128 && Math.abs(dz) < 128) { out.setInt8(o, dx); out.setInt8(o + 1, dz); o += 2; } else { out.setInt8(o, -128); out.setInt16(o + 1, dx, true); out.setInt16(o + 3, dz, true); o += 5; } }
    } }
  }
  const word = (v: number, k: number): void => out.setInt16(o + k, Math.round(v), true), X = (v: number, k: number): void => word((v - cx) * YARD_UNIT, k), Z = (v: number, k: number): void => word((v - cz) * YARD_UNIT, k), turn = (v: number, k: number): void => word(Math.atan2(Math.sin(v), Math.cos(v)) * 10000, k);
  out.setUint32(o, e.things.length, true); o += 4; for (const [id, x, z, yaw] of e.things) { out.setUint8(o, YARD_THINGS.indexOf(id)); X(x, 1); Z(z, 3); turn(yaw, 5); o += 7; }
  out.setUint32(o, e.stalls.length, true); o += 4; for (const [x, z, yaw, rank] of e.stalls) { X(x, 0); Z(z, 2); turn(yaw, 4); out.setUint8(o + 6, Math.round(rank * 255)); o += 7; }
  out.setUint32(o, e.lines.length, true); o += 4; for (const [x0, z0, x1, z1] of e.lines) { X(x0, 0); Z(z0, 2); X(x1, 4); Z(z1, 6); o += 8; }
  out.setUint32(o, e.trees.length, true); o += 4; for (const [x, z, h, r, sp] of e.trees) { X(x, 0); Z(z, 2); out.setUint8(o + 4, Math.round(h * 8)); out.setUint8(o + 5, Math.round(r * 16)); out.setUint8(o + 6, sp); o += 7; }
  return new Uint8Array(out.buffer, 0, o).slice();
}

/** Nothing on the road, nothing where people walk, nothing that streets.json has another surface for. */
/** Where two things overlap by more than the 5 cm to which the file rounds: in all at most `most` m² for each km² of the map, and never more than `one` m² in one place. */
function check(y: Yards, s: StreetsFile, k: Known, q: Square): string[] {
  const bad: string[] = [], km2 = ((q.x1 - q.x0) * (q.z1 - q.z0)) / 1e6, test = (what: string, over: Paths, most: number, one: number): void => { const set = opening(over, 0.05, 'miter'), all = setArea(set); let top: Paths = [], big = 0; for (const p of pieces(set)) { const a = setArea(p); if (a > big) { big = a; top = p; } } if (all > most * km2 || big > one) { const l = fromPath(top[0]!); bad.push(`${what}: ${all.toFixed(1)} m² (up to ${(most * km2).toFixed(1)} may be), the largest piece ${big.toFixed(1)} m² (up to ${one}) at ${l[0]!.toFixed(0)}, ${l[1]!.toFixed(0)}`); } };
  const [a, b, c] = [y.grass, y.lot, y.paved].map(polysToSet) as [Paths, Paths, Paths], all = diff(polysToSet([...y.grass, ...y.lot, ...y.paved]), k.walls), soft = polysToSet([...y.sand, ...y.gravel]), lawn = new Field(a); let steps = 0, off = 0;
  for (const e of s.walkEdges) { const a = s.walkNodes[e.a]!, b = s.walkNodes[e.b]!, L = Math.hypot(b.x - a.x, b.z - a.z); for (let d = 0.5; d < L; d += 1) { steps++; if (lawn.inside(a.x + ((b.x - a.x) * d) / L, a.z + ((b.z - a.z) * d) / L)) off++; } }
  if (off) bad.push(`${off} of ${steps} steps of the walking lines lead over a lawn`);
  test('lawns, yards or courts on the road', inter(all, k.road), 0.07, 0.3); test('lawns, yards or courts on ground that has a surface already', inter(all, k.other), 0.7, 1); test('sand or gravel on the road or in a house', inter(soft, union(k.road, k.walls)), 0.15, 0.5);
  test('two surfaces in one place', union(inter(a, b), inter(a, c), inter(b, c), inter(soft, all)), 0.7, 1); return bad;
}

if (import.meta.main) {
  const t0 = performance.now(), lap = (s: string) => console.log(`[${((performance.now() - t0) / 1000).toFixed(1)} s] ${s}`), i = process.argv.indexOf('--out'), data = BAKED, to = i > 0 ? process.argv[i + 1]! : data;
  const [streets, built, osm, sv] = await Promise.all([Bun.file(join(data, 'streets.json')).json() as Promise<StreetsFile>, Bun.file(join(data, 'buildings.json')).json() as Promise<BuildingsFile>, loadOsm(), survey()]); lap('maps'); const extra = async (f: string) => { const q = Bun.file(join(data, f)); return (await q.exists()) ? q.json() : {}; }, k = known(osm, sv, streets, built, (await extra('parking.json')).stalls ?? [], await extra('patios.json')), d = doorsOf(built); lap(`${d.doors.length} doors`);
  const city = process.argv.includes('--no-trees') ? null : await cityTrees(join(import.meta.dir, '../../data/raw/region'));
  for (const [n, q] of MAP.entries()) {
    const ground = await layOut(q, k, d, lap), stuff = furnish(ground, k, d, streets, built, q, city); lap('what stands there'); const bytes = pack(ground, stuff, q), y = unpackYards(bytes.buffer as ArrayBuffer), corners = (l: Poly[]) => l.reduce((a, p) => a + p.outer.length / 2 + (p.holes ?? []).reduce((c, h) => c + h.length / 2, 0), 0), area = (l: Poly[]) => (setArea(diff(polysToSet(l), k.walls)) / 1e4).toFixed(1), bad = check(y, streets, k, q);
    console.log(`square ${n}: ${y.grass.length} lawns, ${area(y.grass)} ha in the open, ${corners(y.grass)} corners; ${y.lot.length} asphalt yards, ${area(y.lot)} ha, ${corners(y.lot)} corners; ${y.paved.length} courts, ${area(y.paved)} ha, ${corners(y.paved)} corners; ${y.sand.length} playgrounds, ${area(y.sand)} ha; ${y.gravel.length} with gravel, ${area(y.gravel)} ha; ${YARD_THINGS.map((id) => `${y.things.filter((t) => t[0] === id).length} ${id}`).join(', ')}; ${y.stalls.length} parked cars, ${y.lines.length} lines; ${y.trees.length} trees; ${(bytes.length / 1024).toFixed(0)} KB`); for (const b of bad) console.log(`  !! ${b}`);
    if (process.argv.includes('--dry')) continue; if (bad.length && i < 0) { console.error('not written'); process.exitCode = 1; continue; } const file = join(to, yardFile(n).replace('/data/', '')); await Bun.write(file, bytes); console.log(`wrote ${file}`);
  }
  lap('done');
}
