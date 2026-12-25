/**
 * What makes one vehicle drive unlike another: mass and where it sits, the engine and its gears, tyres, brakes, steering and springs. The numbers are those of
 * ordinary vehicles of each kind, rounded; none of them is a certain model. Length, width and axles come from DIMS in sim/types.ts, the seat from the cabins.
 */
import { VT } from '../sim/types.ts';

/** How it sounds: which recording carries it, the revs at which that recording idles, its pitch, how loud, and how rough it gets under load. */
export interface Voice { loop: 'engine' | 'diesel' | 'supercar' | 'electric'; pitch: number; level: number; /** Share of the engine that comes through into the cabin. */ inside: number }
/**
 * What a sports car has on top. Vehicles without it move exactly as they did before there was any.
 * Hands: a key turns the wheel gradually, more so at speed, and in a slide the wheel runs through the hands towards where the car goes, as its caster makes it do.
 * Feet: electronics that take away only as much power and brake as the tyres need sideways, and more of it the farther the tail comes round.
 */
export interface Sport {
  /** Seconds until a key has turned the wheel as far as it goes, near standstill and beyond 130 km/h. */ press: readonly [number, number];
  /** So much further than the bend itself needs do the front wheels turn at full steering, rad: enough to use the front tyres up, not enough to drag them. */ bend: number;
  /** Slip of the rear tyres, rad, from which it counts as a slide, and share of the angle beyond that the front wheels follow by themselves. */ slip: number; caster: number;
  /** How far the tail may come round under power, rad: there the electronics have closed the throttle. Share of the sideways grip that they keep free up to then: the less, the sooner full power moves the tail. */ leash: number; spare: number;
  /** How firmly it is led to the bend that the front wheels ask for: a differential that shares out the torque, single brakes. */ guide: number;
  /** Air that presses it onto the road, N per (m/s)², and the share of it behind. */ wing: number; aft: number;
}
export interface CarSpec {
  /** What the prompt calls it: "Drive the pickup". */ name: string;
  /** kg, and the height of the centre of mass above the road, m; share of the weight on the front axle at rest; how hard it is to turn (1 = as a plain box of that size). */ mass: number; high: number; front: number; spin: number;
  /** Most power in W and torque in Nm, revs of both and the red line; shape of the pull below: 0 = a motor that needs revs, 1 = all of it from the bottom. */ power: number; torque: number; idle: number; peak: number; red: number; low: number;
  /** Overall ratios, gear times axle; one = no gearbox. Seconds a change takes, and the ratio backwards. */ gears: readonly number[]; shift: number; back: number;
  /** Share of the drive that goes to the front wheels. */ drive: number;
  /** Tyres: grip on dry asphalt, front and rear; how sharply they bite (1/rad); radius, m. */ grip: readonly [number, number]; bite: readonly [number, number]; tyre: number;
  /** Most deceleration that the brakes could give, m/s², share of it in front, seconds until they bite. */ brakes: number; bias: number; lag: number; /** Deceleration with the foot off the pedal, m/s². */ coast: number;
  /** Drag: ½ ρ c A, kg/m; most km/h. */ drag: number; top: number;
  /** Front wheels at full lock, rad; turns of the steering wheel from the middle to there; how quickly hands get round, rad/s at the wheels. */ lock: number; turns: number; hands: number;
  /** Body on its springs: dip per m/s² of braking and lean per m/s² sideways, rad; how often it swings, Hz, and how fast that dies down (1 = without swinging). */ dip: number; lean: number; bounce: number; damp: number;
  /** Electronics that keep it straight, 0..1, and that keep the driven wheels from spinning. */ calm: number; traction: number; sport?: Sport;
  /** Stability control: how much of the slip at which the rear tyres hold best it allows before it takes power away and brakes single wheels; 0 = there is none. Sports cars have their own. */ esc: number;
  voice: Voice; /** Siren and beacons, a horn that is louder. */ horn: number;
}
const hp = (kW: number): number => kW * 1000;
const EIGHT = [15.6, 9.6, 6.5, 4.75, 3.7, 3.0, 2.45, 2.05], SIX = [13.5, 7.6, 5.0, 3.6, 2.75, 2.2];

const SEDAN: CarSpec = {
  name: 'sedan', mass: 1530, high: 0.54, front: 0.6, spin: 1, power: hp(150), torque: 250, idle: 720, peak: 6200, red: 6700, low: 0.55, gears: EIGHT, shift: 0.28, back: 13.2, drive: 1,
  grip: [0.96, 1.0], bite: [11, 13], tyre: 0.33, brakes: 10.2, bias: 0.66, lag: 0.08, coast: 0.45, drag: 0.4, top: 208, lock: 0.62, turns: 1.35, hands: 1.15, dip: 0.0052, lean: 0.0072, bounce: 1.35, damp: 0.42, calm: 0.75, traction: 0.8, esc: 0.6,
  voice: { loop: 'engine', pitch: 1, level: 0.9, inside: 0.42 }, horn: 0.6,
};
const HATCH: CarSpec = { ...SEDAN, name: 'hatchback', mass: 1290, high: 0.55, front: 0.62, spin: 0.94, power: hp(108), torque: 188, gears: SIX, shift: 0.34, peak: 6400, bite: [12.5, 13], drag: 0.41, top: 194, lock: 0.65, turns: 1.3, hands: 1.3, dip: 0.0058, lean: 0.0082, bounce: 1.5, voice: { loop: 'engine', pitch: 1.12, level: 0.95, inside: 0.5 } };
const SUV: CarSpec = { ...SEDAN, name: 'SUV', mass: 1790, high: 0.69, front: 0.57, spin: 1.05, power: hp(172), torque: 340, low: 0.8, drive: 0.55, grip: [0.89, 0.92], bite: [9, 10.5], tyre: 0.36, brakes: 9.6, drag: 0.52, top: 205, lock: 0.6, turns: 1.45, hands: 1, dip: 0.0068, lean: 0.0112, bounce: 1.15, damp: 0.36, esc: 0.5, voice: { loop: 'engine', pitch: 0.92, level: 0.85, inside: 0.36 } };

/** Roofs of the tall ones, m, as they are built; the others have that of their cabin. */ export const ROOF: { readonly [type: number]: number } = { [VT.Van]: 2.5, [VT.BoxTruck]: 3.3, [VT.Bus]: 3.2, [VT.Ambulance]: 2.8, [VT.FireEngine]: 2.95 };
/** By the number of the vehicle, VT. Streetcars, trains, boats and planes are missing: nobody gets to drive those. */
export const CARS: Partial<Record<number, CarSpec>> = {
  [VT.Sedan]: SEDAN, [VT.Hatch]: HATCH, [VT.Suv]: SUV,
  // twenty years old: four gears, soft all over, and brakes that take their time
  [VT.TallHatch]: { ...HATCH, name: 'old hatchback', mass: 1270, high: 0.6, power: hp(90), torque: 170, gears: [11.6, 6.4, 4.1, 2.85], shift: 0.55, grip: [0.86, 0.89], bite: [9, 10], brakes: 8.6, lag: 0.14, lean: 0.0125, dip: 0.0085, bounce: 1.2, damp: 0.27, top: 176, calm: 0, traction: 0, esc: 0, turns: 1.55, voice: { loop: 'engine', pitch: 1.06, level: 1.15, inside: 0.66 } },
  // half a million kilometres on the clock
  [VT.Taxi]: { ...SEDAN, name: 'taxi', mass: 1640, power: hp(158), torque: 270, low: 0.75, grip: [0.9, 0.93], lean: 0.0098, dip: 0.0075, bounce: 1.1, damp: 0.24, turns: 1.5, hands: 1.05, voice: { loop: 'engine', pitch: 0.95, level: 0.95, inside: 0.5 } },
  // much engine, little on the rear axle while the bed is empty
  [VT.Pickup]: { ...SUV, name: 'pickup', mass: 2350, high: 0.76, front: 0.6, spin: 1.12, power: hp(290), torque: 545, idle: 620, peak: 5600, red: 6000, low: 0.7, gears: [16.6, 10.6, 7.6, 6.1, 5.4, 4.5, 3.55, 3.0, 2.4, 2.1], shift: 0.24, drive: 0, grip: [0.83, 0.82], bite: [7.6, 8.4], tyre: 0.41, brakes: 9, bias: 0.68, drag: 0.78, top: 180, lock: 0.58, turns: 1.7, hands: 0.86, dip: 0.0075, lean: 0.0105, bounce: 1.55, damp: 0.24, calm: 0.45, traction: 0.5, voice: { loop: 'supercar', pitch: 0.62, level: 0.55, inside: 0.34 } },
  // one sits on the front axle, and the walls catch the wind
  [VT.Van]: { ...SUV, name: 'van', mass: 2650, high: 0.93, front: 0.5, spin: 1.2, power: hp(200), torque: 375, low: 0.7, drive: 0, grip: [0.76, 0.8], bite: [7, 8.5], tyre: 0.35, brakes: 8.3, lag: 0.12, drag: 1.3, top: 158, lock: 0.66, turns: 1.85, hands: 0.8, dip: 0.0085, lean: 0.0145, bounce: 1.25, damp: 0.26, voice: { loop: 'engine', pitch: 0.8, level: 1.05, inside: 0.62 } },
  // air brakes, a diesel that is done at 2600, and a box that wants to fall over
  [VT.BoxTruck]: { ...SEDAN, name: 'truck', mass: 6400, high: 1.3, front: 0.38, spin: 1.25, power: hp(172), torque: 705, idle: 640, peak: 2500, red: 2750, low: 1, gears: [20.5, 11.2, 7.1, 5, 3.72, 3.05], shift: 0.7, back: 18, drive: 0, grip: [0.66, 0.7], bite: [5.4, 7.4], tyre: 0.42, brakes: 7, bias: 0.55, lag: 0.3, coast: 0.6, drag: 3.1, top: 116, lock: 0.74, turns: 2.4, hands: 0.62, dip: 0.0068, lean: 0.0175, bounce: 1.3, damp: 0.2, calm: 0.3, traction: 0.5, esc: 0.7, voice: { loop: 'diesel', pitch: 1, level: 1, inside: 0.75 }, horn: 0.9 },
  // the front wheels are behind the driver, the engine is twelve metres away
  [VT.Bus]: { ...SEDAN, name: 'bus', mass: 14600, high: 1.15, front: 0.36, spin: 1.1, power: hp(209), torque: 1200, idle: 600, peak: 2100, red: 2300, low: 1, gears: [21, 11.8, 7.9, 5.7, 4.25], shift: 0.55, back: 27, drive: 0, grip: [0.6, 0.66], bite: [5, 7], tyre: 0.48, brakes: 6.2, bias: 0.5, lag: 0.35, coast: 0.75, drag: 3.7, top: 92, lock: 0.88, turns: 2.6, hands: 0.66, dip: 0.0058, lean: 0.0125, bounce: 0.95, damp: 0.3, calm: 0.3, traction: 0.7, esc: 0.7, voice: { loop: 'diesel', pitch: 0.86, level: 1.1, inside: 0.42 }, horn: 1 },
  [VT.Police]: { ...SUV, name: 'patrol car', mass: 2130, high: 0.7, power: hp(295), torque: 530, idle: 650, gears: [15.8, 9.9, 7.1, 5.7, 5, 4.2, 3.3, 2.8, 2.2, 2], shift: 0.2, drive: 0.4, grip: [0.96, 0.98], bite: [10.5, 11.5], brakes: 10.4, drag: 0.6, top: 238, lean: 0.0082, dip: 0.0055, bounce: 1.5, damp: 0.42, hands: 1.15, voice: { loop: 'engine', pitch: 0.8, level: 1.1, inside: 0.4 } },
  [VT.Ambulance]: { ...SUV, name: 'ambulance', mass: 4500, high: 1.05, front: 0.42, power: hp(260), torque: 600, low: 0.9, drive: 0, grip: [0.74, 0.77], bite: [6.6, 8.2], tyre: 0.38, brakes: 8, lag: 0.14, drag: 1.9, top: 150, turns: 1.9, hands: 0.78, lean: 0.015, dip: 0.0075, bounce: 1.2, damp: 0.26, voice: { loop: 'diesel', pitch: 1.2, level: 0.8, inside: 0.55 }, horn: 0.9 },
  [VT.FireEngine]: { ...SEDAN, name: 'fire engine', mass: 17200, high: 1.35, front: 0.42, spin: 1.1, power: hp(335), torque: 1830, idle: 650, peak: 1900, red: 2150, low: 1, gears: [21, 11.6, 7.8, 5.6, 4.1, 3.4], shift: 0.5, back: 26, drive: 0, grip: [0.6, 0.64], bite: [5, 6.8], tyre: 0.52, brakes: 6.4, bias: 0.52, lag: 0.32, coast: 0.8, drag: 3.6, top: 112, lock: 0.78, turns: 2.6, hands: 0.62, dip: 0.0055, lean: 0.0115, bounce: 1.1, damp: 0.3, calm: 0.4, traction: 0.6, esc: 0.7, voice: { loop: 'diesel', pitch: 0.78, level: 1.35, inside: 0.6 }, horn: 1 },
  // no gears, no noise, the weight in the floor; the motor brakes as soon as the foot comes up
  [VT.Electric]: { ...SEDAN, name: 'electric sedan', mass: 1765, high: 0.45, front: 0.48, spin: 0.92, power: hp(208), torque: 420, idle: 0, peak: 6600, red: 18000, low: 1, gears: [9], shift: 0, back: 9, drive: 0, grip: [0.98, 1.03], bite: [12.5, 14.5], brakes: 10.4, coast: 2.1, drag: 0.3, top: 225, hands: 1.3, turns: 1.1, lean: 0.0048, dip: 0.004, bounce: 1.7, damp: 0.5, calm: 0.85, traction: 0.95, voice: { loop: 'electric', pitch: 1, level: 1, inside: 0.55 } },
  [VT.Crossover]: { ...SEDAN, name: 'electric crossover', mass: 1990, high: 0.52, front: 0.49, spin: 0.95, power: hp(330), torque: 560, idle: 0, peak: 6800, red: 17000, low: 1, gears: [9], shift: 0, back: 9, drive: 0.42, grip: [0.96, 1.0], bite: [11.5, 13], tyre: 0.35, brakes: 10.2, coast: 2.1, drag: 0.36, top: 217, hands: 1.2, turns: 1.1, lean: 0.006, dip: 0.0046, bounce: 1.6, damp: 0.46, calm: 0.85, traction: 0.95, voice: { loop: 'electric', pitch: 0.94, level: 1, inside: 0.55 } },
  [VT.Fastback]: { ...SEDAN, name: 'sport sedan', mass: 2050, high: 0.5, front: 0.55, spin: 1, power: hp(412), torque: 700, idle: 640, peak: 6200, red: 6700, low: 0.85, shift: 0.12, drive: 0.4, grip: [1.05, 1.08], bite: [14, 16], tyre: 0.35, brakes: 11.4, coast: 0.6, drag: 0.42, top: 280, turns: 1.2, hands: 1.35, lean: 0.0048, dip: 0.004, bounce: 1.7, damp: 0.5, calm: 0.6, traction: 0.9, voice: { loop: 'supercar', pitch: 0.7, level: 0.75, inside: 0.35 } },
  // a tall square box with far too much engine
  [VT.Wagon]: { ...SUV, name: 'square SUV', mass: 2490, high: 0.82, front: 0.53, power: hp(310), torque: 610, idle: 620, peak: 5800, red: 6300, gears: [15, 9.6, 6.9, 5.5, 4.9, 4.1, 3.2, 2.7, 2.2, 2], shift: 0.2, drive: 0.4, grip: [0.88, 0.9], bite: [8.6, 9.8], tyre: 0.4, brakes: 9.6, drag: 0.95, top: 210, lean: 0.0105, dip: 0.0068, bounce: 1.2, damp: 0.42, voice: { loop: 'supercar', pitch: 0.6, level: 0.7, inside: 0.35 } },
  // the engine behind the seats: turns in at once, and draws the bend tighter if one lifts in the middle of it
  [VT.Supercar]: { ...SEDAN, name: 'supercar', mass: 1440, high: 0.44, front: 0.42, spin: 0.78, power: hp(470), torque: 575, idle: 950, peak: 8100, red: 8600, low: 0.45, gears: [13.9, 9.3, 6.9, 5.35, 4.3, 3.55, 2.85], shift: 0.06, back: 12.5, drive: 0.22, grip: [1.2, 1.28], bite: [20, 24], tyre: 0.345, brakes: 13.2, bias: 0.58, lag: 0.03, coast: 0.9, drag: 0.46, top: 325, lock: 0.56, turns: 1.05, hands: 1.7, dip: 0.0022, lean: 0.0026, bounce: 2.4, damp: 0.6, calm: 0.35, traction: 0.75, sport: { press: [0.12, 0.2], bend: 0.05, slip: 0.1, caster: 1, leash: 0.22, spare: 0.65, guide: 1.7, wing: 0.7, aft: 0.6 }, voice: { loop: 'supercar', pitch: 1.05, level: 1.15, inside: 0.85 }, horn: 0.7 },
  // nearly the same power in front, all of it on the rear wheels: they step out gently at full power and stay there as long as one likes
  [VT.SuperGt]: { ...SEDAN, name: 'sports car', mass: 1590, high: 0.47, front: 0.48, spin: 0.95, power: hp(410), torque: 690, idle: 750, peak: 6300, red: 7100, low: 0.85, gears: [11.9, 7.7, 5.6, 4.35, 3.55, 2.95, 2.4], shift: 0.09, back: 11, drive: 0, grip: [1.17, 1.21], bite: [17, 20], tyre: 0.35, brakes: 12, bias: 0.62, lag: 0.04, coast: 0.75, drag: 0.44, top: 305, lock: 0.6, turns: 1.1, hands: 1.55, dip: 0.0032, lean: 0.0038, bounce: 2.1, damp: 0.52, calm: 0.12, traction: 0.65, sport: { press: [0.12, 0.21], bend: 0.055, slip: 0.12, caster: 0.8, leash: 0.42, spare: 0.4, guide: 1.25, wing: 0.35, aft: 0.6 }, voice: { loop: 'supercar', pitch: 0.78, level: 1.2, inside: 0.72 }, horn: 0.7 },
  [VT.Chauffeur]: { ...SUV, name: 'black SUV', mass: 2640, high: 0.79, front: 0.51, power: hp(313), torque: 623, idle: 560, peak: 5700, red: 6000, gears: [15, 9.6, 6.9, 5.5, 4.9, 4.1, 3.2, 2.7, 2.2, 2], shift: 0.26, drive: 0.4, grip: [0.86, 0.89], bite: [8.2, 9.4], tyre: 0.42, brakes: 9.2, drag: 0.72, top: 200, turns: 1.6, hands: 0.92, lean: 0.0092, dip: 0.0062, bounce: 1.0, damp: 0.46, voice: { loop: 'supercar', pitch: 0.55, level: 0.4, inside: 0.22 }, horn: 0.8 },
};

export interface BikeSpec {
  name: string; /** Bicycle and rider, kg. */ mass: number; /** What legs give for as long as one likes, and in a sprint of some seconds, W; most force on the road from the pedals, N. */ legs: number; sprint: number; push: number;
  /** A motor: W, and the speed at which the law switches it off, m/s. */ motor: number; until: number;
  drag: number; roll: number; brakes: number; /** Most lean, rad, and how quickly it goes over, 1/s. */ lean: number; tip: number;
  /** Metres for one turn of the pedals, gear by gear. */ gears: readonly number[]; /** Height of the eyes, m, and how far behind the middle. */ eye: readonly [number, number]; /** How much of the road comes through, 0..1. */ harsh: number;
}
/** By what one takes out of the dock: a bike of the bike share, or one of its electric ones. */
export const BIKES = {
  share: { name: 'Bike Share bike', mass: 100, legs: 150, sprint: 430, push: 190, motor: 0, until: 0, drag: 0.37, roll: 0.0085, brakes: 5.4, lean: 0.42, tip: 3.1, gears: [3.1, 4.6, 6.2], eye: [1.6, 0.27], harsh: 0.55 },
  ebike: { name: 'Bike Share e-bike', mass: 112, legs: 150, sprint: 380, push: 210, motor: 350, until: 25 / 3.6, drag: 0.37, roll: 0.0085, brakes: 5.8, lean: 0.4, tip: 2.8, gears: [5.2], eye: [1.6, 0.27], harsh: 0.5 },
} as const satisfies Record<string, BikeSpec>;
export type BikeKind = keyof typeof BIKES;
