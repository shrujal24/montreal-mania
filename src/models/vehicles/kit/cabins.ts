/**
 * Where people sit behind the glass. The shader (src/render/wgsl/cabin.wgsl) traces seats, dashboard, wheel and people from these
 * numbers; `buildVehicle` writes the number of the cabin into the uv of the glass. Metres in model space, driver on the left.
 */
import { cleared } from './wiper-list.ts';

export interface Cabin {
  /** Driver's hip point: distance from the centreline, height, z; distance to the seats behind, 0 = one row. */ hip: [number, number, number, number];
  /** Half width inside at the window sill, narrowing per metre above it, height of the sill, of the headliner. */ shell: [number, number, number, number];
  /** Windscreen: z at the height of the dash, slope dz/dy; height of the dash, z of its rear edge. */ screen: [number, number, number, number];
  /** Rear glass: z at the sill, slope dz/dy; z of the B and the C pillar (in a hall: half the gap between two windows, their upper edge). */ tail: [number, number, number, number];
  /** Light through front and rear side windows; chance of a passenger in front (in a full hall: of somebody standing) and of each one behind. */ odds: [number, number, number, number];
  /** Lower edge of the rear glass (9 = none), in a car also the height of the parcel shelf, how much higher one sits behind (in a hall: than on a plain seat), clothes: 0 any, 1 police, 2 ambulance, 3 transit, 4 trades, 5 nobody in service, blue seats of the railway, 6 fire service, also behind; roof light at night. */ more: [number, number, number, number];
  /** A hall with many rows, as in a bus: distance between the rows, how far their seats are from the centreline, height of the floor; size of the steering wheel (car 1, none 0). */ hall?: [number, number, number, number];
  /** Partition behind the driver of a hall: z, height up to which it is solid, x at which it ends; z of a pillar between its windows. */ wall?: [number, number, number, number];
  /** Doors on the right of a hall: from z to z; distance between its windows; how much higher the floor is behind the doors. */ gate?: [number, number, number, number];
  /** Height of the headliner over those behind, where the roof falls; otherwise that of `shell`. Only for occupants.ts. */ back?: number;
  /** Panes further back than this z are so dark that one does not see in; an open door still shows the seats. */ dark?: number;
}
/** The steering wheel, seen from the driver's hips: height and z of its hub, radius of its rim in a car, sine and cosine of how far its top leans away. The same numbers are in `cbWheel` and `cbRim`. */
export const WHEEL = { hub: [0.35, -0.37], radius: 0.182, tilt: [0.42, 0.9075] } as const;
const sedan: Cabin = { back: 1.36, hip: [0.37, 0.51, -0.115, 0.86], shell: [0.8, 0.48, 0.985, 1.392], screen: [-1.22, 2.25, 0.955, -0.68], tail: [2.27, -2.88, 0.13, 1.0], odds: [0.74, 0.55, 0.27, 0.08], more: [1.14, -0.02, 0, 0] };
/** A room in a railway coach: from z to z; floor, sill, upper edge of the windows, ceiling; half width at the sill; the middle of a gap between two windows, their distance, half the gap; how much narrower it gets per metre of height; distance between the rows, 0 where nobody sits. */
const room = (z0: number, z1: number, [floor, sill, top, roof]: [number, number, number, number], half: number, [gap, step, g]: [number, number, number], lean = 0, rows = 0.88): Cabin => ({
  hip: [0, floor + 1, -90, z0 + 90 + (rows ? 0.55 : -1.2)], shell: [half, lean, sill, roof], screen: [z0, 0, 9, -90], tail: [z1, 0, g, top], odds: [0.3, 0.3, 0.03, 0.6], more: [9, 0.09, 5, 16], hall: [rows || 5, 0.84, floor, 0], wall: [-150, 0, -9, gap], gate: [0, 0, step, 0],
});
const ENDS: [number, number, number, number] = [1.42, 2.05, 2.79, 3.75], STEPS: [number, number, number, number] = [0.6, 1.32, 2.32, 2.62];
const tall: Cabin = { hip: [0.365, 0.655, -0.1, 0.86], shell: [0.775, 0.42, 1.035, 1.485], screen: [-1.2, 1.92, 1.0, -0.72], tail: [2.07, -0.46, 0.1, 0.98], odds: [0.74, 0.45, 0.27, 0.08], more: [1.11, 0.03, 0, 0] };
export const CABINS = {
  sedan,
  taxi: { ...sedan, odds: [0.74, 0.62, 0.04, 0.34], more: [1.14, -0.02, 0, 1] },
  hatch: { hip: [0.36, 0.53, -0.12, 0.82], shell: [0.775, 0.44, 0.985, 1.405], screen: [-1.12, 2.07, 0.95, -0.685], tail: [2.06, -0.72, 0.12, 0.98], odds: [0.74, 0.5, 0.27, 0.07], more: [1.07, 0.01, 0, 0] },
  suv: { hip: [0.385, 0.765, -0.1, 0.9], shell: [0.815, 0.41, 1.106, 1.64], screen: [-1.26, 1.8, 1.07, -0.67], tail: [2.3, -0.714, 0.125, 1.03], odds: [0.74, 0.26, 0.32, 0.12], more: [1.22, 0.04, 0, 0] },
  police: { hip: [0.4, 0.82, -0.2, 0.94], shell: [0.855, 0.41, 1.156, 1.72], screen: [-1.43, 1.87, 1.12, -0.775], tail: [2.47, -0.7, 0.09, 1.13], odds: [0.74, 0.45, 0.55, 0], more: [1.28, 0.02, 1, 0] },
  pickup: { hip: [0.42, 1.0, -0.11, 0.8], shell: [0.855, 0.36, 1.32, 1.885], screen: [-1.2, 1.6, 1.275, -0.69], tail: [1.2, -0.27, 0.09, 1.0], odds: [0.74, 0.34, 0.25, 0.05], more: [1.42, 0.03, 4, 0] },
  van: { hip: [0.46, 1.1, -1.03, 0], shell: [0.935, 0.12, 1.365, 2.28], screen: [-1.98, 1.05, 1.36, -1.6], tail: [-0.55, 0, 9, 9], odds: [0.74, 0.74, 0.3, 0], more: [9, 0, 4, 0] },
  boxtruck: { hall: [0, 0, 0.86, 1.18], hip: [0.48, 1.18, -2.87, 0], shell: [0.95, 0.08, 1.425, 2.26], screen: [-3.69, 0.47, 1.43, -3.42], tail: [-2.34, 0, 9, 9], odds: [0.74, 0.74, 0.35, 0], more: [9, 0, 4, 0] },
  bus: {
    hip: [0.62, 1.2, -4.98, 1.36], shell: [1.22, 0.03, 1.38, 2.62], screen: [-5.99, 0.1, 1.24, -5.42], tail: [5.05, 0, 0.055, 9], odds: [0.8, 0.66, 0.3, 0.7], more: [9, 0.1, 3, 0],
    hall: [0.77, 0.79, 0.38, 1.28], wall: [-4.42, 1.78, -0.24, -4.48], gate: [0.55, 2.45, 1.34, 0.28],
  },
  streetcar_front: {
    hip: [0, 1.38, -1.96, 1.36], shell: [1.2, 0.03, 1.2, 2.84], screen: [-2.76, 0.086, 1.5, -2.36], tail: [2.75, 0, 0.055, 9], odds: [0.8, 0.68, 0.3, 0.7], more: [9, 0.09, 3, 0],
    hall: [0.79, 0.78, 0.36, 0], wall: [-1.2, 1.5, 9, -1.11], gate: [-1.3, 0.1, 1.38, 0],
  },
  streetcar_mid: { hip: [0, 1.38, -60, 57.55], shell: [1.2, 0.03, 1.2, 2.84], screen: [-2.75, 0, 9, -9], tail: [2.75, 0, 0.055, 9], odds: [0.68, 0.68, 0.3, 0.7], more: [9, 0.09, 3, 0], hall: [0.79, 0.78, 0.36, 0], wall: [-50, 0, -9, -0.92], gate: [-0.95, 0.95, 1.84, 0] },
  streetcar_rear: { hip: [0, 1.38, -60, 57.55], shell: [1.2, 0.03, 1.2, 2.84], screen: [-2.75, 0, 9, -9], tail: [2.72, -0.08, 0.055, 9], odds: [0.68, 0.68, 0.3, 0.7], more: [1.45, 0.09, 3, 0], hall: [0.79, 0.78, 0.36, 0], wall: [-50, 0, -9, -1.35], gate: [-0.05, 1.3, 1.38, 0] },
  train_loco: { hip: [-0.78, 2.66, -7.72, 0], shell: [1.42, 0.12, 2.86, 3.85], screen: [-9.62, 0.9, 2.98, -8.75], tail: [-6.35, 0, 9, 9], odds: [0.7, 0.7, 0.75, 0], more: [9, 0, 4, 1], hall: [0, 0, 2.15, 0] },
  coach_up: room(-8.2, 8.2, [2.7, 3.44, 4.18, 4.62], 1.3, [-6.195, 1.77, 0.175], 0.155), coach_low: room(-4.5, 4.5, [0.6, 1.26, 2, 2.5], 1.4, [0, 1.77, 0.175]),
  coach_front: room(-11.68, -7.15, ENDS, 1.38, [-8.595, 1.77, 0.175], 0.05), coach_rear: room(7.15, 11.68, ENDS, 1.38, [8.595, 1.77, 0.175], 0.05), coach_door_f: room(-6.25, -4.6, STEPS, 1.4, [-5.4, 0.71, 0.21], 0, 0), coach_door_r: room(4.6, 6.25, STEPS, 1.4, [5.4, 0.71, 0.21], 0, 0),
  airport_end: room(-10.8, 12.2, [1.25, 1.98, 2.86, 3.7], 1.5, [-5.775, 1.75, 0.195], 0.05), airport_mid: room(-12.2, 12.2, [1.25, 1.98, 2.86, 3.7], 1.5, [0, 1.75, 0.195], 0.05),
  ambulance: { hip: [0.46, 1.03, -1.41, 0], shell: [0.935, 0.14, 1.365, 2.03], screen: [-2.37, 1.36, 1.35, -1.98], tail: [-0.93, 0, 9, 9], odds: [0.74, 0.74, 0.9, 0], more: [9, 0, 2, 0] },
  electric: { back: 1.34, hip: [0.37, 0.475, -0.12, 0.88], shell: [0.8, 0.5, 0.94, 1.372], screen: [-1.35, 2.2, 0.905, -0.72], tail: [2.44, -3.0, 0.12, 1.05], odds: [0.74, 0.5, 0.3, 0.1], more: [1.09, -0.01, 0, 0] },
  crossover: { back: 1.53, hip: [0.385, 0.66, -0.12, 0.9], shell: [0.83, 0.43, 1.055, 1.555], screen: [-1.35, 1.88, 1.02, -0.72], tail: [2.35, -2.15, 0.13, 1.06], odds: [0.74, 0.4, 0.32, 0.12], more: [1.18, 0.03, 0, 0] },
  fastback: { back: 1.34, hip: [0.38, 0.51, -0.06, 0.93], shell: [0.785, 0.42, 0.985, 1.385], screen: [-1.1, 1.95, 0.97, -0.67], tail: [2.36, -3.1, 0.31, 1.4], odds: [0.6, 0.35, 0.3, 0.1], more: [1.09, -0.01, 0, 0] },
  /** two seats and a wall behind them */
  supercar: { hip: [0.36, 0.33, 0.12, 0], shell: [0.83, 0.9, 0.95, 1.18], screen: [-1.4, 4.4, 0.86, -0.46], tail: [0.72, 0, 9, 9], odds: [0.74, 0.74, 0.5, 0], more: [9, 0, 0, 0] },
  supergt: { back: 1.3, hip: [0.36, 0.47, 0.04, 0.84], shell: [0.77, 0.56, 0.955, 1.345], screen: [-0.97, 1.75, 0.94, -0.56], tail: [2.14, -3.0, 0.55, 1.25], odds: [0.6, 0.4, 0.42, 0], more: [1.06, 0, 0, 0] },
  /** the crew in two rows */
  fireengine: { hall: [0, 0, 0.92, 1.18], hip: [0.62, 1.42, -3.02, 1.35], shell: [1.13, 0.045, 1.6, 2.5], screen: [-4.0, 0.19, 1.58, -3.66], tail: [-1.05, 0, 0.1, 9], odds: [0.7, 0.6, 0.92, 0.7], more: [9, 0.04, 6, 0] },
  /** a driver in front of windows one cannot see into; the bench behind shows when a door is open */
  chauffeur: { dark: 0.12, hip: [0.42, 0.88, -0.2, 0.97], shell: [0.88, 0.4, 1.225, 1.82], screen: [-1.5, 1.72, 1.2, -0.72], tail: [2.5, -0.4, 0.11, 1.1], odds: [0.74, 0.04, 0.02, 0], more: [9, 0.02, 0, 0] },
  tallhatch: tall, tallhatch_clad: tall,
  wagon: { hip: [0.4, 0.95, -0.12, 0.92], shell: [0.81, 0.11, 1.22, 1.9], screen: [-0.9, 0.6, 1.2, -0.7], tail: [1.96, -0.1, 0.1, 1.0], odds: [0.5, 0.35, 0.3, 0.1], more: [1.36, 0.03, 0, 0] },
} satisfies Record<string, Cabin>;
export type CabinKind = keyof typeof CABINS;
/** What lies behind a pane at height y and at z: a railway coach has six rooms, everything else one. */
export function cabinBehind(id: string, y: number, z: number): CabinKind | undefined {
  if (id !== 'train_coach' && id !== 'train_cab') return id in CABINS ? (id as CabinKind) : undefined;
  const a = Math.abs(z); return y > 3.2 ? 'coach_up' : a < 4.5 ? 'coach_low' : a < 7 ? (z < 0 ? 'coach_door_f' : 'coach_door_r') : z < 0 ? 'coach_front' : 'coach_rear';
}
/** 1-based, because glass without a cabin has 0 in its uv. */
export const cabinIndex = (k: CabinKind): number => Object.keys(CABINS).indexOf(k) + 1;
/** Lists of people: `ways` different ones for each group (0 anybody, 1 police, 2 ambulance, 3 transit, 4 trades, 5 behind, 6 fire service, 7 at the wheel of a taxi) and season, `places` in each. As CB_WAYS, CB_GROUPS and CB_PLACES in cabin.wgsl. */
export const FOLK = { places: 36, ways: 4, groups: 8 } as const;
/** The table as the shader reads it: struct Cab, 36 numbers each. After the cabins comes a second record for each: what its wipers keep clear, if it has other ones than a car. Then the people who may sit in them: grey ones here, until src/world/passengers.ts knows them. */
export function cabinData(): Float32Array {
  const wide = 36, clear = Object.keys(CABINS).flatMap((id) => { const l = cleared(id); return [...l, ...new Array<number>(wide - l.length).fill(0)]; }), cabins = (Object.values(CABINS) as Cabin[]).flatMap((c) => [...c.hip, ...c.shell, ...c.screen, ...c.tail, ...c.odds, ...c.more, ...(c.hall ?? [0, 0, c.hip[1] - 0.32, 1]), ...(c.wall ?? [1e3, 0, 9, 0]), ...(c.gate ?? [0, 0, 1e3, 0])]).concat(clear), f = new Float32Array(cabins.length + FOLK.ways * FOLK.groups * 2 * FOLK.places * 36); f.set(cabins);
  for (let o = cabins.length, i = 0; o < f.length; o += 36, i++) { const g = [0.03, 0.12, 0.3][i % 3]!; f.set([0.03, 0.02, 0.015, 0.06, 0.4, 0.2, 0.13, 0, g, g, g, 0, 0.03, 0.032, 0.04], o); } return f;
}
