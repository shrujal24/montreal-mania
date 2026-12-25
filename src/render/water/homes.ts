/**
 * The town around the modelled square: tens of thousands of houses, shops and halls as boxes with roofs, each four words long.
 * The shader builds the walls and slopes that face the viewer, and draws bricks, windows, doors and shingles on them.
 */
import { boxOf, type Box, type Veil } from '../veil.ts';
import * as pc from 'playcanvas';
import { registerChunk, storage, upload } from '../gpu.ts';
import { wgslMaterial } from '../material.ts';
import { AROUND } from '../../shared/around.ts';
import { BOXES, type Town, type TownCell } from './landmaps.ts';
import homesSrc from './homes.wgsl' with { type: 'text' };
import townSrc from './town.wgsl' with { type: 'text' };

registerChunk('town', townSrc);

const BATCH = 32, CORNERS = 22;
/** How far away large buildings, houses, their wings, and chimneys, porches and parked cars are drawn, in metres. */
const REACH = [AROUND.reach, 3400, 1500, 600] as const;
/** Triangles of one box: end wall, both gables or hips, side wall, two slopes. */
const TRIS = [0, 1, 2, 0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 10, 12, 13, 14, 15, 16, 14, 16, 17, 18, 19, 20, 18, 20, 21];

const SIZES = `const REACH = array<f32, ${REACH.length}>(${REACH.map((r) => r.toFixed(1)).join(', ')});
struct Home { c: vec2f, h: vec2f, axis: vec2f, eaves: f32, rise: f32, roof: u32, front: u32, kind: u32, tone: u32, seed: u32, own: u32 }
/** kind: 0 house, 1 shop, 2 flats, 3 hall, 4 shed, 5 chimney, 6 roof unit, 7 porch, 8 car, 9 its cabin; roof: 0 flat, 1 gable, 2 hip, 3 leaning; ridges run along the axis. */
fn home(b: vec4u) -> Home { let a = f32(b.y >> 24u) * PI / 256.0; let g = vec2f(f32(b.x & 0xffffu), f32(b.x >> 16u)); return Home(select(g / ${BOXES[2].toFixed(1)} + vec2f(${BOXES[0].toFixed(1)}, ${BOXES[1].toFixed(1)}), g / ${BOXES[5].toFixed(1)} + vec2f(${BOXES[3].toFixed(1)}, ${BOXES[4].toFixed(1)}), b.z >> 31u == 1u), vec2f(f32(b.y & 0xfffu), f32((b.y >> 12u) & 0xfffu)) * 0.05, vec2f(cos(a), sin(a)), f32(b.z & 0xfffu) * 0.1, f32((b.z >> 12u) & 0x7fu) * 0.1, (b.z >> 19u) & 3u, (b.z >> 21u) & 3u, (b.z >> 23u) & 15u, (b.z >> 27u) & 7u, b.w & 0xffffu, b.w >> 16u); }
fn carPaint(h: u32) -> vec3f { let r = hash1(h, 21u); return select(select(select(select(select(vec3f(0.012, 0.030, 0.085), vec3f(0.20, 0.012, 0.012), r < 0.93), vec3f(0.055, 0.058, 0.062), r < 0.86), vec3f(0.30, 0.31, 0.32), r < 0.66), vec3f(0.62, 0.62, 0.61), r < 0.46), vec3f(0.012, 0.013, 0.014), r < 0.23); }`;

export const HOMES_WGSL = homesSrc.replaceAll('/*SIZES*/', SIZES);

export class Homes {
  readonly mesh: pc.MeshInstance; private readonly mat: pc.ShaderMaterial;
  private readonly batches: Uint32Array; private readonly buf: pc.StorageBuffer; private readonly order: { d: number; c: TownCell }[];

  constructor(device: pc.GraphicsDevice, town: Town, bind: Record<string, unknown>) {
    const m = (this.mat = wgslMaterial('Homes', HOMES_WGSL, { attributes: { aCorner: pc.SEMANTIC_POSITION }, cull: pc.CULLFACE_NONE })); for (const k in bind) m.setParameter(k, bind[k] as any); m.setParameter('boxes', storage(device, town.boxes) as any);
    this.order = town.cells.map((c) => ({ d: 0, c })); this.batches = new Uint32Array(2 * town.cells.reduce((n, c) => n + c.many.reduce((q, v) => q + Math.ceil(v / BATCH), 0), 0) + 2); this.buf = storage(device, this.batches); m.setParameter('batches', this.buf as any);
    const p = new Float32Array(BATCH * CORNERS * 2), idx = new Uint16Array(BATCH * TRIS.length); for (let i = 0; i < BATCH; i++) { for (let k = 0; k < CORNERS; k++) p.set([k, i], (i * CORNERS + k) * 2); idx.set(TRIS.map((v) => v + i * CORNERS), i * TRIS.length); }
    const mesh = new pc.Mesh(device); mesh.setVertexStream(pc.SEMANTIC_POSITION, p, 2); mesh.setIndices(idx); mesh.update(pc.PRIMITIVE_TRIANGLES, false); mesh.aabb = new pc.BoundingBox();
    const mi = (this.mesh = new pc.MeshInstance(mesh, m, new pc.GraphNode('Homes'))); mi.setInstancing(true); mi.instancingCount = 0; mi.cull = false; mi.visible = false;
  }

  private sorted: [number, number, number] = [NaN, NaN, NaN];
  private readonly boxes = new Map<TownCell, Box>(); private box(c: TownCell): Box { const b = boxOf(c.x0, 0, c.z0, c.x1, c.top, c.z1); this.boxes.set(c, b); return b; }
  update(cam: { x: number; y: number; z: number }, planes: ArrayLike<number>, veil?: Veil): void {
    let n = 0; const B = this.batches; if (!(Math.hypot(cam.x - this.sorted[0], cam.z - this.sorted[1]) + Math.abs(cam.y - this.sorted[2]) < 6)) { this.sorted = [cam.x, cam.z, cam.y]; for (const o of this.order) o.d = Math.hypot(Math.max(o.c.x0 - cam.x, 0, cam.x - o.c.x1), Math.max(cam.y - o.c.top, 0), Math.max(o.c.z0 - cam.z, 0, cam.z - o.c.z1)); this.order.sort((a, b) => a.d - b.d); } // nearest first: they hide what stands behind them
    for (const { d, c } of this.order) {
      if (d > REACH[0]) break; const x = (c.x0 + c.x1) / 2, y = c.top / 2, z = (c.z0 + c.z1) / 2, r = Math.hypot(c.x1 - c.x0, c.top, c.z1 - c.z0) / 2; let out = false; for (let k = 0; k < 20; k += 4) if (planes[k]! * x + planes[k + 1]! * y + planes[k + 2]! * z + planes[k + 3]! < -r) { out = true; break; } if (out) continue;
      if (veil?.hides(this.boxes.get(c) ?? this.box(c))) continue; let at = c.first; for (let l = 0; l < REACH.length; l++) { const m = c.many[l]!; if (d < REACH[l]!) for (let i = 0; i < m; i += BATCH) { B[n * 2] = at + i; B[n++ * 2 + 1] = Math.min(BATCH, m - i) | (l << 16); } at += m; }
    }
    this.mesh.visible = n > 0; this.mesh.instancingCount = n; if (n) upload(this.buf, B, 0, n * 2);
  }
}
