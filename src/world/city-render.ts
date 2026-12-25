/** Draws the procedural-facade buildings: one mesh per spatial chunk, one material for the city and one for the horizon. */
import * as pc from 'playcanvas';
import type { CityData } from './city.ts';
import type { Renderer, WorldBuffers } from '../render/renderer.ts';
import { rawMesh, wgslMaterial } from '../render/material.ts';
import { each } from '../shared/breathe.ts';
import citySrc from '../render/wgsl/city_mat.wgsl' with { type: 'text' };

/** `city.chunks` are cut to the land already (workers/site.ts). `front` = what only the walls themselves show: stickers on shop windows, and the rooms nearby in depth. */
export async function addCity(device: pc.GraphicsDevice, r: Renderer, city: Pick<CityData, 'chunks'>, w: WorldBuffers, front: { stickers: pc.StorageBuffer; signs: pc.Texture; near: Record<string, pc.Texture> }): Promise<{ list: pc.MeshInstance[]; /** the walls of the city, without the horizon */ walls: pc.ShaderMaterial }> {
  const bind = { frame: r.frame.buffer, bldgs: w.bldgs, walls: w.walls, shops: w.shops, pbrA: w.pbrA, pbrB: w.pbrB, interiors: w.interiors } as Record<string, any>;
  const facade = (far: boolean): pc.ShaderMaterial => {
    const mat = wgslMaterial(far ? 'CityHorizon' : 'CityFacade', citySrc, { attributes: { aPos: pc.SEMANTIC_POSITION }, cull: pc.CULLFACE_NONE, defines: { FAR: far, FRONTS: !far, ROOMS: !far && !!front.near.roomA } }); // parapets show their backs
    for (const k in bind) mat.setParameter(k, bind[k]); if (far) mat.setParameter('skyMap', r.sky.map as any); else { mat.setParameter('stickers', front.stickers as any); mat.setParameter('signsTex', front.signs as any); for (const k in front.near) mat.setParameter(k, front.near[k] as any); } return mat;
  };
  const near = facade(false), horizon = facade(true); // only the blocks on the horizon fade with distance, the city pays nothing for it
  const list: pc.MeshInstance[] = []; await each(city.chunks, (c) => {
    const mesh = rawMesh(device, c.positions, [{ semantic: pc.SEMANTIC_POSITION, components: 4 }], c.positions.length / 4, c.indices, c.min, c.max);
    const mi = new pc.MeshInstance(mesh, c.far ? horizon : near, new pc.GraphNode());
    mi.cull = true; r.veil.over(mi); list.push(mi);
  });
  r.gLayer.addMeshInstances(list, true);
  return { list, walls: near };
}
