/**
 * The frame. G-buffer raster → ray-traced sun shadows, bounce light and reflections → deferred lighting → air →
 * temporal upscaling → weather particles → bloom, exposure, tone mapping.
 *
 * Everything runs as PlayCanvas frame passes on the main camera, at an internal resolution that adapts to hold 60 fps.
 */
import * as pc from 'playcanvas';
import type { EnvState } from '../shared/env.ts';
import { LEAN } from '../shared/device.ts';
import { WORLD, worldGrid } from '../shared/geo-ref.ts';
import { landSlope, liftAt, riseAt, slopeFrom } from '../shared/rise.ts';
import { FrameData, RT_FLAG } from './frame.ts';
import { Kernel, KernelPass, storage, tex2D, upload, type ParamValue } from './gpu.ts';
import { meanwhile } from './ahead.ts';
import { MetroLight } from './metro.ts';
import type { Bvh } from './bvh.ts';
import { HF_H, HF_TEXEL, HF_W } from '../world/city.ts';
import { shareStructs } from './material.ts';
import { noiseTable } from './noise.ts';
import './chunks.ts';
import { MAX_LIGHTS, MAX_LISTED } from '../world/lights.ts';
import { REACH_DIRS } from '../world/reach.ts';
import traceSrc from './wgsl/trace.wgsl' with { type: 'text' };
import denoiseSrc from './wgsl/denoise.wgsl' with { type: 'text' };
import sunSrc from './wgsl/sunshadow.wgsl' with { type: 'text' };
import lightSrc from './wgsl/lighting.wgsl' with { type: 'text' };
import volumeSrc from './wgsl/volume.wgsl' with { type: 'text' };
import taaSrc from './wgsl/taa.wgsl' with { type: 'text' };
import taaPreSrc from './wgsl/taapre.wgsl' with { type: 'text' };
import postSrc from './wgsl/post.wgsl' with { type: 'text' };
import toneSrc from './wgsl/tonemap.wgsl' with { type: 'text' };
import fieldSrc from './wgsl/fields.wgsl' with { type: 'text' };
import carrySrc from './wgsl/carry.wgsl' with { type: 'text' };
import { assemble } from './gpu.ts';
import { Veil } from './veil.ts';
import { easy } from '../shared/easy.ts';

export interface SkyLike { passes: pc.FramePass[]; map: pc.Texture; sh: pc.StorageBuffer; /** 12 × vec4f, parameters of `skyDiscs`. */ discs: pc.StorageBuffer; sunColor: number[]; moonColor: number[]; /** Density of the haze against a usual day. */ haze?: number; update(env: EnvState, dt: number, camY: number): void }

/** GPU resources describing the static world, shared by raster materials and ray-tracing kernels. */
export interface WorldBuffers {
  bvhNodes: pc.StorageBuffer; bvhPrims: pc.StorageBuffer;
  bldgs: pc.StorageBuffer; walls: pc.StorageBuffer; shops: pc.StorageBuffer; mats: pc.StorageBuffer;
  pbrA: pc.Texture; pbrB: pc.Texture; interiors: pc.Texture;
  groundMap: pc.Texture; lampMap: pc.Texture; cityHeight: pc.Texture; /** what cityHeight was made of */ heights: Float32Array; /** lettering and pictures for the LED boards */ screens: pc.Texture;
}

interface Targets {
  w: number; h: number; hw: number; hh: number; vw: number; vh: number;
  gbA: pc.Texture; gbN: pc.Texture; gbE: pc.Texture; gbV: pc.Texture; depth: pc.Texture; rt: pc.RenderTarget;
  /** x sun, y closeness, z mean sun of the last frames, w one more than that mean with this frame in it */ shadow: [pc.Texture, pc.Texture]; /** alpha: how much the sun on this spot has just changed */ hdr: pc.Texture; /** the same as bright as it appears, for the upscaler */ seen: pc.Texture; /** how near the nearest thing is in each pixel or beside it, this frame and the last one */ near: [pc.Texture, pc.Texture]; halfN: [pc.Texture, pc.Texture];
  giRaw: pc.Texture; gi: [pc.Texture, pc.Texture]; giTmp: pc.Texture; giOut: pc.Texture;
  reRaw: pc.Texture; re: [pc.Texture, pc.Texture]; reOut: pc.Texture;
  vol: [pc.Texture, pc.Texture]; fx: pc.Texture; fxRt: pc.RenderTarget;
}

export const SHADOW_SIZE = LEAN ? 1024 : 2048;
const SHADOW_RANGE = 600;
/** Moving lights a cell can hold; the loop in lighting.wgsl reads the same number. */
/** Where the boxes of the vehicles begin in their buffer, in vec4u, after the cells; and how many fit. */
const BOX_AT = 32 * 32 * 2, MAX_BOXES = 420;
const DYN_SLOTS = 12;
/** Cells of 16 m that know which lamps reach them, `worldCell` in the shaders. */
const LAMP_CELLS = worldGrid(16);
/** Fixed lamps that lighting.wgsl looks at in one cell. */
const LAMPS_A_CELL = 24;

/** Metres after which the way of the wind begins anew: everything that flutters by it is then where it was, see `blow` in frame.ts. */
const GUSTS = 1600 * Math.PI;

/**
 * The order of drawing. What is solid comes first, near things before far ones. Then whatever has holes (leaves, people who fade in, railings): the chip has to
 * work such a pixel out to know whether it is there at all, so the solid things had better hide it before. After them the pictures of far trees, behind all that is near. Last come the lake, the land beyond and the
 * suburbs: one huge mesh each, whose middle says nothing about how far away they are, and nearly always hidden by the city.
 */
const FAR = /^(Lake|Land|Homes|Ways|Wood|WoodNear|Works|Herd|Fleet|Glow|CityHorizon)$/, HOLES = /^(UberCut|UberSome|Papers|Banners|WallPaint|Crowd|Flora|FloraSome|Beads\d*|Trim.*|Critters|Flutter|Flags|Marks|Turf.*|Leads|Fence.*|Guests|Solids.*)$/;
const bucketOf = (m: pc.Material): number => { const n = (m as { shaderDesc?: { uniqueName?: string } }).shaderDesc?.uniqueName ?? m.name; return FAR.test(n) ? 200 : n === 'FarTrees' ? 160 : HOLES.test(n) ? 127 : 60; };

export class Renderer {
  readonly device: pc.GraphicsDevice;
  readonly frame: FrameData;
  readonly gLayer = new pc.Layer({ name: 'GBuffer', opaqueSortMode: pc.SORTMODE_FRONT2BACK });
  /** People, and what lies below ground: seen when the city is not. */ readonly folk = new pc.Layer({ name: 'Folk', opaqueSortMode: pc.SORTMODE_FRONT2BACK }); readonly deep = new pc.Layer({ name: 'Deep', opaqueSortMode: pc.SORTMODE_FRONT2BACK });
  /** Metres the wind has gone; its speed and direction in the last frame. */ private blow: [number, number, number] = [0, 0, -0.6];
  readonly shadowLayers = [new pc.Layer({ name: 'SunShadow0', opaqueSortMode: pc.SORTMODE_NONE }), new pc.Layer({ name: 'SunShadow1', opaqueSortMode: pc.SORTMODE_NONE })] as const;
  readonly fxLayer = new pc.Layer({ name: 'Fx', opaqueSortMode: pc.SORTMODE_NONE, transparentSortMode: pc.SORTMODE_NONE });
  /** Lights: static ones first, then up to 64 dynamic. */
  readonly lights: pc.StorageBuffer; readonly lightCells: pc.StorageBuffer; readonly lightIdx: pc.StorageBuffer;
  readonly exposure: pc.StorageBuffer;
  /** Vehicles as boxes, see cars.wgsl: 32 x 32 cells of eight addresses, then sixteen numbers per box. */ private readonly cars: pc.StorageBuffer; private readonly carData = new Uint32Array(BOX_AT * 4 + MAX_BOXES * 16).fill(0xffffffff); private readonly carFloats = new Float32Array(this.carData.buffer);
  private readonly dynCells: pc.StorageBuffer; private readonly dynData = new Uint32Array(32 * 32 * DYN_SLOTS).fill(0xffffffff); private readonly dynWeight = new Float32Array(32 * 32 * DYN_SLOTS);

  /** What stands behind buildings, see veil.ts. */ readonly veil: Veil;
  rt = { reflections: true, shadows: true, gi: true, volumetrics: true };
  /** The city is drawn with `scale` × `scale` of `base` pixels, and rebuilt from many such frames with up to `output` pixels. All three may change at any time. */
  scale = 0.67; base = 2.3e6; output = 5.3e6;
  debugMode = 0;
  /** See taa.wgsl; `truth` collects without limits, for tests with everything at rest. */ tune = [16, 4, 2, 2.6, 2, 2, 0.1, 0.1, 1, 0.12, 0.25, 0.5, 0.35, 0.6, 1, 1, 0.02, 1.5, -0.62, 1.5]; truth = false;
  /** The fewer pixels the picture is rebuilt from, the more of its edges has to be brought back. */ get sharpness(): number { return this.scale < 0.6 ? 0.85 : 0.6; } vignette = 0.12; grain = 0.012; saturation = 1.42;
  /** Film look: contrast exponent, gain, and how strongly each part of the view adapts on its own. */
  /** Extra colour for blue sky and what mirrors it, by day. */ azure = 0.4;
  look: [number, number, number] = [1.8, 2.25, 0.55]; private white = 0;
  /** Lift of the bright end after the film curve; half of it at night. */ punch = 0.3;
  /** How firmly bright regions are held back (0 = not at all). */ hold = 0.4;
  /** 1 = dark things close by do not count for the exposure by day. */ steady = 1;
  /** What the exposure is multiplied with: nights stay a little darker than the eye would make them. */ private get gain(): number { return this.look[1] * (1 - 0.26 * this.night * (1 - this.lamplit)) * (1 + 0.28 * this.lamplit); } /** 0 in the street … 1 below it, where the lamps should seem brighter than the eye would make them. */ lamplit = 0;
  dynCount = 0; staticCount = 0; private night = 0;
  /** blur: the last picture in radiance at 1/32 of its size, without weather. */ onTargets: ((t: { depth: pc.Texture; blur?: pc.Texture }) => void) | null = null;
  readonly fxPrePasses: pc.FramePass[] = [];
  /** Passes that add to the lit image before it is upscaled (the lake). Fill before the first update. */
  readonly litPasses: pc.FramePass[] = [];
  /** Passes that must run before anything is drawn (skinning). Fill before the first update. */
  readonly prePasses: pc.FramePass[] = [];
  /** Inward view-frustum planes (left, right, bottom, top, near) for CPU culling, and the two cascade discs. */
  readonly planes = new Float32Array(20);
  readonly cascades = [{ x: 0, z: 0, r: 0 }, { x: 0, z: 0, r: 0 }];

  /** Light and rays below ground; its `state` says what there is to be seen. */ readonly metro: MetroLight; private wasDeep = false;

  private t!: Targets;
  private hist: [pc.Texture, pc.Texture] | null = null;
  private bloom: { tex: pc.Texture; up: pc.Texture; w: number; h: number }[] = [];
  private outW = 0; private outH = 0; private older: [pc.Texture, pc.Texture] | null = null; /** The working pictures of the last frame, for the one frame in which their size changes. */ private leaving: Targets | null = null;
  private flip = 0; private phases = 8;
  private frameIndex = 0;
  private resetTaa = 2;
  /** Finished pictures from before a cut; the new picture dissolves out of `kept[old]`. Its share falls from 1 to 0 after `still` frames. */
  private kept: (pc.RenderTarget | null)[] = [null, null]; private old = 0; private share = 0; private shown = 0; private still = 0; private span = 1; private keptNow = false; private clock = 0; private real = 0;
  /** Seconds for which the eye adapts at once: after a cut, and while somebody moves the sun by hand. */ private haste = 0;
  private k: Record<string, Kernel> = {};
  private gPass!: pc.RenderPassForward; private fxPass!: pc.RenderPassForward;
  private tone!: pc.RenderPassShaderQuad;
  private shadowTex: pc.Texture[] = []; private shadowCams: pc.Entity[] = [];
  private shadowH: [pc.Texture, pc.Texture, pc.Texture];
  private sweep = { active: false, step: 0, cur: 0, front: 0, dir: [0, 0, 0] as number[], done: [9, 9, 9] as number[] };
  private prevCam = [0, 0, 0];
  private vp = new pc.Mat4(); private vpu = new pc.Mat4(); private inv = new pc.Mat4(); private view = new pc.Mat4(); private proj = new pc.Mat4();
  private keyDir = [0, 1, 0]; private keyIsSun = true;

  /** What there is to draw; see furnish(). */ world!: WorldBuffers;

  /** Needs nothing of the city yet, so that its programs can be compiled while the files travel. */
  constructor(readonly app: pc.AppBase, readonly camera: pc.Entity, readonly sky: SkyLike) { this.veil = new Veil(app.graphicsDevice); if (easy()) this.rt.gi = this.rt.reflections = false;
    const device = (this.device = app.graphicsDevice);
    this.frame = new FrameData(device); this.metro = new MetroLight(device); noiseTable(device);
    this.lights = storage(device, 48 * MAX_LIGHTS);
    this.lightCells = storage(device, LAMP_CELLS.w * LAMP_CELLS.h * 8);
    this.lightIdx = storage(device, 4 * MAX_LISTED + MAX_LIGHTS * REACH_DIRS * 2);
    this.exposure = storage(device, 32); this.dynCells = storage(device, this.dynData); this.cars = storage(device, this.carData);
    const hf = (n: string) => tex2D(device, n, HF_W, HF_H, pc.PIXELFORMAT_R32F, { storage: true });
    this.shadowH = [hf('shadowH0'), hf('shadowH1'), hf('shadowH2')];
    const put = this.gLayer.addMeshInstances.bind(this.gLayer); this.gLayer.addMeshInstances = (list, noShadows) => { for (const m of list) m.drawBucket = bucketOf(m.material as pc.Material); put(list, noShadows); };
    const layers = app.scene.layers;
    for (const l of [this.gLayer, this.folk, this.deep, ...this.shadowLayers, this.fxLayer]) layers.push(l);
    camera.camera!.layers = [this.gLayer.id, this.folk.id, this.deep.id, this.fxLayer.id];
    for (let i = 0; i < 2; i++) {
      this.shadowTex.push(new pc.Texture(device, { name: `sunShadow${i}`, width: SHADOW_SIZE, height: SHADOW_SIZE, format: pc.PIXELFORMAT_DEPTH, mipmaps: false, minFilter: pc.FILTER_NEAREST, magFilter: pc.FILTER_NEAREST, addressU: pc.ADDRESS_CLAMP_TO_EDGE, addressV: pc.ADDRESS_CLAMP_TO_EDGE } as any));
      const e = new pc.Entity(`shadowCam${i}`);
      e.addComponent('camera', { projection: pc.PROJECTION_ORTHOGRAPHIC, nearClip: 0, farClip: SHADOW_RANGE, layers: [this.shadowLayers[i]!.id], clearColor: new pc.Color(0, 0, 0, 0) });
      e.camera!.reverseZ = true;
      (e.camera as any).setShaderPass(`SunShadow${i}`);
      app.root.addChild(e);
      e.camera!.enabled = false;
      this.shadowCams.push(e);
    }
    this.buildKernels();
  }

  /** Tell the renderer the skyline changed (once, after load). */
  invalidateFields(): void { this.sweep.done = [9, 9, 9]; }

  private hasCars = false;
  private buildKernels(): void {
    const d = this.device, K = (n: string, src: string, def: Record<string, string | number | boolean> = {}) => (this.k[n] = new Kernel(d, n, src, def));
    K('prep', fieldSrc, { PREP: true }); K('sweep0', fieldSrc, { SWEEP: true }); K('sweep1', fieldSrc, { SWEEP: true });
    K('down', denoiseSrc, { PASS_DOWN: true }); K('carryF', carrySrc, { FULL: true }); K('carryH', carrySrc, { HALF: true }); K('carryA', carrySrc, { AIR: true });
    // the rays read nine buffers with the vehicles in; machines that allow only eight do without
    const CARS = ((d as unknown as { wgpu: GPUDevice }).wgpu.limits.maxStorageBuffersPerShaderStage ?? 8) > 8;
    K('gi', traceSrc, { MODE_GI: true, CARS }); K('refl', traceSrc, { BOARDS: true, CARS, MODE_REFL: true });
    K('giT', denoiseSrc, { PASS_TEMPORAL: true }); K('reT', denoiseSrc, { PASS_TEMPORAL: true });
    K('giB0', denoiseSrc, { PASS_BLUR: true, TURNS: true }); K('giB1', denoiseSrc, { PASS_BLUR: true }); K('giB2', denoiseSrc, { PASS_BLUR: true }); K('reB', denoiseSrc, { PASS_BLUR: true });
    K('sun', sunSrc); K('light', lightSrc, { CARS }); K('vol', volumeSrc); K('pre', taaPreSrc); K('taa', taaSrc); K('expo', postSrc, { EXPOSURE: true });
    for (let i = 0; i < 5; i++) { K(`bd${i}`, postSrc, { BLOOM_DOWN: true }); if (i < 4) K(`bu${i}`, postSrc, { BLOOM_UP: true }); }
    this.hasCars = CARS; const common = { frame: this.frame.buffer };
    this.k.vol!.set(common); this.k.prep!.set({ frameRW: this.frame.buffer, skySH: this.sky.sh }).groups(1);
    for (const n of ['down', 'giT', 'reT', 'giB0', 'giB1', 'giB2', 'reB', 'pre', 'taa']) this.k[n]!.set(common);
    this.k.expo!.set({ expo: this.exposure }).groups(1);
  }
  /** Hands over the city. Before the first update(). */
  furnish(w: WorldBuffers): void {
    this.world = w; const common = { frame: this.frame.buffer };
    const hitShade = { ...common, bvhNodes: w.bvhNodes, bvhPrims: w.bvhPrims, bldgs: w.bldgs, walls: w.walls, shops: w.shops, mats: w.mats, pbrA: w.pbrA, pbrB: w.pbrB, interiors: w.interiors, groundMap: w.groundMap, lampMap: w.lampMap, skyMap: this.sky.map, skySH: this.sky.sh };
    const cars: Parameters<Kernel['set']>[0] = this.hasCars ? { cars: this.cars, carGrid: [0, 0, 0.125, 0] } : {};
    this.k.gi!.set({ ...hitShade, ...cars }); this.k.refl!.set({ ...hitShade, ...cars, screensAtlas: w.screens });
    this.k.sun!.set({ ...common, bvhNodes: w.bvhNodes, bvhPrims: w.bvhPrims, sm0: this.shadowTex[0]!, sm1: this.shadowTex[1]! });
    this.k.light!.set({ ...common, ...cars, lights: this.lights, lightCells: this.lightCells, lightIdx: this.lightIdx, dynCells: this.dynCells, dynOrigin: [0, 0, 0.125, 32], skyMap: this.sky.map, skySH: this.sky.sh, skyDisc: this.sky.discs });
    this.k.vol!.set({ lampMap: w.lampMap, skyMap: this.sky.map, lights: this.lights });
  }
  /** Fetches what draws the subway, once: whoever never goes near it never pays for it. Until that is done `metro.state` has to stay 0. */
  descend(): Promise<void> {
    return (this.sunk ??= meanwhile(this.device, [['sunM', sunSrc, { METRO: true }], ['giM', traceSrc, { METRO: true, MODE_GI: true }], ['reflM', traceSrc, { METRO: true }], ['lightM', lightSrc, { METRO: true }]].map(([n, src, def]) => () => {
      const w = this.world; this.k[n as string] = new Kernel(this.device, n as string, src as string, def as Record<string, boolean>).set({ frame: this.frame.buffer, mLight: this.metro.light, bvhNodes: w.bvhNodes, bvhPrims: w.bvhPrims, mats: w.mats, skyMap: this.sky.map, sm0: this.shadowTex[0]!, sm1: this.shadowTex[1]! });
    })));
  }
  private sunk: Promise<void> | null = null;

  /** Sets up all passes on tiny images, for castAhead(). */
  stage(): void { const { base, output } = this; this.base = this.output = 4096; this.ensureTargets(); this.base = base; this.output = output; }
  /** Takes them down again: the first real frame sets them up with everything that has been plugged in by then. */
  strike(): void { this.camera.camera!.framePasses = []; this.gPass.renderTarget = null as any; this.freeTargets(this.t); this.t = undefined as any; for (const x of [...this.hist!, ...this.bloom.flatMap((b) => [b.tex, b.up])]) x.destroy(); this.hist = null; this.bloom = []; }

  private makeTargets(w: number, h: number): Targets {
    const d = this.device, F16 = pc.PIXELFORMAT_RGBA16F, hw = Math.ceil(w / 2), hh = Math.ceil(h / 2), vw = Math.ceil(w / 4), vh = Math.ceil(h / 4);
    const st = (n: string, a: number, b: number, filter = true) => tex2D(d, n, a, b, F16, { storage: true, filter });
    const gbA = tex2D(d, 'gbAlbedo', w, h, pc.PIXELFORMAT_RGBA8, { filter: false }), gbN = tex2D(d, 'gbNormal', w, h, F16, { filter: false });
    const gbE = tex2D(d, 'gbEmissive', w, h, pc.PIXELFORMAT_RG11B10F, { filter: false }), gbV = tex2D(d, 'gbVelocity', w, h, F16, { filter: false });
    const depth = tex2D(d, 'gbDepth', w, h, pc.PIXELFORMAT_DEPTH, { filter: false });
    const rt = new pc.RenderTarget({ name: 'GBuffer', colorBuffers: [gbA, gbN, gbE, gbV], depthBuffer: depth } as any);
    const fx = tex2D(d, 'fx', w, h, F16), fxRt = new pc.RenderTarget({ name: 'Fx', colorBuffer: fx, depth: false } as any);
    return {
      w, h, hw, hh, vw, vh, gbA, gbN, gbE, gbV, depth, rt, fx, fxRt,
      shadow: [st('shadow0', w, h, false), st('shadow1', w, h, false)], hdr: st('hdr', w, h), seen: st('seen', w, h, false), near: [tex2D(d, 'near0', w, h, pc.PIXELFORMAT_R32F, { storage: true, filter: false }), tex2D(d, 'near1', w, h, pc.PIXELFORMAT_R32F, { storage: true, filter: false })], halfN: [st('halfN0', hw, hh, false), st('halfN1', hw, hh, false)],
      giRaw: st('giRaw', hw, hh, false), gi: [st('gi0', hw, hh, false), st('gi1', hw, hh, false)], giTmp: st('giTmp', hw, hh, false), giOut: st('giOut', hw, hh, false),
      reRaw: st('reRaw', hw, hh, false), re: [st('re0', hw, hh, false), st('re1', hw, hh, false)], reOut: st('reOut', hw, hh, false),
      vol: [st('vol0', vw, vh), st('vol1', vw, vh)],
    };
  }

  private freeTargets(t: Targets): void {
    t.rt.destroy(); t.fxRt.destroy();
    for (const x of [t.gbA, t.gbN, t.gbE, t.gbV, t.depth, ...t.shadow, t.hdr, t.seen, ...t.near, ...t.halfN, t.giRaw, ...t.gi, t.giTmp, t.giOut, t.reRaw, ...t.re, t.reOut, ...t.vol, t.fx]) x.destroy();
  }

  /** Match the canvas size and current scale. Cheap when nothing changed. */
  private ensureTargets(): void {
    const cw = this.device.width, ch = this.device.height, all = Math.max(1, cw * ch), to = Math.min(1, Math.sqrt(this.output / all)), from = Math.min(1, Math.sqrt(this.base / all)) * this.scale;
    const ow = Math.max(64, Math.round(cw * to)), oh = Math.max(64, Math.round(ch * to)), w = Math.max(64, Math.round((cw * from) / 8) * 8), h = Math.max(64, Math.round((ch * from) / 2) * 2);
    this.older?.forEach((x) => x.destroy()); this.older = null; if (this.leaving) { this.freeTargets(this.leaving); this.leaving = null; }
    const first = !this.t;
    if (first || this.t.w !== w || this.t.h !== h) {
      const old = this.t; this.t = this.makeTargets(w, h);
      if (old) { this.gPass.renderTarget = null as any; this.leaving = old; }
      if (first) this.buildPasses();
      this.retarget(this.gPass, this.t.rt); this.retarget(this.fxPass, this.t.fxRt);
      this.onTargets?.({ depth: this.t.depth });
    }
    if (ow !== this.outW || oh !== this.outH || !this.hist) {
      this.older = this.hist; this.bloom.forEach((b) => { b.tex.destroy(); b.up.destroy(); });
      const F16 = pc.PIXELFORMAT_RGBA16F, d = this.device;
      this.hist = [tex2D(d, 'taa0', ow, oh, F16, { storage: true }), tex2D(d, 'taa1', ow, oh, F16, { storage: true })];
      this.bloom = [];
      let bw = ow, bh = oh;
      for (let i = 0; i < 5; i++) { const by = i ? 2 : 4; bw = Math.max(2, Math.ceil(bw / by)); bh = Math.max(2, Math.ceil(bh / by)); this.bloom.push({ tex: tex2D(d, `bloom${i}`, bw, bh, F16, { storage: true }), up: tex2D(d, `bloomUp${i}`, bw, bh, F16, { storage: true }), w: bw, h: bh }); }
      this.onTargets?.({ depth: this.t.depth, blur: this.bloom[3]!.tex });
      if (!this.older) this.resetTaa = 2;
      this.outW = ow; this.outH = oh;
    }
  }

  /** A forward pass keeps its render target in every layer step as well, and takes the viewport size from there. */
  private retarget(pass: pc.RenderPassForward, rt: pc.RenderTarget): void {
    pass.init(rt); for (const s of (pass as unknown as { layerRenderSteps: { renderTarget: pc.RenderTarget }[] }).layerRenderSteps) s.renderTarget = rt;
  }

  /** The picture of the last frame. For one frame it still has the old size when the size changes. */
  private get last(): pc.Texture { return (this.older ?? this.hist!)[1 - this.flip]!; }
  /** This frame's images, for passes that plug in. Read it while the frame is being built or drawn. */
  get images() { const t = this.t, f = this.flip; return { w: t.w, h: t.h, gbA: t.gbA, gbN: t.gbN, gbV: t.gbV, depth: t.depth, shadow: t.shadow[f]!, hdr: t.hdr, vol: t.vol[f]!, history: this.last, shadowH: this.shadowH[this.sweep.front]! }; }

  private buildPasses(): void {
    const d = this.device, scene = this.app.scene, cam = this.camera.camera!;
    const P = (n: string, ks: string[], prep?: () => void | boolean | Kernel[]) => new KernelPass(d, n, ks.map((k) => this.k[k]!), prep);
    const shadowPasses = this.shadowCams.map((e, i) => {
      const p = new pc.RenderPassForward(d, scene, e.camera!);
      const rt = new pc.RenderTarget({ name: `SunShadow${i}`, depthBuffer: this.shadowTex[i]! } as any);
      p.init(rt); p.addLayer(this.shadowLayers[i]!, false); p.name = `SunShadow${i}`;
      return p;
    });
    this.sunMaps = shadowPasses;
    this.gPass = new pc.RenderPassForward(d, scene, cam); this.gPass.init(this.t.rt); for (const l of [this.gLayer, this.folk, this.deep]) this.gPass.addLayer(l, false); /* then what only colours that: dirt and small paint, world/grime.ts */ this.gPass.addLayer(this.gLayer, true, false); this.gPass.name = 'GBuffer';
    this.fxPass = new pc.RenderPassForward(d, scene, cam); this.fxPass.init(this.t.fxRt); this.fxPass.addLayer(this.fxLayer, true); this.fxPass.name = 'Fx';

    const [vertexWGSL, fragmentWGSL] = shareStructs('attribute aPosition: vec2f;\nvarying uv0: vec2f;\n@vertex fn vertexMain(input: VertexInput) -> VertexOutput { var o: VertexOutput; o.position = vec4f(input.aPosition, 0.0, 1.0); o.uv0 = input.aPosition * vec2f(0.5, -0.5) + 0.5; return o; }', assemble(toneSrc));
    const shader = pc.ShaderUtils.createShader(d, { uniqueName: 'Tonemap', attributes: { aPosition: pc.SEMANTIC_POSITION }, vertexWGSL, fragmentWGSL } as any);
    this.tone = new pc.RenderPassShaderQuad(d); this.tone.shader = shader; this.tone.init(null as any); this.tone.name = 'Tonemap';
    const scope = d.scope;
    this.tone.onBefore = () => {
      scope.resolve('hdr').setValue(this.hist![this.flip]!); scope.resolve('bloom').setValue(this.bloom[0]!.up); scope.resolve('fx').setValue(this.t.fx);
      scope.resolve('expo').setValue(this.exposure); scope.resolve('frame').setValue(this.frame.buffer);
      scope.resolve('localTex').setValue(this.bloom[2]!.up); scope.resolve('azure').setValue(this.azure * (1 - this.night)); scope.resolve('hold').setValue(this.hold * (1 - 0.6 * this.night) * (1 - 0.7 * this.white)); scope.resolve('punch').setValue(this.punch * (1 - 0.5 * this.night)); scope.resolve('look').setValue([this.look[0], this.gain, this.look[2] * (0.42 + 0.13 * this.night), this.shown]); // by day the shade may stay shade
      scope.resolve('grid').setValue(this.tone.renderTarget ? [this.tone.renderTarget.width, this.tone.renderTarget.height] : [this.device.width, this.device.height]);
      const was = this.kept[this.old]?.colorBuffer; scope.resolve('was').setValue(was ?? this.t.fx);
      scope.resolve('grade').setValue([this.sharpness, this.vignette, this.grain, this.saturation * (1.16 - 0.24 * this.night)]);
    };

    /** Runs a kernel, its twin for what lies below ground, or one after the other. */
    const both = (n: string, p: Record<string, ParamValue>, w: number, h: number): Kernel[] => { const m = this.metro, l = [...(m.state < 2 ? [this.k[n]!] : []), ...(m.state > 0 ? [this.k[`${n}M`]!.set({ mNodes: m.nodes, mPrims: m.prims })] : [])]; for (const k of l) k.set(p).threads(w, h); return l; };
    const half = () => { const t = this.t; return [t.hw, t.hh, 1 / t.hw, 1 / t.hh]; };
    const passes: pc.FramePass[] = [
      ...this.prePasses,
      ...this.sky.passes,
      P('Prep', ['prep']),
      P('ShadowField', ['sweep0', 'sweep1'], () => this.prepareSweep()),
      ...shadowPasses,
      this.gPass,
      P('Carry', ['carryF', 'carryH', 'carryA'], () => {
        const o = this.leaving, t = this.t, l = 1 - this.flip; if (!o) return false; const size = (w: number, h: number) => [w, h, 1 / w, 1 / h];
        this.k.carryF!.set({ fromA: o.shadow[l]!, toA: t.shadow[l]!, fromN: o.near[l]!, toN: t.near[l]!, newSize: size(t.w, t.h) }).threads(t.w, t.h);
        this.k.carryH!.set({ fromA: o.halfN[l]!, toA: t.halfN[l]!, fromB: o.gi[l]!, toB: t.gi[l]!, fromC: o.re[l]!, toC: t.re[l]!, newSize: size(t.hw, t.hh) }).threads(t.hw, t.hh);
        this.k.carryA!.set({ fromA: o.vol[l]!, toA: t.vol[l]!, newSize: size(t.vw, t.vh) }).threads(t.vw, t.vh); return true;
      }),
      P('SunRays', ['sun'], () => { const t = this.t, f = this.flip; return both('sun', { gbN: t.gbN, gbA: t.gbA, gbV: t.gbV, gbDepth: t.depth, shadowH: this.shadowH[this.sweep.front]!, before: t.shadow[1 - f]!, outTex: t.shadow[f]! }, t.w, t.h); }),
      P('HalfRes', ['down'], () => { const t = this.t; this.k.down!.set({ gbN: t.gbN, gbDepth: t.depth, outTex: t.halfN[this.flip]!, halfRes: half() }).threads(t.hw, t.hh); }),
      this.veil.pass(d, () => (this.metro.state ? null : this.t.halfN[this.flip]!)),
      P('TraceGI', ['gi'], () => {
        const t = this.t;
        return this.rt.gi && both('gi', { gbN: t.gbN, gbDepth: t.depth, gbA: t.gbA, history: this.last, shadowH: this.shadowH[this.sweep.front]!, outTex: t.giRaw, halfRes: half(), gbV: t.gbV, halfPrev: t.halfN[1 - this.flip]!, giOld: t.gi[1 - this.flip]! }, t.hw, t.hh);
      }),
      P('DenoiseGI', ['giT', 'giB0', 'giB1', 'giB2'], () => {
        const t = this.t, f = this.flip, c = { halfN: t.halfN[f]!, halfRes: half() };
        this.k.giT!.set({ ...c, gbV: t.gbV, gbDepth: t.depth, halfPrev: t.halfN[1 - f]!, src: t.giRaw, hist: t.gi[1 - f]!, outTex: t.giTmp, cfg: [40, 0, 0, 0] }).threads(t.hw, t.hh);
        // the first blur feeds next frame's history
        this.k.giB0!.set({ ...c, src: t.giTmp, outTex: t.gi[f]!, cfg: [1, 0, 0, 0] }).threads(t.hw, t.hh);
        this.k.giB1!.set({ ...c, src: t.gi[f]!, outTex: t.giTmp, cfg: [2.6, 0, 0, 0] }).threads(t.hw, t.hh);
        this.k.giB2!.set({ ...c, src: t.giTmp, outTex: t.giOut, cfg: [6, 0, 0, 0] }).threads(t.hw, t.hh);
        return this.rt.gi;
      }),
      P('TraceReflections', ['refl'], () => {
        const t = this.t;
        return this.rt.reflections && both('refl', { gbN: t.gbN, gbDepth: t.depth, gbA: t.gbA, history: this.last, shadowH: this.shadowH[this.sweep.front]!, outTex: t.reRaw, halfRes: half() }, t.hw, t.hh);
      }),
      P('DenoiseReflections', ['reT', 'reB'], () => {
        const t = this.t, f = this.flip, c = { halfN: t.halfN[f]!, halfRes: half() };
        this.k.reT!.set({ ...c, gbV: t.gbV, gbDepth: t.depth, halfPrev: t.halfN[1 - f]!, src: t.reRaw, hist: t.re[1 - f]!, outTex: t.re[f]!, cfg: [14, 1, 0, 0] }).threads(t.hw, t.hh);
        this.k.reB!.set({ ...c, src: t.re[f]!, outTex: t.reOut, cfg: [3, 1, 0, 0] }).threads(t.hw, t.hh);
        return this.rt.reflections;
      }),
      P('Air', ['vol'], () => { if (this.metro.state === 2) return false; const t = this.t, f = this.flip; this.k.vol!.set({ gbDepth: t.depth, shadowH: this.shadowH[this.sweep.front]!, hist: t.vol[1 - f]!, outTex: t.vol[f]!, volRes: [t.vw, t.vh, 1 / t.vw, 1 / t.vh] }).threads(t.vw, t.vh); }),
      P('Lighting', ['light'], () => {
        const t = this.t, f = this.flip;
        return both('light', { gbA: t.gbA, gbN: t.gbN, gbE: t.gbE, gbV: t.gbV, gbDepth: t.depth, shadowTex: t.shadow[f]!, halfN: t.halfN[f]!, giTex: t.giOut, reflTex: t.reOut, volTex: t.vol[f]!, outTex: t.hdr, halfRes: half(), debugMode: this.debugMode }, t.w, t.h);
      }),
      ...this.litPasses,
      P('TemporalUpscale', ['pre', 'taa'], () => {
        const t = this.t, f = this.flip, move_ = t.shadow[1 - f]!; // (what the sun pass wrote last time is done with until it writes there again)
        this.k.pre!.set({ hdr: t.hdr, gbV: t.gbV, gbN: t.gbN, gbDepth: t.depth, expo: this.exposure, outTex: t.seen, moveTex: move_, nearTex: t.near[f]!, opt: [0, this.gain, 0, 0], tuneD: this.tune.slice(12, 16), tuneE: this.tune.slice(16, 20) }).threads(t.w, t.h);
        this.k.taa!.set({ now: t.seen, move_, nearPrev: t.near[1 - f]!, halfPrev: t.halfN[1 - f]!, hist: this.last, outTex: this.hist![f]!, expo: this.exposure, opt: [this.resetTaa > 0 ? 1 : 0, this.gain, this.phases, this.truth ? 1 : 0], tuneA: this.tune.slice(0, 4), tuneB: this.tune.slice(4, 8), tuneC: this.tune.slice(8, 12), tuneD: this.tune.slice(12, 16), tuneE: this.tune.slice(16, 20) }).threads(this.outW, this.outH);
        if (this.resetTaa > 0) this.resetTaa--;
      }),
      ...this.fxPrePasses,
      this.fxPass,
      P('Bloom', ['bd0', 'bd1', 'bd2', 'bd3', 'bd4', 'bu3', 'bu2', 'bu1', 'bu0', 'expo'], () => {
        const b = this.bloom;
        for (let i = 0; i < 5; i++) this.k[`bd${i}`]!.set({ expo: this.exposure, src: i ? b[i - 1]!.tex : this.hist![this.flip]!, outTex: b[i]!.tex, outSize: [b[i]!.w, b[i]!.h, 1 / b[i]!.w, 1 / b[i]!.h], first: i ? 0 : 1 }).threads(b[i]!.w, b[i]!.h);
        for (let i = 3; i >= 0; i--) this.k[`bu${i}`]!.set({ src: b[i]!.tex, low: i === 3 ? b[4]!.tex : b[i + 1]!.up, outTex: b[i]!.up, outSize: [b[i]!.w, b[i]!.h, 1 / b[i]!.w, 1 / b[i]!.h], first: i ? 0.68 : 0.46 }).threads(b[i]!.w, b[i]!.h);
        this.k.expo!.set({ src: b[3]!.tex });
      }),
      this.tone,
    ];
    cam.framePasses = passes;
  }

  /** Two doubling steps of the shadow height field per frame; swaps in when complete so shading never sees a partial field. */
  private prepareSweep(): boolean {
    if (this.metro.state === 2) return false;
    const s = this.sweep, L = this.keyDir, moved = Math.hypot(L[0]! - s.done[0]!, L[1]! - s.done[1]!, L[2]! - s.done[2]!);
    if (!s.active) { if (moved < 0.0022) return false; s.active = true; s.step = 0; s.dir = [...L]; }
    const hl = Math.hypot(s.dir[0]!, s.dir[2]!) || 1e-4, slope = Math.max(0.01, s.dir[1]!) / hl, back = [0, 1, 2].filter((i) => i !== s.front) as [number, number];
    for (const n of ['sweep0', 'sweep1']) {
      const texels = 2 ** s.step, metres = texels * HF_TEXEL, src = s.step === 0 ? this.world.cityHeight : this.shadowH[back[(s.step + 1) % 2]!]!;
      this.k[n]!.set({ src, outTex: this.shadowH[back[s.step % 2]!]!, step_: [(s.dir[0]! / hl) * (metres / WORLD.sizeX), (s.dir[2]! / hl) * (metres / WORLD.sizeZ), metres * slope, 0] }).threads(HF_W, HF_H);
      s.step++;
    }
    if (s.step >= 12) { s.active = false; s.done = s.dir; this.sweepSwap = back[(s.step - 1) % 2]!; }
    return true;
  }
  private flat = new pc.Mat4(); private wideP = new pc.Mat4(); private wide = new pc.Mat4(); private prevUp = 0;
  private sweepSwap = -1; private sunMaps: pc.RenderPassForward[] = [];

  /** How much higher or lower than the land the camera is lifted by a large building that stands level, metres: shared/level.ts. */ private own = NaN;
  /** The heights of the land have arrived. The engine drops what its camera does not see: that camera looks along flat land, so it has to see a little further up and down. */
  climb(): void {
    this.frame.land(); if (!landSlope()) return; const cam = this.camera.camera!;
    cam.calculateProjection = (m) => { const at = this.camera.getPosition(), s = slopeFrom(at.x, at.z), t = Math.tan((cam.fov * Math.PI) / 360), w = t + 2 * s * (1 + t * t); m.setPerspective((Math.atan(w) * 360) / Math.PI, (t * cam.aspectRatio * (1 + 2 * s)) / w, cam.nearClip, cam.farClip); };
  }

  /** Update constants. Call once per frame after moving the camera, before PlayCanvas renders. */
  update(env: EnvState, dt: number): void {
    if (this.sweepSwap >= 0) { this.sweep.front = this.sweepSwap; this.sweepSwap = -1; }
    this.flip = 1 - this.flip; this.frameIndex++; this.dissolve();
    this.ensureTargets();
    const f = this.frame, t = this.t, cam = this.camera.camera!, p = this.camera.getPosition();
    this.sky.update(env, dt, p.y);

    // matrices: reversed, infinite projection
    const tan = Math.tan((cam.fov * Math.PI) / 360), asp = this.outW / this.outH, near = cam.nearClip, i = this.frameIndex;
    const hal = (n: number, b: number) => { let r = 0, q = 1 / b; while (n > 0) { r += (n % b) * q; n = Math.floor(n / b); q /= b; } return r; };
    const phases = this.phases = Math.max(8, Math.min(48, Math.round(8 * (this.outW / t.w) ** 2))), jx = hal((i % phases) + 1, 2) - 0.5, jy = hal((i % phases) + 1, 3) - 0.5;
    const land = riseAt(p.x, p.z), own = liftAt(p.x, p.y, p.z) - land; this.own = Number.isNaN(this.own) ? own : this.own + Math.max(-3 * dt, Math.min(3 * dt, own - this.own)); const up = land + this.own; // (whoever flies in over the edge of a building that stands level gets there little by little)
    this.flat.copy(this.camera.getWorldTransform()).invert(); // everything is laid out on a flat world; on its way to the screen it climbs with the land (onLand), and so does the camera, here
    this.view.copy(this.camera.getWorldTransform()); this.view.data[13]! += up; this.view.invert();
    const P = this.proj.data; P.fill(0);
    P[0] = 1 / (tan * asp); P[5] = 1 / tan; P[11] = -1; P[14] = near;
    // what may be in the picture: a little more than the flat camera sees, because things further off stand higher or lower
    const steep = slopeFrom(p.x, p.z), W = this.wideP.data; W.set(P); W[0] = 1 / (tan * asp * (1 + 2 * steep)); W[5] = 1 / (tan + 2 * steep * (1 + tan * tan)); this.wide.mul2(this.wideP, this.flat);
    f.copyMat('prevViewProjU', 'viewProjU');
    this.vpu.mul2(this.proj, this.view); f.mat('viewProjU', this.vpu.data);
    P[8] = (-2 * jx) / t.w; P[9] = (2 * jy) / t.h; // moves the image by +jitter pixels
    this.vp.mul2(this.proj, this.view); f.mat('viewProj', this.vp.data);
    this.inv.copy(this.vp).invert(); f.mat('invViewProj', this.inv.data);
    if (i === 1) { f.copyMat('prevViewProjU', 'viewProjU'); this.prevCam = [p.x, p.y, p.z]; this.prevUp = up; }
    const m = this.camera.getWorldTransform().data;
    f.vec('camPos', p.x, p.y, p.z, env.time % 3600); f.vec('prevCamPos', this.prevCam[0]!, this.prevCam[1]!, this.prevCam[2]!, dt);
    f.vec('eye', p.x, p.y + up, p.z, up); f.vec('prevEye', this.prevCam[0]!, this.prevCam[1]! + this.prevUp, this.prevCam[2]!, this.prevUp);
    this.prevCam = [p.x, p.y, p.z]; this.prevUp = up;
    this.veil.look(this.vpu.data, p.x, p.y, p.z, -m[8]!, -m[9]!, -m[10]!, !this.metro.state);
    f.vec('camFwd', -m[8]!, -m[9]!, -m[10]!, tan); f.vec('camRight', m[0]!, m[1]!, m[2]!, asp); f.vec('camUp', m[4]!, m[5]!, m[6]!, near);
    f.vec('res', t.w, t.h, 1 / t.w, 1 / t.h); f.vec('outRes', this.outW, this.outH, 1 / this.outW, 1 / this.outH);
    f.vec('jitter', jx / t.w, jy / t.h);

    // key light: sun by day, moon by night
    const sc = this.sky.sunColor, mc = this.sky.moonColor, sl = sc[0]! + sc[1]! + sc[2]!, ml = mc[0]! + mc[1]! + mc[2]!;
    this.keyIsSun = this.keyIsSun ? sl >= ml * 0.8 : sl * 0.8 > ml; // with neither of them out it stays as it is
    const kd = this.keyIsSun ? env.sunDir : env.moonDir, kc = this.keyIsSun ? sc : mc;
    this.keyDir = [kd[0], Math.max(kd[1], 0.012), kd[2]]; const kl = Math.hypot(...(this.keyDir as [number, number, number])); this.keyDir = this.keyDir.map((v) => v / kl);
    const fade = Math.min(1, Math.max(0, (kd[1] + 0.01) / 0.03));
    this.night = env.night; f.vec('sunDir', ...env.sunDir, env.night); f.vec('sunCol', sc[0]!, sc[1]!, sc[2]!, 0.99999);
    f.vec('moonDir', ...env.moonDir, env.moonPhase); f.vec('moonCol', mc[0]!, mc[1]!, mc[2]!, 0);
    f.vec('keyDir', this.keyDir[0]!, this.keyDir[1]!, this.keyDir[2]!, 0.0047 + env.cloud * 0.02 + env.fog * 0.02);
    f.vec('keyCol', kc[0]! * fade, kc[1]! * fade, kc[2]! * fade, this.keyIsSun ? 1 : 0);
    const shines = (0.2126 * kc[0]! + 0.7152 * kc[1]! + 0.0722 * kc[2]!) * fade > 1e-5; const deep = this.metro.state === 2; for (const s of this.sunMaps) s.enabled = shines && !deep; // the same limit as in sunshadow.wgsl
    this.metro.commit(p); if (deep !== this.wasDeep) { this.wasDeep = deep; this.gLayer.enabled = this.fxLayer.enabled = !deep; for (const q of [...this.litPasses, ...this.fxPrePasses]) q.enabled = !deep; } // neither city nor weather
    f.vec('wx0', env.rain, env.snow, env.wet, env.puddle); f.vec('wx1', env.snowCover, env.fog, env.wind, env.windDir); const gone = (this.blow[0] + env.wind * dt) % GUSTS; f.vec('blow', gone, gone - env.wind * dt, this.blow[1], this.blow[2]); this.blow = [gone, env.wind, env.windDir];
    f.vec('wx2', env.flash, env.temperature, env.cloud, env.storm); f.vec('misc', this.sky.haze ?? 1, env.hour, env.season, env.day);
    f.uvec('count', i, (this.rt.reflections ? RT_FLAG.Reflections : 0) | (this.rt.shadows ? RT_FLAG.Shadows : 0) | (this.rt.gi ? RT_FLAG.Gi : 0) | (this.rt.volumetrics ? RT_FLAG.Volumetrics : 0), this.dynCount, this.staticCount);
    this.updateCascades(p); this.updatePlanes();
    f.commit();
    this.k.expo!.set({ params: [this.real, 0.035, 7, this.haste > 0 ? 12 : 1], lift: 1 + (1 - env.night) * (0.6 * env.snowCover + 0.12 * env.rain * (1 - env.snowCover)), day: this.steady * (1 - env.night) }); this.white = env.snowCover;
  }

  private updatePlanes(): void { // rows of the un-jittered matrix; infinite far plane is skipped
    const m = this.wide.data, P = this.planes, row = (r: number, k: number) => m[k * 4 + r]!;
    const set = (i: number, r: number, s: number) => { let a = row(3, 0) + s * row(r, 0), b = row(3, 1) + s * row(r, 1), c = row(3, 2) + s * row(r, 2), d = row(3, 3) + s * row(r, 3); const l = Math.hypot(a, b, c) || 1; a /= l; b /= l; c /= l; d /= l; P[i * 4] = a; P[i * 4 + 1] = b; P[i * 4 + 2] = c; P[i * 4 + 3] = d; };
    set(0, 0, 1); set(1, 0, -1); set(2, 1, 1); set(3, 1, -1); const f = this.camera.forward, p = this.camera.getPosition(); P[16] = f.x; P[17] = f.y; P[18] = f.z; P[19] = -(f.x * p.x + f.y * p.y + f.z * p.z);
  }

  /** By how much the squares of the shadow maps are turned about the light, rad. */
  private grid = 0;
  /**
   * Which way is up in the shadow maps. An edge almost parallel to their squares runs in long steps that no small filter hides, and that jump when a vehicle drives along; at a slant the steps are short and
   * vanish. So the squares lie as far as possible from the shadows of streets, house walls and vehicles (x, z) and of posts (y). They only turn when that helps clearly: every turn moves all edges by a hair.
   */
  private gridUp(L: [number, number, number]): pc.Vec3 {
    const d = new pc.Vec3(L[0], L[1], L[2]), a = new pc.Vec3().cross(Math.abs(L[1]) > 0.98 ? pc.Vec3.FORWARD : pc.Vec3.UP, d).normalize(), b = new pc.Vec3().cross(d, a), Q = Math.PI / 2;
    const lines = [pc.Vec3.RIGHT, pc.Vec3.FORWARD, pc.Vec3.UP].filter((v) => Math.abs(v.dot(d)) < 0.97).map((v) => Math.atan2(v.dot(b), v.dot(a))), far = (g: number): number => Math.min(...lines.map((l) => { const m = (((l - g) % Q) + Q) % Q; return Math.min(m, Q - m); }));
    let best = this.grid, top = far(best) + 0.08; for (let g = 0; g < Q; g += 0.05) { const f = far(g); if (f > top) { top = f; best = g; } } this.grid = best;
    return new pc.Vec3().add2(a.clone().mulScalar(-Math.sin(best)), b.clone().mulScalar(Math.cos(best)));
  }

  private farAt: [number, number] = [NaN, NaN];
  private updateCascades(p: pc.Vec3): void {
    const L = this.keyDir as [number, number, number], f = this.frame, radii = [28, 150];
    const cf = this.camera.forward;
    const up = this.gridUp(L);
    // a small chip draws the shadows further off for every second frame; for the other one map, matrix and lists stay as they were
    const rests = easy() && (this.frameIndex & 1) === 1 && Math.hypot(p.x - this.farAt[0], p.z - this.farAt[1]) < 4; if (rests) { if (this.sunMaps[1]) this.sunMaps[1].enabled = false; } else this.farAt = [p.x, p.z];
    for (let c = 0; c < (rests ? 1 : 2); c++) {
      const R = radii[c]!, e = this.shadowCams[c]!, texel = (2 * R) / SHADOW_SIZE;
      // look slightly ahead of the camera, snap to texels in light space
      const ahead = R * 0.62, tx = p.x + cf.x * ahead, tz = p.z + cf.z * ahead, ty = Math.max(0, Math.min(p.y, 60)) * 0.5;
      this.cascades[c] = { x: tx, z: tz, r: R * 1.45 };
      const look = new pc.Vec3(tx, ty, tz), dir = new pc.Vec3(L[0], L[1], L[2]);
      e.setPosition(look.x + dir.x * SHADOW_RANGE * 0.5, look.y + dir.y * SHADOW_RANGE * 0.5, look.z + dir.z * SHADOW_RANGE * 0.5);
      e.lookAt(look, up);
      const w = e.getWorldTransform().data, q = e.getPosition();
      const a = q.x * w[0]! + q.y * w[1]! + q.z * w[2]!, b = q.x * w[4]! + q.y * w[5]! + q.z * w[6]!, da = Math.round(a / texel) * texel - a, db = Math.round(b / texel) * texel - b;
      e.setPosition(q.x + w[0]! * da + w[4]! * db, q.y + w[1]! * da + w[5]! * db, q.z + w[2]! * da + w[6]! * db);
      e.camera!.orthoHeight = R; e.camera!.aspectRatioMode = pc.ASPECT_MANUAL; e.camera!.aspectRatio = 1;
      const v = new pc.Mat4().copy(e.getWorldTransform()).invert(), o = new pc.Mat4(), D = o.data; D.fill(0);
      D[0] = 1 / R; D[5] = 1 / R; D[10] = 1 / SHADOW_RANGE; D[14] = 1; D[15] = 1; // reversed ortho: near → 1, far → 0
      f.mat(c === 0 ? 'shadowVP0' : 'shadowVP1', new pc.Mat4().mul2(o, v).data);
    }
    f.vec('shadowInfo', radii[0]!, radii[1]!, (2 * radii[0]!) / SHADOW_SIZE, (2 * radii[1]!) / SHADOW_SIZE);
  }

  /** Light list: 12 floats each (pos, range, colour, cosCone, dir, kind). `reach`: how far each of them gets, reach.ts; it lies in front of the lists of the cells. */
  setStaticLights(data: Float32Array, count: number, reach: Uint16Array): void {
    const first = (MAX_LIGHTS * REACH_DIRS) / 2; upload(this.lightIdx, new Uint32Array(reach.buffer, reach.byteOffset, reach.byteLength / 4));
    this.staticCount = count; upload(this.lights, data, 0, count * 12);
    const { w: G, h: H } = LAMP_CELLS, lists: number[][] = Array.from({ length: G * H }, () => []);
    for (let i = 0; i < count; i++) {
      const x = data[i * 12]!, z = data[i * 12 + 2]!, r = data[i * 12 + 3]!;
      const x0 = Math.max(0, Math.floor((x - r - WORLD.minX) / 16)), x1 = Math.min(G - 1, Math.floor((x + r - WORLD.minX) / 16));
      const z0 = Math.max(0, Math.floor((z - r - WORLD.minZ) / 16)), z1 = Math.min(H - 1, Math.floor((z + r - WORLD.minZ) / 16));
      for (let j = z0; j <= z1; j++) for (let k = x0; k <= x1; k++) {
        const nx = Math.max(WORLD.minX + k * 16, Math.min(x, WORLD.minX + k * 16 + 16)), nz = Math.max(WORLD.minZ + j * 16, Math.min(z, WORLD.minZ + j * 16 + 16));
        if ((nx - x) ** 2 + (nz - z) ** 2 < r * r) lists[j * G + k]!.push(i);
      }
    }
    const cells = new Uint32Array(G * H * 2), idx: number[] = [];
    lists.forEach((l, i) => {
      if (l.length > LAMPS_A_CELL) { // lighting.wgsl looks at no more than these: the ones that matter most to the cell, not those that happen to stand first in the list
        const cx = WORLD.minX + (i % G) * 16 + 8, cz = WORLD.minZ + Math.floor(i / G) * 16 + 8, weight = (q: number) => (data[q * 12 + 4]! + data[q * 12 + 5]! + data[q * 12 + 6]!) / (1 + Math.max(0, Math.hypot(data[q * 12]! - cx, data[q * 12 + 2]! - cz) - 8) ** 2);
        const w = new Map(l.map((q) => [q, weight(q)])); l.sort((p, q) => w.get(q)! - w.get(p)!); l.length = LAMPS_A_CELL;
      }
      cells[i * 2] = first + idx.length; cells[i * 2 + 1] = l.length; idx.push(...l);
    });
    upload(this.lightCells, cells); upload(this.lightIdx, new Uint32Array(idx.slice(0, MAX_LISTED)), first * 4);
  }
  /** Moving lights, binned into 8 m cells of a 256 m square around the camera. A full cell keeps the lights that matter most to it. */
  setDynamicLights(data: Float32Array, count: number): void {
    const N = 32, S = 8, M = DYN_SLOTS, D = this.dynData, W = this.dynWeight, p = this.camera.getPosition(), ox = Math.floor(p.x / S - N / 2) * S, oz = Math.floor(p.z / S - N / 2) * S, half = S * Math.SQRT1_2;
    if (count || this.dynCount) {
      D.fill(0xffffffff); W.fill(0); if (count) upload(this.lights, data, this.staticCount * 48, count * 12);
      for (let i = 0; i < count; i++) {
        const e = i * 12, x = data[e]!, z = data[e + 2]!, r = data[e + 3]!, cone = data[e + 7]!, dx = data[e + 8]!, dz = data[e + 10]!, power = data[e + 4]! + data[e + 5]! + data[e + 6]!, wide = Math.acos(Math.max(-1, cone)), a = (v: number, o: number) => Math.max(0, Math.min(N - 1, Math.floor((v - o) / S)));
        for (let j = a(z - r, oz); j <= a(z + r, oz); j++) for (let k = a(x - r, ox); k <= a(x + r, ox); k++) {
          const cx = ox + (k + 0.5) * S - x, cz = oz + (j + 0.5) * S - z, d = Math.hypot(cx, cz); if (d > r + half) continue;
          // a beam reaches a cell when any part of the cell is inside it, not only its middle
          if (cone > -0.99 && d > half && Math.acos(Math.max(-1, Math.min(1, (cx * dx + cz * dz) / d))) - Math.asin(half / d) > wide) continue;
          const o = (j * N + k) * M, w = power / (1 + Math.max(0, d - half) ** 2); let q = 0, low = Infinity, at = -1;
          for (; q < M; q++) { if (D[o + q] === 0xffffffff) { at = o + q; break; } if (W[o + q]! < low) { low = W[o + q]!; at = o + q; } }
          if (q < M || low < w) { D[at] = this.staticCount + i; W[at] = w; }
        }
      }
      upload(this.dynCells, D);
    }
    this.dynCount = count; this.k.light!.set({ dynOrigin: [ox, oz, 1 / S, N] }); this.beams(data, count, p.x, p.z);
  }
  /** The eight headlights whose beams fog and rain show, known by their narrow cone: the nearest ones. The last of them fades before the next one takes its place. */
  private beams(data: Float32Array, count: number, x: number, z: number): void {
    const near: { i: number; d: number }[] = []; for (let i = 0; i < count; i++) if (data[i * 12 + 7]! > 0.8) { const d = Math.hypot(data[i * 12]! - x, data[i * 12 + 2]! - z); if (d < 110) near.push({ i, d }); }
    near.sort((a, b) => a.d - b.d); const edge = Math.min(110, near[8]?.d ?? 110), v = Array.from({ length: 16 }, (_, k) => { const b = near[k >> 1]; return k & 1 ? (b ? Math.max(0, Math.min(1, (edge - b.d) / 12)) : 0) : b ? this.staticCount + b.i : -1; });
    this.k.vol!.set({ beam0: v.slice(0, 4), beam1: v.slice(4, 8), beam2: v.slice(8, 12), beam3: v.slice(12, 16) });
  }

  /** Vehicles as boxes for bounce light, reflections and lamps: centre x, underside, centre z, top, cos yaw, sin yaw, half width, half length, front and rear axle along the vehicle, half track, radius of the tyres. */
  setBoxes(data: Float32Array, count: number): void {
    if (!this.hasCars) return;
    const N = 32, S = 8, D = this.carData, p = this.camera.getPosition(), ox = Math.floor(p.x / S - N / 2) * S, oz = Math.floor(p.z / S - N / 2) * S, reach = 1.5 + S * Math.SQRT1_2, n = Math.min(count, MAX_BOXES);
    D.fill(0xffffffff, 0, BOX_AT * 4); this.carFloats.set(data.subarray(0, n * 16), BOX_AT * 4);
    for (let i = 0; i < n; i++) {
      const e = i * 16, x = data[e]!, z = data[e + 2]!, cs = data[e + 4]!, sn = data[e + 5]!, hw = data[e + 6]!, hl = data[e + 7]!, rx = Math.abs(cs) * hw + Math.abs(sn) * hl + 1.5, rz = Math.abs(sn) * hw + Math.abs(cs) * hl + 1.5, a = (v: number, o: number) => Math.max(0, Math.min(N - 1, Math.floor((v - o) / S)));
      if (x + rx < ox || z + rz < oz || x - rx > ox + N * S || z - rz > oz + N * S) continue;
      for (let j = a(z - rz, oz); j <= a(z + rz, oz); j++) for (let k = a(x - rx, ox); k <= a(x + rx, ox); k++) {
        const dx = ox + (k + 0.5) * S - x, dz = oz + (j + 0.5) * S - z; if (Math.abs(dx * cs - dz * sn) > hw + reach || Math.abs(dx * sn + dz * cs) > hl + reach) continue;
        for (let o = (j * N + k) * 8, q = o; q < o + 8; q++) if (D[q] === 0xffffffff) { D[q] = BOX_AT + i * 4; break; }
      }
    }
    upload(this.cars, D, 0, BOX_AT * 4 + n * 16); const carGrid = [ox, oz, 1 / S, N]; this.k.gi!.set({ carGrid }); this.k.refl!.set({ carGrid }); this.k.light!.set({ carGrid });
  }

  get outputSize(): [number, number] { return [this.outW, this.outH]; }
  get renderSize(): [number, number] { return this.t ? [this.t.w, this.t.h] : [0, 0]; }
  /** The eye follows at once for a moment, instead of taking the seconds it takes in reality. */
  hurry(seconds = 0.5): void { this.haste = Math.max(this.haste, seconds); }
  /** A new view that has nothing to do with the last one. The last picture stays for a few frames, while the light of the new one settles, and dissolves. */
  cut(seconds = 0.35): void {
    this.resetTaa = 2; this.own = NaN; if (this.frameIndex < 2 || !this.hist) return;
    this.hurry(0.25); this.span = seconds; this.share = 1; this.still = 5; if (this.keptNow) return; // two cuts between two frames: the picture is safe already
    const back = 1 - this.old, format = (this.device as unknown as { backBufferFormat: number }).backBufferFormat; let rt = this.kept[back]!;
    if (!rt || rt.width !== this.outW || rt.height !== this.outH) { if (rt) { rt.colorBuffer.destroy(); rt.destroy(); } rt = this.kept[back] = new pc.RenderTarget({ name: `Kept${back}`, colorBuffer: tex2D(this.device, `kept${back}`, this.outW, this.outH, format), depth: false }); }
    this.tone.init(rt); this.tone.render(); this.tone.init(null as any); this.old = back; this.keptNow = true;
  }
  /** Runs on the real clock: the world's own stands still while somebody takes a photo. */
  private dissolve(): void {
    const now = performance.now(), dt = this.real = Math.min(0.1, (now - this.clock) / 1000); this.clock = now; this.keptNow = false; this.haste -= dt; if (this.still > 0) this.still--; else if (this.share > 0) this.share = Math.max(0, this.share - Math.min(dt, 0.05) / this.span);
    this.shown = this.share * this.share * (3 - 2 * this.share);
  }
}
