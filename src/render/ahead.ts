/**
 * Compiles graphics programs in good time and side by side.
 *
 * Left to itself PlayCanvas compiles a program when it is first needed, one after the other, and the picture stands still meanwhile:
 * for seconds at a first visit, and for a moment at the first rain, the first lamp at dusk, the first step towards the lake.
 * Should any of this fail or get stuck, the rest is compiled the usual way.
 */
import { alive } from '../shared/pulse.ts';
import type * as pc from 'playcanvas';
import { LEAN } from '../shared/device.ts';

/** Whatever keeps a compiled program: the engine's cache and every compute object. */
interface Holder { pipeline: unknown }
interface Inside { wgpu: GPUDevice; shaders: { name: string }[]; renderPipeline: { maxAsyncCreations: number }; computePipeline: { cache: Map<number, Holder[]> }; _computes: Set<Holder>; _precompilePass?: boolean; endPrecompilePass(): void; setReverseZ(on: boolean): void; getPrecompilePendingCount(): number; setShader(shader: unknown, async?: boolean): void }
/** A pass of a frame; those that draw the scene know their camera. */
interface Pass { enabled: boolean; precompile(): void; cameraComponent?: { camera: { reverseZActive: boolean } } }

/** Without a single program getting done for so long (ms) something is stuck. A large one takes five seconds on a fast machine, many times that on a slow or hot one. */
const STUCK = 45000;
/** `stuck` settles when `alive` has not been called for that long. */
function patience(): { alive(): void; stuck: Promise<void>; stop(): void } {
  let late: ReturnType<typeof setTimeout> | undefined, giveUp = () => {}; const stuck = new Promise<void>((ok) => { giveUp = ok; }), stop = () => clearTimeout(late);
  return { alive: () => { stop(); late = setTimeout(giveUp, STUCK); }, stuck, stop };
}

/**
 * Whoever compiles programs for the graphics chip works on a few at a time, on a Mac on two, however many it is asked for, and the browser needs it for the
 * page itself. So only some wait there and the others wait here: what the first picture needs before the rest, and of those the longest first.
 */
interface Job { late: number; size: number; name: string; go(): void }
const AT_A_TIME = 8, line: Job[] = [], /** those of rank 1 that are not there yet */ missing = new Set<Job>(); let open = 0, late = 0, called = false, name = ''; const needed = new Set<string>();
/** Whatever is asked for in here comes after all the others: 1 = not in the first picture most of the time, 2 = the first picture does not even wait for it, and whatever it draws appears when it is there. */
export function later(ask: () => void, rank = 1, as = ''): void { late = needed.has(as) ? 0 : rank; name = as; try { ask(); } finally { late = 0; name = ''; } }
/** Whatever `ask` asks for is called `as`: in the browser's list of measurements one can see how long each took. */
export function named<T>(as: string, ask: () => T): T { const was = name; name = as; try { return ask(); } finally { name = was; } }
/** Whatever was asked for as `name` is needed in the first picture after all. */
export function soon(name: string): void { if (needed.has(name)) return; needed.add(name); for (const j of missing) if (j.name === name) { j.late = 0; missing.delete(j); } }
function next(): void {
  called = false; while (open < AT_A_TIME && line.length) { let k = 0; line.forEach((o, i) => { const b = line[k]!; if (o.late === b.late ? o.size > b.size : o.late < b.late) k = i; }); open++; line.splice(k, 1)[0]!.go(); }
}
function lineUp(wgpu: GPUDevice): void {
  const sizes = new WeakMap<GPUShaderModule, number>(), make = wgpu.createShaderModule.bind(wgpu); wgpu.createShaderModule = (d) => { const m = make(d); sizes.set(m, d.code.length); return m; };
  const wait = <D, P>(ask: (d: D) => Promise<P>, stages: (d: D) => (GPUProgrammableStage | undefined)[]) => (d: D): Promise<P> => new Promise((ok, fail) => {
    const as = name; let from = 0; const job: Job = { late, name, size: stages(d).reduce((n, s) => n + (s ? (sizes.get(s.module) ?? 0) : 0), 0), go: () => { from = performance.now(); void ask(d).then(ok, fail).finally(() => { performance.measure(`program ${as || '?'}`, { start: from }); alive(); open--; missing.delete(job); next(); }); } }; if (late === 1) missing.add(job); line.push(job); if (!called) { called = true; setTimeout(next); }
  });
  wgpu.createComputePipelineAsync = wait(wgpu.createComputePipelineAsync.bind(wgpu), (d) => [d.compute]); wgpu.createRenderPipelineAsync = wait(wgpu.createRenderPipelineAsync.bind(wgpu), (d) => [d.vertex, d.fragment]);
}

interface Smaller { pipelineCache: Map<string, GPURenderPipeline>; getPipeline(variant: string, format: string): GPURenderPipeline }
/**
 * The engine compiles what makes smaller copies of its own pictures when it needs it, on the spot. While all the others are being compiled that takes up to half a second, and the whole browser stands still for it.
 * So these come first of all: by the time the first picture is filled they are there.
 */
function smaller(d: Inside): void {
  const m = (d as unknown as { mipmapRenderer?: Smaller }).mipmapRenderer, { wgpu } = d; if (!m?.pipelineCache || !m.getPipeline) return;
  for (const [variant, format] of [['2d', 'rgba8unorm-srgb'], ['2d', 'rgba8unorm'], ['3d', 'rgba8unorm'], ['2d', 'rgba16float']] as const) {
    let what: GPURenderPipelineDescriptor | undefined; const own = wgpu.createRenderPipeline; wgpu.createRenderPipeline = (q) => { what = q; return {} as GPURenderPipeline; };
    try { m.getPipeline(variant, format); } catch { /* then it is made as before */ } finally { wgpu.createRenderPipeline = own; m.pipelineCache.delete(`${variant}:${format}`); }
    if (what) void wgpu.createRenderPipelineAsync(what).then((p) => { if (!m.pipelineCache.has(`${variant}:${format}`)) m.pipelineCache.set(`${variant}:${format}`, p); }, () => {});
  }
}

/** Whoever holds a program that was not compiled yet gets the real one. */
const swap = (d: Inside, standIn: GPUComputePipeline, done: GPUComputePipeline): void => { for (const list of d.computePipeline.cache.values()) for (const h of list) if (h.pipeline === standIn) h.pipeline = done; for (const h of d._computes) if (h.pipeline === standIn) h.pipeline = done; };

/**
 * From now on compute programs compile in the background. Returns a function that waits for all of them; call it before the first one
 * runs. From then on new ones compile on the spot again.
 */
export function computeAhead(device: pc.GraphicsDevice): () => Promise<void> {
  const d = device as unknown as Inside, { wgpu } = d, onTheSpot = wgpu.createComputePipeline.bind(wgpu), open = new Map<GPUComputePipeline, GPUComputePipelineDescriptor>(), all: Promise<void>[] = [], p = patience(); let ahead = true;
  lineUp(wgpu); d.renderPipeline.maxAsyncCreations = 1e6; smaller(d);
  const settle = (standIn: GPUComputePipeline, done: GPUComputePipeline): void => {
    if (!open.delete(standIn)) return; swap(d, standIn, done); if (!ahead) p.alive();
  };
  wgpu.createComputePipeline = (what) => {
    if (!ahead) return onTheSpot(what); const standIn = {} as GPUComputePipeline; open.set(standIn, what);
    all.push(wgpu.createComputePipelineAsync(what).catch(() => onTheSpot(what)).then((done) => settle(standIn, done))); return standIn;
  };
  return async () => { ahead = false; p.alive(); await Promise.race([Promise.all(all), p.stuck]); for (const [standIn, what] of [...open]) settle(standIn, onTheSpot(what)); p.stop(); };
}

/** Makes compute programs while the page runs, one in a frame, and is done when all of them are compiled. */
export async function meanwhile(device: pc.GraphicsDevice, make: readonly (() => void)[]): Promise<void> {
  const d = device as unknown as Inside, { wgpu } = d, jobs: Promise<void>[] = [];
  for (const m of make) {
    const own = wgpu.createComputePipeline; wgpu.createComputePipeline = (what) => { const standIn = {} as GPUComputePipeline; jobs.push(wgpu.createComputePipelineAsync(what).catch(() => own.call(wgpu, what)).then((done) => swap(d, standIn, done))); return standIn; };
    try { m(); } finally { wgpu.createComputePipeline = own; } await new Promise((ok) => setTimeout(ok, 20));
  }
  await Promise.all(jobs);
}

/**
 * Rain, snow, steam, herds and boats: nobody waits for their programs before the first picture. What is drawn with one that is not there yet is left out for so long; otherwise the engine would
 * compile it a second time and the picture would stand still.
 */
function unhurried(d: Inside): () => void {
  const count = d.getPrecompilePendingCount, set = d.setShader; d.getPrecompilePendingCount = () => count.call(d) - missing.size; d.setShader = (s, a) => set.call(d, s, a || missing.size > 0);
  const over = (): void => { if (missing.size) setTimeout(over, 100); else Reflect.deleteProperty(d, 'setShader'); }; return () => { Reflect.deleteProperty(d, 'getPrecompilePendingCount'); over(); };
}
/** What decides, besides the pass, which program a part of the scene is drawn with. */
const kindOf = (m: pc.MeshInstance): string => {
  const q = m as unknown as { _shaderDefs: number; flipFacesFactor: number; node: { worldScaleSign: number }; stencilFront: { key: number } | null; stencilBack: { key: number } | null; instancingData: { vertexBuffer?: pc.VertexBuffer } | null }, mesh = m.mesh!, p = mesh.primitive[m.renderStyle], hash = (b?: pc.VertexBuffer | null) => (b?.format as unknown as { renderingHash: number } | undefined)?.renderingHash;
  return [m.material!.id, q._shaderDefs, hash(mesh.vertexBuffer), !!q.instancingData, hash(q.instancingData?.vertexBuffer), p?.type, p?.indexed && mesh.indexBuffer[m.renderStyle]?.format, q.flipFacesFactor * q.node.worldScaleSign, m.castShadow, q.stencilFront?.key, q.stencilBack?.key].join();
};
/**
 * Lets every part of the scene and every pass take part in the preparation, whether they are shown at the moment or not. Returns the way back. Of parts that are drawn with the same
 * programs only one takes part: there are thousands of them, and to go through them all holds up the page for longer than a tenth of a second.
 */
function everybody(app: pc.AppBase, camera: pc.CameraComponent, off = true): () => void {
  const d = app.graphicsDevice as unknown as Inside, undo: (() => void)[] = [];
  for (const layer of new Set(app.scene.layers.layerList)) if (off && !layer.enabled) { layer.enabled = true; undo.push(() => { layer.enabled = false; }); }
  for (const layer of new Set(app.scene.layers.layerList)) if (off || layer.enabled) { const seen = new Set<string>(); for (const m of layer.meshInstances) { const { visible, instancingCount } = m, kind = kindOf(m); if (seen.has(kind)) { if (visible) { m.visible = false; undo.push(() => { m.visible = true; }); } continue; } seen.add(kind); if (visible && instancingCount > 0) continue; undo.push(() => { m.visible = visible; m.instancingCount = instancingCount; }); m.visible = true; m.instancingCount = Math.max(1, instancingCount); } }
  for (const q of (camera.framePasses ?? []) as unknown as Pass[]) {
    if (off && !q.enabled) { q.enabled = true; undo.push(() => { q.enabled = false; }); }
    // PlayCanvas would prepare them for the usual depth, and compile them all over again for the reversed one when they are drawn
    const cam = q.cameraComponent?.camera, prepare = q.precompile; if (cam) { q.precompile = function () { d.setReverseZ(cam.reverseZActive); prepare.call(this); d.setReverseZ(false); }; undo.push(() => { Reflect.deleteProperty(q, 'precompile'); }); }
  }
  return () => { for (const u of undo.splice(0)) u(); };
}

/** Asks for the programs of one layer while the page runs, in the passes called `pass`, and is done when they are there. */
export async function layerAhead(app: pc.AppBase, camera: pc.CameraComponent, layer: pc.Layer, pass: string): Promise<void> {
  if (!camera.framePasses?.length) return; // before the first picture sceneAhead asks for all of them
  const rest = [...new Set(app.scene.layers.layerList)].filter((l) => l !== layer && l.enabled), idle = ((camera.framePasses ?? []) as unknown as (Pass & { name: string })[]).filter((q) => q.enabled && q.name !== pass);
  for (const l of rest) l.enabled = false; for (const q of idle) q.enabled = false; try { everythingAhead(app, camera, false); } finally { for (const l of rest) l.enabled = true; for (const q of idle) q.enabled = true; }
  const d = app.graphicsDevice as unknown as { getPrecompilePendingCount(): number }; for (let t = 0; t < 400 && d.getPrecompilePendingCount() > 0; t++) await new Promise((ok) => setTimeout(ok, 50));
}

/** Asks for the programs of everything that is in its layer right now, without a frame and without waiting for them. */
export function everythingAhead(app: pc.AppBase, camera: pc.CameraComponent, off = true): void {
  const back = everybody(app, camera, off), a = app as unknown as { precompileScene(o: object): void }, d = app.graphicsDevice as unknown as { precompileFrameEnd(): void };
  try { a.precompileScene({}); d.precompileFrameEnd(); } finally { back(); }
}

/**
 * Compiles every program the scene can ever ask for, whether its parts are shown at the moment or not. Nothing is drawn until that is done.
 * Call it once everything is in its layer, before app.start(); `progress` runs from 0 to 1.
 */
export async function sceneAhead(app: pc.AppBase, camera: pc.CameraComponent, progress?: (share: number) => void): Promise<void> {
  const d = app.graphicsDevice as unknown as Inside, p = patience(), known = d.shaders.length, back = LEAN ? () => {} : unhurried(d); let restore = () => {};
  app.once('framerender', () => { p.alive(); restore = everybody(app, camera); }); // the world has just decided what to show in this frame
  app.once('precompile:start', () => restore()); const heard = app.on('precompile:progress', (share: number) => { p.alive(); progress?.(share); });
  const stuck = p.stuck.then(() => { // the same way out that PlayCanvas takes when the app closes
    const a = app as unknown as { _precompile: { deviceLost: pc.EventHandle } | null }; a._precompile?.deviceLost.off(); a._precompile = null; if (d._precompilePass) d.endPrecompilePass(); console.info('programs are compiled as they are needed');
  });
  const done = await Promise.race([app.precompile(), stuck]); p.stop(); restore(); heard.off(); back();
  console.debug(`programs asked for only now (see app/cast.ts): ${(done as { pipelines?: number } | undefined)?.pipelines ?? 0}, new are ${d.shaders.slice(known).map((s) => s.name).join(', ') || 'none'}`);
}
