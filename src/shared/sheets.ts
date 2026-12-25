/**
 * Sheets of the map. The whole of Toronto does not fit into memory at once, so the city comes in sheets, each with an origin, a direction of its streets and a folder for its data
 * of its own. One is loaded at a time: the page takes the one that `?sheet=` names or where the place in `?place=` lies, its workers get told, the tools take the one in SHEET=; without any it is montreal.
 * Nothing else holds numbers of the map: geo-ref.ts makes WORLD, toWorld and toLatLon from the sheet, at.ts and tools/lib/where.ts find its files.
 */
export interface Sheet {
  id: string; name: string;
  /** What lies at x = 0, z = 0, and the bearing of world -Z in degrees clockwise from true north: that of the streets, so that boxes around houses stay tight. */ lat0: number; lon0: number; bearing: number;
  /** Edges of what is modelled in full, metres. */ minX: number; maxX: number; minZ: number; maxZ: number;
  /** Metres of the 60 m that the plan of the streets reaches further north which belong to the city as well: one can go there, and there are houses, lamps and people. Never more than 60, and the height of the land is not known there. */ north?: number;
  /** Below public/data; downtown lies in public/data itself. */ folder: string;
  /** Raw data is cut to the area once: name of the cut, as in road.v3-west.json. */ crop: string;
  /** The well-known places there (src/app/places.ts), so that their names alone lead to it; tools/build.ts watches that none is missing. */ places?: readonly string[];
}

export const SHEETS = {
  /** Montréal from Atwater to the Old Port, the river to the top of Mount Royal. World -Z points to the mountain, +X along Sainte-Catherine towards the east. The one that is shown by default. */
  montreal: { id: 'montreal', name: 'Montréal', lat0: 45.5017, lon0: -73.569, bearing: -57, minX: -1600, maxX: 2080, minZ: -1720, maxZ: 1160, folder: 'montreal/', crop: '-montreal' },
  /** Jarvis to Dufferin Street, Dundas and College Street to the lake. */
  downtown: { id: 'downtown', name: 'Downtown', lat0: 43.647, lon0: -79.381, bearing: -16.7, minX: -3940, maxX: 1180, minZ: -1400, maxZ: 1160, north: 60, folder: '', crop: '-west' },
  /** Around Yonge and Eglinton. */
  midtown: { id: 'midtown', name: 'Midtown', lat0: 43.7065, lon0: -79.3985, bearing: -15.8, minX: -1280, maxX: 1280, minZ: -1280, maxZ: 1280, folder: 'midtown/', crop: '-midtown' },
  /** North of downtown: Queen's Park, the university, Bloor Street and Yorkville, up to Casa Loma. Its x and z are those of downtown plus 320 and 2620. */
  queenspark: { id: 'queenspark', name: "Queen's Park", lat0: 43.66876, lon0: -79.39413, bearing: -16.7, minX: -1280, maxX: 1280, minZ: -1600, maxZ: 1280, folder: 'queenspark/', crop: '-queenspark', places: ['rom', 'queenspark', 'campus', 'convocation', 'knox', 'medsci', 'gerstein', 'philosopher', 'robarts', 'harthouse', 'crescent', 'trinity', 'oldvic', 'lesliedan', 'varsity', 'yorkville'] },
  /** Mimico and south Etobicoke along the lake. */
  mimico: { id: 'mimico', name: 'Mimico', lat0: 43.6165, lon0: -79.4975, bearing: -16.7, minX: -2560, maxX: 2560, minZ: -1160, maxZ: 2424, folder: 'mimico/', crop: '-mimico' },
} satisfies Record<string, Sheet>;
export type SheetId = keyof typeof SHEETS;

/** The sheet of a well-known place, or nothing for one of downtown. */
export const sheetWith = (place: string): Sheet | undefined => (Object.values(SHEETS) as Sheet[]).find((s) => s.places?.includes(place));
const query = typeof location === 'undefined' ? null : new URLSearchParams(typeof document === 'undefined' ? location.hash.slice(1) : location.search);
const asked = query ? (query.get('sheet') ?? sheetWith(query.get('place') ?? '')?.id) : (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.SHEET;
/** The one that is loaded. */
export const SHEET: Sheet = SHEETS[(asked ?? '') as SheetId] ?? SHEETS.montreal;
export const DOWNTOWN = SHEET.id === 'downtown';
/** For tables written by hand in metres of downtown: on every other sheet they are empty, or they would change whatever happens to lie at the same x and z there. */
export const downtown = <T>(table: readonly T[]): T[] => (DOWNTOWN ? (table as T[]) : []);
/** The same for the tables of one other sheet. */
export const onSheet = <T>(id: SheetId, table: readonly T[]): T[] => (SHEET.id === id ? (table as T[]) : []);
/** Name of the pictures with all signs of this sheet, to which their number is added (tools/signs). */
export const SIGN_PAGES = DOWNTOWN ? 'signs' : `signs-${SHEET.id}`;

/**
 * The land in full detail and the railway at its real height (public/data/land.json, `bedAt` in rail.ts), or the smooth land of rise.json with the railway as it was. This is the one switch:
 * everything else asks `LAND_FINE`. `?land=fine` or `?land=old` on the page and LAND=fine for tools choose without touching it. Downtown Toronto and Montréal only; the railway heights (`RAIL_FINE`) belong to Toronto alone.
 * The baked files (streets.json, fences.json, extras.json, ways.json, footholds.bin) belong to the new land: with the old one King, Queen and Dufferin Street have no bridge over the railway.
 */
export const LAND_NOW: 'fine' | 'old' = 'fine';
const land = typeof location === 'undefined' ? (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.LAND : query!.get('land');
export const LAND_FINE = (DOWNTOWN || SHEET.id === 'montreal') && (land === 'fine' || land === 'old' ? land : LAND_NOW) === 'fine';
/** Do the tracks lie at heights of their own (rail-heights.ts)? Else they follow the land. */
export const RAIL_FINE = DOWNTOWN && LAND_FINE;
