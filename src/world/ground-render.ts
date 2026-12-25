/** Draw calls for the ground mesh and the painted markings. */
import * as pc from 'playcanvas';
import type { GroundMesh, Tile } from './ground-mesh.ts';
import type { Renderer, WorldBuffers } from '../render/renderer.ts';
import { rawMesh, wgslMaterial } from '../render/material.ts';
import { filled, spent, storage } from '../render/gpu.ts';
import { EDGE_H, EDGE_W } from './edges.ts';
import groundSrc from '../render/wgsl/ground.wgsl' with { type: 'text' };
import marksSrc from '../render/wgsl/marks.wgsl' with { type: 'text' };

/** A piece of a mesh, on the same buffers. */
function partOf(device: pc.GraphicsDevice, whole: pc.Mesh, t: Tile): pc.Mesh {
  const m = new pc.Mesh(device), [a, b] = [t.min, t.max]; m.vertexBuffer = whole.vertexBuffer; m.indexBuffer[0] = whole.indexBuffer[0]!; m.primitive[0] = { ...whole.primitive[0], base: t.base, count: t.count } as any;
  m.aabb = new pc.BoundingBox(new pc.Vec3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), new pc.Vec3((b[0] - a[0]) / 2, (b[1] - a[1]) / 2, (b[2] - a[2]) / 2)); return m;
}

/** Sorts the painted marks into squares of the city, so that only those in sight are drawn; within a square they keep their order. */
function patches(marks: ArrayBuffer, n: number): { bytes: Uint8Array; parts: { first: number; count: number; min: number[]; max: number[] }[] } {
  const SIDE = 240, WORDS = 12, f = new Float32Array(marks), u = new Uint32Array(marks), out = new Uint32Array(n * WORDS), by = new Map<number, number[]>(), parts: { first: number; count: number; min: number[]; max: number[] }[] = [];
  for (let i = 0; i < n; i++) { const o = i * WORDS, k = Math.floor(f[o]! / SIDE) * 4096 + Math.floor(f[o + 1]! / SIDE), l = by.get(k); if (l) l.push(i); else by.set(k, [i]); } let at = 0;
  for (const l of by.values()) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity], first = at, see = (x: number, y: number, z: number, r: number): void => { [x, y, z].forEach((v, a) => { min[a] = Math.min(min[a]!, v - r); max[a] = Math.max(max[a]!, v + r); }); };
    for (const i of l) { const o = i * WORDS, x = f[o]!, z = f[o + 1]!, len = f[o + 4]!, y = f[o + 6]!, r = f[o + 5]! + 0.4; see(x, y, z, r); see(x + f[o + 2]! * len, y + ((u[o + 7]! | 0) >> 16) / 4096 * len, z + f[o + 3]! * len, r); out.set(u.subarray(o, o + WORDS), at++ * WORDS); }
    parts.push({ first, count: l.length, min, max });
  }
  return { bytes: new Uint8Array(out.buffer), parts };
}

export function addGround(device: pc.GraphicsDevice, r: Renderer, g: GroundMesh, w: WorldBuffers, edgeData: Uint16Array): pc.MeshInstance[] {
  const edges = filled(device, 'edges', EDGE_W, EDGE_H, pc.PIXELFORMAT_RG16F, edgeData); spent(edgeData);
  const buffers = { segs: storage(device, new Uint8Array(g.segs)), segCells: storage(device, g.segCells), segIdx: storage(device, g.segIdx) };
  const bind: Record<string, any> = { frame: r.frame.buffer, bldgs: w.bldgs, walls: w.walls, shops: w.shops, pbrA: w.pbrA, pbrB: w.pbrB, interiors: w.interiors, edges, ...buffers };
  const big = 9000, ground = wgslMaterial('Ground', groundSrc, { attributes: { aPos: pc.SEMANTIC_POSITION, aDat: pc.SEMANTIC_TEXCOORD0 } });
  for (const k in bind) ground.setParameter(k, bind[k]);
  const mesh = rawMesh(device, g.vertices, [{ semantic: pc.SEMANTIC_POSITION, components: 3 }, { semantic: pc.SEMANTIC_TEXCOORD0, components: 3 }], g.vertices.length / 6, g.indices, [-big, -5, -big], [big, 60, big]);
  const tiles = g.tiles.map((t) => new pc.MeshInstance(partOf(device, mesh, t), ground, new pc.GraphNode()));

  const paint = wgslMaterial('Marks', marksSrc, { attributes: { aPos: pc.SEMANTIC_POSITION }, cull: pc.CULLFACE_NONE });
  for (const k in bind) paint.setParameter(k, bind[k]);
  const marks = patches(g.marks, g.markCount); paint.setParameter('marks', storage(device, marks.bytes));
  const quad = rawMesh(device, new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), [{ semantic: pc.SEMANTIC_POSITION, components: 2 }], 4, new Uint16Array([0, 1, 2, 0, 2, 3]), [-big, -1, -big], [big, 1, big]);
  const list = [...tiles, ...marks.parts.map(({ first, count, min: [x0, y0, z0], max: [x1, y1, z1] }) => {
    const m = new pc.Mesh(device); m.vertexBuffer = quad.vertexBuffer; m.indexBuffer[0] = quad.indexBuffer[0]!; m.primitive[0] = quad.primitive[0]!; m.aabb = new pc.BoundingBox(new pc.Vec3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), new pc.Vec3((x1 - x0) / 2 + 1, (y1 - y0) / 2 + 1, (z1 - z0) / 2 + 1));
    const b = new pc.MeshInstance(m, paint, new pc.GraphNode()); b.setCustomAabb(m.aabb); b.setInstancing(true as any, true); (b as any).instancingCount = count; b.setParameter('markFirst', first); b.cull = true; return b;
  })];
  for (const m of list) r.veil.over(m); r.gLayer.addMeshInstances(list, true);
  return list;
}
