/**
 * Source data for the streets bake: City of Toronto open data (CSV, WGS84) and the BBBike OpenStreetMap extract.
 *
 * Every file is downloaded once into data/raw, to a temporary name that is renamed when complete. The city files are
 * large (hundreds of MB), so each is cropped to the modelled area, converted to world metres and cached as JSON.
 */
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { WORLD, toWorld } from '../../src/shared/geo-ref.ts';
import { cropName } from '../lib/where.ts';

export const ROOT = resolve(import.meta.dir, '../..');
export const RAW = join(ROOT, 'data/raw/streets');
export const OSM_PBF = join(ROOT, 'data/raw/osm/Montreal.osm.pbf');
const OSM_URL = 'https://download.bbbike.org/osm/bbbike/Montreal/Montreal.osm.pbf';
const CKAN = 'https://ckan0.cf.opendata.inter.prod-toronto.ca';
const UA = { 'user-agent': 'open-data-fetch/1.0' };

/** City datasets: [CKAN package, resource file name]. The resource id is looked up so a re-published file still resolves. */
export const CITY = {
  road: ['topographic-mapping-edge-of-road', 'edge-of-roadway-4326.csv'],
  sidewalk: ['topographic-mapping-physical-area-of-sidewalks', 'sidewalks-4326.csv'],
  lot: ['topographic-mapping-physical-area-of-parking-lots', 'parking-lot-4326.csv'],
  poles: ['topographic-mapping-poles', 'poles-4326.csv'],
  water: ['topographic-mapping-waterbodies-and-rivers', 'water-body-4326.csv'],
  railway: ['topographic-mapping-railway', 'railway-4326.csv'],
  trees: ['street-tree-data', 'current-street-tree-data-4326.csv'],
  bench: ['street-furniture-bench', 'street-furniture-bench-data-4326.csv'],
  bikerack: ['street-furniture-bicycle-parking', 'street-bicycle-parking-data-4326.csv'],
  pillar: ['street-furniture-information-pillar-wayfinding-structure', 'street-furniture-information-pillar-data-4326.csv'],
  bin: ['street-furniture-litter-receptacle', 'street-furniture-litter-receptacle-data-4326.csv'],
  newsbox: ['street-furniture-publication-structure', 'publication-structure-data-4326.csv'],
  shelter: ['street-furniture-transit-shelter', 'transit-shelter-data-4326.csv'],
  hydrant: ['water-hydrants', 'water-hydrant-4326.csv'],
  signal: ['traffic-signals-tabular', 'traffic-signal-4326.csv'],
  cafe: ['cafeto-curb-lane-parklet-cafe-locations', 'cafe-to-locations-4326.csv'],
  bridge: ['bridge-structure', 'bridges-structure-4326.csv'],
} as const satisfies Record<string, readonly [string, string]>;
export type CityKey = keyof typeof CITY;

/** A cropped city feature. Coordinates are world metres: points are [[x,z]], lines and rings are lists of flat arrays. */
export interface CityFeature {
  props: Record<string, string>;
  type: 'Point' | 'Line' | 'Polygon';
  /** Point: one [x,z]. Line: one entry per part. Polygon: one entry per polygon = [outer, ...holes], unclosed. */
  pts?: [number, number][];
  lines?: number[][];
  polys?: number[][][];
}

async function download(url: string, dest: string, expect?: number): Promise<void> {
  mkdirSync(join(dest, '..'), { recursive: true });
  const part = `${dest}.${process.pid}.part`;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: UA });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} for ${url}`);
      const w = Bun.file(part).writer({ highWaterMark: 4 << 20 });
      let n = 0;
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) { w.write(chunk); n += chunk.byteLength; }
      await w.end();
      if (expect && n !== expect) throw new Error(`short download ${n} of ${expect} bytes for ${url}`);
      renameSync(part, dest);
      return;
    } catch (e) {
      rmSync(part, { force: true });
      if (attempt >= 4) throw e;
      await Bun.sleep(1500 * attempt);
    }
  }
}

/** The OSM extract is shared with the buildings bake: reuse it when its size matches the server's. */
export async function ensureOsm(): Promise<string> {
  let size = 0;
  try {
    const head = await fetch(OSM_URL, { method: 'HEAD', headers: UA });
    size = Number(head.headers.get('content-length') ?? 0);
  } catch { /* offline: whatever is on disk has to do */ }
  if (existsSync(OSM_PBF) && (!size || statSync(OSM_PBF).size === size)) return OSM_PBF;
  // The mirror republishes weekly; a complete older extract is still good, a truncated one is not.
  if (existsSync(OSM_PBF) && statSync(OSM_PBF).size > 60e6) return OSM_PBF;
  console.log('downloading OSM extract …');
  await download(OSM_URL, OSM_PBF, size || undefined);
  return OSM_PBF;
}

async function resourceUrl(pkg: string, file: string): Promise<string> {
  const res = await fetch(`${CKAN}/api/3/action/package_show?id=${pkg}`, { headers: UA });
  if (!res.ok) throw new Error(`CKAN ${res.status} for ${pkg}`);
  const j = (await res.json()) as { result: { resources: { url: string }[] } };
  const hit = j.result.resources.find((r) => r.url.toLowerCase().endsWith('/' + file));
  if (!hit) throw new Error(`${pkg}: no resource ${file}`);
  return hit.url;
}

/** Streaming CSV reader (RFC 4180 quoting) that never holds more than one row as a string. */
async function* csvRows(path: string): AsyncGenerator<string[]> {
  const Q = 34, C = 44, NL = 10, CR = 13;
  let field: Buffer[] = [], row: string[] = [], quoted = false, pendingQuote = false;
  const flush = () => { row.push((field.length === 1 ? field[0]! : Buffer.concat(field)).toString('utf8')); field = []; };
  for await (const chunk of createReadStream(path, { highWaterMark: 8 << 20 }) as AsyncIterable<Buffer>) {
    let start = 0;
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk[i]!;
      if (quoted) {
        if (pendingQuote) {
          pendingQuote = false;
          if (c === Q) { start = i; continue; } // escaped quote: keep this one
          quoted = false; start = i;            // the previous quote closed the field; fall through
        } else {
          if (c === Q) { if (i > start) field.push(chunk.subarray(start, i)); pendingQuote = true; start = i + 1; }
          continue;
        }
      }
      if (c === Q) { quoted = true; start = i + 1; }
      else if (c === C) { if (i > start) field.push(chunk.subarray(start, i)); flush(); start = i + 1; }
      else if (c === NL) {
        if (i > start) field.push(chunk.subarray(start, i));
        flush(); start = i + 1;
        yield row; row = [];
      } else if (c === CR) { if (i > start) field.push(chunk.subarray(start, i)); start = i + 1; }
    }
    if (!pendingQuote && chunk.length > start) field.push(Buffer.from(chunk.subarray(start)));
    else field = field.map((b) => Buffer.from(b));
  }
  if (field.length || row.length) { flush(); yield row; }
}

type Pos = [number, number];
const NUM = /-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?/g;

/** Cheap reject: does the lon/lat bbox of a GeoJSON string touch the wanted one? Avoids JSON.parse of a whole city. */
function touches(geom: string, bb: [number, number, number, number]): boolean {
  let s = 90, w = 180, n = -90, e = -180, lon = 0, k = 0;
  NUM.lastIndex = 0;
  for (let m = NUM.exec(geom); m; m = NUM.exec(geom)) {
    const v = +m[0];
    if (k++ & 1) { if (v < s) s = v; if (v > n) n = v; if (lon < w) w = lon; if (lon > e) e = lon; } else lon = v;
  }
  return k > 1 && s <= bb[2] && n >= bb[0] && w <= bb[3] && e >= bb[1];
}

const flat = (ring: Pos[], closed: boolean): number[] => {
  const out: number[] = [];
  const m = closed && ring.length > 1 && ring[0]![0] === ring[ring.length - 1]![0] && ring[0]![1] === ring[ring.length - 1]![1] ? ring.length - 1 : ring.length;
  for (let i = 0; i < m; i++) { const [x, z] = toWorld(ring[i]![1], ring[i]![0]); out.push(Math.round(x * 1000) / 1000, Math.round(z * 1000) / 1000); }
  return out;
};

const CROP_MARGIN = 260;
const CROP_VERSION = 3;

/** Lat/lon box around the world square plus `margin` metres. */
export function lonLatBox(margin: number): [number, number, number, number] {
  let s = 90, w = 180, n = -90, e = -180;
  // corners through the inverse transform, kept local to avoid depending on the default margin of worldBBox
  for (const x of [WORLD.minX - margin, WORLD.maxX + margin]) for (const z of [WORLD.minZ - margin, WORLD.maxZ + margin]) {
    const [la, lo] = inverse(x, z);
    s = Math.min(s, la); n = Math.max(n, la); w = Math.min(w, lo); e = Math.max(e, lo);
  }
  return [s, w, n, e];
}
function inverse(x: number, z: number): [number, number] {
  // toWorld is affine: recover it from three samples
  const la0 = 43.647, lo0 = -79.381;
  const o = toWorld(la0, lo0), a = toWorld(la0 + 0.01, lo0), b = toWorld(la0, lo0 + 0.01);
  const m00 = (a[0] - o[0]) / 0.01, m01 = (b[0] - o[0]) / 0.01, m10 = (a[1] - o[1]) / 0.01, m11 = (b[1] - o[1]) / 0.01;
  const det = m00 * m11 - m01 * m10, dx = x - o[0], dz = z - o[1];
  return [la0 + (dx * m11 - m01 * dz) / det, lo0 + (m00 * dz - m10 * dx) / det];
}

function inCrop(x: number, z: number): boolean {
  return x >= WORLD.minX - CROP_MARGIN && x <= WORLD.maxX + CROP_MARGIN && z >= WORLD.minZ - CROP_MARGIN && z <= WORLD.maxZ + CROP_MARGIN;
}
function ringTouches(r: number[]): boolean {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (let i = 0; i < r.length; i += 2) { a = Math.min(a, r[i]!); c = Math.max(c, r[i]!); b = Math.min(b, r[i + 1]!); d = Math.max(d, r[i + 1]!); }
  return a <= WORLD.maxX + CROP_MARGIN && c >= WORLD.minX - CROP_MARGIN && b <= WORLD.maxZ + CROP_MARGIN && d >= WORLD.minZ - CROP_MARGIN;
}

/** Load one city dataset, cropped to the modelled area plus a margin, in world metres. */
export async function city(key: CityKey): Promise<CityFeature[]> {
  const [pkg, file] = CITY[key];
  const raw = join(RAW, key, file), crop = join(RAW, 'crop', cropName(`${key}.v${CROP_VERSION}.json`));
  if (!existsSync(raw) && !existsSync(crop)) {
    console.log(`downloading ${key} …`);
    await download(await resourceUrl(pkg, file), raw);
  }
  if (existsSync(crop) && (!existsSync(raw) || statSync(crop).mtimeMs >= statSync(raw).mtimeMs)) return JSON.parse(readFileSync(crop, 'utf8')) as CityFeature[];

  const box = lonLatBox(CROP_MARGIN), out: CityFeature[] = [];
  let head: string[] | null = null, gi = -1;
  for await (const row of csvRows(raw)) {
    if (!head) { head = row.map((h) => h.replace(/^\uFEFF/, '')); gi = head.indexOf('geometry'); if (gi < 0) throw new Error(`${key}: no geometry column in ${head.join()}`); continue; }
    const g = row[gi];
    if (!g || !touches(g, box)) continue;
    const geom = JSON.parse(g) as { type: string; coordinates: unknown };
    const props: Record<string, string> = {};
    head.forEach((h, i) => { if (i !== gi && row[i] !== undefined && row[i] !== '' && row[i] !== 'None') props[h] = row[i]!; });
    const f: CityFeature = { props, type: 'Point' };
    switch (geom.type) {
      case 'Point': f.pts = [geom.coordinates as Pos].map((p) => toWorld(p[1], p[0])); break;
      case 'MultiPoint': f.pts = (geom.coordinates as Pos[]).map((p) => toWorld(p[1], p[0])); break;
      case 'LineString': f.type = 'Line'; f.lines = [flat(geom.coordinates as Pos[], false)]; break;
      case 'MultiLineString': f.type = 'Line'; f.lines = (geom.coordinates as Pos[][]).map((l) => flat(l, false)); break;
      case 'Polygon': f.type = 'Polygon'; f.polys = [(geom.coordinates as Pos[][]).map((r) => flat(r, true))]; break;
      case 'MultiPolygon': f.type = 'Polygon'; f.polys = (geom.coordinates as Pos[][][]).map((p) => p.map((r) => flat(r, true))); break;
      default: continue;
    }
    if (f.pts) { f.pts = f.pts.filter((p) => inCrop(p[0], p[1])).map((p) => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]); if (!f.pts.length) continue; }
    if (f.lines) { f.lines = f.lines.filter(ringTouches); if (!f.lines.length) continue; }
    if (f.polys) { f.polys = f.polys.filter((p) => ringTouches(p[0]!)); if (!f.polys.length) continue; }
    out.push(f);
  }
  mkdirSync(join(RAW, 'crop'), { recursive: true });
  const tmp = `${crop}.${process.pid}.part`;
  writeFileSync(tmp, JSON.stringify(out));
  renameSync(tmp, crop);
  console.log(`${key}: ${out.length} features in the area`);
  return out;
}

if (import.meta.main) {
  const only = process.argv.slice(2) as CityKey[];
  const keys = only.length ? only : (Object.keys(CITY) as CityKey[]);
  // a few at a time: the portal is happy with that and the big files dominate anyway
  let i = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (i < keys.length) {
      const k = keys[i++]!;
      try { const f = await city(k); console.log(k, f.length, JSON.stringify(f[0]?.props).slice(0, 400)); } catch (e) { console.error(k, String(e)); }
    }
  }));
}
