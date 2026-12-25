/** Bare ground from laser scans, HRDEM Mosaic, Natural Resources Canada: a point every 14 m, fetched once into data/raw/rise. For tools/data/rise.ts and tools/data/land.ts. */
import { existsSync, mkdirSync } from 'node:fs';
import { toLatLon, worldBBox } from '../../src/shared/geo-ref.ts';
import { SHEET } from '../../src/shared/sheets.ts';

// a big-endian or little-endian TIFF of 32-bit numbers, not packed, in tiles or strips
interface Ground { w: number; h: number; x: number; y: number; step: number; m: Float32Array }
const R = 6378137, mx = (lon: number) => (lon * Math.PI * R) / 180, my = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * R, STEP = 20;
function readTiff(buf: ArrayBuffer): { w: number; h: number; m: Float32Array } {
  const d = new DataView(buf), le = d.getUint16(0) === 0x4949; if (d.getUint16(2, le) !== 42) throw new Error('not a TIFF');
  const tag = new Map<number, number[]>(), dir = d.getUint32(4, le);
  for (let i = 0, n = d.getUint16(dir, le); i < n; i++) { const o = dir + 2 + i * 12, type = d.getUint16(o + 2, le), k = d.getUint32(o + 4, le), size = type === 3 ? 2 : type === 4 ? 4 : 0; if (!size || k > 1e6) continue; const at = size * k > 4 ? d.getUint32(o + 8, le) : o + 8; tag.set(d.getUint16(o, le), Array.from({ length: k }, (_, q) => (size === 2 ? d.getUint16(at + q * 2, le) : d.getUint32(at + q * 4, le)))); }
  const one = (t: number, or: number) => tag.get(t)?.[0] ?? or, w = one(256, 0), h = one(257, 0), tw = one(322, w), th = one(323, one(278, h)), from = tag.get(324) ?? tag.get(273)!; if (one(258, 0) !== 32 || one(339, 1) !== 3 || one(259, 1) !== 1 || !from) throw new Error('not the kind of TIFF that was asked for');
  const m = new Float32Array(w * h), cols = Math.ceil(w / tw); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m[y * w + x] = d.getFloat32(from[Math.floor(y / th) * cols + Math.floor(x / tw)]! + ((y % th) * tw + (x % tw)) * 4, le);
  return { w, h, m };
}
async function ground(): Promise<Ground> {
  const [s, w, n, e] = worldBBox(SHEET.id === 'montreal' ? 1400 : 500), x0 = Math.floor(mx(w) / STEP) * STEP, y0 = Math.floor(my(s) / STEP) * STEP, x1 = Math.ceil(mx(e) / STEP) * STEP, y1 = Math.ceil(my(n) / STEP) * STEP, dir = Bun.fileURLToPath(new URL('../../data/raw/rise/', import.meta.url)), file = `${dir}ground-${SHEET.id}-${x0}-${y0}-${x1}-${y1}.tif`;
  if (!existsSync(file)) {
    const ask = { service: 'WCS', version: '1.1.1', request: 'GetCoverage', identifier: 'dtm', format: 'image/geotiff', BoundingBox: `${x0},${y0},${x1},${y1},urn:ogc:def:crs:EPSG::3857`, GridBaseCRS: 'urn:ogc:def:crs:EPSG::3857', GridOffsets: `${STEP},-${STEP}` };
    const r = await fetch(`https://datacube.services.geo.ca/wrapper/ogc/elevation-hrdem-mosaic?${Object.entries(ask).map(([k, v]) => `${k}=${v}`).join('&')}`); if (!r.ok || !/tiff/.test(r.headers.get('content-type') ?? '')) throw new Error(`no ground heights: HTTP ${r.status}`);
    mkdirSync(dir, { recursive: true }); await Bun.write(file, await r.arrayBuffer());
  }
  return { ...readTiff(await Bun.file(file).arrayBuffer()), x: x0, y: y1, step: STEP };
}
const G = await ground();
/** Height of the ground above the sea, or NaN where nobody has measured it. */
export function groundAt(x: number, z: number): number {
  const [lat, lon] = toLatLon(x, z), u = (mx(lon) - G.x) / G.step - 0.5, v = (G.y - my(lat)) / G.step - 0.5, i = Math.floor(u), j = Math.floor(v); if (i < 0 || j < 0 || i >= G.w - 1 || j >= G.h - 1) return NaN;
  const [a, b, c, d] = [0, 1, G.w, G.w + 1].map((k) => G.m[j * G.w + i + k]!) as [number, number, number, number]; if (Math.min(a, b, c, d) < -100) return NaN;
  const p = u - i, q = v - j; return (a * (1 - p) + b * p) * (1 - q) + (c * (1 - p) + d * p) * q;
}
