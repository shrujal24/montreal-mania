/**
 * Reads the City's land cover map of 2018 (made from satellite pictures and laser heights; Open Government Licence – Toronto) out of its ESRI file geodatabase.
 * Classes: 1 tree, 2 grass, 3 bare ground, 4 water, 5 building, 6 road, 7 other paved ground, 8 shrub; 0 = not mapped.
 */
import { closeSync, fstatSync, openSync, readFileSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { toLatLon } from '../../src/shared/geo-ref.ts';
import { SHEET } from '../../src/shared/sheets.ts';
import { transverse, type Frame } from './region-frame.ts';

interface Field { name: string; type: number; nullable: boolean; x0: number; y0: number; scale: number }
/** One table of a file geodatabase, version 10. The format is not published; see https://github.com/rouault/dump_gdbtable/wiki/FGDB-Spec. */
class Table {
  private readonly fd: number; readonly fields: Field[] = []; readonly offsets: number[] = [];
  constructor(path: string) {
    this.fd = openSync(`${path}.gdbtable`, 'r'); const at = Number(this.read(0, 40).readBigInt64LE(32)), b = this.read(at + 4, this.read(at, 4).readInt32LE(0)), geometry = b.readUInt32LE(4), n = b.readInt16LE(8); let o = 10; const text = () => { const c = b[o]!, s = b.toString('utf16le', o + 1, o + 1 + c * 2); o += 1 + c * 2; return s; };
    for (let i = 0; i < n; i++) {
      const name = text(); text(); const type = b[o++]!, f: Field = { name, type, nullable: false, x0: 0, y0: 0, scale: 1 }; this.fields.push(f);
      if (type === 6) o += 2;
      else if (type === 7) { f.nullable = !!(b[o + 1]! & 1); o += 4 + b.readInt16LE(o + 2); const has = b[o++]!, m = has & 2 ? 1 : 0, z = has & 4 ? 1 : 0; f.x0 = b.readDoubleLE(o); f.y0 = b.readDoubleLE(o + 8); f.scale = b.readDoubleLE(o + 16); o += 24 + 24 * (m + z) + 40 + (geometry & 0x80000000 ? 16 : 0) + (geometry & 0x40000000 ? 16 : 0) + 1; o += 4 + b.readInt32LE(o) * 8; }
      else if (type === 4) { f.nullable = !!(b[o + 4]! & 1); o += 5; let l = 0; for (let s = 0; ; s += 7) { const v = b[o++]!; l |= (v & 127) << s; if (v < 128) break; } o += l; }
      else { f.nullable = !!(b[o + 1]! & 1); o += 2; if (type < 8) o += 1 + b[o]!; }
    }
    const fx = openSync(`${path}.gdbtablx`, 'r'), x = Buffer.alloc(fstatSync(fx).size); readSync(fx, x, 0, x.length, 0); closeSync(fx); const w = x.readInt32LE(12); for (let i = 0; i < Math.min(x.readInt32LE(4) * 1024, x.readInt32LE(8)); i++) { const v = x.readUIntLE(16 + i * w, w); if (v) this.offsets.push(v); }
  }
  private read(at: number, n: number): Buffer { const b = Buffer.alloc(n); for (let g = 0; g < n;) { const k = readSync(this.fd, b, g, n - g, at + g); if (!k) break; g += k; } return b; }
  /** The whole numbers and the shape of a row. */
  row(i: number): { num: Record<string, number>; shape: Buffer | null; field: Field } {
    const at = this.offsets[i]!, b = this.read(at + 4, this.read(at, 4).readInt32LE(0)), nul = this.fields.filter((f) => f.nullable), num: Record<string, number> = {}; let o = Math.ceil(nul.length / 8), shape: Buffer | null = null; const vu = () => { let l = 0; for (let s = 1; ; s *= 128) { const v = b[o++]!; l += (v & 127) * s; if (v < 128) return l; } };
    for (const f of this.fields) { if (f.type === 6) continue; const k = nul.indexOf(f); if (k >= 0 && b[k >> 3]! & (1 << (k & 7))) continue; if (f.type === 0) { num[f.name] = b.readInt16LE(o); o += 2; } else if (f.type === 1) { num[f.name] = b.readInt32LE(o); o += 4; } else if (f.type === 2) o += 4; else if (f.type === 3 || f.type === 5) o += 8; else if (f.type === 10 || f.type === 11) o += 16; else { const l = vu(); if (f.type === 7) shape = b.subarray(o, o + l); o += l; } }
    return { num, shape, field: this.fields.find((f) => f.type === 7)! };
  }
}

/** World metres to the City's own grid (MTM zone 10, NAD 83). */
const mtm = (x: number, z: number): [number, number] => { const [la, lo] = toLatLon(x, z); return transverse(la, lo, -79.5, 0.9999, 304800); };
/** The way back as a cubic in both directions, good to a centimetre over 30 km. */
const back = (() => {
  const E0 = 314000, N0 = 4838000, S = 20000, basis = (e: number, n: number) => { const u = (e - E0) / S, v = (n - N0) / S; return [1, u, v, u * u, u * v, v * v, u * u * u, u * u * v, u * v * v, v * v * v]; }, M = Array.from({ length: 10 }, () => new Float64Array(12));
  for (let i = -8; i <= 8; i++) for (let j = -8; j <= 8; j++) { const x = i * 2500, z = -4000 + j * 2500, [e, n] = mtm(x, z), b = basis(e, n); for (let r = 0; r < 10; r++) { for (let c = 0; c < 10; c++) M[r]![c]! += b[r]! * b[c]!; M[r]![10]! += b[r]! * x; M[r]![11]! += b[r]! * z; } }
  for (let p = 0; p < 10; p++) { let q = p; for (let r = p; r < 10; r++) if (Math.abs(M[r]![p]!) > Math.abs(M[q]![p]!)) q = r; [M[p], M[q]] = [M[q]!, M[p]!]; for (let r = 0; r < 10; r++) if (r !== p) { const k = M[r]![p]! / M[p]![p]!; for (let c = p; c < 12; c++) M[r]![c]! -= k * M[p]![c]!; } }
  const a = M.map((r, i) => r[10]! / r[i]!), b = M.map((r, i) => r[11]! / r[i]!);
  return (e: number, n: number, out: Float64Array) => { const u = (e - E0) / S, v = (n - N0) / S, f = (k: number[]) => k[0]! + u * (k[1]! + u * (k[3]! + u * k[6]! + v * k[7]!) + v * (k[4]! + v * k[8]!)) + v * (k[2]! + v * (k[5]! + v * k[9]!)); out[0] = f(a); out[1] = f(b); };
})();

/** Paints the class of the ground into a picture, sampled at the middle of its pixels. */
/** Montréal: trees from the City's canopy map, grass from OpenStreetMap, put together by tools/montreal/canopy.py. */
function coverMontreal(raw: string, f: Frame): Uint8Array {
  const dir = join(raw, '../montreal'), g = JSON.parse(readFileSync(join(dir, 'cover.json'), 'utf8')) as Frame, c = readFileSync(join(dir, 'cover.bin')), out = new Uint8Array(f.w * f.h);
  for (let j = 0; j < f.h; j++) { const v = Math.floor((f.z0 + (j + 0.5) * f.cell - g.z0) / g.cell); if (v < 0 || v >= g.h) continue; for (let i = 0; i < f.w; i++) { const u = Math.floor((f.x0 + (i + 0.5) * f.cell - g.x0) / g.cell); if (u >= 0 && u < g.w) out[j * f.w + i] = c[v * g.w + u]!; } } return out;
}
export function landCover(raw: string, f: Frame): Uint8Array {
  if (SHEET.id === 'montreal') return coverMontreal(raw, f);
  const t = new Table(join(raw, 'landcover/LandCover2018.gdb/a00000034')), out = new Uint8Array(f.w * f.h), x1 = f.x0 + f.w * f.cell, z1 = f.z0 + f.h * f.cell, w = new Float64Array(2);
  for (let i = 0; i < t.offsets.length; i++) {
    const { num, shape: b, field } = t.row(i), cls = num.gridcode ?? 0; if (!b || !cls) continue; let o = 0; const vu = () => { let l = 0; for (let s = 1; ; s *= 128) { const v = b[o++]!; l += (v & 127) * s; if (v < 128) return l; } }, vs = () => { let v = b[o++]!; const neg = v & 64; let l = v & 63; for (let s = 64; v & 128; s *= 128) { v = b[o++]!; l += (v & 127) * s; } return neg ? -l : l; };
    const kind = vu(), n = vu(); if (!n) continue; const parts = vu(); if (kind & 0x20000000) vu(); const e0 = vu() / field.scale + field.x0, n0 = vu() / field.scale + field.y0, e1 = e0 + vu() / field.scale, n1 = n0 + vu() / field.scale; let a = 1e9, c = -1e9, d = 1e9, e = -1e9; for (const [p, q] of [[e0, n0], [e1, n0], [e1, n1], [e0, n1]] as const) { back(p, q, w); a = Math.min(a, w[0]!); c = Math.max(c, w[0]!); d = Math.min(d, w[1]!); e = Math.max(e, w[1]!); } if (a > x1 || c < f.x0 || d > z1 || e < f.z0) continue;
    const sizes: number[] = []; let left = n; for (let k = 0; k < parts - 1; k++) { const m = vu(); sizes.push(m); left -= m; } sizes.push(left); const px = new Float64Array(n), pz = new Float64Array(n); let ex = 0, ny = 0; for (let k = 0; k < n; k++) { ex += vs(); ny += vs(); back(ex / field.scale + field.x0, ny / field.scale + field.y0, w); px[k] = (w[0]! - f.x0) / f.cell - 0.5; pz[k] = (w[1]! - f.z0) / f.cell - 0.5; }
    // crossings of every row of pixels with all edges, then the stretches between them
    const j0 = Math.max(0, Math.floor((d - f.z0) / f.cell) - 1), j1 = Math.min(f.h - 1, Math.ceil((e - f.z0) / f.cell) + 1), many = new Uint32Array(j1 - j0 + 3), run = (each: (row: number, x: number) => void) => { for (let s = 0, k = 0; s < sizes.length; k += sizes[s]!, s++) for (let q = 0, m = sizes[s]!; q < m; q++) { const p0 = k + q, p1 = k + (q + 1 === m ? 0 : q + 1), za = pz[p0]!, zb = pz[p1]!; if (za === zb) continue; const lo = Math.max(j0, Math.ceil(Math.min(za, zb))), hi = Math.min(j1, Math.ceil(Math.max(za, zb)) - 1); for (let j = lo; j <= hi; j++) each(j - j0, px[p0]! + ((j - za) * (px[p1]! - px[p0]!)) / (zb - za)); } };
    run((r) => { many[r + 2]!++; }); for (let k = 2; k < many.length; k++) many[k]! += many[k - 1]!; const xs = new Float32Array(many[many.length - 1]!); run((r, x) => { xs[many[r + 1]!++] = x; });
    for (let j = j0; j <= j1; j++) { const s = xs.subarray(many[j - j0]!, many[j - j0 + 1]!).sort(); for (let q = 0; q + 1 < s.length; q += 2) { const u = Math.max(0, Math.ceil(s[q]!)), v = Math.min(f.w - 1, Math.ceil(s[q + 1]!) - 1); if (v >= u) out.fill(cls, j * f.w + u, j * f.w + v + 1); } }
  }
  return out;
}
