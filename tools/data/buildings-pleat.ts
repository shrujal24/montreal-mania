/**
 * Royal Bank Plaza, the golden towers beside Union Station. The city's models give them straight sides and, at one tip, a wall one metre thin; in truth
 * both towers are folded like a paper fan from top to bottom, every fold of the golden glass mirrors another piece of the sky, and each of the four tips
 * is a wedge of pale stone, flush with the glass and a metre taller.
 *
 * The ground floors keep their straight walls and the order of these walls, with the shops on them; what stands on them, and the stone, are records of
 * their own at the end of the list, so that the shops still find their buildings.
 *
 * Where the numbers come from: corners and lengths of the sides are those of the outlines the city has already (w27767625, w27767624, w151519194). The
 * folds are counted in panes on two photos from Wikimedia Commons, "Royal Bank Plaza 2025-05-24" by JK Liu and "View from CN Tower 2023j" by Antony-22
 * (both CC BY-SA 4.0): four panes to a large face, two to a small one, how often that comes along each side. How wide a pane is follows from the two.
 */
import type { BuildingRec, RGB } from '../../src/shared/city-types.ts';
import { FacadeStyle } from '../../src/shared/city-types.ts';
import { downtown } from '../../src/shared/sheets.ts';

type Pt = readonly [number, number];
const round = (v: number): number => Math.round(v * 100) / 100;

/** Turns of a folded wall in panes: + into the tower, - out again, each at 45 degrees to the line of the wall. One large fold, two small ones. */
const TURNS = [4, -2, 2, -2, 2, -4];
/** Where a side ends beside the stone, a narrow bay stands out with a front of two panes (as at the right-angled corners) and the glass goes back behind it: metres along and into the wall, in panes / √2. */
const BAY: readonly Pt[] = [[2, 8], [4, 6], [0, 2]];

interface Side { /** the folds of TURNS so many times */ times: number; /** panes of the blunt corner at both ends */ blunt?: Pt; /** this end stands beside the stone */ bay?: 'from' | 'to'; /** turns before the first, and how deep they begin */ first?: readonly number[]; deep?: number }
/** A folded wall along the outline from corner `a` to corner `b`; its outermost edges lie on that line. The panes are as wide as fits. */
export function folds(a: Pt, b: Pt, s: Side): number[] {
  const turns = [...(s.first ?? []), ...Array.from({ length: s.times }, () => TURNS).flat()], [from, to] = s.blunt ?? [0, 0], len = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / len, tz = (b[1] - a[1]) / len, all = from + to + turns.reduce((n, q) => n + Math.abs(q), 0), step = len / all, out: number[] = [];
  const put = (u: number, d: number) => out.push(round(a[0] + (tx * u + tz * d) * step), round(a[1] + (tz * u - tx * d) * step)); // outward is (-tz, tx)
  if (s.bay === 'from') for (const [u, d] of BAY) put(u, d);
  let u = from, d = s.deep ?? 0; put(u, d); for (const q of turns) { u += Math.abs(q); d += q; put(u, d); }
  if (s.bay === 'to') for (const [v, e] of [...BAY].reverse()) put(all - v, e);
  return out;
}

interface Tower { osm: string; /** outline of the ground floor, and which of its walls face a street */ ground: number[]; frontage: number[]; /** the folded glass above */ glass: number[]; /** the stone at the tips, from the street to a metre above the roof */ stone: number[][] }
/**
 * The stone: its tips and outer sides are corners of the outlines (the south tower's north-east tip 87.84,61.76 to 89.05,61.77; the hall's outline goes round the
 * north tower's at 76.6,24.8 to 26.42 and 28.18,74.84); the thin wall at the south-west ends two panes blunt instead, on the same two lines (x + z = 149.6, z = 113.4).
 * Along the hall it reaches ten metres, by eye from the photo off the CN Tower, on the other side as far as the glass beside it. Its back is hidden in the glass.
 */
const TOWERS: readonly Tower[] = downtown([
  {
    osm: 'w27767625', frontage: [8, 9, 10],
    ground: [87.2, 62.9, 39.9, 110.2, 38.9, 111.2, 38.8, 112.2, 39, 112.9, 39.6, 113, 41, 113, 45.69, 113.43, 45.88, 129.47, 94.89, 129.49, 94.76, 91.3, 94.4, 68.26, 88.7, 68.29, 88.6, 63.6],
    glass: [
      ...folds([80.77, 68.83], [45.27, 104.33], { times: 6 }), ...folds([45.69, 113.43], [45.88, 129.47], { times: 1, first: [2, -4], deep: 2, blunt: [0, 2] }), // along the hall; Front Street, west end
      ...folds([45.88, 129.47], [94.89, 129.49], { times: 4, blunt: [2, 2] }), ...folds([94.89, 129.49], [94.4, 68.26], { times: 5, blunt: [2, 2], bay: 'to' }), // Front Street; Bay Street
    ],
    stone: [[87.84, 61.76, 80.77, 68.83, 82.5, 70.3, 89.1, 70.6, 89.1, 61.77], [45.27, 104.33, 38.2, 111.4, 38.2, 113.5, 47, 113.5, 47.9, 112.5, 48.3, 105.3]],
  },
  {
    osm: 'w27767624', frontage: [11],
    ground: [25.31, 18.11, 21.96, 18.17, 21.99, 19.7, 21.33, 19.71, 21.17, 68.33, 27.7, 68.32, 27.5, 72.6, 28.2, 72.9, 75.6, 25.9, 75.6, 25.3, 70.09, 24.86, 70.05, 19.56, 25.3, 19.62],
    glass: [
      ...folds([70.05, 19.6], [21.33, 19.65], { times: 4, blunt: [2, 2], bay: 'from' }), ...folds([21.33, 19.65], [21.17, 68.33], { times: 4, blunt: [2, 2], bay: 'to' }), // Wellington Street; the west side
      ...folds([35.25, 67.77], [69.53, 33.49], { times: 6 }), // along the hall
    ],
    stone: [[26.49, 66.1, 26.49, 74.84, 28.18, 74.84, 35.25, 67.77, 33.8, 66], [67.7, 24.8, 68.2, 32.2, 69.53, 33.49, 76.6, 26.42, 76.6, 24.8]],
  },
]);
/** Where the ground floor ends, where the gold begins above a dark folded storey, and how much taller than the glass the stone is (by eye, from the same photos). */
const FROM = 9.6, GOLD = 13.5, TALLER = 1;
type Look = Partial<BuildingRec>;
/** Pale metal frames round the gold; four panes to a large face, two to a small one. */
const GLASS: Look = { wall: [178, 168, 148], glass: [206, 160, 76], trim: [176, 164, 142], floorH: 3.9, bayW: 1, skin: { spandrel: 0.25 } };
/** The lowest storeys: black granite and black steel, smoked glass. */
const DARK: Look = { style: FacadeStyle.SteelGridDark, wall: [30, 30, 32], glass: [52, 49, 45], trim: [21, 21, 23] };
/** The hall between the towers: clear grey glass in a grid of black steel, square panes, two rows to a storey. */
const HALL: Look = { style: FacadeStyle.GlassCurtain, wall: [30, 31, 33], glass: [104, 113, 119], trim: [23, 24, 26], floorH: 3.74, bayW: 1.8, skin: { mull: 'wide', gloss: 4, spandrel: 0.5 } };
const STONE: { wall: RGB; glass: RGB; trim: RGB } = { wall: [200, 188, 168], glass: [60, 60, 60], trim: [186, 174, 154] };
/** Its outline in the city's data; on both sides it now reaches in behind the folds (they are 2.1 m deep), otherwise there are gaps between them. Same walls, same order. */
const HALL_ID = 'w151519194', HALL_RING = [75.6, 26, 74.9, 25.3, 27.4, 72.6, 28, 73.6, 30.08, 74.84, 29.94, 99.03, 42, 110.65, 87.6, 65, 84.73, 63.02, 84.88, 38.11, 74.88, 28.14, 75.8, 26.6];

/** Works on a freshly baked list and on one that has been through it before; then nothing changes. */
export function pleat(buildings: BuildingRec[], keys: string[], log: (s: string) => void = () => {}): void {
  for (const t of TOWERS) {
    const at = buildings.findIndex((b) => b.osm === t.osm && b.y0 === 0 && b.tier === 0 && (b.y1 >= 40 || b.y1 === FROM)), low = buildings[at]; if (!low) { log(`Royal Bank Plaza: ${t.osm} is missing`); continue; }
    if (low.outer.length !== t.ground.length) throw new Error(`the outline of ${t.osm} has changed: ${low.outer.length / 2} walls, ${t.ground.length / 2} expected; look at the walls of its shops`);
    const put = (is: (b: BuildingRec) => boolean, make: () => BuildingRec, key: string): BuildingRec => { let b = buildings.find((q) => q.osm === t.osm && is(q)); if (!b) { b = make(); buildings.push(b); keys.push(`${keys[at]}+${key}`); } return b; };
    const raised = (y0: number, y1: number): BuildingRec => { const b: BuildingRec = { ...low, y0, y1, tier: 1, frontage: [] }; delete b.hall; return b; };
    const top = put((b) => b.y0 >= FROM && b.style === FacadeStyle.GoldGlass, () => raised(GOLD, low.y1), 'folds'), foot = put((b) => b.y0 === FROM && b.style === FacadeStyle.SteelGridDark, () => raised(FROM, GOLD), 'foot');
    Object.assign(top, GLASS, { y0: GOLD, outer: t.glass }); Object.assign(foot, DARK, { bayW: 1, outer: t.glass }); Object.assign(low, DARK, { outer: t.ground, y1: FROM, roof: 0, frontage: t.frontage });
    t.stone.forEach((outer, i) => {
      const rec: BuildingRec = { osm: t.osm, outer, y0: 0, y1: top.y1 + TALLER, style: FacadeStyle.Blank, ...STONE, floorH: 3.9, groundH: 4, bayW: 1.5, balcony: 0, roof: 0, tier: 1, seed: 2101 + i, use: 0, frontage: [] };
      Object.assign(put((b) => b.style === FacadeStyle.Blank && b.seed === rec.seed, () => rec, `stone${i}`), rec);
    });
    for (const b of buildings) if (b.osm === t.osm && b !== low && b.y1 < FROM) Object.assign(b, DARK); // the low parts to the west, and the gateway over Piper Street
    log(`Royal Bank Plaza: ${t.osm}, ${t.glass.length / 2} folds of glass, ${t.stone.length} tips of stone`);
  }
  for (const b of buildings) if (b.osm === HALL_ID && b.y0 === 0) { Object.assign(b, HALL); if (b.y1 > 40) { if (b.outer.length !== HALL_RING.length) throw new Error(`the outline of ${HALL_ID} has changed`); b.outer = HALL_RING; } }
}

/** Puts them into a city that is baked already, without baking the rest again: bun tools/data/buildings-pleat.ts */
if (import.meta.main) {
  const path = Bun.fileURLToPath(new URL('../../public/data/buildings.json', import.meta.url)), file = await Bun.file(path).json(); pleat(file.buildings, [], console.log); await Bun.write(path, JSON.stringify(file)); console.log(`${file.buildings.length} buildings`);
}
