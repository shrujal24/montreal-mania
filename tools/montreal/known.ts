/**
 * Buildings a Montrealer would recognise, for tools/data/buildings-known.ts: what they are clad in, the colour of the glass and how large the
 * windows are, described by hand from general knowledge. Shapes and heights come from the city's 3D model. Keys are OpenStreetMap ids.
 */
import type { RGB } from '../../src/shared/city-types.ts';
import type { Known } from '../data/buildings-known.ts';
import type { Arch, Look } from '../data/buildings-style.ts';

const c = (r: number, g: number, b: number): RGB => [r, g, b];
const k = (ids: string, arch: Arch, wall: RGB, glass?: RGB, trim?: RGB, look: Partial<Look> = {}, more: Partial<Known> = {}): Known => ({ ids: ids.split(' '), arch, ...more, look: { wall, ...(glass ? { glass } : {}), ...(trim ? { trim } : {}), ...look } });
/** Grey limestone of the old city and the campus, the pale stone of the thirties, concrete, black steel. */
const LIME = c(158, 156, 148), CREAM = c(206, 198, 180), PRECAST = c(208, 203, 192), BLACK = c(34, 35, 38), DARK = c(52, 60, 66), STEEL = c(182, 187, 189);
const stone = (ids: string, wall = LIME, look: Partial<Look> = {}): Known => k(ids, 'classic', wall, c(58, 64, 68), undefined, look);
const glass = (ids: string, g: RGB, wall = STEEL, trim = STEEL, look: Partial<Look> = {}): Known => k(ids, 'office_glass', wall, g, trim, { floorH: 3.9, groundH: 7.5, bayW: 1.5, ...look });
const grid = (ids: string, wall: RGB, g = DARK, look: Partial<Look> = {}): Known => k(ids, 'office_stone', wall, g, undefined, { floorH: 3.85, groundH: 7, bayW: 2.9, ...look });
const homes = (ids: string, g: RGB, wall = c(216, 219, 219), balcony = 0.45): Known => k(ids, 'condo_glass', wall, g, undefined, { balcony });

export const MONTREAL_KNOWN: Known[] = [
  // the towers of the skyline
  glass('w108457145', c(72, 84, 92), c(176, 182, 185), c(168, 174, 178), { style: 2, floorH: 3.9, groundH: 9 }), // Place Ville Marie
  grid('w114875721', c(178, 166, 158), c(84, 108, 122), { groundH: 12 }), // 1000 De La Gauchetière
  grid('w19911116', c(140, 142, 144), c(78, 98, 116), { bayW: 2.6 }), // 1250 René-Lévesque
  glass('w19896201', c(44, 42, 42), c(62, 58, 56), c(50, 47, 46), { style: 2 }), // Tour de la Bourse: bronze-black glass between pale corner columns
  glass('w19910886', c(58, 68, 68), c(98, 108, 104), c(88, 98, 94)), // CIBC, green slate
  glass('w115224956 w115224952', c(40, 44, 50), BLACK, c(28, 29, 32), { style: 2 }), // black steel on René-Lévesque
  glass('w102127876', c(38, 38, 42), c(44, 44, 47), c(36, 36, 40), { style: 2 }), // 500 Place d'Armes
  glass('w19906743', c(152, 108, 88), c(150, 110, 92), c(120, 86, 72)), // KPMG, copper glass behind the cathedral
  glass('w19897701', c(92, 124, 132), c(156, 164, 164)), // 1501 McGill College
  glass('w19911399', c(112, 142, 156)), // Maison Manuvie
  glass('w19894610 w19894607', c(56, 62, 70), c(74, 80, 86), c(66, 72, 78)), // National Bank and Bell, a pair of dark glass
  grid('w116711271', c(202, 196, 184), c(62, 62, 62), { bayW: 3 }), // Complexe Desjardins
  grid('w48808783', c(120, 118, 114), c(52, 56, 60), { bayW: 1.6, style: 2 }), // Hydro-Québec
  grid('w81100456', c(190, 164, 150), c(92, 124, 128)), // Place Montréal Trust
  k('w21335844', 'hotel', c(206, 199, 187), c(74, 70, 64), c(196, 189, 176), { bayW: 4.4, floorH: 2.95 }), // Château Champlain, its half-round windows
  k('w21260475', 'hotel', c(196, 189, 174), DARK, undefined, { bayW: 3.4 }), // Reine Elizabeth
  k('w21259418', 'blank', c(158, 144, 130), c(60, 58, 56), c(140, 128, 116)), // Place Bonaventure, ribbed concrete
  grid('w20919177', c(66, 64, 64), c(44, 46, 50), { bayW: 1.8 }), // Palais de justice
  grid('w35928370', c(150, 134, 120), c(58, 54, 52)), grid('w130296842 w115802106', PRECAST, c(70, 82, 92)), grid('w21343738', c(188, 180, 168)),
  homes('w331868182', c(96, 116, 130), c(120, 126, 132), 0.3), homes('w95427586 w664694207 w664694208', c(104, 128, 146), c(196, 201, 204)), homes('w430173857 w104219363', c(98, 118, 132)),
  homes('w1376911223 w1376911224', c(120, 136, 146), c(206, 206, 202), 0.55), homes('w1408802040', c(112, 134, 150)), homes('w141609272', c(116, 128, 134), c(170, 172, 172), 0.4),
  k('w128541888 w739787937', 'office_glass', c(222, 224, 224), c(120, 142, 154), c(206, 210, 210)), // CHUM
  // stone of the thirties and before
  stone('w19898460', c(196, 194, 187), { floorH: 4, groundH: 9, bayW: 2.9 }), stone('w102127875', CREAM, { bayW: 2.2 }), stone('w38911498', c(196, 188, 172), { groundH: 9, bayW: 2.8 }), stone('w19906642', c(188, 178, 160)),
  stone('r2998015', c(150, 146, 136), { floorH: 4.6, groundH: 6, bayW: 3 }), stone('w46866814', c(172, 142, 112)), stone('w46866829', c(150, 142, 130)), stone('w21337973', c(204, 196, 178)), stone('w103521761', c(170, 160, 146), { use: 3 }),
  stone('w126410865 w1369689991 w46867133 w80263147 w21341172 w20168924 w20168831 w21341787 w112854784 w343776924 w104219369 w145030039 w340808168 w340876577'), stone('w21343733', c(120, 134, 148)),
  // red sandstone of the store on Phillips Square, brick of the university quarter, brown brick of the hospital on the slope
  k('w119612952 w119612954 w124134660 w370730179 w370727226', 'campus', c(142, 96, 72)), k('w30176662 w30176651', 'classic', c(146, 106, 82), c(62, 66, 68), c(198, 188, 170)),
  // concrete, glass and copper of the campus and the museums
  k('w20168777', 'campus', c(196, 189, 176)), k('w19912994 w19912993 w1434436103', 'campus', c(188, 180, 166)), k('w20168923', 'campus', LIME), glass('w22080581', c(128, 156, 164), c(190, 194, 192)),
  k('w23028929', 'podium', c(142, 170, 156), c(120, 158, 146), c(150, 176, 164), { style: 5, floorH: 5, bayW: 1.2, use: 4 }), // Grande Bibliothèque behind its green glass
  k('w36430660', 'podium', c(208, 210, 208), c(150, 166, 172), STEEL, { floorH: 5, use: 4 }), k('w19910836', 'podium', c(196, 184, 164), DARK, undefined, { use: 4 }), k('w87411702', 'podium', c(168, 164, 156), DARK, undefined, { use: 4 }),
  k('w19898072', 'podium', c(196, 200, 200), c(120, 142, 148), STEEL, { use: 3, floorH: 4.6 }),
];
