/** The whole fleet: three levels of detail, lamp positions and paint palettes for everything that moves in the city. */
import type { Geo, V3 } from '../../core/geo.ts';
import { CAR_TINTS, PICKUP_TINTS, type Tint } from '../../shared/paint.ts';
import { ambulance } from './ambulance.ts';
import { boxtruck } from './boxtruck.ts';
import { bus } from './bus.ts';
import { bicycle, cyclist, patrolBike } from './cyclist.ts';
import { crossover, electric, fastback } from './electric.ts';
import { hatch } from './hatch.ts';
import { type Cabin, type CabinKind, cabinBehind, CABINS, cabinIndex } from './kit/cabins.ts';
import { VM } from './kit/mats.ts';
import { placed } from './kit/wear.ts';
import { airlinerMassing, ferryMassing, sailboatMassing } from './massing.ts';
import { modelled } from './modelled.ts';
import { pickup } from './pickup.ts';
import { airportEnd, airportMid, trainCab } from './rail-cabs.ts';
import { trainCoach, trainLoco } from './rail.ts';
import { rental } from './rental.ts';
import { sedan, taxi } from './sedan.ts';
import { tallhatch, TALLHATCH_TINTS, tallhatchClad } from './tallhatch.ts';
import { FACE_TINTS } from '../../shared/ttc.ts';
import { FLEET_TINTS } from './kit/fleet.ts';
import { SECTION, streetcarFront, streetcarMid, streetcarRear } from './streetcar.ts';
import { police, suv } from './suv.ts';
import { fireengine } from './fireengine.ts';
import { supercar } from './supercar.ts';
import { supergt } from './supergt.ts';
import { chauffeur } from './chauffeur.ts';
import { van } from './van.ts';

export const VEHICLE_IDS = ['sedan', 'hatch', 'suv', 'taxi', 'pickup', 'van', 'boxtruck', 'bus', 'streetcar_front', 'streetcar_mid', 'streetcar_rear', 'police', 'ambulance', 'cyclist', 'train_loco', 'train_coach', 'ferry', 'sailboat', 'airliner', 'electric', 'crossover', 'fastback', 'train_cab', 'airport_end', 'airport_mid', 'supercar', 'supergt', 'fireengine', 'chauffeur', 'tallhatch', 'wagon'] as const;
export type VehicleId = (typeof VEHICLE_IDS)[number];
/** Models that the simulation does not number: bikes on which somebody from the crowd sits, and the tall hatchback with grey cladding, which two in five of them wear (living.ts). `buildVehicle` makes them like the others. */
export const BIKE_IDS = ['bicycle', 'rental', 'patrol', 'tallhatch_clad'] as const;
export type ModelId = VehicleId | (typeof BIKE_IDS)[number];
export type { Tint };
export interface VehicleModel {
  id: ModelId;
  /** Near (≤ 9k triangles), mid (≤ 2k), far (≤ 250). */ lods: [Geo, Geo, Geo];
  /** Body size without mirrors. */ length: number; width: number; height: number;
  /** Lamp centres in model space, right side first. */ headlights: V3[]; taillights: V3[];
  /** Paint colours (sRGB 0..1) with weights; a single neutral entry for fixed liveries. */ tints: Tint[];
}

const t = (w: number, r: number, g: number, b: number): Tint => ({ rgb: [r, g, b], w });
const VANS: Tint[] = [t(68, 0.86, 0.87, 0.87), t(9, 0.6, 0.615, 0.63), t(8, 0.24, 0.25, 0.265), t(6, 0.03, 0.032, 0.036), t(5, 0.05, 0.14, 0.34), t(4, 0.5, 0.04, 0.05)];
const TRUCKS: Tint[] = [t(58, 0.86, 0.87, 0.87), t(11, 0.05, 0.16, 0.4), t(10, 0.58, 0.05, 0.05), t(7, 0.24, 0.25, 0.265), t(5, 0.03, 0.032, 0.036), t(5, 0.9, 0.66, 0.08), t(4, 0.05, 0.28, 0.17)];
const JACKETS: Tint[] = [t(16, 0.05, 0.055, 0.065), t(12, 0.07, 0.1, 0.19), t(10, 0.3, 0.31, 0.33), t(9, 0.74, 0.82, 0.12), t(8, 0.6, 0.09, 0.08), t(8, 0.1, 0.32, 0.5), t(7, 0.12, 0.34, 0.31), t(6, 0.85, 0.36, 0.08), t(6, 0.26, 0.29, 0.18), t(5, 0.78, 0.77, 0.73)];
const FRAMES: Tint[] = [t(22, 0.03, 0.032, 0.036), t(15, 0.16, 0.17, 0.185), t(9, 0.72, 0.73, 0.74), t(9, 0.06, 0.1, 0.2), t(9, 0.5, 0.04, 0.045), t(7, 0.05, 0.16, 0.11), t(7, 0.14, 0.36, 0.52), t(6, 0.8, 0.77, 0.68), t(5, 0.82, 0.3, 0.05), t(5, 0.1, 0.4, 0.38)];
/** The sides of the mudguards of rental bikes: most wear the sponsor's orange, older ones are still green. */
const PANELS: Tint[] = [t(78, 0.93, 0.4, 0.09), t(22, 0.4, 0.72, 0.24)];
/** Whoever buys such a car wants it seen. */
const LOUD: Tint[] = [t(20, 0.72, 0.03, 0.035), t(15, 0.95, 0.72, 0.03), t(13, 0.93, 0.33, 0.03), t(12, 0.88, 0.885, 0.88), t(11, 0.03, 0.032, 0.036), t(9, 0.03, 0.2, 0.62), t(8, 0.3, 0.31, 0.33), t(7, 0.42, 0.68, 0.05), t(5, 0.03, 0.24, 0.13)];
const BLACK: Tint[] = [t(1, 0.022, 0.023, 0.026)], FIXED: Tint[] = [t(1, 1, 1, 1)], /** Grey as in the city; the last one of the 64 is black, with the white doors that is what the province drives. A scene asks for it with PROVINCE. */ PATROL: Tint[] = [t(63, 0.3, 0.305, 0.32), t(1, 0.022, 0.023, 0.026)];

/** What people paint a large square one. */
const SOBER: Tint[] = [t(40, 0.022, 0.023, 0.026), t(16, 0.86, 0.87, 0.87), t(16, 0.2, 0.21, 0.225), t(12, 0.5, 0.51, 0.52), t(6, 0.05, 0.12, 0.08), t(5, 0.03, 0.05, 0.13), t(5, 0.4, 0.36, 0.28)];
/** The one that somebody modelled, if its file has come (fetchModelled), else the drawn one. */ const given = (id: string, drawn: (lod: number) => Geo) => (lod: number): Geo => modelled(id, lod) ?? drawn(lod);

interface Spec { make(lod: number): Geo; size: [length: number, width: number, /** Top of the body, if something thin reaches above it. */ top?: number]; tints: Tint[]; /** One mesh for every level. */ plain?: boolean }
const SPEC: Record<ModelId, Spec> = {
  sedan: { make: sedan, size: [4.8, 1.84], tints: CAR_TINTS }, hatch: { make: hatch, size: [4.25, 1.79], tints: CAR_TINTS }, suv: { make: suv, size: [4.7, 1.9], tints: CAR_TINTS },
  taxi: { make: taxi, size: [4.9, 1.85], tints: FIXED }, pickup: { make: pickup, size: [5.85, 2.03], tints: PICKUP_TINTS }, van: { make: van, size: [5.95, 2.05], tints: VANS },
  boxtruck: { make: boxtruck, size: [7.6, 2.4], tints: TRUCKS }, bus: { make: bus, size: [12.2, 2.59], tints: FIXED },
  streetcar_front: { make: streetcarFront, size: [SECTION, 2.54, 3.86], tints: FACE_TINTS }, streetcar_mid: { make: streetcarMid, size: [SECTION, 2.54], tints: FACE_TINTS }, streetcar_rear: { make: streetcarRear, size: [SECTION, 2.54], tints: FACE_TINTS },
  police: { make: police, size: [5.05, 1.99], tints: PATROL }, ambulance: { make: ambulance, size: [6.7, 2.2], tints: FIXED }, cyclist: { make: cyclist, size: [1.78, 0.6], tints: JACKETS }, bicycle: { make: bicycle, size: [1.75, 0.6], tints: FRAMES }, rental: { make: rental, size: [1.79, 0.62], tints: PANELS },
  patrol: { make: patrolBike, size: [1.75, 0.6], tints: [t(1, 0.03, 0.032, 0.036)] },
  train_loco: { make: trainLoco, size: [20.7, 3.15], tints: FLEET_TINTS.engine }, train_coach: { make: trainCoach, size: [25.91, 3], tints: FLEET_TINTS.coach }, train_cab: { make: trainCab, size: [25.91, 3], tints: FLEET_TINTS.cab }, airport_end: { make: airportEnd, size: [25.91, 3.2], tints: FLEET_TINTS.airEnd }, airport_mid: { make: airportMid, size: [25.91, 3.2], tints: FLEET_TINTS.airMid },
  electric: { make: electric, size: [4.72, 1.85], tints: CAR_TINTS }, crossover: { make: crossover, size: [4.75, 1.91], tints: CAR_TINTS }, fastback: { make: given('fastback', fastback), size: [5.01, 1.91], tints: CAR_TINTS },
  supercar: { make: given('supercar', supercar), size: [4.6, 1.98], tints: LOUD }, supergt: { make: given('supergt', supergt), size: [4.79, 1.89], tints: LOUD }, fireengine: { make: fireengine, size: [9.4, 2.46], tints: FIXED }, chauffeur: { make: chauffeur, size: [5.34, 2.04], tints: BLACK },
  wagon: { make: given('wagon', suv), size: [4.66, 1.86], tints: SOBER },
  tallhatch: { make: tallhatch, size: [4.35, 1.77], tints: TALLHATCH_TINTS }, tallhatch_clad: { make: tallhatchClad, size: [4.35, 1.77], tints: TALLHATCH_TINTS },
  // massing only: the simulation never sends these three, boats and aircraft at the harbour come from src/render/water
  ferry: { make: ferryMassing, size: [38, 9], tints: FIXED, plain: true }, sailboat: { make: sailboatMassing, size: [9, 3], tints: FIXED, plain: true }, airliner: { make: airlinerMassing, size: [32.8, 28.4], tints: FIXED, plain: true },
};

/** Centre of all lamps of one material at one end, one per side (or a single one on the centreline), by lit area. */
function lamps(g: Geo, mat: number, end: 1 | -1): V3[] {
  const sum = new Map<number, [number, number, number, number]>();
  for (let i = 0; i < g.idx.length; i += 3) {
    const [a, b, c] = [g.idx[i]! * 3, g.idx[i + 1]! * 3, g.idx[i + 2]! * 3] as [number, number, number], p = g.pos;
    if (g.mat[a / 3] !== mat) continue;
    const q = [0, 1, 2].map((k) => (p[a + k]! + p[b + k]! + p[c + k]!) / 3) as V3, u = [0, 1, 2].map((k) => p[b + k]! - p[a + k]!) as V3, v = [0, 1, 2].map((k) => p[c + k]! - p[a + k]!) as V3;
    const area = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]);
    if (q[2] * end <= 0) continue;
    // high-level brake lamps and markers do not count when there are proper lamps below them
    const side = Math.abs(q[0]) < 0.16 ? 0 : Math.sign(q[0]), k = side + (q[1] > 1.9 ? 10 : 0), s = sum.get(k) ?? [0, 0, 0, 0];
    sum.set(k, [s[0] + q[0] * area, s[1] + q[1] * area, s[2] + q[2] * area, s[3] + area]);
  }
  for (const keys of [[1, -1], [0], [11, 9], [10]]) { const f = keys.flatMap((k) => { const s = sum.get(k); return s && s[3] > 0 ? [[s[0] / s[3], s[1] / s[3], s[2] / s[3]] as V3] : []; }); if (f.length) return f; }
  return [];
}

/** Panes one can look through get a material of their own and the number of the cabin behind them. */
function glaze(g: Geo, id: string): Geo {
  g.mat.forEach((m, i) => {
    if (m === VM.doorway && id in CABINS) g.uv[i * 2] = cabinIndex(id as CabinKind); // what an open door shows is the cabin of the car itself
    if (m !== VM.glass) return; const z = g.pos[i * 3 + 2]!, k = cabinBehind(id, g.pos[i * 3 + 1]!, z), c: Cabin | undefined = k && CABINS[k];
    if (!c || (id !== 'train_coach' && id !== 'train_cab' && !id.startsWith('airport') && c.more[0] > 5 && z >= (c.dark ?? c.tail[0]))) return; // a wall behind the seats: windows further back belong to the box
    g.mat[i] = VM.cabin; g.uv[i * 2] = cabinIndex(k!); g.uv[i * 2 + 1] = 0;
  });
  return g;
}

/** Turns the glass of the door mirrors so that the driver sees the street behind in it, a little of the own flank at the inner edge, and the horizon above the middle. They are slightly curved, as real ones are. */
function aim(g: Geo, id: string): Geo {
  const c: Cabin | undefined = id in CABINS ? CABINS[id as CabinKind] : undefined; if (!c) return g; const eye = [-c.hip[0], Math.min(c.hip[1] + 0.665, c.shell[3] - 0.07), c.hip[2] + 0.02] as const;
  for (const side of [-1, 1]) {
    const l: number[] = []; let x = 0, y = 0, z = 0; g.mat.forEach((m, i) => { if (m === VM.mirror && Math.sign(g.pos[i * 3]!) === side) { l.push(i); x += g.pos[i * 3]!; y += g.pos[i * 3 + 1]!; z += g.pos[i * 3 + 2]!; } }); if (!l.length) continue; x /= l.length; y /= l.length; z /= l.length;
    const dx = x - eye[0], dy = y - eye[1], dz = z - eye[2], d = Math.hypot(dx, dy, dz), n: V3 = [side * 0.05 - dx / d, -0.035 - dy / d, 1 - dz / d]; for (const i of l) { const q = [n[0] + (g.pos[i * 3]! - x) * 0.9, n[1] + (g.pos[i * 3 + 1]! - y) * 0.9, n[2]] as const, s = 1 / Math.hypot(...q); g.nrm[i * 3] = q[0] * s; g.nrm[i * 3 + 1] = q[1] * s; g.nrm[i * 3 + 2] = q[2] * s; }
  }
  return g;
}

/** Where a surface folds over itself in a narrow corner, a few triangles come out back to front: turn them to the side their normals say. */
function upright(g: Geo): Geo {
  const { idx, pos: p, nrm: n } = g;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i]! * 3, b = idx[i + 1]! * 3, c = idx[i + 2]! * 3, ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!, vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!;
    if ((uy * vz - uz * vy) * (n[a]! + n[b]! + n[c]!) + (uz * vx - ux * vz) * (n[a + 1]! + n[b + 1]! + n[c + 1]!) + (ux * vy - uy * vx) * (n[a + 2]! + n[b + 2]! + n[c + 2]!) < 0) { idx[i + 1] = c / 3; idx[i + 2] = b / 3; }
  }
  return g;
}

/** One level of a vehicle, with everything that is done to it once it stands. */
export const assembled = (id: ModelId, lod: number): Geo => aim(upright(placed(glaze(SPEC[id].make(lod), id), id)), id);
export function buildVehicle(id: ModelId): VehicleModel {
  const { size: [length, width, top], tints, plain } = SPEC[id], at = (l: number) => assembled(id, l), near = at(0), lods: [Geo, Geo, Geo] = plain ? [near, near, near] : [near, at(1), at(2)];
  return { id, lods, length, width, height: top ?? near.bounds().max[1], headlights: lamps(near, VM.head, -1), taillights: lamps(near, VM.tail, 1), tints };
}
/** All models, in the order of VEHICLE_IDS. */
export function buildVehicles(): Record<VehicleId, VehicleModel> {
  return Object.fromEntries(VEHICLE_IDS.map((id) => [id, buildVehicle(id)])) as Record<VehicleId, VehicleModel>;
}
