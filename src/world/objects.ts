/**
 * Everything that is a `Geo`: vehicles, street furniture, trees, landmarks, signs. Instances live in one storage buffer;
 * each frame the CPU picks a level of detail per instance and writes index lists for the main view and both sun cascades.
 * Nothing jumps: around the distance where one level takes over from another both draw a share of the pixels, and at the edge of
 * its reach a thing comes up out of nothing in the same way. The picture is rebuilt over several frames, which makes it a soft change.
 */
import * as pc from 'playcanvas';
import { rest } from '../shared/breathe.ts';
import type { Geo, PartDef } from '../core/geo.ts';
import { LEAN } from '../shared/device.ts';
import { easy } from '../shared/easy.ts';
import { isLarge, Shelf } from './shelf.ts';
import { materialTable } from '../core/materials.ts';
import type { Renderer, WorldBuffers } from '../render/renderer.ts';
import { rawMesh, wgslMaterial } from '../render/material.ts';
import { storage, upload } from '../render/gpu.ts';
import { some } from '../render/some.ts';
import { cabinData } from '../models/vehicles/kit/cabins.ts';
import { hallData } from '../models/landmarks/halls.ts';
import { LOOSE } from './knocked.ts';
import { uploadedMats } from './mats.ts';
import { packed, type PackedGeo } from './pack.ts';
import uberSrc from '../render/wgsl/uber.wgsl' with { type: 'text' };

export const TREE_BIT = 0x80000000;
const VIEWS = 3; // main, cascade 0, cascade 1

/** `solid` is the whole opaque part, for shadows; the main view draws it in pieces, because cabin glass, open doors and the glass of halls have shaders of their own. */
interface Level { solid: pc.Mesh | null; opaque: pc.Mesh | null; cabin: pc.Mesh | null; hall: pc.Mesh | null; way: pc.Mesh | null; cut: pc.Mesh | null; tris: number }
/** `part`: draws what is there as a whole, what is there in part, or both. */
interface Draw { mi: pc.MeshInstance; view: number; lod: number; base: number; part: 0 | 1 | 2 }
interface Model {
  id: string; lods: Level[]; lodDist: number[]; maxDist: number; partBase: number; /** What stands still, packed for the test of what is in sight: x, height of its middle, z, radius, size. */ tight: Float32Array; /** What was in sight of what stands still, for each view, see `Seen`. */ seen: (Seen | null)[]; /** Whether anything was drawn of it in each view. */ drew: boolean[]; /** On phones: all its levels and their distances, and the first level that is on the chip. */ shelf?: { all: Shelf[]; dist: number[]; from: number };
  /** Bounding sphere around (0, cy, 0). */ radius: number; cy: number; /** half its width, its lower end, its top */ r: number; foot: number; top: number; shadow: number; standIn: boolean;
  /** Its moving parts, and a level finer than all others, see `refine`. */ moves: PartDef[]; fine: Level | null;
  /** built later, see `late` */ late: boolean; list: number[]; inst: Uint32Array; dyn0: number; dynN: number; draws: Draw[]; hidden: boolean; /** Does anything of it change with the distance? */ blends: boolean;
  /** Neighbouring instances: centre xyz, radius around all of their bounding spheres, first and end index into `inst`. */ cells: Float32Array; /** Neighbouring patches, 8 by 8, in the same way: first and end index into `cells`. There are fifty thousand patches in the city, and most are out of reach. */ blocks: Float32Array;
}
/** Fixed instances that were in sight a moment ago, with some room around the picture: entries and levels. They are looked for again when the eye has moved or turned by more than that room, or after some frames. */
interface Seen { n: number; live: Uint32Array; tmp: Uint8Array; until: number; pose: Pose }
/** Where the eye and both shadow maps were in one frame, shared by all lists made in it, and whether that is still near enough for each view, asked once per frame. */
interface Pose { x: number; y: number; z: number; lod: number; planes: Float32Array; casc: { x: number; z: number; r: number }[]; asked: number; ok: boolean[]; /** Most of the room is used up: time to look again, a few models in each frame. */ soon: boolean }
/** The room: metres to every side, and share of the distance. A list may be used for so many frames. */ const TURN = 0.045, FRAMES = 40; /** Small computers get more of it: in a moving car a list with little room was good for one or two frames. */ let SLACK = 1.2;
export interface ModelOpts { lodDist?: number[]; maxDist?: number; /** metres: how far away it still casts a mapped shadow */ shadow?: number; /** beyond maxDist something else stands for it (fartrees.ts), and it still casts its shadow */ standIn?: boolean; /** parts of it can come loose, see `cutOut` */ cuts?: boolean }
export interface Placement { x: number; y: number; z: number; yaw: number; /** of a crane: how far it may turn to either side, how far its hook may come down */ arc?: number; drop?: number; sx?: number; sy?: number; tint?: number; bits?: number; seed?: number; pitch?: number }

/** Two levels share a thing from this much before their distance to this much behind it; it comes up over this share of its whole reach, or this many metres. */
/** Phones hold what can be seen from so many metres around the visitor, and look again after half of them. */ const AROUND = 90;
const BLEND = 0.06, RISE = 0.14, RISE_MAX = 60;
/** How much there is of something with radius R that comes up at the edge of sight: 1 = all of it. */
export const coming = (reach: number, R: number, dist: number): number => Math.min(1, (reach + R - dist) / Math.min(reach * RISE, RISE_MAX));

const PART_KIND = { wheel: 0, steer: 1, spin: 2, rigid: 3, jet: 4, swing: 5, roll: 6, door: 7, hang: 8, skirt: 9, hand: 10, lift: 11, wipe: 12, slew: 13, fall: 14, /** src/models/ride.ts */ ride: 15, blade: 16 } as const;
/** How far a wiper goes stands behind the point: a quarter of what is missing to 2. */ const kindOf = (p: PartDef): number => PART_KIND[p.kind] + (p.kind === 'wipe' || p.kind === 'blade' ? 0.5 - (p.turn ?? 1) / 4 : 0);

const FORMAT = [
  { semantic: pc.SEMANTIC_POSITION, components: 3 }, { semantic: pc.SEMANTIC_NORMAL, components: 4, type: pc.TYPE_INT8, normalize: true },
  { semantic: pc.SEMANTIC_TEXCOORD0, components: 2 }, { semantic: pc.SEMANTIC_ATTR10, components: 2, type: pc.TYPE_UINT16, asInt: true },
];
/** Only the moving parts of the nearest level are kept. The others find theirs among them by kind and place, so they may have fewer of them, and in any order. */
export function sameParts(id: string, p: PackedGeo, p0: PackedGeo): void {
  if (p.parts === p0.parts || !p.parts.length) return; const free = new Set(p0.parts.keys());
  const to = p.parts.map((q) => { let at = -1, best = Infinity; for (const k of free) { const o = p0.parts[k]!, d = Math.hypot(o.pivot[0] - q.pivot[0], o.pivot[1] - q.pivot[1], o.pivot[2] - q.pivot[2]); if (o.kind === q.kind && d < best - 1e-4) { best = d; at = k; } } free.delete(at); if (at < 0) console.error(`model ${id}: a farther level moves something (${q.kind}) that the nearest does not have`); return at + 1; });
  if (to.some((v, k) => v !== k + 1)) { const u = new Uint16Array(p.buf); for (let i = 13; i < u.length; i += 14) if (u[i]) u[i] = to[u[i]! - 1]!; } p.parts = p0.parts;
}
function meshes(device: pc.GraphicsDevice, p: PackedGeo, copied = false): Level {
  let shared: pc.VertexBuffer | null = null; const mk = (idx: PackedGeo['cut']) => { if (!idx) return null; const m = rawMesh(device, shared ?? p.buf, FORMAT, p.n, idx, p.min, p.max, copied); shared = m.vertexBuffer; return m; };
  const solid = mk(p.opaque), n = p.opaque?.length ?? 0, part = (base: number, count: number) => { // a stretch of the same buffers
    if (!solid || !count) return null; const m = new pc.Mesh(device); m.vertexBuffer = solid.vertexBuffer; m.indexBuffer[0] = solid.indexBuffer[0]!; m.primitive[0] = { ...solid.primitive[0]!, base, count }; m.aabb = solid.aabb; return m;
  };
  const own = p.ways + p.panes + p.halls; return { solid, opaque: own ? part(0, n - own) : solid, way: part(n - own, p.ways), cabin: part(n - p.panes - p.halls, p.panes), hall: part(n - p.halls, p.halls), cut: mk(p.cut), tris: p.tris };
}

/** An index buffer of the engine, from inside. */
interface Chip { bytesPerIndex: number; impl: { usageFlags: number; buffer: GPUBuffer; allocate(d: pc.GraphicsDevice, bytes: number): void } }
const partsOf = (l: Level): pc.Mesh[] => [l.solid, l.opaque, l.cabin, l.hall, l.way, l.cut].filter((q) => q !== null);

export class Objects {
  private models: Model[] = [];
  private f = new Float32Array(16 * 1024); private u = new Uint32Array(this.f.buffer);
  private n = 0;
  private parts: number[] = [];
  private insts!: pc.StorageBuffer; private vis!: pc.StorageBuffer; private visData!: Uint32Array;
  private mats: pc.ShaderMaterial[] = [];
  /** What the finest level of a model is drawn from, with its width, height and bounding radius, for whoever takes its picture. */
  shape(id: number): { meshes: pc.Mesh[]; r: number; foot: number; top: number; radius: number } { const { lods: [l], r, foot, top, radius } = this.models[id]!; return { meshes: [l!.solid, l!.cut].filter((q) => q !== null), r, foot, top, radius }; }
  /** Glass of vehicles, and what an open door shows (occupants.ts). */ get panes(): pc.ShaderMaterial[] { return [this.mats[2]!, this.mats[4]!]; } /** All instances. */ get slots(): pc.StorageBuffer { return this.insts; } /** Their cabins, at the end those who sit in them. */ cabs!: pc.StorageBuffer;
  /** Glass of landmarks with a hall behind it. */ get halls(): pc.ShaderMaterial { return this.mats[3]!; }
  private lodTmp!: Uint8Array; private live!: Uint32Array; private readonly cnt = new Int32Array(16); private readonly off = new Int32Array(16); // two lists per level: whole, in part
  /** People right before the eye, see `Crowd.giving`: what is carried gives way with them. */ giving: readonly { x: number; z: number; share: number }[] = [];
  /** For moving things: how much of them is there, 0 to 1, from whoever writes them. By slot, counted from the first that `reserve` gave out. */ private there!: Float32Array;
  private dynStart = 0;
  stats = { instances: 0, triangles: 0 };

  constructor(readonly device: pc.GraphicsDevice, readonly r: Renderer, readonly w: WorldBuffers, tex: { leaves: pc.Texture; signs: pc.Texture; screens: pc.Texture; /** rooms with depth, for the glass of landmarks */ near: Record<string, pc.Texture>; /** record of the first of them, see hallData */ panes: number }) {
    const attributes = { aPos: pc.SEMANTIC_POSITION, aNrm: pc.SEMANTIC_NORMAL, aUv: pc.SEMANTIC_TEXCOORD0, aMat: pc.SEMANTIC_ATTR10 };
    this.mats = [wgslMaterial('Uber', uberSrc, { attributes }), wgslMaterial('UberCut', uberSrc, { attributes, cull: pc.CULLFACE_NONE, defines: { CUTOUT: true } }), wgslMaterial('UberCabin', uberSrc, { attributes, defines: { CABIN: true } }), wgslMaterial('UberHall', uberSrc, { attributes, defines: { HALL: true, ROOMS: !!tex.near.roomA } }), wgslMaterial('UberDoorway', uberSrc, { attributes, defines: { CABIN: true, DOORWAY: true } }), wgslMaterial('UberSome', uberSrc, { attributes, defines: { SOME: true } })];
    const bind: Record<string, any> = { frame: r.frame.buffer, mats: w.mats, bldgs: w.bldgs, walls: w.walls, shops: w.shops, pbrA: w.pbrA, pbrB: w.pbrB, interiors: w.interiors, leavesTex: tex.leaves, signsTex: tex.signs, screensAtlas: tex.screens };
    for (const m of this.mats) for (const k in bind) m.setParameter(k, bind[k]);
    const cabs = (this.cabs = storage(device, cabinData())); for (const k of [2, 4]) this.mats[k]!.setParameter('cabs', cabs); this.halls.setParameter('halls', storage(device, hallData(tex.panes))); for (const k in tex.near) this.halls.setParameter(k, tex.near[k]!);
  }

  /** A level may already lie on the shelf, on phones. */
  addModel(id: string, lods: (Geo | PackedGeo | Shelf)[], o: ModelOpts = {}): number {
    const ps = lods.map((q) => (q instanceof Shelf ? q.head : packed(q))), p0 = ps[0]!, partBase = this.parts.length / 4, u = new Uint16Array(p0.buf);
    for (let i = 12; i < u.length; i += 14) if (u[i]! >= uploadedMats) { console.error(`model ${id} uses material ${materialTable()[u[i]!]?.name}, which was defined after the table went to the GPU`); break; }
    for (const p of ps) if (p !== p0) sameParts(id, p, p0);
    for (const p of p0.parts) { const h = p.level; this.parts.push(...p.pivot, kindOf(p), p.radius ?? 0.3, p.rate ?? p.when ?? (h ? 1 : 0), h ? h[1] - p.pivot[1] : p.rise?.[0] ?? 0, h ? h[2] - p.pivot[2] : p.rise?.[1] ?? 0); }
    const lo = p0.min[1], hi = p0.max[1], cy = (lo + hi) / 2, wide = p0.parts.reduce((r, { kind, pivot: a, level: b }) => (kind === 'slew' && b ? Math.max(r, Math.hypot(a[0], a[2]) + Math.hypot(b[0] - a[0], b[2] - a[2])) : r), p0.r), radius = Math.hypot(wide, (hi - lo) / 2);
    const shelf = LEAN && !o.standIn && (lods[0] instanceof Shelf || isLarge(ps)) ? { all: lods.map((q, i) => (q instanceof Shelf ? q : new Shelf(ps[i]!))), dist: o.lodDist ?? [], from: ps.length } : undefined;
    this.models.push({ id, moves: p0.parts, fine: null, late: false, lods: shelf ? [] : ps.map((p) => meshes(this.device, p, o.cuts)), lodDist: o.lodDist ?? [], maxDist: o.maxDist ?? 1e9, partBase, shelf, radius, cy, r: p0.r, foot: lo, top: hi, shadow: o.shadow ?? 160, standIn: o.standIn ?? false, list: [], inst: new Uint32Array(0), dyn0: 0, dynN: 0, draws: [], hidden: false, blends: false, cells: new Float32Array(0), blocks: new Float32Array(0), tight: new Float32Array(0), seen: [null, null, null], drew: [true, true, true] });
    return this.models.length - 1;
  }

  /** A model that is not there yet, because hardly anybody gets to see it: only a name, until `fill` gives it a shape. It moves in reserved slots, casts no mapped shadow and has one level. */
  late(id: string, maxDist: number, /** its moving parts, in the order of the shape: 'wheel', 'steer' or 'spin' */ parts: readonly PartDef[] = []): number {
    const partBase = parts.length ? this.parts.length / 4 : 0; for (const p of parts) this.parts.push(...p.pivot, PART_KIND[p.kind], p.radius ?? 0.3, 0, 0, 0);
    this.models.push({ id, moves: [], fine: null, late: true, lods: [], lodDist: [], maxDist, partBase, radius: 0, cy: 0, r: 0, foot: 0, top: 0, shadow: 0, standIn: false, list: [], inst: new Uint32Array(0), dyn0: 0, dynN: 0, draws: [], hidden: false, blends: true, cells: new Float32Array(0), blocks: new Float32Array(0), tight: new Float32Array(0), seen: [null, null, null], drew: [true, true, true] }); return this.models.length - 1;
  }
  /** Its shape, any time after `finish`, out of materials that were there from the start. */
  fill(model: number, geo: Geo): void {
    const m = this.models[model]!; if (!m.late || m.lods.length) return; const p = packed(geo), u = new Uint16Array(p.buf), lo = p.min[1], hi = p.max[1]; for (let i = 12; i < u.length; i += 14) if (u[i]! >= uploadedMats) { console.error(`model ${m.id} uses a material that was defined too late`); return; }
    m.cy = (lo + hi) / 2; m.r = p.r; m.foot = lo; m.top = hi; m.radius = Math.hypot(p.r, (hi - lo) / 2); m.lods = [meshes(this.device, p)]; const add: pc.MeshInstance[][] = [[], [], []]; this.drawn(m, add); this.r.gLayer.addMeshInstances(add[0]!, true);
  }
  /** Models without a shape of their own that can each show what has come loose from another one (cuts.ts). Before `finish`. */
  loosePieces(n: number): number[] { return Array.from({ length: n }, (_, k) => this.models.push({ id: `piece.${k}`, moves: [], fine: null, late: true, lods: [], lodDist: [], maxDist: 1e9, partBase: 0, radius: 2.4, cy: 1.8, r: 1, foot: 0, top: 3.6, shadow: 90, standIn: false, list: [], inst: new Uint32Array(0), dyn0: 0, dynN: 0, draws: [], hidden: false, blends: false, cells: new Float32Array(0), blocks: new Float32Array(0), tight: new Float32Array(0), seen: [null, null, null], drew: [true, true, true] }) - 1); }
  private readonly kept = new Map<number, { from: number; ib: pc.IndexBuffer; ranges: readonly Int32Array[]; levels: number }>();
  /**
   * Takes triangles out of a model and shows those of its finest level as the piece `into`, from the same vertices. Each of `ranges`: for every level the first index and the count of solid triangles, then the same of those with
   * holes, all even. The indices are moved on the chip, nobody else has them any more: one buffer keeps all of them, the finest level first, and empty triangles take their places.
   */
  cutOut(from: number, into: number, ranges: readonly Int32Array[], levels: number): void {
    const src = this.models[from]!, dst = this.models[into]!, one = src.lods[0]!, any = one.solid ?? one.cut; if (!any || this.kept.has(into)) return; const count = (l: number, k: number): number => ranges.reduce((n, r) => n + r[l * 4 + k]!, 0), wide = (l: number): number => { const q = src.lods[l]; return ((q?.solid ?? q?.cut)?.indexBuffer[0] as pc.IndexBuffer & Chip | undefined)?.bytesPerIndex ?? 0; }; let bytes = 0; for (let l = 0; l < levels; l++) bytes += (count(l, 1) + count(l, 3)) * wide(l); if (!bytes) return;
    const ib = new pc.IndexBuffer(this.device, any.indexBuffer[0]!.getFormat(), bytes / wide(0), pc.BUFFER_STATIC), chip = (ib as unknown as Chip).impl; chip.usageFlags |= GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST; chip.allocate(this.device, bytes); this.kept.set(into, { from, ib, ranges, levels }); this.move(into, true);
    const mesh = (base: number, k: number): pc.Mesh | null => { if (!k) return null; const m = new pc.Mesh(this.device); m.vertexBuffer = any.vertexBuffer; m.indexBuffer[0] = ib; m.primitive[0] = { ...any.primitive[0]!, base, count: k }; m.aabb = any.aabb; m.incRefCount(); return m; }, a = count(0, 1), solid = mesh(0, a);
    dst.lods = [{ solid, opaque: solid, cabin: null, hall: null, way: null, cut: mesh(a, count(0, 3)), tris: (a + count(0, 3)) / 3 }]; const add: pc.MeshInstance[][] = [[], [], []]; this.drawn(dst, add); this.hand(add);
  }
  private move(into: number, out: boolean): void {
    const q = this.kept.get(into)!, lods = this.models[q.from]!.lods, gpu = (this.device as unknown as { wgpu: GPUDevice }).wgpu, e = gpu.createCommandEncoder(), keep = (q.ib as unknown as Chip).impl.buffer, empty: [GPUBuffer, number, number][] = []; let at = 0;
    for (let l = 0; l < q.levels; l++) for (const k of [0, 2]) { const ib = (k ? lods[l]?.cut : lods[l]?.solid)?.indexBuffer[0] as unknown as Chip | undefined; if (ib) for (const r of q.ranges) { const w = ib.bytesPerIndex, a = r[l * 4 + k]! * w, n = r[l * 4 + k + 1]! * w, b = ib.impl.buffer; if (!n) continue; if (out) { e.copyBufferToBuffer(b, a, keep, at, n); empty.push([b, a, n]); } else e.copyBufferToBuffer(keep, at, b, a, n); at += n; } }
    gpu.queue.submit([e.finish()]); for (const [b, a, n] of empty) gpu.queue.writeBuffer(b, a, new Uint8Array(n));
  }
  /** Back into the model they came from. */
  putBack(into: number): void {
    const q = this.kept.get(into); if (!q) return; this.move(into, false); this.kept.delete(into); const m = this.models[into]!, drop: pc.MeshInstance[][] = [[], [], []]; for (const d of m.draws) drop[d.view]!.push(d.mi); [this.r.gLayer, ...this.r.shadowLayers].forEach((l, i) => { if (drop[i]!.length) l.removeMeshInstances(drop[i]!, true); });
    for (const { mi } of m.draws) { (mi as unknown as { clearShaders(): void }).clearShaders(); mi.destroy(); } m.draws = []; m.lods = []; q.ib.destroy();
  }
  /** One moving thing may have a level finer than all others: the slot of the vehicle that the visitor drives, and how much of it is drawn that way (app/finest.ts). Only in the picture: its shadow stays that of the ordinary levels. */
  readonly best = { slot: -1, share: 0 };
  /** The finest level of a model, any time after `finish`, out of materials that were there from the start and with moving parts that the near level has too. */
  refine(model: number, p: PackedGeo): void {
    const m = this.models[model]!; if (m.fine || m.shelf || !m.lods.length) return; const u = new Uint16Array(p.buf); for (let i = 12; i < u.length; i += 14) if (u[i]! >= uploadedMats) { console.error(`model ${m.id} uses a material that was defined too late`); return; }
    sameParts(m.id, p, { ...p, parts: m.moves }); m.fine = meshes(this.device, p); const add: pc.MeshInstance[][] = [[], [], []]; this.draw(m, m.fine, m.lods.length, 1, add); this.r.gLayer.addMeshInstances(add[0]!, true);
  }
  /** Holds the `k`th lift of a model at a height, now and in the last frame; `null`: it goes by its timetable again; 'gone': it is not drawn. */
  lift(model: number, k: number, at: readonly [now: number, before: number] | null | 'gone'): void { const o = this.models[model]!.partBase * 4 + k * 8 + 6, f = this.held; f[0] = at === 'gone' ? -1 : at ? at[0] + 1 : 0; f[1] = at && at !== 'gone' ? at[1] + 1 : 0; this.partBuf.write(o * 4, f, 0, 2); }
  private partBuf!: pc.StorageBuffer; private readonly held = new Float32Array(2);

  /** Add a permanent instance. Returns its slot, usable with `poke`. */
  place(model: number, p: Placement): number {
    const i = this.alloc(1); this.write(i, p); this.models[model]!.list.push(i); return i;
  }
  /** Reserve consecutive slots at the end for objects that move. Call after all `place` calls. */
  reserve(count: number): number { const i = this.alloc(count); if (!this.dynStart) this.dynStart = i; return i; }
  /** Places, out of sight for now, for what comes when everything else has long been there. Before the first `reserve`. */
  spare(count: number): number { const i = this.alloc(count); for (let k = 0; k < count; k++) this.write(i + k, { x: 0, y: -100, z: 0, yaw: 0 }); return i; }
  /** Such a model, without moving parts, and its instances in spare places from `first` on; without any it can be used with `setDynamic`. */
  join(id: string, lods: PackedGeo[], o: ModelOpts, first: number, list: readonly Placement[]): number {
    const k = this.addModel(id, lods, o), md = this.models[k]!; list.forEach((p, i) => { this.write(first + i, p); this.poke(first + i); md.list.push(first + i); }); const add: pc.MeshInstance[][] = [[], [], []]; this.ready(md, add); this.hand(add); if (md.shelf) this.seat.late = true; return k;
  }
  private alloc(c: number): number {
    while ((this.n + c) * 16 > this.f.length) { const g = new Float32Array(this.f.length * 2); g.set(this.f); this.f = g; this.u = new Uint32Array(g.buffer); }
    const i = this.n; this.n += c; return i;
  }
  private write(i: number, p: Placement): void {
    const o = i * 16, f = this.f, sx = p.sx ?? 1;
    f[o] = p.x; f[o + 1] = p.y; f[o + 2] = p.z; f[o + 3] = p.yaw; f[o + 4] = p.x; f[o + 5] = p.y; f[o + 6] = p.z; f[o + 7] = p.yaw;
    f[o + 8] = sx; f[o + 9] = p.sy ?? sx; f[o + 10] = p.pitch ?? 0; f[o + 11] = p.drop ?? 0; this.u[o + 12] = p.tint ?? 0xffffff; this.u[o + 13] = (p.bits ?? 0) >>> 0; f[o + 14] = p.seed ?? 0.5; f[o + 15] = p.arc ?? 0;
  }
  /** Direct access for per-frame writers (vehicles, signals). 16 words per slot. */
  get floats(): Float32Array { return this.f; }
  get uints(): Uint32Array { return this.u; }
  private readonly dirty: number[] = [];
  /** Mark a static slot as changed (for example a signal lamp). */
  poke(i: number): void { if (i < this.dynStart || !this.dynStart) { this.dirty.push(i); this.stirred(i); } }
  /** Which model a fixed slot belongs to, and its place in that model's `inst`. */ private readonly owner = new Map<number, { m: Model; k: number }>();
  /** If it stands elsewhere now, or has another size, what was in sight of its model is looked for anew. */
  private stirred(i: number): void {
    const w = this.owner.get(i); if (!w || w.m.inst[w.k] !== i) return; const t = w.m.tight, q = w.k * 5, a = t[q]!, b = t[q + 1]!, c = t[q + 2]!, d = t[q + 3]!; this.tighten(w.m, w.k); if (t[q] !== a || t[q + 1] !== b || t[q + 2] !== c || t[q + 3] !== d) w.m.seen.fill(null);
  }
  /** Uploads what has changed: slots that lie close together in one go, those far apart on their own. */
  private changed(): void {
    const l = this.dirty.sort((a, b) => a - b); for (let k = 0; k < l.length; ) { const a = l[k]!; let b = a; while (k < l.length && l[k]! - b <= 48) b = l[k++]!; this.insts.write(a * 64, this.f, a * 16, (b - a + 1) * 16); } l.length = 0;
  }
  /** One of its instances goes up to `by` metres farther from where it was placed than it is looked for (knocked.ts), or less again. */
  stray(model: number, slot: number, by: number): void { const m = this.models[model]; if (!m) return; for (let q = 0; q < m.cells.length; q += 6) { const a = m.cells[q + 4]!, b = m.cells[q + 5]!; for (let k = a; k < b; k++) if (m.inst[k] === slot) { m.cells[q + 3]! += by; for (let g = 0; g < m.blocks.length; g += 6) if (q >= m.blocks[g + 4]! && q < m.blocks[g + 5]!) m.blocks[g + 3]! += by; m.seen.fill(null); return; } } }
  hides(model: number): boolean { return model >= 0 && this.models[model]!.hidden; }
  /** How much of a moving thing is there: below 1 only some of its pixels are drawn. */
  setThere(slot: number, share: number): void { this.there[slot - this.dynStart] = share; }
  setHidden(model: number, on: boolean): void { this.models[model]!.hidden = on; }

  async finish(): Promise<void> {
    if (!this.dynStart) this.dynStart = this.n;
    this.insts = storage(this.device, this.f.subarray(0, this.n * 16));
    this.visData = new Uint32Array(this.n * (VIEWS + 1) + 1024); this.vis = storage(this.device, this.visData.byteLength); this.lodTmp = new Uint8Array(this.n * 2); this.live = new Uint32Array(this.n * 2); this.there = new Float32Array(this.n - this.dynStart + 1).fill(1);
    if (this.n >= 1 << 20) console.error('too many things for the 20 bits of a slot, see some.wgsl');
    const partBuf = this.partBuf = storage(this.device, new Float32Array(this.parts.length ? this.parts : [0, 0, 0, 0]));
    for (const m of this.mats) { m.setParameter('insts', this.insts); m.setParameter('visIdx', this.vis); m.setParameter('partDefs', partBuf); }
    await this.show(this.models);
  }
  /** Hands models over to the layers, one draw for every level, view and kind of surface. */
  private async show(models: readonly Model[]): Promise<void> {
    const add: pc.MeshInstance[][] = [[], [], []]; for (const md of models) { this.ready(md, add); const r = rest(); if (r) await r; } this.hand(add);
  }
  private ready(md: Model, add: pc.MeshInstance[][]): void { this.group(md); md.blends = (md.shelf?.all ?? md.lods).length > 1 || md.maxDist < 1e9; this.drawn(md, add); }
  private hand(add: pc.MeshInstance[][]): void { [this.r.gLayer, ...this.r.shadowLayers].forEach((l, i) => l.addMeshInstances(add[i]!, true)); }
  /** Where the shapes were last chosen for, and how often that has begun. */ private seat = { x: Infinity, z: Infinity, turn: 0, /** something has joined since */ late: false };
  /** Phones: brings the shapes from the shelf that can be seen from around here, and takes the others off the chip. A few at a time while somebody walks, so that no frame waits for it. */
  async stock(x: number, z: number): Promise<void> {
    if (!LEAN) return; const s = this.seat, turn = ++s.turn, step = Math.hypot(x - s.x, z - s.z) < 4 * AROUND ? 2 : 24; s.x = x; s.z = z; s.late = false;
    const todo = this.models.filter((m) => m.shelf).map((m) => ({ m, h: m.shelf!, k: this.least(m, x, z) })).filter((q) => q.k !== q.h.from).sort((a, b) => b.k - b.h.from - (a.k - a.h.from)); // what goes makes room first
    for (let i = 0; i < todo.length; i += step) {
      const some = todo.slice(i, i + step), got = await Promise.all(some.map(({ h, k }) => Promise.all(h.all.slice(k, h.from).map((q) => q.take())).catch((err: unknown) => { console.warn('a shape did not come back:', err); return null; }))); if (turn !== s.turn) return;
      some.forEach(({ m, k }, j) => { if (got[j]) this.swap(m, k, got[j]!); });
    }
  }
  /** The finest level of a model that anybody within AROUND of a place could see; the number of its levels if it is out of sight. Whatever moves counts as near. */
  private least(m: Model, x: number, z: number): number {
    const f = this.f, { all, dist } = m.shelf!; if (!m.list.length) return 0; let k = all.length;
    for (const i of m.list) {
      const o = i * 16, s = f[o + 8]!, R = m.radius * Math.max(s, f[o + 9]!), d = Math.hypot(f[o]! - x, f[o + 2]! - z) - AROUND; if (!m.standIn && d > m.maxDist + R) continue;
      const near = Math.max(0, d - R * 0.5) / Math.max(s, 0.5); let l = 0; while (l < all.length - 1 && near > dist[l]! * (1 + BLEND)) l++; if (l < k) k = l; if (!k) break;
    }
    return k;
  }
  /** A model with its levels from the `k`th on; `more` are those that were not there yet. */
  private swap(m: Model, k: number, more: PackedGeo[]): void {
    const h = m.shelf!, gone = m.lods.slice(0, Math.max(0, k - h.from)), layers = [this.r.gLayer, ...this.r.shadowLayers], add: pc.MeshInstance[][] = [[], [], []], drop: pc.MeshInstance[][] = [[], [], []];
    for (const d of m.draws) drop[d.view]!.push(d.mi); layers.forEach((l, i) => { if (drop[i]!.length) l.removeMeshInstances(drop[i]!, true); });
    const fresh = more.map((p) => meshes(this.device, p)); for (const l of fresh) for (const q of partsOf(l)) q.incRefCount(); // (or the buffers would go with the first thing that draws them)
    m.lods = [...fresh, ...m.lods.slice(gone.length)]; m.lodDist = h.dist.slice(k); h.from = k; m.seen.fill(null); m.drew.fill(true); for (const { mi } of m.draws) { (mi as unknown as { clearShaders(): void }).clearShaders(); mi.destroy(); } m.draws = []; this.drawn(m, add); layers.forEach((l, i) => { if (add[i]!.length) l.addMeshInstances(add[i]!, true); });
    const old = new Set<{ destroy(): void }>(); for (const l of gone) for (const q of partsOf(l)) { old.add(q.vertexBuffer); old.add(q.indexBuffer[0]!); } for (const b of old) b.destroy();
  }
  /** What draws a model, for each of the views. */
  private drawn(md: Model, add: pc.MeshInstance[][]): void {
      md.lods.forEach((l, lod) => this.draw(md, l, lod, md.shadow > 0 ? VIEWS : 1, add));
  }
  private draw(md: Model, l: Level, lod: number, views: number, add: pc.MeshInstance[][]): void {
      [l.opaque, l.cut, l.cabin, l.hall, l.way].forEach((main, k) => {
        for (let view = 0; view < views; view++) {
          const mesh = !view ? main : k === 0 ? l.solid : k === 1 ? l.cut : null, first = Math.min(md.lods.length - 1, 1); if (!mesh || (view && lod < first) || (view === 1 && lod > first)) continue;
          const mi = new pc.MeshInstance(mesh, this.mats[k]!, new pc.GraphNode()); mi.cull = false; mi.setInstancing(true as any); (mi as any).instancingCount = 0; mi.visible = false;
          mi.setParameter('visBase', 0); mi.setParameter('partBase', md.partBase);
          // solid surfaces have a shader of their own for what is there in part, because dropping pixels costs all the others their early test of depth
          md.draws.push({ mi, view, lod, base: 0, part: k === 0 ? 0 : 2 }); add[view]!.push(mi); if (view === 1 || k || !md.blends) continue;
          const half = new pc.MeshInstance(mesh, this.mats[5]!, new pc.GraphNode()); half.cull = false; half.setInstancing(true as any); (half as any).instancingCount = 0; half.visible = false; half.setParameter('visBase', 0); half.setParameter('partBase', md.partBase); md.draws.push({ mi: half, view, lod, base: 0, part: 1 }); add[view]!.push(half);
        }
      });
  }

  /** Tell a model which reserved slots it should draw this frame. Slots must be consecutive. */
  setDynamic(model: number, first: number, count: number): void { const m = this.models[model]!; m.dyn0 = first; m.dynN = count; }

  /** Sort a model's fixed instances into patches of the city, so that far or hidden ones are skipped together. */
  private group(m: Model): void {
    const f = this.f, S = 72, key = (i: number) => { const a = Math.floor(f[i * 16]! / S) + 2048, b = Math.floor(f[i * 16 + 2]! / S) + 2048; return ((a >> 3) * 512 + (b >> 3)) * 64 + (a & 7) * 8 + (b & 7); }, l = m.list.map((i) => [key(i), i] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]), cells: number[] = [], blocks: number[] = []; let last = -1;
    m.inst = Uint32Array.from(l, (q) => q[1]);
    for (let a = 0; a < l.length; ) {
      let b = a; const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (; b < l.length && l[b]![0] === l[a]![0]; b++) { const o = l[b]![1] * 16; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, f[o + k]!); hi[k] = Math.max(hi[k]!, f[o + k]!); } }
      const c = [0, 1, 2].map((k) => (lo[k]! + hi[k]!) / 2); let r = 0;
      for (let q = a; q < b; q++) { const o = l[q]![1] * 16, s = Math.max(f[o + 8]!, f[o + 9]!); r = Math.max(r, Math.hypot(f[o]! - c[0]!, f[o + 1]! + m.cy * f[o + 9]! - c[1]!, f[o + 2]! - c[2]!) + m.radius * s); }
      const block = Math.floor(l[a]![0] / 64); if (block !== last) { last = block; blocks.push(0, 0, 0, 0, cells.length, 0); } blocks[blocks.length - 1] = cells.length + 6;
      cells.push(c[0]!, c[1]!, c[2]!, r, a, b); a = b;
    }
    for (let q = 0; q < blocks.length; q += 6) { // a ball around all patches of a block
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let p = blocks[q + 4]!; p < blocks[q + 5]!; p += 6) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, cells[p + k]! - cells[p + 3]!); hi[k] = Math.max(hi[k]!, cells[p + k]! + cells[p + 3]!); }
      for (let k = 0; k < 3; k++) blocks[q + k] = (lo[k]! + hi[k]!) / 2; for (let p = blocks[q + 4]!; p < blocks[q + 5]!; p += 6) blocks[q + 3] = Math.max(blocks[q + 3]!, Math.hypot(cells[p]! - blocks[q]!, cells[p + 1]! - blocks[q + 1]!, cells[p + 2]! - blocks[q + 2]!) + cells[p + 3]!);
    }
    m.blocks = new Float32Array(blocks);
    m.cells = new Float32Array(cells); m.seen = [null, null, null]; m.tight = new Float32Array(l.length * 5);
    for (let k = 0; k < l.length; k++) { this.tighten(m, k); this.owner.set(m.inst[k]!, { m, k }); }
  }
  private tighten(m: Model, k: number): void { const f = this.f, o = m.inst[k]! * 16, t = m.tight, q = k * 5; t[q] = f[o]!; t[q + 1] = f[o + 1]! + m.cy * f[o + 9]!; t[q + 2] = f[o + 2]!; t[q + 3] = m.radius * Math.max(f[o + 8]!, f[o + 9]!); t[q + 4] = Math.max(f[o + 8]!, 0.5); }
  /** Whether what was found from a pose still holds for a view. */
  private holds(p: Pose, view: number, cam: { x: number; y: number; z: number }, planes: Float32Array, lod: number, casc: readonly { x: number; z: number; r: number }[]): boolean {
    if (p.asked !== this.tick) {
      p.asked = this.tick; const near = lod === p.lod && Math.abs(cam.x - p.x) + Math.abs(cam.y - p.y) + Math.abs(cam.z - p.z) < SLACK * 0.8; let same = near; p.soon = Math.abs(cam.x - p.x) + Math.abs(cam.y - p.y) + Math.abs(cam.z - p.z) > SLACK * 0.4;
      for (let k = 0; same && k < 20; k += 4) if (Math.abs(planes[k]! - p.planes[k]!) + Math.abs(planes[k + 1]! - p.planes[k + 1]!) + Math.abs(planes[k + 2]! - p.planes[k + 2]!) > TURN * 0.8) same = false;
      p.ok[0] = same; for (let v = 1; v < VIEWS; v++) { const c = casc[v - 1]!, q = p.casc[v - 1]!; p.ok[v] = near && Math.abs(c.x - q.x) + Math.abs(c.z - q.z) + Math.abs(c.r - q.r) < SLACK * 0.8; }
    }
    return p.ok[view]!;
  }
  private tick = 0; private turn = 0;

  /** Cull, choose LODs, upload. `planes` = 5 inward world-space planes (left, right, bottom, top, near) as [nx, ny, nz, d]. */
  update(cam: { x: number; y: number; z: number }, planes: Float32Array, lodScale: number, casc: { x: number; z: number; r: number }[]): void {
    this.tick++; if (LEAN && (this.seat.late || Math.hypot(cam.x - this.seat.x, cam.z - this.seat.z) > AROUND / 2)) void this.stock(cam.x, cam.z);
    const f = this.f, V = this.visData, tmp = this.lodTmp, live = this.live, cnt = this.cnt, off = this.off; let top = 0, tris = 0, inst = 0, n = 0;
    const put = (entry: number | null, level: number, part: boolean): void => { if (entry === null) return; const at = level * 2 + (part ? 1 : 0); live[n] = entry; tmp[n++] = at; cnt[at]!++; };
    let pose: Pose | null = null;
    if (easy()) SLACK = 7; let at0 = 0;
    for (const m of this.models) {
      at0++; if (!m.draws.length) continue; const L = m.lods.length, cells = m.cells, C = m.hidden || !L ? 0 : cells.length;
      for (let view = 0; view < VIEWS; view++) {
        if (view > 0 && m.shadow <= 0) continue;
        const all = view === 0 && m.fine ? L + 1 : L; for (let l = 0; l < all * 2; l++) cnt[l] = 0; const given = view === 0 && this.giving.length > 0 && m.radius < 1;
        const c = view > 0 ? casc[view - 1]! : null, maxD = view === 0 ? m.maxDist / lodScale : Math.min(m.standIn ? Infinity : m.maxDist / lodScale, view === 1 ? 60 : m.shadow); n = 0;
        // the first map with one level for all, so that nothing changes there; the second changes as softly as the picture. Both make do with the next coarser level
        const first = c ? Math.min(L - 1, 1) : 0, last = view === 1 ? 0 : L - 1 - first;
        const was = m.seen[view]!; const k0 = m.dyn0, k1 = m.dyn0 + (m.hidden || !L ? 0 : m.dynN);
        if (C && was && this.tick < was.until && this.holds(was.pose, view, cam, planes, lodScale, casc) && !(was.pose.soon && ((at0 + this.tick) & 7) === 0)) { n = was.n; for (let k = 0; k < n; k++) { live[k] = was.live[k]!; cnt[(tmp[k] = was.tmp[k]!)]!++; } }
        else if (C) { // what stands still
          const t = m.tight, inst = m.inst, dist = m.lodDist, mid = m.cy * 1.5, blends = m.blends && view !== 1, rise = Math.min(maxD * RISE, RISE_MAX);
          const wide = m.blocks; for (let g = 0; g < wide.length; g += 6) {
           const gx = wide[g]!, gy = wide[g + 1]!, gz = wide[g + 2]!, G = wide[g + 3]!, hx = gx - cam.x, hz = gz - cam.z, gd = hx * hx + hz * hz; if (gd > (maxD + G) * (maxD + G)) continue;
           if (c) { const ex = gx - c.x, ez = gz - c.z, rr = c.r + G + mid + SLACK; if (ex * ex + ez * ez > rr * rr) continue; }
           else { const dy = gy - cam.y, far = SLACK + TURN * (Math.sqrt(gd + dy * dy) + G); let out = false; for (let p = 0; p < 20; p += 4) if (planes[p]! * gx + planes[p + 1]! * gy + planes[p + 2]! * gz + planes[p + 3]! < -G - far) { out = true; break; } if (out) continue; }
           for (let q = wide[g + 4]!, qe = wide[g + 5]!; q < qe; q += 6) {
            const x = cells[q]!, y = cells[q + 1]!, z = cells[q + 2]!, R = cells[q + 3]!, dx = x - cam.x, dz = z - cam.z, cd2 = dx * dx + dz * dz; if (cd2 > (maxD + R) * (maxD + R)) continue; let whole = false;
            if (c) { const ex = x - c.x, ez = z - c.z, rr = c.r + R + mid + SLACK; if (ex * ex + ez * ez > rr * rr) continue; }
            else { let out = false; const dy = y - cam.y, far = SLACK + TURN * (Math.sqrt(cd2 + dy * dy) + R); whole = true; for (let p = 0; p < 20; p += 4) { const e = planes[p]! * x + planes[p + 1]! * y + planes[p + 2]! * z + planes[p + 3]!; if (e < -R - far) { out = true; break; } if (e < R) whole = false; } if (out) continue; }
            const b = cells[q + 5]!;
            for (let k = cells[q + 4]!; k < b; k++) {
              const o = k * 5, x = t[o]!, z = t[o + 2]!, R = t[o + 3]!, dx = x - cam.x, dz = z - cam.z, d2 = dx * dx + dz * dz; if (d2 > (maxD + R) * (maxD + R)) continue; const y = t[o + 1]!, dy = y - cam.y, full = Math.sqrt(d2 + dy * dy);
              if (c) { const ex = x - c.x, ez = z - c.z, rr = c.r + R + mid + SLACK; if (ex * ex + ez * ez > rr * rr) continue; }
              else if (!whole) { const far = R + SLACK + TURN * full; let out = false; for (let p = 0; p < 20; p += 4) if (planes[p]! * x + planes[p + 1]! * y + planes[p + 2]! * z + planes[p + 3]! < -far) { out = !(this.u[inst[k]! * 16 + 13]! & LOOSE) || planes[p]! * x + planes[p + 1]! * y + planes[p + 2]! * z + planes[p + 3]! < -far - m.cy * 2; if (out) break; } if (out) continue; } // (the middle of what lies on its side is not above its origin)
              const i = inst[k]!, d = Math.max(0, full - R * 0.5) * lodScale / t[o + 4]!; let l = 0; while (l < last && d > dist[l]!) l++;
              const up = Math.min(1, (maxD + R - Math.sqrt(d2)) / rise); if (!blends) { if (up > 0) put(i, first + l, false); continue; }
              if (up < 1) { put(some(i, up, false), first + l, true); continue; }
              const near = l < last && d > dist[l]! * (1 - BLEND) ? l : l > 0 && d < dist[l - 1]! * (1 + BLEND) ? l - 1 : -1; if (near < 0) { put(i, first + l, false); continue; } // (the nearer one of the two that share it)
              const share = (d / dist[near]! - 1 + BLEND) / (2 * BLEND), a = some(i, share, true), e = some(i, share, false); put(a, first + near, a !== i); put(e, first + near + 1, e !== i);
            }
           }
          }
          pose ??= { x: cam.x, y: cam.y, z: cam.z, lod: lodScale, planes: planes.slice(0, 20), casc: casc.map(({ x, z, r }) => ({ x, z, r })), asked: this.tick, ok: [true, true, true], soon: false };
          const s = was && was.live.length >= n ? was : (m.seen[view] = { n: 0, live: new Uint32Array(n + (n >> 1)), tmp: new Uint8Array(n + (n >> 1)), until: 0, pose }); s.pose = pose; s.n = n; for (let k = 0; k < n; k++) { s.live[k] = live[k]!; s.tmp[k] = tmp[k]!; }
          s.until = this.tick + FRAMES + ((this.turn = (this.turn * 5 + 3) & 31)); // (not all in the same frame)
        }
        for (let i = k0; i < k1; i++) { // what moves
          const o = i * 16, x = f[o]!, z = f[o + 2]!, s = f[o + 8]!, R = m.radius * Math.max(s, f[o + 9]!), dx = x - cam.x, dz = z - cam.z, d2 = dx * dx + dz * dz; if (d2 > (maxD + R) * (maxD + R)) continue;
          const y = f[o + 1]! + m.cy * f[o + 9]!;
          if (c) { const ex = x - c.x, ez = z - c.z, rr = c.r + R + m.cy * 1.5; if (ex * ex + ez * ez > rr * rr) continue; }
          else { let out = false; for (let p = 0; p < 20; p += 4) if (planes[p]! * x + planes[p + 1]! * y + planes[p + 2]! * z + planes[p + 3]! < -R) { out = !(this.u[o + 13]! & LOOSE) || planes[p]! * x + planes[p + 1]! * y + planes[p + 2]! * z + planes[p + 3]! < -R - m.cy * 2; if (out) break; } if (out) continue; }
          const dy = y - cam.y, d = Math.max(0, Math.sqrt(d2 + dy * dy) - R * 0.5) * lodScale / Math.max(s, 0.5);
          let l = 0; while (l < last && d > m.lodDist[l]!) l++;
          let up = coming(maxD, R, Math.sqrt(d2)) * this.there[i - this.dynStart]!; if (given) for (const g of this.giving) if ((x - g.x) ** 2 + (z - g.z) ** 2 < 0.3) up *= g.share;
          if (all > L && i === this.best.slot) { const k = this.best.share; put(some(i, k, false), L, k < 1); put(some(i, k, true), l, true); continue; }
          if (view === 1 || !m.blends) { if (up > 0) put(i, first + l, false); continue; }
          if (up < 1) { put(some(i, up, false), first + l, true); continue; }
          const near = l < last && d > m.lodDist[l]! * (1 - BLEND) ? l : l > 0 && d < m.lodDist[l - 1]! * (1 + BLEND) ? l - 1 : -1;
          if (near < 0) { put(i, first + l, false); continue; }
          const share = (d / m.lodDist[near]! - 1 + BLEND) / (2 * BLEND), a = some(i, share, true), b = some(i, share, false); put(a, first + near, a !== i); put(b, first + near + 1, b !== i);
        }
        if (!n && !m.drew[view]) continue; m.drew[view] = n > 0; // nothing in sight, as before: nobody has to be told
        for (let l = 0; l < all * 2; l++) { off[l] = top; top += cnt[l]!; }
        for (const d of m.draws) if (d.view === view) { const a = d.lod * 2 + (d.part === 1 ? 1 : 0), k = cnt[a]! + (d.part === 2 ? cnt[a + 1]! : 0); if (d.mi.visible !== k > 0) d.mi.visible = k > 0; if (k > 0) { (d.mi as any).instancingCount = k; if (d.base !== off[a]) d.mi.setParameter('visBase', (d.base = off[a]!)); } }
        for (let l = 0; l < all; l++) { const k = cnt[l * 2]! + cnt[l * 2 + 1]!; tris += k * (m.lods[l] ?? m.fine!).tris; if (view === 0) inst += k; }
        for (let k = 0; k < n; k++) V[off[tmp[k]!]!++] = live[k]!;
      }
    }
    if (top) upload(this.vis, V, 0, top);
    const dynN = this.n - this.dynStart; if (dynN > 0) this.insts.write(this.dynStart * 64, this.f, this.dynStart * 16, dynN * 16);
    if (this.dirty.length) this.changed();
    this.stats.instances = inst; this.stats.triangles = tris;
  }
}
