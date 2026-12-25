/**
 * The parts of the city one can walk in: the sheets of the map (src/shared/sheets.ts). One city of them fills most of what a browser gives to a page, so each is loaded by itself, and going to
 * another one opens the page anew: from the map (M), from the list of places, or on foot where one map goes on into the other (src/shared/joints.ts).
 */
import { SHEET, SHEETS, type Sheet } from '../shared/sheets.ts';

/** Those that are ready. */
export const AREAS: readonly Sheet[] = [SHEETS.montreal];
/** The one this page shows. */
export const AREA = SHEET;
/** Where that part of the city is found. What belongs to a spot of this one stays behind; whatever else stands in the address comes along. `place`: one of its well-known places. */
export function addressOf(id: string, place = ''): string {
  const u = new URL(location.href); for (const k of ['place', 'x', 'y', 'z', 'yaw', 'pitch', 'level', 'mode']) u.searchParams.delete(k); if (id === SHEETS.montreal.id) u.searchParams.delete('sheet'); else u.searchParams.set('sheet', id); if (place) u.searchParams.set('place', place); u.hash = ''; return u.href;
}
/** Go there, before there is a city that knows the hour and the weather to take along (app/again.ts). */
export function openArea(id: string, place = ''): void { location.assign(addressOf(id, place)); }
