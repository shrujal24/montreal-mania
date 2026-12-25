/**
 * The land around the harbour: islands, airport, port lands, beaches, and the ground of the city beyond the modelled square.
 * Outlines are exact; colours come from a land-cover picture (landmaps.ts); what stands on it is in wood.ts and works.ts.
 */
import { ask } from '../../shared/ask.ts';
import { rest } from '../../shared/breathe.ts';
import * as pc from 'playcanvas';
import earcut from 'earcut';
import { LAKE_Y, WORLD } from '../../shared/geo-ref.ts';
import type { EnvState } from '../../shared/env.ts';
import type { Renderer } from '../renderer.ts';
import { filled, letGo, registerChunk, spent, tex2D } from '../gpu.ts';
import { rawMesh, wgslMaterial } from '../material.ts';
import { Homes } from './homes.ts';
import { FINE, loadLandMaps, TOWN, WIDE, type LandMap, type LandMaps } from './landmaps.ts';
import { Ways, type WaysFile } from './ways.ts';
import { Wood } from './wood.ts';
import { Boats } from './boats.ts';
import type { Wakes } from './wakes.ts';
import { at } from '../../shared/at.ts';
import { cutToLand } from '../../shared/rise.ts';
import { DOWNTOWN, SHEET } from '../../shared/sheets.ts';
import type { Sea } from './waves.ts';
import { Works } from './works.ts';
import surfaceSrc from './surface.wgsl' with { type: 'text' };
import landSrc from './land.wgsl' with { type: 'text' };
import { LEAN } from '../../shared/device.ts';

/** Just above the lawns of the street data, so that it does not matter whether they reach out here. */
export const LAND_Y = 0.16;
/** The street data is complete up to this far outside the square. */
const RIM = 60, HOLE = [WORLD.minX - RIM, SHEET.minZ - RIM, WORLD.maxX + RIM, WORLD.maxZ + RIM];

/** public/data/harbour.json; lengths in decimetres. */
export interface HarbourFile {
  land: { p: number[]; /** kind of bank at each corner, see BANKS */ bank: string }[];
  /** kind, height, first corner, further corners relative to the first */ buildings: number[][];
  trees: number[]; lamps: number[]; /** width, then points */ piers: number[][]; decks: number[][]; runways: { name: string; width: number; pts: number[] }[]; taxi: number[][];
  /** where the nose wheel stops, heading in degrees */ stands: number[][]; small: number[]; /** x, z, 1 = marks a channel */ buoys: number[]; moorings: number[];
  /** surface (asphalt, paved path, boardwalk, gravel), width, first point, then steps */ lanes: number[][];
}

/** Section through the bank: metres out from the edge, height. None, sea wall, piled rock, beach. */
const BANKS: [number, number][][] = [
  [[0, LAND_Y], [0, LAND_Y], [0, LAND_Y], [0, LAND_Y], [0, LAND_Y]],
  [[0, LAND_Y], [0.02, LAND_Y], [0.08, -0.5], [0.16, -1.5], [0.25, -2.6]],
  [[0, LAND_Y], [0.9, LAND_Y - 0.12], [2.3, -0.7], [4.1, -1.6], [6.8, -2.6]],
  [[0, LAND_Y], [3, LAND_Y - 0.12], [10, -0.95], [18, -1.6], [32, -2.4]],
];

/** Where the land of the square ends in the west and this one begins. */
const EDGE_X = -1440;
/** What the railway's cut takes out of the land beyond that line: outlines that begin and end on it. */
const cut: [number, number][][] = [];
/** Call before the land is made, with the open pieces of the cut (`decks` of streets.json). */
export function openLand(pieces: readonly { poly: { outer: number[] } }[]): void {
  cut.length = 0;
  for (const { poly: { outer: r } } of pieces) {
    const o: [number, number][] = [], n = r.length / 2; for (let i = 0; i < n; i++) { const j = (i + 1) % n, ax = r[i * 2]!, az = r[i * 2 + 1]!, bx = r[j * 2]!, bz = r[j * 2 + 1]!, a = ax <= EDGE_X, b = bx <= EDGE_X; if (a) o.push([ax, az]); if (a !== b) o.push([EDGE_X, az + ((bz - az) * (EDGE_X - ax)) / (bx - ax)]); }
    const on = (q: [number, number]) => Math.abs(q[0] - EDGE_X) < 1e-6, i = o.findIndex((q, k) => on(q) && on(o[(k + 1) % o.length]!)); if (o.length > 3 && i >= 0) cut.push([...o.slice(i + 1), ...o.slice(0, i + 1)]);
  }
}
/** The outline with a notch where the cut leaves the square; the corners of the notch are ordinary ground without a bank. */
function notched(l: HarbourFile['land'][number]): HarbourFile['land'][number] {
  let { p, bank } = l;
  for (const c of cut) for (let i = 0, n = p.length / 2; i < n; i++) {
    const j = (i + 1) % n, az = p[i * 2 + 1]! / 10, bz = p[j * 2 + 1]! / 10, z0 = c[0]![1], z1 = c.at(-1)![1]; if (Math.abs(p[i * 2]! / 10 - EDGE_X) > 0.3 || Math.abs(p[j * 2]! / 10 - EDGE_X) > 0.3 || Math.min(az, bz) > Math.min(z0, z1) || Math.max(az, bz) < Math.max(z0, z1)) continue;
    const way = bz > az === z1 > z0 ? c : c.slice().reverse(); p = [...p.slice(0, (i + 1) * 2), ...way.flatMap(([x, z]) => [Math.round(x * 10), Math.round(z * 10)]), ...p.slice((i + 1) * 2)]; bank = bank.slice(0, i + 1) + '0'.repeat(way.length) + bank.slice(i + 1); break;
  }
  return { p, bank };
}

function ground(file: HarbourFile): { v: Float32Array; idx: Uint32Array } {
  const v: number[] = [], idx: number[] = [];
  for (const land of file.land) {
    const { p, bank } = notched(land), n = p.length / 2, at = (i: number) => [p[((i + n) % n) * 2]! / 10, p[((i + n) % n) * 2 + 1]! / 10] as const, base = v.length / 5, flat: number[] = [];
    for (let i = 0; i < n; i++) { const [x, z] = at(i); v.push(x, LAND_Y, z, 0, 0); flat.push(x, z); }
    for (const t of earcut(flat, undefined, 2)) idx.push(base + t);
    // the bank: a strip that follows the edge and leans outwards
    const rows = 5, first = v.length / 5;
    for (let i = 0; i < n; i++) {
      const [x, z] = at(i), [ax, az] = at(i - 1), [bx, bz] = at(i + 1), l0 = Math.hypot(x - ax, z - az) || 1, l1 = Math.hypot(bx - x, bz - z) || 1;
      const n0x = -(z - az) / l0, n0z = (x - ax) / l0, n1x = -(bz - z) / l1, n1z = (bx - x) / l1; let nx = n0x + n1x, nz = n0z + n1z; const q = nx * nx + nz * nz, m = q > 0.05 ? Math.min(2 / q, 1.6) : 0; nx *= m; nz *= m;
      const kind = Number(bank[i]); for (const [out, y] of BANKS[kind]!) v.push(x + nx * out, y, z + nz * out, out, kind);
    }
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; if (bank[i] === '0' && bank[j] === '0') continue; for (let r = 1; r < rows; r++) { const a = first + i * rows + r - 1, b = first + j * rows + r - 1; idx.push(a, b, a + 1, b, b + 1, a + 1); } }
  }
  // lanes: mitred strips a finger's breadth above the lawn, one level per surface so that crossings never flicker
  for (const l of file.lanes) {
    const kind = l[0]!, w = l[1]! / 20, y = LAND_Y + 0.022 + [0.012, 0.006, 0.018, 0][kind]!, p: number[] = []; let x = l[2]!, z = l[3]!; p.push(x / 10, z / 10); for (let i = 4; i < l.length; i += 2) { x += l[i]!; z += l[i + 1]!; p.push(x / 10, z / 10); }
    const n = p.length / 2, base = v.length / 5; if (n < 2) continue; let run = 0;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx0 = p[i * 2]! - p[a * 2]!, dz0 = p[i * 2 + 1]! - p[a * 2 + 1]!, dx1 = p[b * 2]! - p[i * 2]!, dz1 = p[b * 2 + 1]! - p[i * 2 + 1]!, l0 = Math.hypot(dx0, dz0) || 1, l1 = Math.hypot(dx1, dz1) || 1; let nx = i ? -dz0 / l0 : 0, nz = i ? dx0 / l0 : 0; if (i < n - 1) { nx += -dz1 / l1; nz += dx1 / l1; } const q = nx * nx + nz * nz, m = (i && i < n - 1 ? Math.min(2 / Math.max(q, 0.1), 1.8) : 1) * w; run += i ? l0 : 0;
      v.push(p[i * 2]! + nx * m, y, p[i * 2 + 1]! + nz * m, run, 10 + kind, p[i * 2]! - nx * m, y, p[i * 2 + 1]! - nz * m, run, 10 + kind); if (i) { const g = base + i * 2; idx.push(g - 2, g - 1, g, g, g - 1, g + 1); }
    }
  }
  // where one can walk right up to it, the step from the streets up to this ground: it shows what lies behind
  if (SHEET.north) { const b = v.length / 5, z = HOLE[1]!, n = Math.ceil((HOLE[2]! - HOLE[0]!) / 40); for (let i = 0; i <= n; i++) { const x = HOLE[0]! + ((HOLE[2]! - HOLE[0]!) * i) / n; v.push(x, -0.12, z, 0, 0, x, LAND_Y + 0.004, z, 0, 0); if (i) { const k = b + i * 2; idx.push(k - 2, k, k + 1, k - 2, k + 1, k - 1); } } }
  return { v: new Float32Array(v), idx: new Uint32Array(idx) };
}

registerChunk('shoreline', `const LAKE_Y: f32 = ${LAKE_Y};\nconst LAND_Y: f32 = ${LAND_Y};`); registerChunk('surface', `#include "shoreline"\n${surfaceSrc}`);

/** What the land is made of, before any of it is on the graphics chip. */
export interface LandFiles { file: HarbourFile; lines: WaysFile | null; maps: LandMaps }
/** Fetches and prepares it, most of it in a worker. Takes about as long as the city needs to be built, so ask for it early. */
export async function fetchLand(): Promise<LandFiles> {
  const small = (m: LandMap): LandMap => ({ w: m.w >> 1, h: m.h >> 1, cover: halved(m.cover, m.w, m.h), use: halved(m.use, m.uw, m.uh), uw: m.uw >> 1, uh: m.uh >> 1 });
  const [file, lines] = await Promise.all([ask(at('/data/harbour.json')).then((q) => { if (!q.ok) throw new Error(`harbour.json: ${q.status}`); return q.json() as Promise<HarbourFile>; }), ask(at('/data/ways.json')).then((q) => (q.ok ? (q.json() as Promise<WaysFile>) : null)).catch(() => null)]);
  const maps = await loadLandMaps(at('/data/harbour.png'), file.trees, file.lamps, file.buildings, lines, HOLE, 512); if (!LEAN) return { file, lines, maps };
  // phones make the pictures smaller as soon as they come, not when the lake is laid out, seconds later
  const wide = small(maps.wide); await rest(); const fine = small(maps.fine); await rest(); if (maps.town) maps.town.plan = halved(maps.town.plan, TOWN[3], TOWN[4]); return { file, lines, maps: { ...maps, wide, fine } };
}

const HALF = LEAN ? 2 : 1;
/** The same picture with half as many pixels along each edge, for phones. Four bytes a pixel, even sizes. */
function halved(px: Uint8Array, w: number, h: number): Uint8Array {
  const a = w >> 1, b = h >> 1, out = new Uint8Array(a * b * 4), row = w * 4; let o = 0;
  for (let j = 0; j < b; j++) for (let i = 0, p = j * 2 * row; i < a; i++, p += 8) for (let c = p; c < p + 4; c++) out[o++] = (px[c]! + px[c + 4]! + px[c + row]! + px[c + row + 4]! + 2) >> 2;
  return out;
}

export class Land {
  /** Settles when everything is in place. */ readonly ready: Promise<void>;
  private readonly parts: pc.MeshInstance[] = []; private homes: Homes | null = null; private ways: Ways | null = null; private wood: Wood | null = null; private works: Works | null = null; private boats: Boats | null = null;

  /** `noise`: tiling, mipmapped, four different noises. */
  constructor(private readonly device: pc.GraphicsDevice, private readonly r: Renderer, private readonly noise: pc.Texture, private readonly sea: Sea, private readonly wakes: Wakes, private readonly calm: (x: number, z: number) => number, files: Promise<LandFiles>) {
    this.ready = this.load(files).catch((e) => { console.warn('no land around the harbour:', e); });
  }

  update(env: EnvState, dt: number, cam: { x: number; y: number; z: number }, water: boolean): void { this.ways?.update(env.hour, dt); this.homes?.update(cam, this.r.planes, this.r.veil); this.wood?.update(cam, this.r.planes); this.works?.update(env, dt, env.time, cam, this.r.planes); this.boats?.update(env, dt, cam, this.r.planes, water); }

  private async load(files: Promise<LandFiles>): Promise<void> {
    const { file, lines, maps } = await files, t0 = performance.now(), { device, r } = this;
    const tex = (name: string, w: number, h: number, px: Uint8Array) => { const o = { mips: true, aniso: 8 }, F = pc.PIXELFORMAT_RGBA8; if (px.length === w * h * 4) { const t = filled(device, name, w, h, F, px, o); spent(px); return t; } const t = tex2D(device, name, w, h, F, o); (t.lock() as Uint8Array).set(px); t.unlock(); return letGo(t); };
    const box = (b: readonly number[]) => [b[0]!, b[1]!, 1 / (b[2]! * b[3]!), 1 / (b[2]! * b[4]!)], pair = (n: string, m: LandMap) => ({ [`cover${n}`]: tex(`cover${n}`, m.w, m.h, m.cover), [`use${n}`]: tex(`use${n}`, m.uw, m.uh, m.use) });
    const { town } = maps, plan = town ? { plan: tex('plan', TOWN[3] / HALF, TOWN[4] / HALF, town.plan), planBox: box(TOWN) } : { plan: tex('plan', 1, 1, new Uint8Array(4)), planBox: [0, 0, 0, 0] };
    const bind: Record<string, unknown> = { ...plan, frame: r.frame.buffer, ...pair('Wide', maps.wide), ...pair('Fine', maps.fine), wideBox: box(WIDE), fineBox: box(FINE), leafNoise: this.noise, skyMap: r.sky.map };
    await rest(); const mat = wgslMaterial('Land', landSrc, { attributes: { aPos: pc.SEMANTIC_POSITION, aBank: pc.SEMANTIC_TEXCOORD0 }, cull: pc.CULLFACE_NONE }); for (const k in bind) mat.setParameter(k, bind[k] as any);
    await rest(); const made = ground(file); await rest(); const g = cutToLand(made.v, 5, made.idx), mesh = rawMesh(device, g.v, [{ semantic: pc.SEMANTIC_POSITION, components: 3 }, { semantic: pc.SEMANTIC_TEXCOORD0, components: 2 }], g.v.length / 5, g.idx, [-7e4, -3, -7e4], [7e4, 1, 7e4]);
    const mi = new pc.MeshInstance(mesh, mat, new pc.GraphNode('Land')); mi.cull = false; mi.drawBucket = 250; this.parts.push(mi); // late: most of it lies behind the city
    await rest(); if (town) { this.homes = new Homes(device, town, { ...plan, frame: r.frame.buffer, leafNoise: this.noise, skyMap: r.sky.map }); this.parts.push(this.homes.mesh); }
    await rest(); if (town && lines) this.parts.push((this.ways = new Ways(device, lines, LAND_Y, { ...plan, frame: r.frame.buffer, leafNoise: this.noise, skyMap: r.sky.map })).mesh);
    await rest(); this.wood = new Wood(device, maps, r.frame.buffer, this.noise); this.parts.push(this.wood.plain, this.wood.near);
    await rest(); this.works = new Works(device, file, LAND_Y, { frame: r.frame.buffer, leafNoise: this.noise }, maps.lamps); this.parts.push(...this.works.parts);
    await rest(); if (DOWNTOWN) { this.boats = new Boats(device, { frame: r.frame.buffer, leafNoise: this.noise }, this.sea, this.wakes, this.calm); this.parts.push(...this.boats.parts); } // (their courses run between its quays)
    r.gLayer.addMeshInstances(this.parts, true);
    console.info(`land: ${(g.idx.length / 3) | 0} triangles, ${maps.trees.length / 4} trees in ${maps.groves.length} groves, ${(town?.boxes.length ?? 0) / 4} boxes of houses, ${Math.round(performance.now() - t0)} ms on the main thread`);
  }
}
