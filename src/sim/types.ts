/** Public state layout of the simulation (see docs/CONTRACTS.md, "sim") and the physical size of everything that moves. */

/** Same order as VEHICLE_IDS in src/models/vehicles/index.ts. */
export const VT = {
  Sedan: 0, Hatch: 1, Suv: 2, Taxi: 3, Pickup: 4, Van: 5, BoxTruck: 6, Bus: 7, TramFront: 8, TramMid: 9, TramRear: 10,
  Police: 11, Ambulance: 12, Cyclist: 13, Loco: 14, Coach: 15, Ferry: 16, Sailboat: 17, Airliner: 18,
  /** battery electric cars, a low saloon and a round-backed crossover */ Electric: 19, Crossover: 20, /** long, low and fast, with a sloping back */ Fastback: 21,
  /** GO coach with a driver's cab; end and middle car of the airport train. Three in a row, see ears.ts */ CabCar: 22, AirportEnd: 23, AirportMid: 24,
  /** the low, loud ones, with the engine behind the seats and in front of them; ears.ts knows them and the fire engine by their names */ Supercar: 25, SuperGt: 26, FireEngine: 27, /** large and black, windows one cannot see into, a driver; only ever sent for by a scene */ Chauffeur: 28,
  /** the tall hatchback of twenty years ago, see older.ts */ TallHatch: 29,
  /** upright, square and expensive: a model that somebody gave away, see models/vehicles/modelled.ts */ Wagon: 30,
} as const;
/** Hardly to be heard at town speed: all one hears of them is their tyres. */
export const ELECTRIC: ReadonlySet<number> = new Set([VT.Electric, VT.Crossover]);

export interface VehicleDim {
  length: number; width: number;
  /** Distance between axles, and from the front bumper to the front axle. */ wheelbase: number; overhang: number;
}
/** Bodies as the simulation sees them, indexed by VT. */
export const DIMS: readonly VehicleDim[] = [
  { length: 4.8, width: 1.84, wheelbase: 2.82, overhang: 0.95 },
  { length: 4.25, width: 1.79, wheelbase: 2.62, overhang: 0.84 },
  { length: 4.7, width: 1.9, wheelbase: 2.72, overhang: 0.92 },
  { length: 4.9, width: 1.85, wheelbase: 2.82, overhang: 0.98 },
  { length: 5.85, width: 2.03, wheelbase: 3.68, overhang: 0.96 },
  { length: 5.95, width: 2.05, wheelbase: 3.66, overhang: 1.02 },
  { length: 7.6, width: 2.4, wheelbase: 4.4, overhang: 1.2 },
  { length: 12.2, width: 2.59, wheelbase: 6.2, overhang: 2.8 },
  { length: 6.04, width: 2.54, wheelbase: 1.85, overhang: 1.8 },
  { length: 6.04, width: 2.54, wheelbase: 1.85, overhang: 1.8 },
  { length: 6.04, width: 2.54, wheelbase: 1.85, overhang: 1.8 },
  { length: 5.05, width: 1.99, wheelbase: 3.02, overhang: 0.92 },
  { length: 6.7, width: 2.2, wheelbase: 4.0, overhang: 1.0 },
  { length: 1.78, width: 0.6, wheelbase: 1.05, overhang: 0.36 },
  { length: 20.7, width: 3.15, wheelbase: 13, overhang: 3.8 },
  { length: 25.91, width: 3.0, wheelbase: 19.5, overhang: 3.2 },
  { length: 38, width: 9, wheelbase: 20, overhang: 9 },
  { length: 9, width: 3, wheelbase: 5, overhang: 2 },
  { length: 40, width: 36, wheelbase: 16, overhang: 5 },
  { length: 4.72, width: 1.85, wheelbase: 2.875, overhang: 0.845 },
  { length: 4.75, width: 1.91, wheelbase: 2.89, overhang: 0.87 },
  { length: 5.01, width: 1.91, wheelbase: 2.907, overhang: 0.96 },
  { length: 25.91, width: 3.0, wheelbase: 19.5, overhang: 3.2 },
  { length: 25.91, width: 3.2, wheelbase: 18.6, overhang: 3.65 },
  { length: 25.91, width: 3.2, wheelbase: 18.6, overhang: 3.65 },
  { length: 4.6, width: 1.98, wheelbase: 2.954, overhang: 0.99 },
  { length: 4.79, width: 1.89, wheelbase: 2.856, overhang: 0.84 },
  { length: 9.4, width: 2.46, wheelbase: 5.14, overhang: 1.98 }, { length: 5.34, width: 2.04, wheelbase: 3.07, overhang: 1.33 },
  { length: 4.25, width: 1.79, wheelbase: 2.62, overhang: 0.84 }, // the ordinary hatchback's, though the model is 10 cm longer: so the traffic round it runs exactly as it did without it
  { length: 4.66, width: 1.86, wheelbase: 2.828, overhang: 0.78 },
];

/** Bits of VehicleState.lights. Blink bits mean "indicator in use"; flashing at ~1.5 Hz is up to the shader, and both together are the hazard lights. */
export const LIGHT = { Head: 1, Brake: 2, Left: 4, Right: 8, Interior: 16, /** the light bar, without a sound */ Beacon: 32, /** roof sign of a taxi: lit = free */ Sign: 64, /** not a lamp: it has been seen from afar before (far.ts), so it does not come up out of nothing */ Known: 128 } as const;
/** Bits of VehicleState.flags. */
export const VFLAG = { /** cargo door of a van or box truck; it takes a moment to open and to close */ Open: 1, /** nobody inside (parked cars never have anybody) */ Empty: 2, /** the siren is heard from here */ Siren: 4, /** the cabin door on the right, on the left: the rear one of a taxi, the front one of a van or box truck */ DoorR: 8, DoorL: 16, /** a taxi with exactly one passenger, behind on the right, behind the driver */ FareR: 32, FareL: 64, /** a police officer on a bicycle */ Patrol: 128 } as const;
/** Those for the passengers of a taxi, by Traffic.hired or Kerb.fare. */
export const SEATED = [0, 0, VFLAG.FareR, VFLAG.FareL] as const;
/** PedState.action. */
export const ACT = { Walk: 0, Idle: 1, Wait: 2, Talk: 3, Phone: 4, Sit: 5, Jog: 6, Queue: 7, Guard: 8, Smoke: 9, Lean: 10, Drink: 11, Laugh: 12, /** on a bike, and waiting with one foot on the ground; only app/riders.ts sets these */ Ride: 13, Halt: 14, /** into the back of a taxi or out of it, as far as PedState.done says, see shared/cab.ts */ Cab: 15, /** on a chair at a table, and on a bar stool */ Table: 16, Stool: 17, /** busy with both hands at a wall or a cabinet in the street (works.ts) */ Work: 18, /** at work with both hands, see app/serving.ts */ Serve: 41 } as const;
/** Room in PedState after the last pedestrian, for people on bikes near the camera (app/riders.ts). */
export const SEATS = 40;
/** And after them for those in the subway (sim/metro-folk.ts). */ export const BELOW = 90;
/** What somebody is out for, which decides on their clothes: anybody, on the job, out for the night, late but not dressed up (no children), at the door of a club, on a bike, out for a run, a couple by day, a couple at night, with the dog, bringing parcels; the women of couples, by day and at night; to work or home from it, shopping, out for dinner or a play, at work by night, out for pleasure (purpose.ts); in a bar by day. */
export const WHO = { Any: 0, Office: 1, Night: 2, Late: 3, Door: 4, Rider: 5, Runner: 6, Couple: 7, Date: 8, Dog: 9, Courier: 10, CoupleHer: 11, DateHer: 12, Commuter: 13, Shopper: 14, Dinner: 15, Shift: 16, Leisure: 17, Bar: 18, /** building something in the street (works.ts) */ Worker: 19, /** police on a bicycle; only app/riders.ts sets it */ Officer: 20, /** about twenty, out with friends or on the way to class (purpose.ts) */ Young: 21, /** behind a hot dog cart, and in a food truck */ Vendor: 41, Cook: 42, /** behind a counter in the station: no apron, plain dark clothes */ Clerk: 43 } as const;
/** Parcels by kind, from 1: width, height and depth in metres. From TAKEN on it is something else that is held like one, and app/parcels.ts draws none: a big stuffed toy, the bar of a stroller (world/fair.ts). */
export const PARCELS: readonly (readonly [number, number, number])[] = [[0, 0, 0], [0.32, 0.24, 0.25], [0.42, 0.32, 0.32], [0.5, 0.4, 0.38], [0.46, 0.17, 0.35], [0.34, 0.5, 0.3], [0.4, 0.03, 0.34]];
export const TAKEN = 5;
/** PedState.flags. */
export const PFLAG = { Umbrella: 1, Bag: 2, Dog: 4, /** had a few */ Tipsy: 8, /** gets into the taxi, or out of it, on its left side */ Left: 16, /** a cigarette or a vape in the right hand; grown-ups only */ Smoke: 32, /** a suitcase on wheels at their left side (app/luggage.ts) */ Case: 128, /** had a few, or smokes now or later: never somebody who abstains, see world/wardrobe.ts */ Drinks: 64 } as const;

export interface VehicleState {
  count: number;
  /** Stable for the lifetime of a vehicle; indices are not. */ id: Uint32Array;
  /** Index into VEHICLE_IDS. */ type: Uint8Array;
  x: Float32Array; y: Float32Array; z: Float32Array;
  yaw: Float32Array;
  /** Slope of the road, positive = nose up. */ pitch: Float32Array;
  /** The body on its springs, without the wheels: nose up, and leaning to the right (a bike leans as a whole). */ rock: Float32Array; roll: Float32Array;
  speed: Float32Array;
  /** Odometer in metres, for wheel spin. */ dist: Float32Array;
  /** Front wheel angle in radians, positive = left (same sense as yaw). The front section of a streetcar has no such wheels: there it is how far the pantograph is pressed down by a low wire (m). */ steer: Float32Array;
  /** 0..1 palette pick. */ tint: Float32Array;
  lights: Uint8Array;
  /** VFLAG */ flags: Uint8Array;
}
export interface PedState {
  count: number;
  id: Uint32Array;
  x: Float32Array; y: Float32Array; z: Float32Array;
  yaw: Float32Array;
  speed: Float32Array;
  /** ACT */ action: Uint8Array;
  /** WHO */ who: Uint8Array;
  /** Metres walked, for foot sync. */ dist: Float32Array;
  /** 0..1 appearance pick. */ look: Float32Array;
  flags: Uint8Array;
  /** Who somebody walks hand in hand with: 1 + the place of the other in these arrays, negative if the other is on the left; 0 for nobody. */ mate: Int16Array;
  /** Three or four who are out together: number and kind of their group, see bandOf in party.ts; 0 for everybody else. And whom somebody of them looks at: 1 + the place in these arrays, negative while they wave to them; 0 for nobody. */ band: Uint16Array; mind: Int16Array;
  /** A parcel in both hands: 0 none, else its kind, see PARCELS. */ load: Uint8Array;
  /** How far a movement has come that has a beginning and an end (ACT.Cab), 0..1. */ done: Float32Array;
}
export type SimEventKind = 'bell' | 'horn' | 'door' | 'siren' | 'bark' | /** the bell of a bicycle */ 'bike' | /** the door of a car falls shut */ 'slam' | /** something rummages in a bin, or lets its lid fall */ 'raccoon' | /** a pigeon or a gull takes off, a sparrow does, a pigeon talks to itself */ 'wings' | 'flit' | 'coo';
export interface SimEvent { kind: SimEventKind; x: number; z: number }
export interface SimCamera { x: number; y: number; z: number; yaw: number }

export function makeVehicleState(n: number): VehicleState {
  return {
    count: 0, id: new Uint32Array(n), type: new Uint8Array(n), x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n), yaw: new Float32Array(n),
    pitch: new Float32Array(n), rock: new Float32Array(n), roll: new Float32Array(n), speed: new Float32Array(n), dist: new Float32Array(n), steer: new Float32Array(n), tint: new Float32Array(n), lights: new Uint8Array(n), flags: new Uint8Array(n),
  };
}
export function makePedState(n: number): PedState {
  return {
    count: 0, id: new Uint32Array(n), x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n), yaw: new Float32Array(n),
    speed: new Float32Array(n), action: new Uint8Array(n), dist: new Float32Array(n), look: new Float32Array(n), flags: new Uint8Array(n), who: new Uint8Array(n), mate: new Int16Array(n), band: new Uint16Array(n), mind: new Int16Array(n), load: new Uint8Array(n), done: new Float32Array(n),
  };
}
