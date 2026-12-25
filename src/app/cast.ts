/**
 * The programs that draw the city, asked for long before there is a city to draw.
 *
 * Compiling them takes longer than the files need to travel, so it has to begin with the page and not with the finished scene. Every program
 * stands here with the corners of the mesh it draws, and is asked for with a single triangle that nobody ever sees. The engine knows a program
 * by its name, source, switches and corners: if they agree with the place that really uses it, the scene finds it ready. A line that has fallen
 * behind does no harm: its program is compiled when the scene is complete, as if the line were not there, and `?debug` names it.
 */
import * as pc from 'playcanvas';
import { named, everythingAhead, later } from '../render/ahead.ts';
import '../render/chunks.ts';
import { kernelAhead, storage } from '../render/gpu.ts';
import { rawMesh, wgslMaterial, type MatOpts } from '../render/material.ts';
import type { Renderer } from '../render/renderer.ts';
import { FX, fxMaterial } from '../render/fx/index.ts';
import { whereabouts } from '../render/late.ts';
import { lakeSeen, LightPass, waterLight } from '../render/water/index.ts';
import { HOMES_WGSL } from '../render/water/homes.ts';
import { WOOD_WGSL, WOODNEAR_WGSL } from '../render/water/wood.ts';
import { breathe } from '../shared/breathe.ts';
import { FARTREE_WGSL } from '../world/fartrees.ts';
import '../world/fartraffic.ts';
import { GRIME_DRAW } from '../world/grime.ts';
import { TURF_WGSL } from '../world/turf.ts';
import glow from '../render/water/glow.wgsl' with { type: 'text' };
import lake from '../render/water/lake.wgsl' with { type: 'text' };
import land from '../render/water/land.wgsl' with { type: 'text' };
import ways from '../render/water/ways.wgsl' with { type: 'text' };
import works from '../render/water/works.wgsl' with { type: 'text' };
import beads from '../render/wgsl/beads.wgsl' with { type: 'text' };
import city from '../render/wgsl/city_mat.wgsl' with { type: 'text' };
import critter from '../render/wgsl/critter.wgsl' with { type: 'text' };
import crowd from '../render/wgsl/crowd.wgsl' with { type: 'text' };
import clearGlass from '../render/wgsl/clearglass.wgsl' with { type: 'text' };
import farCar from '../render/wgsl/farcar.wgsl' with { type: 'text' };
import farGlow from '../render/wgsl/farglow.wgsl' with { type: 'text' };
import farPool from '../render/wgsl/farpool.wgsl' with { type: 'text' };
import fence from '../render/wgsl/fence.wgsl' with { type: 'text' };
import fenceShade from '../render/wgsl/fenceshade.wgsl' with { type: 'text' };
import flag from '../render/wgsl/flag.wgsl' with { type: 'text' };
import flora from '../render/wgsl/flora.wgsl' with { type: 'text' };
import flutter from '../render/wgsl/flutter.wgsl' with { type: 'text' };
import ground from '../render/wgsl/ground.wgsl' with { type: 'text' };
import lead from '../render/wgsl/lead.wgsl' with { type: 'text' };
import leafFall from '../render/wgsl/leaffall.wgsl' with { type: 'text' };
import navigator from '../render/wgsl/navigator.wgsl' with { type: 'text' };
import marks from '../render/wgsl/marks.wgsl' with { type: 'text' };
import paper from '../render/wgsl/paper.wgsl' with { type: 'text' };
import print from '../render/wgsl/print.wgsl' with { type: 'text' };
import trim from '../render/wgsl/trim.wgsl' with { type: 'text' };
import uber from '../render/wgsl/uber.wgsl' with { type: 'text' };
import wire from '../render/wgsl/wire.wgsl' with { type: 'text' };
import boards from '../render/wgsl/boards.wgsl' with { type: 'text' };
import farLamps from '../render/wgsl/farlamps.wgsl' with { type: 'text' };
import farPlace from '../render/wgsl/farplace.wgsl' with { type: 'text' };
import gestures from '../render/wgsl/gestures.wgsl' with { type: 'text' };
import skin from '../render/wgsl/skin.wgsl' with { type: 'text' };
import { LEAN } from '../shared/device.ts';
import { easy } from '../shared/easy.ts';

type Corner = Parameters<typeof rawMesh>[2][number];
interface Part extends Omit<MatOpts, 'attributes'> { name: string; src: string; corners: Record<string, Corner>; /** the layers it is in: the picture, both shadow maps, or the air, which is drawn after everything solid */ on?: readonly (0 | 1 | 2 | 3)[]; /** not in the first picture, most of the time */ late?: boolean; /** there is one of it, or every piece is a mesh of its own; everything else is drawn in many copies at a time */ once?: boolean; /** the material, if it is not made of `src` */ made?: pc.ShaderMaterial }

const float = (semantic: string, components: number): Corner => ({ semantic, components }), share = (semantic: string, components: number, type: number): Corner => ({ semantic, components, type, normalize: true }), whole = (semantic: string, components: number, type: number): Corner => ({ semantic, components, type, asInt: true });
const xy = float(pc.SEMANTIC_POSITION, 2), xyz = float(pc.SEMANTIC_POSITION, 3), xyzw = float(pc.SEMANTIC_POSITION, 4), normal = share(pc.SEMANTIC_NORMAL, 4, pc.TYPE_INT8), uv = float(pc.SEMANTIC_TEXCOORD0, 2), colour = share(pc.SEMANTIC_COLOR, 4, pc.TYPE_UINT8), joints = whole(pc.SEMANTIC_ATTR10, 4, pc.TYPE_UINT8);

/** What has to be drawn, the slowest to compile first. `rooms`: the rooms behind the windows are shown in depth. */
const parts = (rooms: boolean): Part[] => {
  const cull = pc.CULLFACE_NONE, both = [0, 1, 2] as const, air = { cull: pc.CULLFACE_NONE, blend: new pc.BlendState(true, pc.BLENDEQUATION_ADD, pc.BLENDMODE_ONE, pc.BLENDMODE_ONE_MINUS_SRC_ALPHA), depthWrite: false, depthTest: false, on: [3] as const }, lamps = { ...air, blend: new pc.BlendState(true, pc.BLENDEQUATION_ADD, pc.BLENDMODE_ONE, pc.BLENDMODE_ONE) }, thing = { aPos: xyz, aNrm: normal, aUv: uv, aMat: whole(pc.SEMANTIC_ATTR10, 2, pc.TYPE_UINT16) }, made = { aPos: xyz, aNormal: float(pc.SEMANTIC_NORMAL, 3), aUv: uv, aSkin: float(pc.SEMANTIC_TEXCOORD1, 4) }, blade = { aPos: xyz, aOwn: colour }, plant = { aPos: xyz, aNrm: normal, aCol: colour, aUv: share(pc.SEMANTIC_TEXCOORD0, 4, pc.TYPE_UINT8) }, corner = { aCorner: xyz };
  return [
    { name: 'CityFacade', src: city, corners: { aPos: xyzw }, cull, once: true, defines: { FRONTS: true, ROOMS: rooms } },
    { name: 'UberCut', src: uber, corners: thing, cull, defines: { CUTOUT: true }, on: both }, { name: 'Uber', src: uber, corners: thing, on: both }, { name: 'UberSome', src: uber, corners: thing, defines: { SOME: true }, on: [0, 2] }, { name: 'UberHall', src: uber, corners: thing, defines: { HALL: true, ROOMS: rooms } }, { name: 'UberCabin', src: uber, corners: thing, defines: { CABIN: true } }, { name: 'UberDoorway', src: uber, corners: thing, defines: { CABIN: true, DOORWAY: true } },
    { name: 'WallPaint', src: print, corners: { aPos: xy }, cull }, { name: 'Grime', corners: { aPos: xy }, ...GRIME_DRAW }, { name: 'CityHorizon', src: city, corners: { aPos: xyzw }, cull, once: true, defines: { FAR: true } }, { name: 'Marks', src: marks, corners: { aPos: xy }, cull }, { name: 'Ground', src: ground, once: true, corners: { aPos: xyz, aDat: float(pc.SEMANTIC_TEXCOORD0, 3) } },
    { name: 'TrimRelief', src: trim, corners: { aPos: xyz }, cull }, { name: 'TrimBalconies', src: trim, corners: { aPos: xyz }, cull },
    { name: 'Crowd', src: crowd, corners: { aPos: xyz, aNrm: normal, aUv: uv, aJoint: joints, aWeight: share(pc.SEMANTIC_ATTR11, 4, pc.TYPE_UINT8) }, cull, on: both }, { name: 'Land', src: land, once: true, corners: { aPos: xyz, aBank: uv }, cull }, { name: 'Homes', src: HOMES_WGSL, corners: { aCorner: xy }, cull }, { name: 'Ways', src: ways, once: true, corners: { aPos: xyz, aDat: float(pc.SEMANTIC_TEXCOORD0, 3) }, cull }, { name: 'Lake', src: lake, once: true, corners: { aPos: xyz }, late: !lakeSeen(whereabouts()) },
    { name: 'Flora', src: flora, corners: plant, cull, on: both }, { name: 'FloraSome', src: flora, corners: plant, cull, defines: { SOME: true } }, { name: 'Critters', src: critter, corners: { aPos: xyz, aNrm: normal, aUv: share(pc.SEMANTIC_TEXCOORD0, 2, pc.TYPE_UINT16), aJoint: joints }, cull, on: both }, { name: 'Turf', src: TURF_WGSL, corners: blade, cull }, { name: 'Turf far', src: TURF_WGSL, corners: blade, cull },
    { name: 'Wood', src: WOOD_WGSL, corners: corner, cull }, { name: 'FarTrees', src: FARTREE_WGSL, corners: { aCorner: xy }, cull }, { name: 'WoodNear', src: WOODNEAR_WGSL, corners: corner, cull, late: true }, { name: 'Works', src: works, once: true, corners: made, cull }, { name: 'Herd', src: works, corners: made, cull, defines: { HERD: true }, late: true }, { name: 'Fleet', src: works, corners: made, cull, defines: { FLEET: true }, late: true }, { name: 'Glow', src: glow, corners: corner, cull },
    { name: 'Navigator', src: navigator, corners: { aPos: xy }, cull }, { name: 'Papers', src: paper, corners: { aPos: xy }, cull }, { name: 'Banners', src: paper, corners: { aPos: xy }, cull }, { name: 'Flutter', src: flutter, corners: { aPos: xyzw }, cull }, { name: 'Flags', src: flag, corners: { aPos: xy }, cull, on: both }, { name: 'LeafFall', src: leafFall, corners: { aPos: xy }, cull, late: true }, { name: 'Leads', src: lead, corners: { aPos: xyz }, cull, on: [0, 1] }, { name: 'Beads85', src: beads, corners: { aPos: xy }, cull, late: true }, { name: 'Beads210', src: beads, corners: { aPos: xy }, cull, late: true },
    { name: 'FarCar', src: farCar, corners: thing }, { name: 'FarBox', src: farCar, corners: thing, cull, defines: { BOXES: true } }, { name: 'FarShade', src: farCar, corners: thing, cull, defines: { BOXES: true, SHADE: true } }, { name: 'FarPool', src: farPool, corners: { aCorner: xy }, ...lamps }, { name: 'FarGlow', src: farGlow, corners: { aCorner: xy }, ...lamps },
    { name: 'Wires', src: wire, corners: { aPos: xy }, ...air }, { name: 'Fences', src: fence, corners: { aPos: xy }, ...air }, { name: 'ClearGlass', src: clearGlass, corners: { aPos: xyz, aNormal: float(pc.SEMANTIC_NORMAL, 3), aUv: float(pc.SEMANTIC_TEXCOORD0, 3) }, ...air, once: true }, { name: 'FenceShades', src: fenceShade, corners: { aPos: xy }, cull, on: [1, 2] },
    ...FX.map((n): Part => ({ name: `fx-${n}`, src: '', made: fxMaterial(n), corners: { vertex_position: xyz }, on: [3], late: true })),
  ];
};

/** What is worked out on the graphics chip for signs, far vehicles and people. (The renderer's own such programs are asked for when it is made.) */
const KERNELS: Readonly<Record<string, string>> = { boardGlow: boards, FarPlace: farPlace, FarLamps: farLamps, Skinning: skin, Gestures: gestures };

/** Something of the right kind for everything a shader may ask for, as small as possible. */
function standIns(device: pc.GraphicsDevice): (code: string, put: (name: string, v: pc.Texture | pc.StorageBuffer) => void) => void {
  const made = new Map<string, pc.Texture | pc.StorageBuffer>(), once = (kind: string, make: () => pc.Texture | pc.StorageBuffer) => { let v = made.get(kind); if (!v) made.set(kind, (v = make())); return v; };
  const picture = (type: string, of: string) => once(type + of, () => new pc.Texture(device, { name: 'stand-in', width: 4, height: 4, mipmaps: false, format: type.startsWith('texture_depth') ? pc.PIXELFORMAT_DEPTH : of === 'u32' ? pc.PIXELFORMAT_R32U : pc.PIXELFORMAT_RGBA8, ...(type === 'texture_2d_array' ? { arrayLength: 1 } : {}) } as any));
  return (code, put) => {
    for (const [, name] of code.matchAll(/^\s*var<storage[^>]*>\s*(\w+)\s*:/gm)) put(name!, once('buffer', () => storage(device, 1024)));
    for (const [, name, type, of] of code.matchAll(/^\s*var\s+(\w+)\s*:\s*(texture_\w+)(?:<(\w+))?/gm)) put(name!, picture(type!, of ?? ''));
  };
}

/** What a small chip shows from the first picture on. Everything else appears within the first seconds, as soon as its program is there: compiling them all takes such a computer half a minute. */
const CORE = /^(CityFacade|CityHorizon|Uber|UberCut|UberSome|UberCabin|Ground|TrimRelief|TrimBalconies|Crowd|Land|Marks|FarTrees)$/;
/** Asks for all of them, one after the other, and for those of the renderer's own passes; they are compiled in the background. Call it when all chunks are registered and before anything is in the layers. */
export async function castAhead(app: pc.AppBase, camera: pc.CameraComponent, r: Renderer, rooms: boolean): Promise<void> {
  const device = app.graphicsDevice, fill = standIns(device), /** What a name stood for before, such as the table of random numbers that all shaders share. */ lent = new Map<string, unknown>(), lend = (n: string): void => { if (!lent.has(n)) lent.set(n, device.scope.resolve(n).value); };
  const ask = (p: Part): void => {
    const layout = Object.values(p.corners), m = p.made ?? wgslMaterial(p.name, p.src, { ...p, attributes: Object.fromEntries(Object.entries(p.corners).map(([n, c]) => [n, c.semantic])) }), { vertexWGSL, fragmentWGSL } = m.shaderDesc as unknown as Record<string, string>;
    fill(`${vertexWGSL}\n${fragmentWGSL}`, (n, v) => { lend(n); m.setParameter(n, v as any); }); m.setParameter('frame', r.frame.buffer as any);
    const bytes = layout.reduce((n, l) => n + l.components * (l.type === pc.TYPE_INT8 || l.type === pc.TYPE_UINT8 ? 1 : l.type === pc.TYPE_UINT16 ? 2 : 4), 0), mesh = rawMesh(device, new ArrayBuffer(bytes * 3), layout, 3, new Uint16Array([0, 1, 2]), [-1, -1, -1], [1, 1, 1]);
    const layers = [r.gLayer, ...r.shadowLayers, r.fxLayer], on = (p.on ?? [0]).map((k) => { const l = layers[k]!; const mi = new pc.MeshInstance(mesh, m, new pc.GraphNode(p.name)); mi.cull = false; if (!p.once) { mi.setInstancing(true); mi.instancingCount = 1; } l.addMeshInstances([mi], true); return () => l.removeMeshInstances([mi], true); });
    try { everythingAhead(app, camera); } finally { for (const off of on) off(); }
  };
  const sea = (): void => {
    const pass = new LightPass(device), { vertexWGSL, fragmentWGSL } = waterLight(); fill(`${vertexWGSL}\n${fragmentWGSL}`, (n, v) => { lend(n); device.scope.resolve(n).setValue(v); });
    pass.init(new pc.RenderTarget({ name: 'stand-in', colorBuffer: new pc.Texture(device, { name: 'stand-in', width: 4, height: 4, format: pc.PIXELFORMAT_RGBA16F, mipmaps: false } as any), depth: false } as any)); pass.precompile();
  };
  r.stage(); try { if (!LEAN) for (const n in KERNELS) kernelAhead(device, n, KERNELS[n]!); for (const p of parts(rooms)) { await breathe(); if (p.late || (easy() && !CORE.test(p.name))) later(() => ask(p), 1, p.name); else named(p.name, () => ask(p)); } if (lakeSeen(whereabouts())) sea(); else later(sea, 1, 'WaterLight'); } catch (err) { console.warn('programs are compiled when the city stands:', err); } finally { r.strike(); for (const [n, had] of lent) device.scope.resolve(n).setValue(had); }
}
