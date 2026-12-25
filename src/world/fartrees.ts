/**
 * Trees beyond the reach of their models, as far as one can see. When the city opens, every kind of tree has its picture taken once from four
 * sides, with leaves, bark and twigs, on one small sheet; far away a tree is a card with the picture of the side it is seen from, in the light of
 * the hour. So it is the same tree as the one close by, green, in autumn and bare, and nothing has to be downloaded for it.
 */
import * as pc from 'playcanvas';
import { TREE_CUTS } from '../models/trees/atlas.ts';
import type { Packer } from '../render/bc.ts';
import { assemble, storage, upload } from '../render/gpu.ts';
import { rawMesh, wgslMaterial } from '../render/material.ts';
import type { Renderer } from '../render/renderer.ts';
import { some } from '../render/some.ts';
import cardSrc from '../render/wgsl/fartree.wgsl' with { type: 'text' };
import shotSrc from '../render/wgsl/treeshot.wgsl' with { type: 'text' };
import { Season } from '../shared/env.ts';
import { coming, type Objects } from './objects.ts';

/** How far away the models of trees end, metres: before their coarsest leaves would come, whose few large pieces let the light through, so that every tree turned pale there. Those only cast shadows now. */
export const TREE_REACH = 84;
/** How far away they still cast their shadow, metres. */
export const TREE_SHADE = 160;
/** Pixels of a picture, sides of a tree (half a turn: from behind it is the same the other way round), pictures in a row, levels of the sheet, and how much larger the pictures are taken. */
const W = 128, H = 160, SIDES = 4, COLS = 8, LEVELS = 6, LARGE = 4, CELL = 96;
const sizes = (rows: number): string => `const SIDES: u32 = ${SIDES}u;\nconst COLS: u32 = ${COLS}u;\nconst CELL: vec2f = vec2f(${W}.0, ${H}.0);\nconst GRID: vec2f = vec2f(${COLS}.0, ${rows}.0);\nconst LEVELS: f32 = ${LEVELS}.0;\nconst LARGE: i32 = ${LARGE};\nconst PAD: vec2f = vec2f(${2 / W}, ${2 / H});`;
/** How much light a metre of crown takes away, with leaves and bare. */
const THICK = 1, THIN = 0.12;
/** For the shade a crown throws on itself, matched with models under the shadow map at 60 to 120 m (their own shadows left out for the pictures): share of sunlight lost per metre and what always gets through, then the same for the sky. */
const SHADE = [0.45, 0.1, 0.18, 0.38];
/** Gaps between the boughs: at how many metres behind their surroundings they are quite dark, and how much sun and sky that takes. */
const GAPS = [1.5, 0.9, 0.7, 0.3];
/** The number of kinds decides about the height of the sheet; the early compile (app/cast.ts) has to know it. */
const KINDS = 26;
export const FARTREE_WGSL = cardSrc.replaceAll('/*SIZES*/', sizes(Math.ceil((KINDS * SIDES) / COLS)));

/** Wood and leaves as models of the object store, the species, and whether it keeps its leaves in winter. */
export interface Grown { wood: number; leaf: number; species: number; evergreen: boolean }
export interface Standing { kind: number; x: number; y: number; z: number; yaw: number; sx: number; sy: number; seed: number }

export class FarTrees {
  readonly stats = { drawn: 0 }; /** where the models end */ reach = TREE_REACH;
  private readonly mi: pc.MeshInstance; private readonly vis: pc.StorageBuffer; private readonly ids: Uint32Array; private readonly at: Float32Array; private readonly cells: { x: number; y: number; z: number; r: number; a: number; b: number; d: number }[] = [];
  private readonly sheet: pc.Texture; private readonly shapes: { r: number; h: number; /** half the width of the crown, its lower end and top */ crown: [number, number, number]; meshes: { mesh: pc.Mesh; leaf: boolean }[] }[]; private readonly facts: pc.StorageBuffer; private pipes: [GPURenderPipeline, GPURenderPipeline] | null = null; private look = -1;
  constructor(device: pc.GraphicsDevice, r: Renderer, private readonly pack: Packer, obj: Objects, private readonly kinds: readonly Grown[], trees: readonly Standing[], private readonly leaves: pc.Texture, private readonly mats: pc.StorageBuffer) {
    const rows = Math.ceil((kinds.length * SIDES) / COLS); this.sheet = pack.array('far trees', COLS * W, rows * H, 2, LEVELS, 'colour');
    this.shapes = kinds.map((k) => { const a = obj.shape(k.wood), b = obj.shape(k.leaf), of = (s: typeof a, leaf: boolean) => s.meshes.map((mesh) => ({ mesh, leaf })); return { r: Math.max(a.r, b.r), h: Math.max(a.top, b.top), crown: [b.r * 0.92, b.foot, b.top], meshes: [...of(a, false), ...of(b, true)] }; });
    // neighbours together, square by square
    const key = (t: Standing) => Math.floor(t.x / CELL) * 4096 + Math.floor(t.z / CELL), list = [...trees].sort((a, b) => key(a) - key(b)), f = new Float32Array(Math.max(1, list.length) * 8), u = new Uint32Array(f.buffer); this.at = new Float32Array(list.length * 3); this.ids = new Uint32Array(Math.max(1, list.length));
    list.forEach((t, i) => { const k = kinds[t.kind]!; f.set([t.x, t.y, t.z, t.yaw, t.sx, t.sy, 0, t.seed], i * 8); u[i * 8 + 6] = t.kind; this.at.set([t.x, t.z, obj.shape(k.leaf).radius * Math.max(t.sx, t.sy)], i * 3); });
    for (let a = 0; a < list.length; ) { let b = a, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (; b < list.length && key(list[b]!) === key(list[a]!); b++) { const t = list[b]!; x0 = Math.min(x0, t.x); x1 = Math.max(x1, t.x); y0 = Math.min(y0, t.y); y1 = Math.max(y1, t.y); z0 = Math.min(z0, t.z); z1 = Math.max(z1, t.z); } const tall = 9; this.cells.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 + tall, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + tall * 1.5, a, b, d: 0 }); a = b; }
    const mat = wgslMaterial('FarTrees', cardSrc.replaceAll('/*SIZES*/', sizes(rows)), { attributes: { aCorner: pc.SEMANTIC_POSITION }, cull: pc.CULLFACE_NONE });
    const bind: Record<string, unknown> = { frame: r.frame.buffer, trees: storage(device, f), kinds: (this.facts = storage(device, new Float32Array(kinds.length * 8))), treeVis: (this.vis = storage(device, this.ids.byteLength)), farTex: this.sheet, leavesTex: leaves }; for (const k in bind) mat.setParameter(k, bind[k] as any); mat.setParameter('shade', SHADE as any); mat.setParameter('gaps', GAPS as any);
    const rungs = [-1, 0, 0.5, 1], quad = rawMesh(device, new Float32Array(rungs.flatMap((y) => [-1, y, 1, y])), [{ semantic: pc.SEMANTIC_POSITION, components: 2 }], 8, new Uint16Array([0, 2, 4].flatMap((k) => [k, k + 1, k + 3, k, k + 3, k + 2])), [-1, -1, -1], [1, 1, 1]); // four rungs, so that it can bend in the wind
    const mi = (this.mi = new pc.MeshInstance(quad, mat, new pc.GraphNode())); mi.cull = false; mi.setInstancing(true as any); (mi as any).instancingCount = 0; mi.visible = false; r.gLayer.addMeshInstances([mi], true); void this.prepare(rows);
  }

  private async prepare(rows: number): Promise<void> {
    const g = this.pack.gpu, module = g.createShaderModule({ label: 'TreeShots', code: assemble(shotSrc.replaceAll('/*SIZES*/', sizes(rows))) }), targets: GPUColorTargetState[] = [{ format: 'rgba8unorm' }, { format: 'rgba8unorm' }];
    this.pipes = await Promise.all([
      g.createRenderPipelineAsync({ label: 'TreeShot', layout: 'auto', vertex: { module, entryPoint: 'model', buffers: [{ arrayStride: 28, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'snorm8x4' }, { shaderLocation: 2, offset: 16, format: 'float32x2' }, { shaderLocation: 3, offset: 24, format: 'uint16x2' }] }] }, fragment: { module, entryPoint: 'shot', targets }, primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' } }),
      g.createRenderPipelineAsync({ label: 'TreeShrink', layout: 'auto', vertex: { module, entryPoint: 'whole' }, fragment: { module, entryPoint: 'shrink', targets }, primitive: { topology: 'triangle-list' } }),
    ]);
  }

  /** look: 0 = green, 1 = autumn, 2 = bare. */
  private take(look: number): void {
    const g = this.pack.gpu, [model, shrink] = this.pipes!, n = this.kinds.length, rows = Math.ceil((n * SIDES) / COLS), sw = COLS * W, sh = rows * H, view = (t: pc.Texture) => (t as unknown as { impl: { gpuTexture: GPUTexture } }).impl.gpuTexture.createView({ dimension: '2d-array' }), raw = (b: unknown) => (b as { impl: { buffer: GPUBuffer } }).impl.buffer;
    const tex = (w: number, h: number, format: GPUTextureFormat = 'rgba8unorm') => g.createTexture({ label: 'tree shot', size: [w, h], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING }), big = [tex(SIDES * W * LARGE, H * LARGE), tex(SIDES * W * LARGE, H * LARGE)], deep = tex(SIDES * W * LARGE, H * LARGE, 'depth32float'), sheets = [tex(sw, sh), tex(sw, sh)];
    const bare = (k: number) => look === 2 && !this.kinds[k]!.evergreen, corner = (k: number): [number, number] => [((k * SIDES) % COLS) * W, Math.floor((k * SIDES) / COLS) * H], data = new Float32Array(n * SIDES * 12);
    this.shapes.forEach((s, k) => { for (let i = 0; i < SIDES; i++) { const a = (i * Math.PI) / SIDES; data.set([Math.cos(a), Math.sin(a), s.r, s.h, ...TREE_CUTS[this.kinds[k]!.species]!, look === 1 ? 1 : 0, bare(k) ? 1 : 0, ...corner(k), 0, 0], (k * SIDES + i) * 12); } });
    upload(this.facts, new Float32Array(this.shapes.flatMap((s, k) => [s.r, s.h, ...TREE_CUTS[this.kinds[k]!.species]!, ...s.crown, bare(k) ? THIN : THICK])), 0, n * 8);
    const shots = g.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }); g.queue.writeBuffer(shots, 0, data);
    const soft = g.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat', maxAnisotropy: 8 }), leaves = { binding: 1, resource: view(this.leaves) }, common = [leaves, { binding: 2, resource: soft }, { binding: 3, resource: { buffer: shots } }];
    const from = g.createBindGroup({ layout: model.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: raw(this.mats) } }, ...common] }), into = g.createBindGroup({ layout: shrink.getBindGroupLayout(0), entries: [...common, { binding: 4, resource: big[0]!.createView() }, { binding: 5, resource: big[1]!.createView() }] });
    const enc = g.createCommandEncoder({ label: 'tree shots' }), zero = { r: 0, g: 0, b: 0, a: 0 };
    this.shapes.forEach((s, k) => {
      const p = enc.beginRenderPass({ colorAttachments: big.map((t) => ({ view: t.createView(), clearValue: zero, loadOp: 'clear', storeOp: 'store' })), depthStencilAttachment: { view: deep.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' } }); p.setPipeline(model); p.setBindGroup(0, from);
      for (const { mesh, leaf } of s.meshes) { if (leaf && bare(k)) continue; const ib = mesh.indexBuffer[0]!, q = mesh.primitive[0]!; p.setVertexBuffer(0, raw(mesh.vertexBuffer)); p.setIndexBuffer(raw(ib), ib.getFormat() === pc.INDEXFORMAT_UINT32 ? 'uint32' : 'uint16'); p.drawIndexed(q.count!, SIDES, q.base ?? 0, 0, k * SIDES); } p.end();
      const [x, y] = corner(k), e = enc.beginRenderPass({ colorAttachments: sheets.map((t) => ({ view: t.createView(), clearValue: zero, loadOp: k ? 'load' : 'clear', storeOp: 'store' })) }); e.setPipeline(shrink); e.setBindGroup(0, into); e.setViewport(x, y, SIDES * W, H, 0, 1); e.setScissorRect(x, y, SIDES * W, H); e.draw(3, 1, 0, k * SIDES); e.end();
    });
    g.queue.submit([enc.finish()]); sheets.forEach((t, i) => this.pack.colour(t, [0, 0, sw, sh], this.sheet, i)); this.pack.flush(...sheets); this.pack.rest(); for (const t of [...big, deep]) t.destroy(); shots.destroy();
  }

  private sorted: [number, number] = [NaN, NaN];
  update(cam: { x: number; y: number; z: number }, planes: ArrayLike<number>, lodScale: number, season: number): void {
    if (!this.pipes) return; const look = season === Season.Winter ? 2 : season === Season.Autumn ? 1 : 0; if (look !== this.look) { this.look = look; this.take(look); }
    const at = this.at, V = this.ids, reach = this.reach / lodScale; let n = 0; if (!(Math.hypot(cam.x - this.sorted[0], cam.z - this.sorted[1]) < 6)) { this.sorted = [cam.x, cam.z]; for (const c of this.cells) c.d = Math.hypot(c.x - cam.x, c.z - cam.z); this.cells.sort((a, b) => a.d - b.d); } // nearest first: what stands behind is hidden cheaply
    for (const c of this.cells) {
      if (c.d + c.r + 6 < reach * 0.5) continue; let out = false; for (let k = 0; k < 20; k += 4) if (planes[k]! * c.x + planes[k + 1]! * c.y + planes[k + 2]! * c.z + planes[k + 3]! < -c.r) { out = true; break; } if (out) continue;
      for (let i = c.a; i < c.b; i++) { const o = i * 3, up = coming(reach, at[o + 2]!, Math.hypot(at[o]! - cam.x, at[o + 1]! - cam.z)); if (up >= 1) continue; const e = up <= 0 ? i : some(i, up, true); if (e !== null) V[n++] = e; }
    }
    this.stats.drawn = n; this.mi.visible = n > 0; (this.mi as any).instancingCount = n; if (n) upload(this.vis, V, 0, n);
  }
}
