/**
 * Which surroundings belong to which vehicle. A kind with a room of its own in cabins/ gets that; the others share the plain one of cockpit.ts.
 */
import type { Geo, V3 } from '../core/geo.ts';
import { type Cabin, type CabinKind, CABINS } from '../models/vehicles/kit/cabins.ts';
import { FAMILY } from './cabins/family.ts';
import { MODERN } from './cabins/modern.ts';
import { MODELLED } from '../models/vehicles/modelled.ts';
import { WORKS } from './cabins/works.ts';
import { cockpit as shared, dialsOf as sharedDials, navOf as sharedNav, steeringWheel as sharedWheel, wheelOf } from './cockpit.ts';
import type { Nav } from './navigator.ts';

/** The speed in figures on a display: middle of the three of them, height of one, and by how much the display is raised from lying flat, as DIAL in cockpit.ts. */
export interface Figures { at: V3; high: number; raise: number; /** Its share of a full white, 1 = as bright as the marks of the dials. */ glow?: number }
/** What one kind of vehicle has around its driver. Metres in the space of the vehicle, which looks along -Z; the driver sits on the left, at x = -hip[0]. */
export interface Room {
  /** Everything that does not move: dashboard, console, doors, pillars, headliner, seats, mirror, back of the cabin. Every face looks inwards. */ body(c: Cabin): Geo;
  /** The steering wheel, lying flat around the origin as in `steeringWheel` of cockpit.ts: where its hub is and how it is tilted comes from `hubOf` and RAKE. */ wheel?(c: Cabin): Geo;
  /** Middles of the dials whose needles move, revolutions first, then speed; null if there are none. Left out: those of the plain cabin. */ dials?(c: Cabin): V3[] | null;
  /** The speed in figures, if a display shows it so. */ figures?(c: Cabin): Figures;
  /** Where the map with the streets around the car is shown: a pane 2.2 mm in front of `m`. The cabin leaves that place dark. */ nav?(c: Cabin): Nav;
}
export const ROOMS: Partial<Record<CabinKind, Room>> = { ...FAMILY, ...MODERN, ...WORKS };
// those rooms were cut to fit bodies that the city no longer has: what has been modelled by hand gets the plain one, which follows from the numbers of its cabin
for (const id of Object.keys(MODELLED)) delete ROOMS[id as CabinKind];

export const cockpit = (kind: CabinKind): Geo => ROOMS[kind]?.body(CABINS[kind] as Cabin) ?? shared(kind);
export const steeringWheel = (kind: CabinKind): Geo => ROOMS[kind]?.wheel?.(CABINS[kind] as Cabin) ?? sharedWheel(wheelOf(kind));
export const dialsOf = (kind: CabinKind): V3[] | null => { const f = ROOMS[kind]?.dials; return f ? f(CABINS[kind] as Cabin) : sharedDials(kind); };
const NAVS = new Map<CabinKind, Nav | null>();
/** The same object every time. */ export const navOf = (kind: CabinKind): Nav | null => { let n = NAVS.get(kind); if (n === undefined) NAVS.set(kind, (n = ROOMS[kind] ? ROOMS[kind]!.nav?.(CABINS[kind] as Cabin) ?? null : sharedNav(kind))); return n; };
export const figuresOf = (kind: CabinKind): Figures | null => ROOMS[kind]?.figures?.(CABINS[kind] as Cabin) ?? null;
