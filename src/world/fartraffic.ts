/**
 * Draws the far traffic (src/sim/far.ts): bodies, their shadows, lamps, the light these throw on the road and what a wet road or the lake mirrors of them.
 * The graphics chip works out where everybody is (farplace.wgsl), leaves out whom nobody sees and writes its own draw calls; the main thread only sends the
 * records that changed. The vehicles of the detailed simulation go through the same hands from where their models end, and their lamps from where they are
 * smaller than a pixel: so a row of tail lamps looks the same whoever moves it.
 */
import * as pc from 'playcanvas';
import { registerChunk, Kernel, kernelOf, KernelPass, storage } from '../render/gpu.ts';
import { rawMesh, wgslMaterial } from '../render/material.ts';
import type { Renderer } from '../render/renderer.ts';
import { SWAY, TRAM, WRAP, type Far } from '../sim/far.ts';
import { formerly, looksOf } from '../sim/own.ts';
import { washed } from '../sim/rare.ts';
import { DIMS, LIGHT, VT, type VehicleState } from '../sim/types.ts';
import { CONN } from '../sim/lanes.ts';
import { LAKE_Y } from '../shared/geo-ref.ts';
import { VM } from '../models/vehicles/kit/mats.ts';
import type { PackedVehicle } from '../workers/build.ts';
import placeSrc from '../render/wgsl/farplace.wgsl' with { type: 'text' };
import carSrc from '../render/wgsl/farcar.wgsl' with { type: 'text' };
import lampSrc from '../render/wgsl/farlamps.wgsl' with { type: 'text' };
import glowSrc from '../render/wgsl/farglow.wgsl' with { type: 'text' };
import poolSrc from '../render/wgsl/farpool.wgsl' with { type: 'text' };

/** Metres at which the models of the detailed simulation end and the bodies drawn here begin. */
export const MODELS_END = 500;
/** Type numbers fit into five bits. Draw calls: a model for each type, then boxes, shadows, pools of light, lamps. */
const TYPES = 32, BOXES = TYPES, SHADES = TYPES + 1, POOLS = TYPES + 2, SPARKS = TYPES + 3, DRAWS = TYPES + 4, LIST = 768, /** vehicles of the detailed simulation */ REAL = 640, /** lamps in view */ LAMPS = 12000;
/** Half the width, height of the belt line and of the roof, where the cabin begins (from the middle, front = negative). */
const HIGH: Partial<Record<number, readonly [number, number, number, number]>> = {
  [VT.Sedan]: [0.9, 0.93, 1.43, -0.95], [VT.Hatch]: [0.88, 0.95, 1.5, -1.0], [VT.Suv]: [0.94, 1.05, 1.7, -1.1], [VT.Taxi]: [0.9, 0.93, 1.45, -0.95], [VT.Pickup]: [1.0, 1.1, 1.86, -1.2], [VT.Van]: [1.02, 1.25, 2.45, -2.1], [VT.BoxTruck]: [1.2, 1.25, 3.3, -1.5], [VT.Bus]: [1.29, 1.35, 3.1, -6.0], [VT.Police]: [0.97, 1.05, 1.75, -1.1], [VT.Ambulance]: [1.1, 1.3, 2.75, -1.3],
  [VT.Electric]: [0.92, 0.92, 1.44, -1.1], [VT.Crossover]: [0.95, 1.0, 1.62, -1.2], [VT.Fastback]: [0.94, 0.95, 1.43, -1.0], [VT.Supercar]: [0.97, 0.87, 1.21, -1.3], [VT.SuperGt]: [0.93, 0.93, 1.39, -0.85], [VT.Wagon]: [0.92, 1.2, 1.95, -0.9], [VT.FireEngine]: [1.25, 1.5, 3.2, -4.4], [VT.Chauffeur]: [1.02, 1.15, 1.9, -1.2], [VT.TallHatch]: [0.86, 0.98, 1.58, -1.15],
  [VT.TramFront]: [1.27, 1.35, 3.45, -2.9], [VT.TramMid]: [1.27, 1.35, 3.45, -2.95], [VT.TramRear]: [1.27, 1.35, 3.45, -2.95], [TRAM]: [1.27, 1.35, 3.45, -14.9],
};
/** Those whose upper half is not all windows, and those with lit rooms for passengers. */
const SOLID = [VT.Van, VT.BoxTruck, VT.Ambulance, VT.FireEngine], ROOMY = [VT.Bus, VT.TramFront, VT.TramMid, VT.TramRear, TRAM], SIZE = (t: number) => (t === TRAM ? { length: 30.2, overhang: 1.8, wheelbase: 26.6, width: 2.54 } : DIMS[t] ?? DIMS[0]!), bits = (l: readonly number[]) => `${l.reduce((n, t) => n | (1 << t), 0) >>> 0}u`;
const list = (v: number[]): string => v.map((n) => n.toFixed(3)).join(', ');
registerChunk('far', `
const FAR_BOXES: u32 = ${BOXES}u; const FAR_SHADES: u32 = ${SHADES}u; const FAR_POOLS: u32 = ${POOLS}u; const FAR_SPARKS: u32 = ${SPARKS}u; const FAR_LIST: u32 = ${LIST}u;
const FAR_SOLID: u32 = ${bits(SOLID)}; const FAR_ROOMY: u32 = ${bits(ROOMY)}; const LAKE_LEVEL: f32 = ${LAKE_Y.toFixed(2)};
/** Per type: length, front bumper to front axle, axle to axle, width. */ const FAR_DIM = array<vec4f, ${TYPES}>(${Array.from({ length: TYPES }, (_, t) => { const d = SIZE(t); return `vec4f(${list([d.length, d.overhang, d.wheelbase, d.width])})`; }).join(', ')});
/** Per type: half the width, belt line, roof, front of the cabin. */ const FAR_HIGH = array<vec4f, ${TYPES}>(${Array.from({ length: TYPES }, (_, t) => `vec4f(${list([...(HIGH[t] ?? [0.9, 1, 1.5, -1])])})`).join(', ')});
/** Middle of a vehicle on the road, now and in the last frame. kind: type (5 bits), colour (6), braking, left, right, taxi sign; of the detailed simulation: lamps on, and that it is one of those. */ struct Pose { p: vec3f, yaw: f32, q: vec3f, qyaw: f32, v: f32, pitch: f32, kind: u32, seed: f32 }
fn farType(k: u32) -> u32 { return k & 31u; }
fn farHue(k: u32) -> u32 { return (k >> 5u) & 63u; }
fn farOn(k: u32) -> u32 { return k >> 11u; }
/** Has its driver switched the lamps on? As the detailed simulation sees it (Traffic.lampAt). */
fn farLit(k: u32, dark: f32) -> bool { if ((farOn(k) & 32u) != 0u) { return (farOn(k) & 16u) != 0u; } return dark > 0.12 + 0.5 * fract((f32(farHue(k)) + 0.5) / 64.0 * 7.31); }
/** A point of light: middle in pixels, half its size in pixels across, how many times as high; radiance times pixels.
 * Or, with tall below zero, what a wet road mirrors of the two lamps of a vehicle: at = where it looks, size half their distance, b its pitch, tall -1 in front and -2 behind, c how strong each of them is, p the middle between them, h the height of the road. */ struct Spark { at: vec2f, size: f32, tall: f32, c: vec3f, b: f32, p: vec3f, h: f32 }
`);

const ADD = new pc.BlendState(true, pc.BLENDEQUATION_ADD, pc.BLENDMODE_ONE, pc.BLENDMODE_ONE), FORMAT = [{ semantic: pc.SEMANTIC_POSITION, components: 3 }, { semantic: pc.SEMANTIC_NORMAL, components: 4, type: pc.TYPE_INT8, normalize: true }, { semantic: pc.SEMANTIC_TEXCOORD0, components: 2 }, { semantic: pc.SEMANTIC_ATTR10, components: 2, type: pc.TYPE_UINT16, asInt: true }];

export class FarTraffic {
  /** Vertices and bytes on the graphics chip, for the books. */ triangles = 0; bytes = 0; /** Off: nobody is drawn beyond the detailed traffic. */ on = true; /** Strength of the lamps. */ glare = 1;
  private readonly veh: pc.StorageBuffer; private readonly poses: pc.StorageBuffer; private readonly place: Kernel; private readonly lamps: Kernel; private readonly draws: { mi: pc.MeshInstance; count: number }[] = [];
  private readonly args = new Uint32Array(DRAWS * 5); private was = 0; private slot = 0; private readonly near = new Float32Array(REAL * 12); private readonly nearU = new Uint32Array(this.near.buffer); private readonly before = new Map<number, number>(); private old = new Float32Array(REAL * 4); private kept = new Float32Array(REAL * 4); private nearN = 0;

  constructor(private readonly device: pc.GraphicsDevice, private readonly r: Renderer, private readonly far: Far, mats: pc.StorageBuffer, vehicles: readonly PackedVehicle[], palettes: readonly Uint32Array[]) {
    const { el, pts } = this.paths(), keep = (d: ArrayBufferView | number) => { const b = storage(device, d); this.bytes += typeof d === 'number' ? d : d.byteLength; return b; }, all = far.cap + REAL, frame = r.frame.buffer;
    this.veh = keep(far.words.byteLength); this.veh.write(0, far.words, 0, far.words.length); far.sent();
    const poses = (this.poses = keep(all * 48)), lists = keep((TYPES * LIST + all * 2) * 4), sparks = keep(LAMPS * 48), paint = new Uint32Array(TYPES * 64); for (let t = 0; t < TYPES; t++) if (palettes[t]) paint.set(palettes[t]!.subarray(0, 64), t * 64); for (const t of ROOMY.slice(1)) paint.fill(0x1510c4, t * 64, t * 64 + 64); // TTC red
    // where the lamps are: at the front, then at the back, half their distance, height, metres from the middle, 1 if there are any
    const where = new Float32Array(TYPES * 8); for (let t = 0; t < TYPES; t++) [vehicles[t]?.headlights, vehicles[t]?.taillights].forEach((l, k) => { if (l?.length && t !== TRAM) where.set([Math.max(...l.map((q) => Math.abs(q[0]))), l[0]![1], l[0]![2], 1], t * 8 + k * 4); });
    for (const [k, t, z] of [[0, VT.TramFront, -15], [1, VT.TramRear, 15]] as const) { where.copyWithin(TRAM * 8 + k * 4, t * 8 + k * 4, t * 8 + k * 4 + 4); where[TRAM * 8 + k * 4 + 2] = z; }
    this.place = kernelOf(device, 'FarPlace', placeSrc).set({ frame, farVeh: this.veh, farEl: keep(el), farPts: keep(pts), poses, lists });
    this.lamps = kernelOf(device, 'FarLamps', lampSrc).set({ frame, poses, sparks, farWhere: keep(where) });
    r.prePasses.push(new KernelPass(device, 'FarPlace', [this.place], () => this.on && !this.below)); // (the pictures are there only while a frame is drawn, and others after the window has changed)
    r.fxPrePasses.push(new KernelPass(device, 'FarLamps', [this.lamps], () => { const q = r.images; this.lamps.set({ sceneDepth: q.depth, shadowH: q.shadowH }); return this.on; }));
    const paints = keep(paint), solid: pc.MeshInstance[] = [], air: pc.MeshInstance[] = [], attributes = { aPos: pc.SEMANTIC_POSITION, aNrm: pc.SEMANTIC_NORMAL, aUv: pc.SEMANTIC_TEXCOORD0, aMat: pc.SEMANTIC_ATTR10 }, flat = { attributes: { aCorner: pc.SEMANTIC_POSITION }, cull: pc.CULLFACE_NONE, blend: ADD, depthWrite: false, depthTest: false };
    const material = (name: string, src: string, o: Parameters<typeof wgslMaterial>[2], bind: Record<string, pc.StorageBuffer>) => { const m = wgslMaterial(name, src, o); for (const k in bind) m.setParameter(k, bind[k] as any); return m; }, body = { frame, poses, lists, farPaint: paints, mats };
    const real = material('FarCar', carSrc, { attributes, cull: pc.CULLFACE_BACK }, body), boxes = material('FarBox', carSrc, { attributes, defines: { BOXES: true }, cull: pc.CULLFACE_NONE }, body), shades = material('FarShade', carSrc, { attributes, defines: { BOXES: true, SHADE: true }, cull: pc.CULLFACE_NONE }, body);
    const pools = (this.pool = material('FarPool', poolSrc, flat, { frame, poses, lists })), glow = (this.glow = material('FarGlow', glowSrc, flat, { frame, sparks }));
    const add = (g: number, mesh: pc.Mesh, m: pc.ShaderMaterial, base: number, to: pc.MeshInstance[]) => { const mi = new pc.MeshInstance(mesh, m, new pc.GraphNode('Far')); mi.cull = false; mi.setInstancing(true as any); mi.instancingCount = 1; if (base >= 0) mi.setParameter('farList', base); mi.visible = false; to.push(mi); this.draws[g] = { mi, count: mesh.primitive[0]!.count }; this.triangles += mesh.primitive[0]!.count / 3; };
    for (let t = 0; t < TYPES; t++) { const v = HIGH[t] && !ROOMY.slice(1).includes(t as any) ? vehicles[t]?.lods.at(-1) : null; if (v?.opaque) { add(t, rawMesh(device, v.buf, FORMAT, v.n, v.opaque, v.min, v.max), real, t * LIST, solid); this.bytes += v.buf.byteLength + v.opaque.byteLength; } }
    const b = boxMesh(), box = rawMesh(device, b.buf, FORMAT, b.n, b.idx, [-2, 0, -7], [2, 4, 7]), quad = rawMesh(device, new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), [{ semantic: pc.SEMANTIC_POSITION, components: 2 }], 4, new Uint16Array([0, 1, 2, 0, 2, 3]), [-1, -1, -1], [1, 1, 1]);
    add(BOXES, box, boxes, TYPES * LIST, solid); add(SHADES, box, shades, TYPES * LIST + all, solid); add(POOLS, quad, pools, TYPES * LIST + all, air); add(SPARKS, quad, glow, -1, air);
    this.models = this.draws.reduce((n, q, t) => (q && t < TYPES ? n | (1 << t) : n), 0) >>> 0; r.gLayer.addMeshInstances(solid, true); r.fxLayer.addMeshInstances(air, true);
  }
  /** Types that have a model here, a bit each. */ private readonly models: number; private readonly pool: pc.ShaderMaterial; private readonly glow: pc.ShaderMaterial;

  /** Every lane and turn as evenly spaced points, as few as its bends allow: a straight street needs two. */
  private paths(): { el: Float32Array; pts: Float32Array } {
    const n = this.far.net, E = this.far.elements, el = new Float32Array(E.length * 4), pts: number[] = [], at = [0, 0, 0], get = (e: number, s: number) => { const o = n.p0[e]!, m = n.pn[e]!, k = Math.min(m - 1, Math.max(0, s / n.ds[e]!)), i = Math.min(m - 2, Math.floor(k)), t = k - i; for (const [c, A] of [n.X, n.Y, n.Z].entries()) at[c] = A[o + i]! + (A[o + i + 1]! - A[o + i]!) * t; return at; };
    E.forEach((e, k) => {
      const L = n.len[e]!, m = n.pn[e]!, tol = n.kind[e] === CONN ? 0.05 : 0.08; let parts = 1, P: number[] = [];
      for (;;) {
        P = []; for (let i = 0; i <= parts; i++) P.push(...get(e, (L * i) / parts)); let worst = 0;
        for (let i = 0; i < m; i++) { const f = Math.min(parts - 1e-6, (i / (m - 1)) * parts), j = Math.floor(f), t = f - j, o = n.p0[e]! + i; worst = Math.max(worst, Math.abs(P[j * 3]! + (P[j * 3 + 3]! - P[j * 3]!) * t - n.X[o]!) + Math.abs(P[j * 3 + 1]! + (P[j * 3 + 4]! - P[j * 3 + 1]!) * t - n.Y[o]!) + Math.abs(P[j * 3 + 2]! + (P[j * 3 + 5]! - P[j * 3 + 2]!) * t - n.Z[o]!)); }
        if (worst < tol || parts >= m - 1) break; parts = Math.min(m - 1, Math.ceil(parts * 1.5));
      }
      el.set([pts.length / 4, parts, parts / L, L], k * 4); for (let i = 0; i <= parts; i++) pts.push(P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!, 0);
    });
    return { el, pts: new Float32Array(pts) };
  }

  /** The vehicles of the detailed simulation that are far enough away to need something from here. */
  private real(v: VehicleState, cam: { x: number; y: number; z: number }): void {
    const f = this.near, u = this.nearU, was = this.old, now = this.kept; let n = 0;
    for (let i = 0; i < v.count && n < REAL; i++) {
      const id = v.id[i]!, t = v.type[i]!; if (id >= 0x80000000 || !HIGH[t] || t === TRAM) continue; const x = v.x[i]!, y = v.y[i]!, z = v.z[i]!, dx = x - cam.x, dy = y - cam.y, dz = z - cam.z; if (dx * dx + dy * dy + dz * dz < 2025) continue;
      const o = n * 12, l = v.lights[i]!, k = this.before.get(id) ?? this.before.get(formerly(id)), yaw = v.yaw[i]!; f[o] = x; f[o + 1] = y; f[o + 2] = z; f[o + 3] = yaw; if (k !== undefined) { f[o + 4] = was[k * 4]!; f[o + 5] = was[k * 4 + 1]!; f[o + 6] = was[k * 4 + 2]!; f[o + 7] = was[k * 4 + 3]!; } else { f[o + 4] = x; f[o + 5] = y; f[o + 6] = z; f[o + 7] = yaw; }
      f[o + 8] = v.speed[i]!; f[o + 9] = v.pitch[i]!; f[o + 11] = (washed(t, looksOf(id)) * 0.61803) % 1; now[n * 4] = x; now[n * 4 + 1] = y; now[n * 4 + 2] = z; now[n * 4 + 3] = yaw; n++;
      u[o + 10] = t | (Math.min(63, Math.floor(v.tint[i]! * 64)) << 5) | (((l & LIGHT.Brake ? 1 : 0) | (l & LIGHT.Left ? 2 : 0) | (l & LIGHT.Right ? 4 : 0) | (l & LIGHT.Sign ? 8 : 0) | (l & LIGHT.Head ? 16 : 0) | 32) << 11);
    }
    this.before.clear(); let m = 0; for (let i = 0; i < v.count && m < n; i++) { const id = v.id[i]!; if (id >= 0x80000000 || !HIGH[v.type[i]!] || v.type[i] === TRAM) continue; const dx = v.x[i]! - cam.x, dy = v.y[i]! - cam.y, dz = v.z[i]! - cam.z; if (dx * dx + dy * dy + dz * dz >= 2025) this.before.set(id, m++); }
    this.old = now; this.kept = was; this.nearN = n; if (n) this.poses.write(this.far.cap * 48, f, 0, n * 12);
  }

  setDepth(t: pc.Texture): void { this.pool.setParameter('sceneDepth', t); this.glow.setParameter('sceneDepth', t); }
  /** Nobody sees the street from the subway; the renderer leaves out its layers there (and with them the lamps). */ private get below(): boolean { return this.r.metro.state === 2; }

  /** Before the renderer draws. `detail`: 1 near the limits of the machine draws less, see quality.ts. `dark`: from when on drivers switch their lamps on (Ctx.dim). */
  update(dt: number, lodScale: number, v: VehicleState, cam: { x: number; y: number; z: number }): void {
    for (const q of this.draws) if (q) q.mi.visible = this.on; const f = this.far, d = this.device, now = f.ctx.clock % WRAP, prev = dt > 0 ? this.was : now; this.was = now; if (!this.on || this.below) { this.before.clear(); return; }
    if (f.top > f.lo) { this.veh.write(f.lo * 16, f.words, f.lo * 4, (f.top - f.lo) * 4); f.sent(); } this.real(v, cam);
    this.slot = d.getIndirectDrawSlot(DRAWS); const A = this.args; A.fill(0); this.draws.forEach((q, g) => { A[g * 5] = q.count; q.mi.setIndirect(null, this.slot + g, 1); }); const buf = d.indirectDrawBuffer!; buf.write(this.slot * 20, A, 0, A.length);
    const farNow = [now, prev, f.hi, this.slot], farMore = [this.nearN, f.cap, LAMPS, f.ctx.dim], half = [this.models & 0xffff, this.models >>> 16, f.sways ? SWAY : 0, this.glare];
    this.place.set({ args: buf, farNow, farMore, farLod: [430 / lodScale, 9000, 1100 / lodScale, MODELS_END - 30], farHave: half }).threads(Math.max(1, f.hi + this.nearN)); this.lamps.set({ args: buf, farNow, farMore, farHave: half }).threads(Math.max(1, f.hi + this.nearN)); this.pool.setParameter('farDark', f.ctx.dim);
  }
}

/** A body and a cabin on it, ten faces; the vertex shader gives them the size of the type. Numbers in y: 0 underside, 1 belt line, 2 roof. */
function boxMesh(): { buf: ArrayBuffer; n: number; idx: Uint16Array } {
  const v: number[][] = [], idx: number[] = [], face = (q: number[][], nx: number, ny: number, nz: number, mat: number, top: number) => { const o = v.length; for (const p of q) v.push([...p, nx, ny, nz, top, mat]); idx.push(o, o + 1, o + 2, o, o + 2, o + 3); }, P = VM.paint, G = VM.glass;
  const box = (x0: number, x1: number, y0: number, y1: number, zf0: number, zf1: number, zb0: number, zb1: number, side: number, lid: number, top: number) => {
    const c = (x: number, up: boolean, back: boolean) => [x * (up ? x1 : x0), up ? y1 : y0, back ? (up ? zb1 : zb0) : up ? zf1 : zf0], slope = top ? 0.6 : 0;
    face([c(-1, false, false), c(-1, true, false), c(1, true, false), c(1, false, false)], 0, slope, -Math.sqrt(1 - slope * slope), side, top); face([c(1, false, true), c(1, true, true), c(-1, true, true), c(-1, false, true)], 0, slope * 0.7, Math.sqrt(1 - (slope * 0.7) ** 2), side, top);
    face([c(1, false, false), c(1, true, false), c(1, true, true), c(1, false, true)], 0.97, top ? 0.24 : 0, 0, side, top); face([c(-1, false, true), c(-1, true, true), c(-1, true, false), c(-1, false, false)], -0.97, top ? 0.24 : 0, 0, side, top); face([c(-1, true, false), c(-1, true, true), c(1, true, true), c(1, true, false)], 0, 1, 0, lid, top);
  };
  box(0.96, 1, 0, 1, -1, -1, 1, 1, P, P, 0); box(0.92, 0.76, 1, 2, -1, -0.45, 1, 0.8, G, P, 1);
  const buf = new ArrayBuffer(v.length * 28), f = new Float32Array(buf), i8 = new Int8Array(buf), u = new Uint16Array(buf); v.forEach((q, i) => { f.set([q[0]!, q[1]!, q[2]!], i * 7); for (let k = 0; k < 3; k++) i8[i * 28 + 12 + k] = Math.round(q[3 + k]! * 127); i8[i * 28 + 15] = q[6]! * 127; u[i * 14 + 12] = q[7]!; });
  return { buf, n: v.length, idx: new Uint16Array(idx) };
}
