/** Runs loading work in throwaway workers. */
import type { Mat } from '../core/materials.ts';
import { BIKE_IDS, VEHICLE_IDS, type ModelId } from '../models/vehicles/index.ts';
import { buildBvh, primsOf, renamed, type Bvh } from '../render/bvh.ts';
import type { Texture } from 'playcanvas';
import type { Packer } from '../render/bc.ts';
import { spent } from '../render/gpu.ts';
import { BAKING, baked, bakedOr, isBaked } from './baked.ts';
import { late as lateOnes, seenFrom, type Late } from '../render/late.ts';
import { at } from '../shared/at.ts';
import { unpacked } from '../shared/bundle.ts';
import { LEAN, withDevice } from '../shared/device.ts';
import { lineFree } from '../shared/line.ts';
import { hire, inTurn } from '../shared/room.ts';
import type { LaidGround, Order, PackedLandmark, PackedRays, PackedShare, PackedSite, PackedTop } from '../workers/site.ts';
import type { PackedMap, PackedSigns, PackedTree, PackedVehicle } from '../workers/build.ts';
import { edgeMap, type EdgeRings } from '../world/edges.ts';
import { loadWear, type Wear } from '../world/looks-gpu.ts';
import { adopt, type PackedGeo } from '../world/pack.ts';
import { stow } from '../world/shelf.ts';
import type { MetroStation } from '../shared/metro.ts';
import { digStation, type DugStation } from '../world/metro-dig.ts';
import { landNow } from '../shared/rise.ts';
import { surfaceNames } from '../world/metro-surfaces.ts';
import { PEOPLE, peopleOf, picturesOf, readManifest, type PeopleAssets, type PersonParts } from '../world/people-assets.ts';

/** The largest jobs take turns on tablets too. */
const HEAVY = ['trees', 'vehicles', 'signs', 'people', 'edges', 'bvh'];
/** `early` hears what a job tells before it is done. */
function run<T>(job: string, arg?: unknown, transfer: Transferable[] = [], early?: (e: never) => void): Promise<T> {
  const work = () => start<T>(job, arg, transfer, early);
  // The map waits for outlines via a port. Sending those must never depend on another queued job.
  if (job === 'map') return inTurn(work);
  return HEAVY.includes(job) ? inTurn(work, true) : work();
}
function start<T>(job: string, arg: unknown, transfer: Transferable[], early?: (e: never) => void): Promise<T> {
  return new Promise((ok, fail) => {
    const w = hire(withDevice(at('/workers/build.js')), { type: 'module' }), from = performance.now(), end = () => { w.terminate(); performance.measure(`job ${job}`, { start: from }); };
    w.onmessage = (e: MessageEvent<{ value: T; error?: string; early?: never }>) => { if (e.data.early) { early?.(e.data.early); return; } end(); if (e.data.error) fail(new Error(e.data.error)); else ok(e.data.value); };
    w.onerror = (e) => { end(); fail(new Error(`${job} worker: ${e.message}`)); }; w.postMessage({ job, arg, page: document.baseURI }, transfer);
    if (job === 'people') void lineFree('pictures').then(() => w.postMessage({ go: true })); // it gets ready, but its files are the largest and wait for their turn
  });
}

/** Pictures decoded in the background, null where one is missing. */
export const loadImages = async (urls: string[]): Promise<(ImageBitmap | null)[]> => run('images', await Promise.all(urls.map(async (u) => (await unpacked(u)) ?? at(u))));

/** Everybody, with shapes and movements from one worker and pictures from another. */
export async function loadEverybody(pack: Promise<Packer>, late: Late): Promise<{ a: PeopleAssets; pictures: Texture; wear: Wear | null }> {
  const place = { dir: PEOPLE, at }, m = await readManifest(place), [parts, wear, pictures] = await Promise.all([run<PersonParts[]>('people', m), loadWear(PEOPLE, async (u) => (await loadImages([u]))[0]), late.texture(pack, { name: 'people', paths: picturesOf(m).map((i) => PEOPLE + i), wrap: true, aniso: 8, small: true })]);
  if (!pictures) throw new Error('a picture is missing'); return { a: peopleOf(m, parts, place), pictures, wear };
}

/** All tree models, grown in the background. Defines their materials, so call `adoptTrees` before the material table is uploaded. */
export const growTrees = (): Promise<{ trees: PackedTree[]; mats: readonly Mat[] }> => bakedOr('trees', () => run('trees'));
export function adoptTrees(r: { trees: PackedTree[]; mats: readonly Mat[] }): PackedTree[] { adopt(r.trees.flatMap((t) => [...t.wood, ...t.leaves]), r.mats); return r.trees; }

/** A station of the subway, dug in the background. */
export const dig = (station: MetroStation): Promise<DugStation> => run<DugStation>('metro', { station, names: surfaceNames(), land: landNow() }).catch((err: unknown) => { console.warn(`${station.name} is dug on the main thread:`, err); return digStation(station, surfaceNames()); });

/** So many workers build the landmarks beside the one with the city. */ const SHARES = LEAN || BAKING ? 0 : 2;
type FromSite = { /** Where no signs of the map may hang: landmarks bring their own. */ rings?: number[][]; site?: PackedSite; top?: PackedTop; rays?: PackedRays; share?: PackedShare; laid?: LaidGround };
/**
 * The city as it stands, built in the background. `all`: with the stairs of the stations that are not finished. `site` and `rays`, what light can hit, define their materials; `rays` comes first (on phones
 * after `site`), `top` a little later. Should a worker fail, the page runs the same file itself.
 */
type Prepared = { site: Promise<PackedSite & { ids: Uint16Array }>; rays: Promise<Bvh>; top: Promise<PackedTop & { rings?: number[][] }>; rings: Promise<number[][]> };
/** The same from the crates. Should one not arrive, all of it is built here. */
export function prepareSite(all: boolean): Prepared {
  if (!['site', 'city', 'bvh', 'top'].every(isBaked)) return buildSite(all);
  let own: Prepared | undefined; const here = <K extends keyof Prepared>(k: K) => (err: unknown): Prepared[K] => { if (!own) console.warn('the city is built here:', err); return (own ??= buildSite(all))[k]; };
  const site = Promise.all([baked<PackedSite>('site'), baked<PackedSite['city']>('city')]).then(([s, city]) => { s.city = city; return Object.assign(s, { ids: adoptSite(s.marks, siteParts(s), s.mats) }); }).catch(here('site'));
  const rays = baked<{ bvh: Bvh; mats: readonly Mat[] }>('bvh').then(({ bvh, mats }) => { const ids = adopt([], mats); renamed(new Uint32Array(bvh.prims), ids); return bvh; }).catch(here('rays')), top = baked<PackedTop>('top').catch(here('top'));
  for (const p of [site, rays, top]) p.catch(() => {}); return { site, rays, top, rings: top.then((t) => (t as { rings?: number[][] }).rings ?? []) };
}
const lodsOf = (l: { lods: PackedGeo[] }[]): PackedGeo[] => l.flatMap((q) => q.lods), siteParts = (s: PackedSite): (PackedGeo | null)[] => [...lodsOf(s.tops), ...lodsOf(s.express.parts), ...lodsOf(s.tiles), s.leds, s.names];
const adoptSite = (marks: PackedLandmark[], more: (PackedGeo | null)[], mats: readonly Mat[]): Uint16Array => { const ids = adopt([...marks.flatMap((m) => [m.geo, m.far, ...lodsOf(m.pieces)]), ...more].filter((g) => !!g), mats); for (const m of marks) for (const q of m.statues?.list ?? []) q.mat = ids[q.mat]!; return ids; };
function buildSite(all: boolean): Prepared {
  const wait = <T>() => { let ok!: (v: T) => void, no!: (e: Error) => void; const p = new Promise<T>((a, b) => { ok = a; no = b; }); p.catch(() => {}); return { p, ok, no }; }; // (whoever waits for it hears it)
  const site = wait<PackedSite>(), rings = wait<number[][]>(), top = wait<PackedTop>(), rays = wait<PackedRays>(), shares = wait<PackedShare[]>(), laid = wait<LaidGround | null>(), file = at('/workers/site.js'), hired: Worker[] = [], had: PackedShare[] = []; let alone = false;
  const hear = (m: FromSite): void => { if (m.rings) rings.ok(m.rings); else if (m.rays) rays.ok(m.rays); else if (m.site) { site.ok(m.site); if (alone || !SHARES) { shares.ok([]); laid.ok(null); } } else if (m.top) top.ok(m.top); else if (m.share && had.push(m.share) === SHARES) shares.ok(had); else if (m.laid) laid.ok(m.laid); };
  const fail = (e: Error): void => { if (alone) return; alone = true; for (const w of hired) w.terminate(); console.warn('the city is built on the main thread:', e); void (import(file) as Promise<{ build(all: boolean, tell: typeof hear, lean: boolean): Promise<void> }>).then((m) => m.build(all, hear, LEAN)).catch((err: Error) => { for (const q of [rings, site, top, rays, shares, laid]) q.no(err); }); };
  const start = (order: Order, transfer: Transferable[]): void => { const w = hire(withDevice(file), { type: 'module' }); hired.push(w); w.onmessage = ({ data }: MessageEvent<FromSite & { error?: string }>) => { if (alone) return; if (data.error) { fail(new Error(data.error)); return; } hear(data); if (data.top || data.laid || (data.share && !data.share.lays)) w.terminate(); }; w.onerror = (e) => fail(new Error(`site worker: ${e.message}`)); w.postMessage(order, transfer); };
  const page = document.baseURI, ways = Array.from({ length: SHARES }, () => new MessageChannel()); start({ page, all, lean: LEAN, shares: ways.map((c) => c.port1) }, ways.map((c) => c.port1)); ways.forEach(({ port2 }, k) => start({ page, k, of: SHARES, port: port2 }, [port2]));
  const tell = BAKING, sorted = rays.p.then(async (r) => { if (!tell) return sortPrims(r.prims, adopt([], r.mats)); const same = Uint16Array.from(r.mats, (_, i) => i), bvh = await sortPrims(r.prims, same); tell('bvh', { bvh, mats: r.mats }); renamed(new Uint32Array(bvh.prims), adopt([], r.mats)); return bvh; }); sorted.catch(() => {});
  if (tell) void site.p.then((s) => { const { city, ...rest } = s; tell('city', city); tell('site', rest); }), void Promise.all([top.p, rings.p]).then(([t, r]) => tell('top', { ...t, rings: r }));
  return { rings: rings.p, top: top.p, rays: sorted, site: Promise.all([site.p, shares.p, laid.p]).then(([s, others, ground]) => {
    if (ground) Object.assign(s.ground, ground);
    const ids = adoptSite(s.marks, siteParts(s), s.mats); for (const o of others) adoptSite(o.marks.map((m) => m[1]), [], o.mats);
    if (others.length) s.marks = others.flatMap((o) => o.marks).sort((a, b) => a[0] - b[0]).map((m) => m[1]); [...s.failed, ...others.flatMap((o) => o.failed)].forEach((f) => console.warn('left out:', f)); return Object.assign(s, { ids }); }) };
}

/** How far every spot is from a kerb and from a wall, worked out in the background. */
export const measureEdges = (kerbs: EdgeRings, walls: EdgeRings): Promise<Uint16Array> => run<Uint16Array>('edges', [kerbs, walls]).catch((err: unknown) => { console.warn('distances to kerbs are worked out on the main thread:', err); return edgeMap(kerbs, walls); });

/** The city sorted for ray tracing, in the background. `ids`: what the materials are called here. */
function sortPrims(prims: Float32Array<ArrayBuffer>, ids: Uint16Array): Promise<Bvh> {
  const spare = LEAN ? new Blob([prims]) : null, f = spare ? prims : prims.slice(); // (phones keep the second copy, for the case that the worker fails, outside the page's memory)
  return run<Bvh>('bvh', { f, ids }, [f.buffer]).then((b) => { if (!spare) spent(prims); return b; }).catch(async (err: unknown) => { console.warn('the city is sorted on the main thread:', err); return buildBvh(primsOf(spare ? new Float32Array(await spare.arrayBuffer()) : prims, ids)); });
}

/**
 * Lanes, footpaths and shores, laid out in the background. The worker starts on what the map alone tells it; `city` hands over
 * what it needs to know besides, outlines nobody walks through and the height field. Null if that fails: then the main thread does it.
 */
export function surveyMap(seed: number): { city(solid: readonly number[][], heights: Float32Array): void; done: Promise<PackedMap | null> } {
  const { port1, port2 } = new MessageChannel(), done = bakedOr<PackedMap>('map', () => run('map', { port: port2, seed }, [port2])).catch((err: unknown) => { console.warn('lanes and footpaths are laid out on the main thread:', err); return null; });
  return { done, city(solid, heights) { const at = new Uint32Array(solid.length + 1); let n = 0; solid.forEach((r, i) => { n += r.length; at[i + 1] = n; }); const pts = new Float64Array(n); solid.forEach((r, i) => pts.set(r, at[i]!)); const h = heights.slice(); port1.postMessage({ at, pts, heights: h }, [at.buffer, pts.buffer, h.buffer]); } };
}

/** Shop signs, and their artwork, on its way into a texture: null when a page of it is missing, or while it has not been baked. */
export async function hangSigns(clear: Promise<number[][]>, pack: Promise<Packer>): Promise<(PackedSigns & { art: Promise<Texture | null> }) | null> {
  const none = (err: unknown): null => { console.warn('shop signs were left out:', err); return null; };
  let art: Promise<Texture | null> | undefined;
  try {
    const s = await run<PackedSigns>('signs', await clear, [], (pages: string[]) => { art = lateOnes.texture(pack, { name: 'signs', paths: pages.map((q) => (q.startsWith('/') ? q : `/textures/${q}`)), wrap: true, aniso: 16 }).catch(none); }); seenFrom('signs', s.near); if (LEAN) { known(s); stow(s.tiles); } return { ...s, art: art! };
  } catch (err) { void art?.then((t) => t?.destroy()); return none(err); }
}
const known = (s: PackedSigns): void => { adopt(s.tiles.flatMap((t) => t.lods as PackedGeo[]), s.mats); };
/** (Phones have done it already.) */ export const adoptSigns = (s: PackedSigns): void => { if (!LEAN) known(s); };

type VehicleBatch = { models: PackedVehicle[]; failed: string[]; mats: readonly Mat[] };
/** The whole fleet, split over three workers because the models are detailed. */
export const buildFleet = (): Promise<VehicleBatch[]> => { const n = 3, share: ModelId[][] = Array.from({ length: n }, () => []); [...VEHICLE_IDS, ...BIKE_IDS].forEach((id, i) => share[i % n]!.push(id)); return Promise.all(share.map((ids, k) => bakedOr<VehicleBatch>(`vehicles-${k}`, () => run('vehicles', ids)))); };
/** In the order the simulation numbers them, then the bikes without a rider. A model that failed is replaced by the sedan. */
export function adoptFleet(batches: VehicleBatch[]): PackedVehicle[] {
  const by = new Map<string, PackedVehicle>(); for (const b of batches) { adopt(b.models.flatMap((m) => m.lods), b.mats); b.failed.forEach((f) => console.warn('vehicle was left out:', f)); for (const m of b.models) by.set(m.id, m); }
  const any = by.get('sedan') ?? [...by.values()][0]; if (!any) throw new Error('no vehicle could be built'); return [...VEHICLE_IDS, ...BIKE_IDS].map((id) => by.get(id) ?? ((BIKE_IDS as readonly string[]).includes(id) ? by.get('cyclist') : undefined) ?? any);
}
/** The finest shape of one vehicle (finest.ts), any time while the city runs: all its materials have been there from the start. */
export const buildFinest = async (id: ModelId): Promise<PackedGeo> => { const { geo, mats } = await run<{ geo: PackedGeo; mats: readonly Mat[] }>('finest', id); adopt([geo], mats); return geo; };
