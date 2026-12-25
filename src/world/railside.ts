/** Landmarks beside and over the railway. They are built before anyone knows how high the land and the rails lie there; this puts them right afterwards. Does nothing without the new land. */
import type { Geo } from '../core/geo.ts';
import type { LandmarkBuild, LandmarkDef } from '../models/landmarks/types.ts';
import { bedAt } from '../shared/rail.ts';
import { landBase } from '../shared/rise.ts';
import { RAIL_FINE } from '../shared/sheets.ts';

/** Metres below the street from which on a bridge counts as standing down on the bed: below its beams. */
const FEET = 2;
/** How much higher the bed lies at a place than the one the model was built for; `y` is the height of the point. */
function up(d: LandmarkDef, x: number, y: number, z: number): number {
  const was = bedAt(x), now = bedAt(x, z); if (d.rails === 'all') return now - was; if (y >= -FEET || was >= -FEET) return 0; return (Math.min(now, -FEET) - was) * Math.min(1, (y + FEET) / (was + FEET));
}
/** Whether one has to be put right at all. */
export const moved = (d: LandmarkDef): boolean => !!d.rails && RAIL_FINE && landBase() !== null;
/** The shape, after it was cut along the bends of the land. */
export function settleGeo(d: LandmarkDef, g: Geo): void {
  if (!moved(d)) return; const c = Math.cos(d.yaw), s = Math.sin(d.yaw); for (let i = 0; i < g.vertexCount; i++) { const x = g.pos[i * 3]!, y = g.pos[i * 3 + 1]!, z = g.pos[i * 3 + 2]!; g.pos[i * 3 + 1] = y + up(d, d.x + c * x + s * z, y, d.z - s * x + c * z); }
}
/** Its lamps, once. */
export function settleLights(d: LandmarkDef, b: LandmarkBuild): void {
  if (!moved(d) || !b.lights) return; const c = Math.cos(d.yaw), s = Math.sin(d.yaw); b.lights = b.lights.map((l) => ({ ...l, pos: [l.pos[0], l.pos[1] + up(d, d.x + c * l.pos[0] + s * l.pos[2], l.pos[1], d.z - s * l.pos[0] + c * l.pos[2]), l.pos[2]] }));
}
