/**
 * On-disk schema of public/data/roadsigns.json: the signs of the streets themselves, in contrast to those of the shops. Written by
 * tools/data/roadsigns.ts, painted by tools/signs/road-art.ts, built by roadsigns.ts. Without the file the streets have no signs.
 */
import { FRENCH } from '../shared/french.ts';

export interface RoadSignsFile {
  version: 1; attribution: string;
  /** Every picture that is wanted, as an order to the sign painter: "kind|text|…", see tools/signs/road-art.ts. The records below count into this list. */ art: string[];
  /** Name signs of the streets, see NameSign. */ names: NameSign[];
  /** Signs for the traffic, see Plate. */ plates?: Plate[];
  /** Signs of public transport, see TransitSign. */ transit?: TransitSign[];
  /** Lamps (index into streets.json) that carry a name sign: nothing else is strapped to them at that height. */ lamps: number[];
}

/**
 * [form, x, y, z, yaw, r, w, h, art, top art, house number].
 * Forms 0 and 1 hang on a pole: (x, z) is the pole's axis and r its radius there, the plate reaches `w` metres away from it along `yaw`
 * (−sin, −cos), and y is its lower edge. Form 2 hangs under the arm of a signal: (x, y, z) is the middle of the plate and yaw where it looks.
 */
export type NameSign = [form: number, x: number, y: number, z: number, yaw: number, r: number, w: number, h: number, art: number, top: number, num: string];
export const NameForm = { /** City of Toronto since 2007: three panels, the blue one with the name in the middle. */ Modern: 0, /** The older cast sign with an acorn on top. */ Acorn: 1, /** Large sign on the arm over the road. */ Arm: 2 } as const;

/** Heights of the three panels of a modern sign, bottom to top (m); the uppermost is an arch, highest in the middle. */
export const PANEL = { low: FRENCH ? 0.02 : 0.095, name: FRENCH ? 0.27 : 0.195, top: FRENCH ? 0.01 : 0.17, /** the lower and the upper sheet are this much shorter than the blade */ short: 0.03 } as const;
export const MODERN_H = PANEL.low + PANEL.name + PANEL.top;
/** The older sign: height from the lower edge of the tab with the number to the tip of the acorn, for a plate `w` wide. */
export const ACORN = { aspect: 0.56 } as const;
/** Middle of the arm of a signal above the foot of its pole, `u` metres away from the pole (signal_mast of src/models/props/street.ts), and where its name plate hangs. */
export const armY = (u: number): number => 5.62 + 0.42 * Math.sin((((u - 0.06) / 4.5) * Math.PI) / 2);
export const ARM_SIGN = { u: 2.15, y: 5.53, h: 0.33 } as const;

// ---- signs for the traffic -----------------------------------------------------------------------------------------------------------------
/**
 * [x, y, z, yaw, r, art, off, roll, stickers]: (x, z) is the axis of the pole and y the middle of the sheet, which looks along `yaw`. r = radius of
 * the pole there, SQUARE for the square post of these signs; below 0 the sheet hangs under the arm of a signal, -r metres away from its pole, and
 * (x, z) is its own middle. `off` moves the sheet sideways, `roll` tilts it; `stickers` is the picture on its back.
 */
export type Plate = [x: number, y: number, z: number, yaw: number, r: number, art: number, off?: number, roll?: number, stickers?: number];
export const SQUARE = 0.025;
/** In place of `r`: a board on the arm of a gantry, whose steel belongs to the expressway (src/world/expressway.ts). */
export const BOARD = -9;
/** Width and height in metres of a traffic sign by its order, see tools/signs/traffic-art.ts. */
export function plateSize(order: string): [w: number, h: number] {
  const [kind, a = '', b = '', c = ''] = order.split('|') as [string, ...string[]], lines = (t: string): number => (t ? t.split(';').length : 0);
  switch (kind) {
    case 'allway': return [0.45, 0.15]; case 'oneway': return [0.9, 0.3]; case 'ban': return [0.6, b ? 0.605 + lines(b) * 0.096 : 0.6]; case 'must': return [0.6, 0.65]; case 'tab': return [0.6, 0.058 + lines(b) * 0.082]; case 'bikex': return [0.6, 0.14];
    case 'hwy': return [Number(a), Number(b)]; case 'gore': return [1.05, 1.25]; case 'max': if (b) return [0.9, 1.125]; return [0.6, 0.75]; case 'safety': case 'keep': return [0.6, 0.75]; case 'bike': return [0.45, 0.6]; case 'hazard': return [0.3, 0.9]; case 'work': case 'hump': return [0.85, 0.85]; case 'works': return [0.75, 0.1 + lines(a) * 0.125]; case 'nowalk': return [0.6, 0.57]; case 'noexit': return [0.6, 0.3]; case 'school': return [0.6, 0.6]; case 'redlight': return [0.6, 0.69];
    case 'curb': return [0.3, b || order.split('|')[4] ? 0.45 : 0.3]; case 'towaway': return [0.3, 0.14]; case 'snowroute': return [0.3, 0.45];
    case 'guide': return [Number(c) || 1.8, 0.24 + lines(a) * 0.205 + (b === 'up' ? 0.3 : 0)]; case 'blue': return [0.95, 0.21]; case 'stuck': return [0.5, 0.5]; default: return [0.6, 0.6]; // stop, noentry
  }
}

// ---- signs of public transport -------------------------------------------------------------------------------------------------------------
/** [form, x, y, z, yaw, art]: (x, y, z) and yaw are those of the thing that carries the picture, in form 5 the middle of the panel on its wall and where it looks. */
export type TransitSign = [form: number, x: number, y: number, z: number, yaw: number, art: number];
export const TransitForm = { /** sheet on a stop_pole, both sides */ Flag: 0, /** name over the stairs of a subway_entrance */ Lintel: 1, /** box on the pole of a subway_entrance */ Pylon: 2, /** box on a subway_pole */ Pole: 3, /** roof edge of a transit_shelter */ Band: 4, /** lit panel on a wall */ Wall: 5 } as const;
