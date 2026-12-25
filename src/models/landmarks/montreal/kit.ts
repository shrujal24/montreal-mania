/**
 * What the landmarks of Montréal share: materials and a short way to describe one. Every model has a frame of its own: +z looks out of its front, +x is to the right of
 * somebody who stands before it. Outlines and places come from OpenStreetMap and the City of Montréal's 3-D model, forms and heights are simplified by hand.
 */
import { Geo, type V2 } from '../../../core/geo.ts';
import { defineMaterial, Emit } from '../../../core/materials.ts';
import type { BuildingRec } from '../../../shared/city-types.ts';
import { CH, pierced, win, type Dress, type Hole, type Win } from '../church-kit.ts';
import { Face, PROFILE, ccw, clean, rect, ringRect, slab, sweep, worldRing } from '../kit.ts';
import type { LandmarkDef, PropLight } from '../types.ts';

const m = defineMaterial;
export const MT = {
  /** the grey limestone of the island, and the same after a century of coal */ grey: m('mtl.greystone', { color: [0.5, 0.49, 0.455], rough: 0.92, tex: 'limestone' }), worn: m('mtl.greystone.dark', { color: [0.36, 0.355, 0.335], rough: 0.93, tex: 'limestone' }),
  /** cut and cleaned */ pale: m('mtl.stone.pale', { color: [0.66, 0.64, 0.585], rough: 0.88, tex: 'limestone' }), cream: m('mtl.stone.cream', { color: [0.76, 0.735, 0.665], rough: 0.85, tex: 'limestone' }), granite: m('mtl.granite', { color: [0.62, 0.615, 0.595], rough: 0.8, tex: 'granite' }),
  concrete: m('mtl.concrete', { color: [0.68, 0.665, 0.62], rough: 0.9 }), copper: CH.copper, slate: CH.slate, lead: CH.lead, iron: CH.iron, dark: CH.dark, oak: CH.oak,
  /** the silver sheets on the roofs of the old town */ tin: m('mtl.tin', { color: [0.6, 0.625, 0.64], rough: 0.42, metal: 0.55 }), gold: m('mtl.gold', { color: [0.83, 0.62, 0.22], rough: 0.32, metal: 0.85 }), bronze: m('mtl.bronze.green', { color: [0.3, 0.42, 0.36], rough: 0.6, metal: 0.2 }),
  white: m('mtl.white', { color: [0.86, 0.865, 0.86], rough: 0.45 }), red: m('mtl.red', { color: [0.66, 0.05, 0.06], rough: 0.5 }), green: m('mtl.gate.green', { color: [0.05, 0.3, 0.17], rough: 0.5 }), steel: m('mtl.steel', { color: [0.42, 0.44, 0.45], rough: 0.5, metal: 0.6 }), brick: m('mtl.brick', { color: [0.4, 0.23, 0.18], rough: 0.92, tex: 'brick_red' }),
  /** lamps that burn at night */ lamp: m('mtl.lamp', { color: [0.9, 0.9, 0.88], rough: 0.4, emissive: [1, 0.96, 0.9], emit: 6, channel: Emit.Night }), dial: m('mtl.dial', { color: [0.9, 0.89, 0.83], rough: 0.5, emissive: [1, 0.92, 0.75], emit: 1.4, channel: Emit.Night }), neon: m('mtl.neon.red', { color: [0.7, 0.06, 0.05], rough: 0.4, emissive: [1, 0.07, 0.04], emit: 7, channel: Emit.Night }),
  glow: m('mtl.sign.white', { color: [0.93, 0.93, 0.93], rough: 0.4, emissive: [1, 1, 1], emit: 2.6, channel: Emit.Night }), pane: m('mtl.pane', { color: [0.05, 0.06, 0.07], rough: 0.06, glass: true, noSnow: true, emissive: [1, 0.78, 0.5], emit: 0.5, channel: Emit.Interior }),
} as const;
export const GREY: Dress = { wall: MT.grey, trim: MT.pale, roof: MT.slate, metal: MT.lead }, PALE: Dress = { wall: MT.pale, trim: MT.cream, roof: MT.slate, metal: MT.lead }, WORN: Dress = { wall: MT.worn, trim: MT.grey, roof: MT.slate, metal: MT.lead };

export interface Mark {
  id: string; name: string; blurb: string; /** Middle of the front in the world, and where the front looks. */ x: number; z: number; face: readonly [number, number];
  /** Outlines in the model's own frame: walls, and what of the city's own houses goes. */ solid: number[][]; clear?: number[][]; bare?: number[][];
  /** Where to stand and what to look at, in the model's own frame. */ view: readonly [x: number, z: number, tx?: number, tz?: number];
  draw(g: Geo, hi: boolean): void; lights?: PropLight[]; /** Plain storeys, drawn by the shader of the city's houses; own frame. */ houses?: BuildingRec[]; aloft?: boolean;
}
export function mark(o: Mark): LandmarkDef {
  const yaw = Math.atan2(o.face[0], o.face[1]), W = worldRing(o.x, o.z, yaw), R = (r: number[]): number[] => W(ccw(r)), [vx, vz, tx = 0, tz = 0] = o.view, [a, b, c, d] = W([vx, vz, tx, tz]) as [number, number, number, number], make = (hi: boolean): Geo => { const g = new Geo(); o.draw(g, hi); return clean(g); };
  return { id: o.id, name: o.name, blurb: o.blurb, x: o.x, z: o.z, yaw, clear: (o.clear ?? o.solid).map(R), ...(o.bare ? { bare: o.bare.map(R) } : {}), view: { x: a, z: b, yaw: Math.atan2(a - c, b - d) },
    build: () => ({ geo: make(true), far: make(false), solid: o.solid.map(R), ...(o.lights ? { lights: o.lights } : {}), ...(o.houses ? { buildings: o.houses.map((h) => ({ ...h, outer: R(h.outer) })) } : {}), ...(o.aloft ? { aloft: true } : {}) }) };
}
export const box = ringRect;
/** Openings side by side: middles spread evenly from u0 to u1. */
export const row = (u0: number, u1: number, n: number, w: number, v0: number, vs: number, o: Partial<Win> = {}): Hole[] => Array.from({ length: n }, (_, i) => win(u0 + ((u1 - u0) * (i + 0.5)) / n, w, v0, vs, { label: 0, bars: 2, depth: 0.3, glass: MT.pane, sill: true, ...o }));
/** Walls of a block, storeys of openings on every side: [foot, head, width, distance, form of the head (0 = flat, 0.5 = round, 1 = pointed)]. */
export function storeys(g: Geo, hi: boolean, ring: number[], T: Dress, y0: number, y1: number, rows: readonly (readonly [v0: number, vs: number, w: number, step: number, k?: number])[], skip: readonly number[] = []): void {
  Face.ring(ring).forEach((f, i) => { if (skip.includes(i)) return; const holes = f.len < 3 ? [] : rows.flatMap(([v0, vs, w, step, k = 0]) => row(0.6, f.len - 0.6, Math.max(1, Math.floor((f.len - 1.2) / step)), w, v0, vs, { k, bars: 0 })); pierced(g, f, hi, T, rect(0, y0, f.len, y1), holes); });
}
export const cornice = (g: Geo, ring: number[], y: number, p: number, h: number, mat: number): void => { g.use(mat); sweep(g, ring, true, PROFILE.cornice(p, h), y); };
export const course = (g: Geo, ring: number[], y: number, p: number, h: number, mat: number): void => { g.use(mat); sweep(g, ring, true, PROFILE.course(p, h), y); };
/** A figure on a pedestal: robe, shoulders, head. Seen from the street it reads as a statue. */
export function figure(g: Geo, x: number, y: number, z: number, h: number, mat: number, n = 8, arms = false): void {
  const s = h / 1.8; g.use(mat); g.lathe(x, z, [[0.36 * s, y], [0.3 * s, y + 0.5 * s], [0.22 * s, y + 0.98 * s], [0.27 * s, y + 1.32 * s], [0.2 * s, y + 1.45 * s], [0.07 * s, y + 1.52 * s]], n); g.ellipsoid([x, y + 1.66 * s, z], [0.11 * s, 0.14 * s, 0.12 * s], n, 5);
  if (arms) for (const q of [-1, 1]) g.cylinder([x + q * 0.2 * s, y + 1.32 * s, z], [x + q * 0.62 * s, y + 1.05 * s, z + 0.3 * s], 0.07 * s, 0.05 * s, 5);
}
/** Round dial with two hands at ten past ten. */
export function dial(g: Geo, hi: boolean, f: Face, u: number, v: number, r: number): void {
  const p = f.p(u, v, 0.08); g.use(MT.dial); g.disc(p, f.n, r, hi ? 24 : 10); if (!hi) return; g.use(MT.iron); const hand = (a: number, l: number, w: number): void => { const s = Math.sin(a), c = Math.cos(a), P = (x: number, y: number): [number, number, number] => f.p(u + x * c + y * s, v - x * s + y * c, 0.12); g.quad(P(-w, -l * 0.15), P(w, -l * 0.15), P(w * 0.5, l), P(-w * 0.5, l)); };
  hand(-Math.PI / 3, r * 0.55, r * 0.05); hand(Math.PI / 3, r * 0.82, r * 0.035); for (let i = 0; i < 12; i++) { const a = (i * Math.PI) / 6, s = Math.sin(a), c = Math.cos(a), P = (x: number, y: number): [number, number, number] => f.p(u + x * c + y * s, v - x * s + y * c, 0.11); g.quad(P(-r * 0.03, r * 0.8), P(r * 0.03, r * 0.8), P(r * 0.03, r * 0.95), P(-r * 0.03, r * 0.95)); }
}
export const post = (g: Geo, u0: number, v0: number, u1: number, v1: number, f: Face, d0: number, d1: number, mat: number): void => { g.use(mat); slab(g, f, u0, v0, u1, v1, d0, d1); };
export { CH, Face, rect, type Dress, type V2 };
