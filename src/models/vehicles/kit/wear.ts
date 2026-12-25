/**
 * Where a vehicle gets dirty. The shader (src/render/wgsl/wear.wgsl) lays dust, road spray and salt on the paint, as much as the vehicle's own
 * number says. For that the paint tells its place on the body in its uv, which it needs for nothing else: x = z + 32 * row of this table, y = height.
 * It is the place while everything is shut, so doors take their dirt along when they open.
 */
import type { Geo } from '../../../core/geo.ts';
import { materialTable } from '../../../core/materials.ts';

/** How somebody treats their vehicle: a private car, a van or lorry that works for its living, one that is washed every other day, one with a depot of its own (always the same, so that the sections of a streetcar agree). */
const PRIVATE = 0, WORK = 1, CARED = 2, DEPOT = 3, /** twenty years old, and washed when it rains */ OLD = 0.5;
/** z of the front axle, the rear axle and the tail in metres, front = -z; then the habits. */
const ROWS: Record<string, [front: number, rear: number, tail: number, habit: number]> = {
  sedan: [-1.47, 1.34, 2.43, PRIVATE], hatch: [-1.3, 1.32, 2.13, PRIVATE], suv: [-1.43, 1.29, 2.35, PRIVATE], taxi: [-1.47, 1.34, 2.43, PRIVATE],
  pickup: [-1.97, 1.72, 2.93, WORK], van: [-1.96, 1.71, 2.97, WORK], boxtruck: [-2.6, 1.8, 3.81, WORK], bus: [-3.3, 2.9, 6.11, DEPOT],
  streetcar_front: [-0.57, 1.27, 9, DEPOT], streetcar_mid: [-0.92, 0.92, 9, DEPOT], streetcar_rear: [-1.27, 0.57, 3.01, DEPOT], police: [-1.6, 1.42, 2.52, CARED], ambulance: [-2.34, 1.66, 3.48, CARED],
  electric: [-1.515, 1.36, 2.36, PRIVATE], crossover: [-1.505, 1.385, 2.375, PRIVATE], fastback: [-1.545, 1.36, 2.5, PRIVATE],
  supercar: [-1.31, 1.64, 2.3, CARED], supergt: [-1.56, 1.3, 2.395, CARED], wagon: [-1.55, 1.28, 2.33, PRIVATE], fireengine: [-2.72, 2.42, 4.5, CARED], chauffeur: [-1.69, 1.38, 2.69, CARED],
  tallhatch: [-1.31, 1.29, 2.175, OLD], tallhatch_clad: [-1.31, 1.29, 2.175, OLD],
};
const ORDER = Object.keys(ROWS);
/** Row 0 is for everything that does not say what it belongs to: lamps, trim, wheels. */
export const wearWgsl = (): string => { const all = [[-1.47, 1.34, 99, PRIVATE], ...ORDER.map((k) => ROWS[k]!)]; return `const WEAR = array<vec4f, ${all.length}>(${all.map((r) => `vec4f(${r.map((v) => v.toFixed(2)).join(', ')})`).join(', ')});\nconst WEAR_TRAM = vec2u(${ORDER.indexOf('streetcar_front') + 1}u, ${ORDER.indexOf('streetcar_rear') + 1}u);`; };

/** Writes the place on the body into the uv of all paint. */
export function placed(g: Geo, id: string): Geo {
  const row = ORDER.indexOf(id) + 1, T = materialTable(); if (!row) return g;
  g.mat.forEach((m, i) => { if (T[m]!.body) { g.uv[i * 2] = g.pos[i * 3 + 2]! + 32 * row; g.uv[i * 2 + 1] = g.pos[i * 3 + 1]!; } });
  return g;
}
