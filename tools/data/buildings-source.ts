/**
 * Raw inputs of the buildings bake: fetches the open-data archives once and reads them without any GIS library.
 *
 * City of Toronto "3D Massing" comes in three shapes, each good at something:
 *   2026 multipatch geodatabase  true 3-D models (setbacks, crowns, bridges)   → the geometry we use
 *   2026 shapefile               3.2 M loose faces, but the only place that lists each building's ground elevation
 *   2025 shapefile               clean flat parts, rows split into single buildings → where one house ends and the next starts
 */
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { toWorld, WORLD, worldBBox } from '../../src/shared/geo-ref.ts';
import { DOWNTOWN, SHEET } from '../../src/shared/sheets.ts';

const MONTREAL = SHEET.id === 'montreal';
import type { Ring } from './buildings-geom.ts';
import { far, models, parts as houses } from '../montreal/sources.ts';
import { cropName } from '../lib/where.ts';

const ROOT = resolve(import.meta.dir, '../..');
export const RAW = join(ROOT, 'data/raw/buildings');
export const OSM_PBF = join(ROOT, 'data/raw/osm/Montreal.osm.pbf');
const CITY = 'https://ckan0.cf.opendata.inter.prod-toronto.ca/dataset/387b2e3b-2a76-4199-8b3b-0b7d22e2ec10/resource';
const SOURCES = [
  { zip: '3dmassing_2026.zip', dir: 'massing2026', probe: '3DMassingShapefile_2026_WGS84.dbf', url: `${CITY}/41b2075d-1aad-4b17-9f61-7bf2de404cd8/download/3dmassingshapefile_2026_wgs84.zip` },
  { zip: 'mp2026.zip', dir: 'mp2026', probe: '3DMassingMultipatch_2026_WGS84.gdb', url: `${CITY}/9925f118-2bae-4da5-aa23-41797e33eb5c/download/3dmassingmultipatch_2026_wgs84.zip` },
  { zip: 'sh2025.zip', dir: 'sh2025', probe: '3DMassingShapefile_2025_WGS84.shp', url: `${CITY}/667237d6-4d3c-4cf3-8cb7-e91c48d59375/download/3dmassingshapefile_2025_wgs84.zip` },
];
const AGENT = 'Mozilla/5.0 (compatible; data-bake/1.0)';

async function download(url: string, to: string): Promise<void> {
  console.log('downloading', url);
  const res = await fetch(url, { headers: { 'User-Agent': AGENT } });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  const tmp = `${to}.${process.pid}.part`;
  await Bun.write(tmp, res);
  const want = Number(res.headers.get('content-length') ?? 0), got = statSync(tmp).size;
  if (want && want !== got) { rmSync(tmp); throw new Error(`${url} was cut short: ${got} of ${want} bytes`); }
  renameSync(tmp, to);
}

/** Makes sure every archive is on disk and unpacked. A no-op on later runs. */
export async function ensureSources(): Promise<void> {
  mkdirSync(RAW, { recursive: true });
  if (!MONTREAL) for (const s of SOURCES) {
    const dir = join(RAW, s.dir), zip = join(RAW, s.zip);
    if (existsSync(join(dir, s.probe))) continue;
    if (!existsSync(zip)) await download(s.url, zip);
    const fresh = `${dir}.${process.pid}.tmp`;
    mkdirSync(fresh);
    const p = Bun.spawnSync(['unzip', '-q', '-o', zip, '-d', fresh]);
    if (p.exitCode !== 0) throw new Error(`unzip ${s.zip}: ${p.stderr.toString()}`);
    renameSync(fresh, dir);
  }
  if (!existsSync(OSM_PBF)) {
    mkdirSync(join(ROOT, 'data/raw/osm'), { recursive: true });
    await download('https://download.bbbike.org/osm/bbbike/Montreal/Montreal.osm.pbf', OSM_PBF);
  }
}

/** Map tiles of the city that reach into the area; the west lies in 49G and 49H. */
const TILES = DOWNTOWN ? /^(49[GH]|50[FGH]|51[GH])/ : /./;
const cacheFile = (name: string) => { const d = join(RAW, 'cache'); mkdirSync(d, { recursive: true }); return join(d, cropName(name)); };
function cached<T>(name: string, make: () => T): T {
  const f = cacheFile(name);
  if (existsSync(f)) return JSON.parse(readFileSync(f, 'utf8')) as T;
  const v = make(), tmp = `${f}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(v));
  renameSync(tmp, f);
  return v;
}

// ------------------------------------------------------------------------------------------------- Web Mercator → world

const R = 6378137, DEG = 180 / Math.PI;
/** Despite the "WGS84" in the file names, coordinates are Web Mercator metres. */
const merc = (x: number, y: number) => toWorld((2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * DEG, (x / R) * DEG);

// --------------------------------------------------------------------------------------------------------- shapefiles

function dbfLayout(path: string) {
  const fd = openSync(path, 'r'), head = Buffer.alloc(32);
  readSync(fd, head, 0, 32, 0);
  const count = head.readUInt32LE(4), start = head.readUInt16LE(8), size = head.readUInt16LE(10), h = Buffer.alloc(start);
  readSync(fd, h, 0, start, 0);
  const fields = new Map<string, { at: number; len: number }>();
  for (let o = 32, at = 1; h[o] !== 13; o += 32) { const len = h[o + 16]!; fields.set(h.toString('latin1', o, o + 11).replace(/\0.*$/, ''), { at, len }); at += len; }
  return { fd, count, start, size, fields };
}

/** Building ids repeat between the two suppliers and between map tiles, so a model is only known by all three. */
const modelKey = (source: string, tile: string, id: number) => `${source[0] ?? '?'}${tile}/${id}`;

/** Ground elevation (metres above sea level) per 2026 model. */
export function baseElevations(): Map<string, number> {
  return new Map(cached('base-2026.json', () => {
    const d = dbfLayout(join(RAW, 'massing2026/3DMassingShapefile_2026_WGS84.dbf')), out = new Map<string, number>(), step = 20000, buf = Buffer.alloc(step * d.size);
    for (let i = 0; i < d.count; i += step) {
      const n = Math.min(step, d.count - i);
      readSync(d.fd, buf, 0, n * d.size, d.start + i * d.size);
      for (let k = 0; k < n; k++) {
        const get = (f: string) => { const q = d.fields.get(f)!, o = k * d.size + q.at; return buf.toString('latin1', o, o + q.len).trim(); };
        const tile = get('tile');
        if (!TILES.test(tile)) continue;
        const key = modelKey(get('source'), tile, Number(get('buildingid')));
        if (!out.has(key)) out.set(key, Number(get('baseelev')));
      }
    }
    closeSync(d.fd);
    return [...out];
  }));
}

export interface Part25 { h: number; rings: Ring[] }
/** 2025 massing parts near the square: rings in world metres and average height above grade. */
export function parts2025(): Part25[] {
  if (MONTREAL) return houses();
  return cached('parts-2025.json', () => {
    const base = join(RAW, 'sh2025/3DMassingShapefile_2025_WGS84'), shp = readFileSync(`${base}.shp`), dv = new DataView(shp.buffer, shp.byteOffset, shp.byteLength);
    const d = dbfLayout(`${base}.dbf`), f = d.fields.get('AVG_HEIGHT')!, rec = Buffer.alloc(f.len);
    const [s, w, n, e] = worldBBox(200), mx = (lon: number) => (lon / DEG) * R, my = (lat: number) => Math.log(Math.tan(Math.PI / 4 + lat / DEG / 2)) * R;
    const X0 = mx(w), X1 = mx(e), Y0 = my(s), Y1 = my(n), M = 60, out: Part25[] = [];
    for (let at = 100, i = 0; at < shp.byteLength; i++) {
      const len = dv.getInt32(at + 4, false) * 2, p = at + 8, type = dv.getInt32(p, true);
      at = p + len;
      if (type !== 15 && type !== 5) continue;
      if (dv.getFloat64(p + 4, true) > X1 || dv.getFloat64(p + 12, true) > Y1 || dv.getFloat64(p + 20, true) < X0 || dv.getFloat64(p + 28, true) < Y0) continue;
      const parts = dv.getInt32(p + 36, true), pts = dv.getInt32(p + 40, true), q = p + 44 + parts * 4, rings: Ring[] = [];
      let inside = false;
      for (let k = 0; k < parts; k++) {
        const a = dv.getInt32(p + 44 + k * 4, true), b = k + 1 < parts ? dv.getInt32(p + 48 + k * 4, true) : pts, r: Ring = [];
        for (let j = a; j < b - 1; j++) {
          const [x, z] = merc(dv.getFloat64(q + j * 16, true), dv.getFloat64(q + j * 16 + 8, true));
          r.push(Math.round(x * 1000) / 1000, Math.round(z * 1000) / 1000);
          inside ||= x > WORLD.minX - M && x < WORLD.maxX + M && z > WORLD.minZ - M && z < WORLD.maxZ + M;
        }
        rings.push(r);
      }
      if (!inside) continue;
      readSync(d.fd, rec, 0, f.len, d.start + i * d.size + f.at);
      out.push({ h: Number(rec.toString('latin1')), rings });
    }
    closeSync(d.fd);
    return out;
  });
}

/** Tall parts around the modelled square: height, whether the city knows it from plans only, rings in world metres. */
export interface FarPart { h: number; plan: boolean; rings: Ring[] }

/** Everything over `FAR_MIN` metres within `reach` of the square, and the lie of the land as [x, z, metres above sea] per 150 m cell. */
const FAR_MIN = 22;
export function farParts(reach: number): { parts: FarPart[]; ground: [number, number, number][] } {
  if (MONTREAL) return far(reach);
  return cached(`skyline-${reach}-2025.json`, () => {
    const base = join(RAW, 'sh2025/3DMassingShapefile_2025_WGS84'), shp = readFileSync(`${base}.shp`), dv = new DataView(shp.buffer, shp.byteOffset, shp.byteLength);
    const d = dbfLayout(`${base}.dbf`), table = Buffer.alloc(d.count * d.size);
    for (let got = 0; got < table.length;) got += readSync(d.fd, table, got, Math.min(1 << 26, table.length - got), d.start + got);
    closeSync(d.fd);
    const get = (i: number, name: string) => { const q = d.fields.get(name)!, o = i * d.size + q.at; return table.toString('latin1', o, o + q.len).trim(); };
    const [s, w, n, e] = worldBBox(reach), mx = (lon: number) => (lon / DEG) * R, my = (lat: number) => Math.log(Math.tan(Math.PI / 4 + lat / DEG / 2)) * R;
    const X0 = mx(w), X1 = mx(e), Y0 = my(s), Y1 = my(n), parts: FarPart[] = [], land = new Map<number, number[]>(), CELL = 150;
    for (let at = 100, i = 0; at < shp.byteLength; i++) {
      const len = dv.getInt32(at + 4, false) * 2, p = at + 8, type = dv.getInt32(p, true);
      at = p + len;
      if (type !== 15 && type !== 5) continue;
      const bx0 = dv.getFloat64(p + 4, true), by0 = dv.getFloat64(p + 12, true), bx1 = dv.getFloat64(p + 20, true), by1 = dv.getFloat64(p + 28, true);
      if (bx0 > X1 || by0 > Y1 || bx1 < X0 || by1 < Y0) continue;
      const [cx, cz] = merc((bx0 + bx1) / 2, (by0 + by1) / 2), elev = Number(get(i, 'SURF_ELEV'));
      if (elev > 60) { const key = Math.floor(cz / CELL) * 1000 + Math.floor(cx / CELL), l = land.get(key); if (l) l.push(elev); else land.set(key, [elev]); } // 0 means not measured
      const h = Number(get(i, 'AVG_HEIGHT'));
      if (!(h >= FAR_MIN)) continue;
      const count = dv.getInt32(p + 36, true), pts = dv.getInt32(p + 40, true), q = p + 44 + count * 4, rings: Ring[] = [];
      for (let k = 0; k < count; k++) {
        const a = dv.getInt32(p + 44 + k * 4, true), b = k + 1 < count ? dv.getInt32(p + 48 + k * 4, true) : pts, r: Ring = [];
        for (let j = a; j < b - 1; j++) { const [x, z] = merc(dv.getFloat64(q + j * 16, true), dv.getFloat64(q + j * 16 + 8, true)); r.push(Math.round(x * 100) / 100, Math.round(z * 100) / 100); }
        rings.push(r);
      }
      parts.push({ h: Math.round(h * 100) / 100, plan: /plan/i.test(get(i, 'BLDG_SRC')) || /plan/i.test(get(i, 'HEIGHT_SRC')), rings });
    }
    const ground = [...land].filter(([, l]) => l.length > 2).map(([key, l]): [number, number, number] => {
      const j = Math.round(key / 1000), i = key - j * 1000;
      return [(i + 0.5) * CELL, (j + 0.5) * CELL, Math.round(l.sort((a, b) => a - b)[l.length >> 1]! * 10) / 10];
    });
    return { parts, ground };
  });
}

// ------------------------------------------------------------------------------------------------ Esri file geodatabase

interface Field { name: string; type: number; nullable: boolean; geo?: { xo: number; yo: number; s: number; zo: number; zs: number } }

/** Enough of the .gdbtable format (as documented by the FileGDB reverse-engineering project) to read feature tables. */
function gdbTable(dir: string, id: number) {
  const nm = `a${id.toString(16).padStart(8, '0')}`, b = readFileSync(join(dir, `${nm}.gdbtable`)), x = readFileSync(join(dir, `${nm}.gdbtablx`));
  let p = Number(b.readBigInt64LE(32)) + 8; // skip section size and version
  const flags = b.readUInt32LE(p); p += 4;
  const nf = b.readInt16LE(p); p += 2;
  const str = () => { const n = b[p++]!, s = b.toString('utf16le', p, p + n * 2); p += n * 2; return s; };
  const vu = () => { let r = 0, m = 1, c; do { c = b[p++]!; r += (c & 127) * m; m *= 128; } while (c & 128); return r; };
  const f64 = () => { const v = b.readDoubleLE(p); p += 8; return v; };
  const fields: Field[] = [];
  for (let i = 0; i < nf; i++) {
    const name = str(); str(); // alias
    const type = b[p++]!, f: Field = { name, type, nullable: true };
    if (type === 6) { p += 2; f.nullable = false; } else if (type === 7) {
      p++; f.nullable = (b[p++]! & 1) !== 0;
      p += 2 + b.readInt16LE(p); // spatial reference text
      const mz = b[p++]!, xo = f64(), yo = f64(), s = f64();
      if (mz & 2) p += 16;
      const zo = mz & 4 ? f64() : 0, zs = mz & 4 ? f64() : 1;
      p += 8 + (mz & 2 ? 8 : 0) + (mz & 4 ? 8 : 0) + 32 + (flags & 0x80000000 ? 16 : 0) + (flags & 0x40000000 ? 16 : 0) + 1;
      p += 4 + b.readInt32LE(p) * 8;
      f.geo = { xo, yo, s, zo, zs };
    } else if (type === 4) { p += 4; const fl = b[p++]!; f.nullable = (fl & 1) !== 0; const l = vu(); if (fl & 4) p += l; } else if (type === 8 || type >= 10) { p++; f.nullable = (b[p++]! & 1) !== 0; } else { p++; const fl = b[p++]!; f.nullable = (fl & 1) !== 0; const l = b[p++]!; if (fl & 4) p += l; }
    fields.push(f);
  }
  const rows = x.readInt32LE(8), blocks = x.readInt32LE(4), so = x.readInt32LE(12), offs: { oid: number; at: number }[] = [];
  for (let i = 0; i < Math.min(rows, blocks * 1024); i++) { let v = 0; for (let k = so - 1; k >= 0; k--) v = v * 256 + x[16 + i * so + k]!; if (v) offs.push({ oid: i + 1, at: v }); }
  return { b, fields, offs };
}

type Cell = number | string | Uint8Array | null;
function* gdbRows(t: ReturnType<typeof gdbTable>): Generator<Record<string, Cell>> {
  const { b, fields } = t, nn = fields.filter((f) => f.nullable).length;
  for (const { oid, at } of t.offs) {
    let p = at + 4, bit = 0;
    const nulls = p, r: Record<string, Cell> = { oid };
    p += Math.ceil(nn / 8);
    const vu = () => { let v = 0, m = 1, c; do { c = b[p++]!; v += (c & 127) * m; m *= 128; } while (c & 128); return v; };
    for (const f of fields) {
      if (f.type === 6) continue;
      if (f.nullable) { const off = ((b[nulls + (bit >> 3)]! >> (bit & 7)) & 1) !== 0; bit++; if (off) { r[f.name] = null; continue; } }
      switch (f.type) {
        case 0: r[f.name] = b.readInt16LE(p); p += 2; break;
        case 1: r[f.name] = b.readInt32LE(p); p += 4; break;
        case 2: r[f.name] = b.readFloatLE(p); p += 4; break;
        case 3: case 5: r[f.name] = b.readDoubleLE(p); p += 8; break;
        case 4: case 12: { const l = vu(); r[f.name] = b.toString('utf8', p, p + l); p += l; break; }
        case 7: case 8: { const l = vu(); r[f.name] = b.subarray(p, p + l); p += l; break; }
        default: p += 16;
      }
    }
    yield r;
  }
}

/** One surface patch seen from above: outline(s) plus the plane y = ax + bz + c it lies in (heights above the building's ground). */
export interface Face { rings: Ring[]; a: number; b: number; c: number; lo: number; hi: number; area: number }
export interface Model {
  id: number; key: string;
  /** Detailed planning model, or an automatic one from aerial survey. */ detailed: boolean;
  faces: Face[];
  /** Where walls cross the plane two metres above ground: [x0,z0,x1,z1,…]. */ cut: number[];
  box: [number, number, number, number];
  /** Patches in the source, to recognise a model filed twice. */ parts: number;
}

/** Height at which the ground-floor plan is taken. */
const CUT = 2;

/** All 3-D models that touch the square plus `margin` metres. */
export function models2026(margin: number): Model[] {
  if (MONTREAL) return models(margin);
  const base = baseElevations(), dir = join(RAW, 'mp2026/3DMassingMultipatch_2026_WGS84.gdb'), out = new Map<string, Model>();
  const [x0, z0, x1, z1] = [WORLD.minX - margin, WORLD.minZ - margin, WORLD.maxX + margin, WORLD.maxZ + margin];
  // table 1 is the catalogue; the massing lives in one feature class per city map tile, downtown being 50G..51H
  for (const t of gdbRows(gdbTable(dir, 1))) {
    const name = String(t.Name); if (!name.startsWith('Multipatch_') || !TILES.test(name.slice(11))) continue;
    const table = gdbTable(dir, t.oid as number), f = table.fields.find((q) => q.geo)!, geo = f.geo!, shape = f.name;
    for (const r of gdbRows(table)) {
      const id = (r.buildingid as number | null) ?? 0, tile = String(r.tile ?? ''), source = String(r.source ?? ''), blob = r[shape] as Uint8Array | null;
      const key = [source, 'City', 'Geo'].map((q) => modelKey(q, tile, id)).find((q) => base.has(q));
      if (!blob) continue;
      if (!key) { // not in the shapefile: some rows pool several survey buildings, each standing on its own lowest point
        for (const [k, m] of readPatches(blob, geo, null, [x0, z0, x1, z1]).entries()) { const name = `X${tile}/${r.oid}.${k}`; out.set(name, { id, key: name, detailed: false, ...m }); }
        continue;
      }
      const m = readPatches(blob, geo, base.get(key)!, [x0, z0, x1, z1])[0];
      if (!m) continue;
      const seen = out.get(key);
      if (seen && seen.parts === m.parts) continue; // the same model filed twice
      const detailed = key.startsWith('C');
      if (seen) { seen.faces.push(...m.faces); seen.cut.push(...m.cut); seen.parts += m.parts; seen.detailed ||= detailed; for (let k = 0; k < 2; k++) { seen.box[k] = Math.min(seen.box[k]!, m.box[k]!); seen.box[k + 2] = Math.max(seen.box[k + 2]!, m.box[k + 2]!); } } else out.set(key, { id, key, detailed, ...m });
    }
  }
  return [...out.values()].sort((p, q) => p.id - q.id || (p.key < q.key ? -1 : 1));
}

/** Decodes one multipatch. With base = null the patches are sorted into connected solids that each get their own ground. */
function readPatches(buf: Uint8Array, g: NonNullable<Field['geo']>, base: number | null, win: readonly number[]): Pick<Model, 'faces' | 'cut' | 'box' | 'parts'>[] {
  let p = 0;
  const vu = () => { let r = 0, m = 1, c; do { c = buf[p++]!; r += (c & 127) * m; m *= 128; } while (c & 128); return r; };
  const vs = () => { let c = buf[p++]!, r = c & 63, m = 64; const neg = (c & 64) !== 0; while (c & 128) { c = buf[p++]!; r += (c & 127) * m; m *= 128; } return neg ? -r : r; };
  vu(); // geometry type: multipatch
  const n = vu();
  if (!n) return [];
  vu();
  const parts = vu();
  vu(); vu(); vu(); vu();
  const count: number[] = [], type: number[] = [];
  let used = 0;
  for (let i = 0; i < parts - 1; i++) { const c = vu(); count.push(c); used += c; }
  count.push(n - used);
  for (let i = 0; i < parts; i++) type.push(vu());
  const X = new Float64Array(n), Y = new Float64Array(n), Z = new Float64Array(n);
  let x = 0, y = 0, h = 0, x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < n; i++) {
    x += vs(); y += vs();
    const [wx, wz] = merc(x / g.s + g.xo, y / g.s + g.yo);
    X[i] = wx; Z[i] = wz;
    x0 = Math.min(x0, wx); x1 = Math.max(x1, wx); z0 = Math.min(z0, wz); z1 = Math.max(z1, wz);
  }
  if (x1 < win[0]! || x0 > win[2]! || z1 < win[1]! || z0 > win[3]!) return [];
  for (let i = 0; i < n; i++) { h += vs(); Y[i] = h / g.zs + g.zo - (base ?? 0); }

  // group the patches: one group normally, connected solids when the ground has to be guessed
  const first: number[] = [];
  for (let i = 0, k = 0; i < parts; k += count[i]!, i++) first.push(k);
  const root = Array.from({ length: parts }, (_, i) => (base === null ? i : 0));
  const find = (i: number): number => { while (root[i] !== i) i = root[i] = root[root[i]!]!; return i; };
  if (base === null) {
    const at = new Map<string, number>();
    for (let i = 0; i < parts; i++) for (let k = first[i]!; k < first[i]! + count[i]!; k++) {
      const key = `${Math.round(X[k]! * 20)},${Math.round(Z[k]! * 20)}`, o = at.get(key);
      if (o === undefined) at.set(key, i); else root[find(i)] = find(o);
    }
  }
  const groups = new Map<number, number[]>();
  for (let i = 0; i < parts; i++) { const r = find(i), l = groups.get(r); if (l) l.push(i); else groups.set(r, [i]); }

  const out: ReturnType<typeof readPatches> = [];
  for (const list of groups.values()) {
    let ground = Infinity;
    const box: Model['box'] = [Infinity, Infinity, -Infinity, -Infinity], faces: Face[] = [], cut: number[] = [];
    for (const i of list) for (let k = first[i]!; k < first[i]! + count[i]!; k++) { ground = Math.min(ground, Y[k]!); box[0] = Math.min(box[0], X[k]!); box[1] = Math.min(box[1], Z[k]!); box[2] = Math.max(box[2], X[k]!); box[3] = Math.max(box[3], Z[k]!); }
    if (base !== null) ground = 0;
    let last: Face | null = null;
    const face = (ids: number[], hole = false) => {
      let nx = 0, ny = 0, nz = 0, lo = Infinity, hi = -Infinity, cx = 0, cy = 0, cz = 0;
      const m = ids.length, i0 = ids[0]!, xs: number[] = [];
      for (let q = 0; q < m; q++) {
        const i = ids[q]!, j = ids[(q + 1) % m]!, ya = Y[i]! - ground, yb = Y[j]! - ground;
        nx += (ya - yb) * (Z[i]! + Z[j]! - 2 * Z[i0]!); ny += (Z[i]! - Z[j]!) * (X[i]! + X[j]! - 2 * X[i0]!); nz += (X[i]! - X[j]!) * (ya + yb - 2 * (Y[i0]! - ground));
        lo = Math.min(lo, ya); hi = Math.max(hi, ya);
        cx += X[i]!; cy += ya; cz += Z[i]!;
        if (ya > CUT !== yb > CUT) { const t = (CUT - ya) / (yb - ya); xs.push(X[i]! + (X[j]! - X[i]!) * t, Z[i]! + (Z[j]! - Z[i]!) * t); }
      }
      const L = Math.hypot(nx, ny, nz);
      for (let q = 0; q + 3 < xs.length; q += 4) cut.push(xs[q]!, xs[q + 1]!, xs[q + 2]!, xs[q + 3]!);
      if (L < 1e-9 || Math.abs(ny) / L < 0.06 || Math.abs(ny) / 2 < 2e-3 || hi < 0.6) { if (!hole) last = null; return; } // a wall, a speck or the ground slab
      const ring: Ring = [];
      for (const i of ids) ring.push(X[i]!, Z[i]!);
      if (hole) { if (last) { last.rings.push(ring); last.area -= Math.abs(ny) / 2; } return; }
      const a = -nx / ny, b = -nz / ny;
      last = { rings: [ring], a, b, c: cy / m - (a * cx + b * cz) / m, lo, hi, area: Math.abs(ny) / 2 };
      faces.push(last);
    };
    for (const i of list) {
      const k = first[i]!, c = count[i]!, t = type[i]!;
      if (t === 2 || t === 3) { if (c > 3) face(Array.from({ length: c - 1 }, (_, q) => k + q), t === 3); } else if (t === 6) for (let q = 0; q + 2 < c; q += 3) face([k + q, k + q + 1, k + q + 2]);
      else if (t === 1) for (let q = 1; q + 1 < c; q++) face([k, k + q, k + q + 1]);
      else if (t === 0) for (let q = 0; q + 2 < c; q++) face([k + q, k + q + 1, k + q + 2]);
    }
    if (faces.length) out.push({ faces, cut, box, parts: list.length });
  }
  return out;
}
