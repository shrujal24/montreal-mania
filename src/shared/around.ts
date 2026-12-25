/**
 * What lies around the modelled rectangle, sheet by sheet: how far out each layer reaches, in metres of the sheet. tools/data/harbour.ts, town.ts and ways.ts bake
 * the layers, src/render/water draws them. Both read the numbers here, or a picture would lie beside the land it belongs to.
 */
import { WAYS_END, WORLD } from './geo-ref.ts';
import { DOWNTOWN, SHEET, type SheetId } from './sheets.ts';

/** A map: corner, metres per texel, texels. */
export type Field = readonly [x0: number, z0: number, cell: number, w: number, h: number];
export type Frame = readonly [x0: number, z0: number, x1: number, z1: number];
export interface Around {
  /** Land cover, and the same in detail for open land that people look at from close by: downtown the islands, in Mimico the headland south of the sheet. */ wide: Field; fine: Field;
  /** Plan of the town: every street, house and garden. */ plan: Field;
  /** Corner that the places of the houses are measured from and steps per metre, 16 bits each way; then the same for what stands outside the plan. */ boxes: readonly [number, number, number, number, number, number];
  /** Out to here large buildings only, and how far away they are still drawn. */ far: Frame; reach: number;
  /** Where the city's survey of its buildings has ended: houses there come from the map. */ bare: Frame | null;
  /** Trees that stand one by one; south of `strand` only water lies in front of them, so they are drawn from twice as far. */ trees: Frame; strand: number;
  /** Where the shoreline is that of streets.json; everywhere else it comes from the map. Only a sheet that stands at the lake itself has one. */ own: Frame | null;
  /** Distance to the water and how open it is, in detail along the shore of the sheet and more coarsely for the rest of the lake. */ shore: Field; lake: Field;
  /** How high the city stands, seen from the water: patches of a square; south of `quays` nothing of it is left. */ skyline: Field; quays: number;
}

/** A map of nothing, far away from everything. */
const NONE: Field = [90000, 90000, 2, 4, 4];

export const AROUNDS: Record<SheetId, Around> = {
  /** The river in the south, the mountain in the north-west, city in the west, the north and the east. */
  montreal: {
    wide: [-7200, -7200, 8, 1800, 1800], fine: NONE, plan: [-4480, -4480, 2.5, 3712, 3200], boxes: [-4600, -4600, 6.4, -7000, -7000, 4.4], far: [-6540, -6540, 6540, 6540], reach: 8000, bare: null,
    trees: [-4400, -4400, 4760, 3400], strand: 2600, own: [-6990, 600, 6990, 6100], shore: [-1700, 560, 4, 960, 480], lake: [-7000, 200, 20, 700, 330], skyline: [-1700, 200, 50, 80, 40], quays: 1160,
  },
  downtown: {
    wide: [-7200, -7200, 8, 1800, 1552], fine: [-2600, 1040, 2, 2300, 1360], plan: [-4480, -4480, 2.5, 3456, 2560], boxes: [-4600, -4600, 7, -7000, -7000, 4.5], far: [-6540, -6540, 6540, 2600], reach: 7600, bare: null,
    trees: [-5200, -3600, 5600, 4600], strand: 1000, own: [-7000, -1400, 7000, 9000], shore: [-3940, 520, 2.5, 2048, 256], lake: [-3400, 400, 12.5, 512, 288], skyline: [-3960, 560, 25, 207, 40], quays: 960,
  },
  /** City on all sides, downtown and the lake seven kilometres to the south. The one water of the sheet is a brook in its north-eastern corner. */
  midtown: {
    wide: [-7200, -7200, 8, 1800, 1928], fine: NONE, plan: [-3840, -3840, 2.5, 3072, 3072], boxes: [-3960, -3960, 8, -7000, -7000, 4.4], far: [-6540, -6540, 6540, 7700], reach: 9600, bare: null,
    trees: [-3880, -3880, 3880, 3880], strand: 1e9, own: null, shore: [400, -1400, 2.5, 384, 304], lake: [-7000, 5600, 20, 700, 180], skyline: [400, -1400, 25, 38, 30], quays: 6000,
  },
  /** City on all sides here too: the towers of downtown begin at its southern edge, the harbour two kilometres behind it. */
  queenspark: {
    wide: [-7200, -7200, 8, 1800, 1928], fine: NONE, plan: [-3840, -4160, 2.5, 3072, 3200], boxes: [-3960, -4280, 8, -7000, -7000, 4.4], far: [-6540, -6540, 6540, 4400], reach: 8000, bare: null,
    trees: [-3880, -4200, 3880, 3880], strand: 1e9, own: null, shore: [-1400, -1700, 8, 352, 384], lake: [-7000, 3000, 20, 700, 260], skyline: NONE, quays: 3500,
  },
  /** The lake in the south, the Queensway in the north; downtown stands nine kilometres down the shore, the towers of Mississauga ten in the west. */
  mimico: {
    wide: [-8000, -6400, 8, 2600, 1456], fine: [-2640, 2470, 2, 560, 280], plan: [-4960, -3640, 2.5, 3968, 2720], boxes: [-5080, -3760, 6.4, -13000, -7000, 2.6], far: [-12900, -6000, 11700, 3400], reach: 14500, bare: [-12900, -6000, -4300, 3400],
    trees: [-5160, -3760, 5160, 3700], strand: 2300, own: [-6990, -1159, 6990, 6100], shore: [-2620, -1220, 4, 1312, 928], lake: [-7000, -1600, 20, 700, 340], skyline: [-2640, -1240, 50, 106, 75], quays: 2480,
  },
};
/** Of the sheet that is loaded. */
export const AROUND = AROUNDS[SHEET.id as SheetId];
/** Where the tracks and motorways of the square end and those around it take over. Downtown they leave in the west and in the east only. */
export const WAYS_RIM: Frame = [WAYS_END.west, DOWNTOWN ? -Infinity : WORLD.minZ - 240, WAYS_END.east, DOWNTOWN ? Infinity : WORLD.maxZ + 240];

/** Edges of a map. */
export const edges = ([x0, z0, cell, w, h]: Field): Frame => [x0, z0, x0 + cell * w, z0 + cell * h];
export const within = (f: readonly number[], x: number, z: number): boolean => x > f[0]! && z > f[1]! && x < f[2]! && z < f[3]!;
