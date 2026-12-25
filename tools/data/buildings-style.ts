/**
 * Turns "a block of this height at this corner, tagged like this" into a facade: style, colours, module sizes, use.
 * Order of authority: hand-written table of known buildings → OSM tags → what that district is made of.
 */
import { SHEET } from '../../src/shared/sheets.ts';
import type { FacadeStyleId, RGB } from '../../src/shared/city-types.ts';
import { FacadeStyle as F } from '../../src/shared/city-types.ts';
import { rng } from '../../src/core/geo.ts';
import type { Tags } from './buildings-osm.ts';

export interface Look {
  style: FacadeStyleId;
  wall: RGB; glass: RGB; trim: RGB;
  floorH: number; groundH: number; bayW: number; balcony: number; use: number;
}

export const Use = { Office: 0, Home: 1, Hotel: 2, Retail: 3, Civic: 4, Other: 5 } as const;

// ---------------------------------------------------------------------------------------------------------- districts

export type Zone =
  | 'financial' | 'cityplace' | 'harbour' | 'southcore' | 'entertainment' | 'queenwest' | 'chinatown' | 'grange' | 'hospital'
  | 'civic' | 'yonge' | 'garden' | 'moss' | 'oldtown' | 'eastbay'
  /** Montréal: Old Montréal, and the rows of the Plateau and Milton-Parc. */ | 'vieux' | 'plateau';

const MTL = SHEET.id === 'montreal';

/** Montréal, along its own grid: Sherbrooke at z -480 to -540, De Maisonneuve at -310, Sainte-Catherine at -150, René-Lévesque at 90, Saint-Antoine at 330; Atwater at x -1550, Guy at -1060, Saint-Laurent at 900, Berri at 1580. */
function zoneMontreal(x: number, z: number): Zone {
  if (z > 340 && x > 330) return x > 1750 ? 'eastbay' : z > 860 ? 'harbour' : 'vieux';
  if (z > 400) return 'cityplace'; // Griffintown
  if (z < -490) return x > 90 ? 'plateau' : 'civic'; // the Golden Square Mile and McGill
  if (x > 1040) return 'queenwest'; // Quartier latin, the Village
  if (x > 640) return z > 70 ? 'chinatown' : 'entertainment';
  if (x < -1080) return 'grange'; // Shaughnessy Village
  return z < -70 ? 'yonge' : 'financial';
}

/** North of downtown, along its streets: Yonge at x 616, Church at 920, Bay at 390, Spadina at -800, Bloor at z 5, College at 1040. Brick houses around the university, offices and shops along Yonge, Bay and Bloor. */
function zoneNorth(x: number, z: number): Zone {
  if (z > 1050) return x > 930 ? 'garden' : x > 560 ? 'yonge' : x > 250 ? 'civic' : x > -260 ? 'hospital' : 'grange'; if (Math.abs(x - 616) < 75 && z > -330) return 'yonge';
  if (Math.abs(z - 5) < 75 && x > -330 && x < 960) return 'civic'; if (Math.abs(x - 390) < 90 && z > 0) return 'civic'; return z < -70 || x < 0 ? 'grange' : 'garden';
}
export function zoneOf(x: number, z: number): Zone {
  if (MTL) return zoneMontreal(x, z); if (SHEET.id === 'queenspark') return zoneNorth(x, z);
  if (z > 270) {
    if (x > 400) return 'eastbay';
    if (z > 655) return 'harbour';
    if (x < -640) return 'cityplace';
    return 'southcore';
  }
  if (z > -490) {
    if (x >= 470) return 'oldtown';
    if (x > -335) return 'financial';
    return 'entertainment';
  }
  if (z > -640 && x < -330) return 'queenwest';
  if (x < -900) return 'chinatown';
  if (x < -490) return 'grange';
  if (x < -110) return 'hospital';
  if (x < 265) return 'civic';
  if (x < 440) return 'yonge';
  if (x < 900) return z > -520 ? 'oldtown' : 'garden';
  return 'moss';
}

// ----------------------------------------------------------------------------------------------------------- palettes

type Swatch = readonly [RGB, number];
const S = (r: number, g: number, b: number, w = 1): Swatch => [[r, g, b], w];

/** Toronto brick: weathered orange-red from the Don Valley works, darker burgundy, and the pale "white" (buff) stock brick. */
const RED_BRICK = [S(138, 84, 66, 4), S(127, 74, 58, 3), S(149, 95, 75, 3), S(114, 68, 56, 2), S(157, 106, 85, 1.5), S(104, 63, 54, 1)];
/** The grey limestone that Old Montréal, the Golden Square Mile and the better fronts of the Plateau are built of. */
const GREYSTONE = [S(150, 148, 141, 4), S(138, 137, 132, 3), S(163, 160, 151, 3), S(126, 125, 121, 1.5), S(172, 166, 154, 1.2)];
const BUFF_BRICK = MTL ? [S(150, 122, 98, 2), S(132, 104, 84, 2), S(168, 142, 116, 1.5), S(148, 146, 139, 2)] : [S(176, 148, 112, 3), S(165, 137, 103, 3), S(189, 163, 127, 2), S(153, 130, 98, 1.5)];
const BROWN_BRICK = [S(106, 77, 61, 2), S(93, 67, 54, 1.5), S(121, 91, 71, 1.5)];
const PAINTED = [S(222, 218, 207, 3), S(203, 196, 180, 2), S(132, 134, 136, 2), S(64, 65, 69, 2), S(92, 108, 114, 1), S(74, 94, 84, 0.8), S(142, 82, 70, 0.8), S(184, 160, 112, 0.6), S(84, 104, 132, 0.6)];
const CONCRETE = [S(178, 171, 158, 3), S(188, 178, 160, 2), S(164, 160, 152, 2), S(196, 190, 178, 1.5), S(150, 140, 126, 1)];
const PRECAST = [S(206, 194, 172, 3), S(196, 180, 160, 2), S(214, 206, 190, 2), S(188, 166, 146, 1.2), S(180, 176, 168, 1.2)];
const LIMESTONE = MTL ? GREYSTONE : [S(206, 193, 166, 3), S(196, 182, 154, 2), S(213, 203, 180, 1.5), S(186, 174, 150, 1)];
const PALE_METAL = [S(222, 224, 223, 3), S(206, 210, 212, 2), S(188, 194, 198, 1.5)];
const DARK_METAL = [S(66, 69, 73, 3), S(48, 50, 54, 2), S(86, 82, 78, 1.5), S(96, 100, 104, 1.5)];
const PANELS = [S(208, 208, 203, 2), S(150, 152, 152, 2), S(78, 80, 83, 2.4), S(176, 160, 138, 1.2), S(122, 96, 78, 1), S(110, 116, 120, 1.4)];

/** Glass seen by day: Toronto's towers run from sea-green through grey-blue to bronze. */
const GLASS_OFFICE = [S(98, 122, 136, 3), S(84, 108, 118, 2.4), S(86, 116, 112, 2), S(112, 128, 138, 2), S(72, 94, 116, 1.6), S(92, 84, 72, 1)];
const GLASS_CONDO = [S(104, 132, 142, 3), S(96, 130, 130, 2.6), S(116, 136, 146, 2.4), S(82, 112, 128, 2), S(106, 138, 126, 1.4), S(90, 104, 116, 1.4)];
const GLASS_OLD = [S(62, 70, 74, 3), S(74, 80, 80, 2), S(54, 60, 66, 2), S(82, 82, 76, 1)];
const GLASS_BRONZE = [S(78, 64, 50, 2), S(88, 76, 62, 2), S(66, 60, 54, 1)];
const TRIM_STONE = MTL ? [S(178, 174, 164, 3), S(160, 157, 149, 2), S(204, 200, 188, 2)] : [S(208, 198, 176, 3), S(190, 178, 156, 2), S(222, 216, 202, 2)];
const TRIM_WOOD = [S(226, 220, 206, 3), S(58, 60, 60, 2), S(88, 62, 48, 1), S(66, 88, 78, 1), S(120, 48, 42, 0.8), S(72, 84, 104, 0.6)];

type Rand = () => number;
function pick(list: readonly Swatch[], r: Rand, jitter = 7): RGB {
  let t = r() * list.reduce((a, s) => a + s[1], 0);
  let c = list[0]![0];
  for (const [rgb, w] of list) if ((t -= w) <= 0) { c = rgb; break; }
  const l = 1 + ((r() - 0.5) * 2 * jitter) / 130; // brightness varies, hue and saturation hardly at all
  return c.map((v) => clamp8(v * l + (r() - 0.5) * jitter * 0.4)) as RGB;
}
const clamp8 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const range = (r: Rand, a: number, b: number) => a + (b - a) * r();

// -------------------------------------------------------------------------------------------------------- archetypes

/** What a building is, before colours are drawn. */
export type Arch =
  | 'office_glass' | 'office_stone' | 'office_bronze' | 'condo_glass' | 'condo_brick' | 'condo_precast' | 'slab' | 'hotel' | 'victorian'
  | 'warehouse' | 'classic' | 'greystone' | 'plex' | 'house' | 'blank' | 'podium' | 'campus' | 'church' | 'garage' | 'kiosk' | 'parkade' | 'mid_brick';

const make: Record<Arch, (r: Rand) => Look> = {
  office_glass: (r) => ({ style: F.GlassCurtain, wall: pick(r() < 0.6 ? PALE_METAL : DARK_METAL, r), glass: pick(GLASS_OFFICE, r), trim: pick(r() < 0.6 ? PALE_METAL : DARK_METAL, r), floorH: 3.95, groundH: 7, bayW: 1.5, balcony: 0, use: 0 }),
  office_stone: (r) => ({ style: F.StoneGrid, wall: pick(PRECAST, r), glass: pick(r() < 0.7 ? GLASS_OLD : GLASS_BRONZE, r), trim: pick(DARK_METAL, r), floorH: 3.8, groundH: 5.6, bayW: range(r, 2.6, 3.4), balcony: 0, use: 0 }),
  office_bronze: (r) => ({ style: F.GlassCurtain, wall: pick(BROWN_BRICK, r), glass: pick(GLASS_BRONZE, r), trim: pick(DARK_METAL, r), floorH: 3.8, groundH: 5.6, bayW: 1.5, balcony: 0, use: 0 }),
  condo_glass: (r) => ({ style: F.GlassCondo, wall: pick(PALE_METAL, r), glass: pick(GLASS_CONDO, r), trim: pick(r() < 0.55 ? PALE_METAL : DARK_METAL, r), floorH: 2.95, groundH: 5, bayW: range(r, 2.7, 3.5), balcony: range(r, 0.35, 0.8), use: 1 }),
  condo_brick: (r) => ({ style: F.StoneGrid, wall: pick(r() < 0.6 ? RED_BRICK : BUFF_BRICK, r), glass: pick(GLASS_OLD, r), trim: pick(TRIM_STONE, r), floorH: 2.95, groundH: 4.4, bayW: range(r, 3.2, 4.2), balcony: range(r, 0.15, 0.45), use: 1 }),
  condo_precast: (r) => ({ style: F.ConcreteSlab, wall: pick(PRECAST, r), glass: pick(GLASS_OLD, r), trim: pick(TRIM_STONE, r), floorH: 2.9, groundH: 4.6, bayW: range(r, 3, 4), balcony: range(r, 0.2, 0.5), use: 1 }),
  slab: (r) => ({ style: F.ConcreteSlab, wall: pick(CONCRETE, r), glass: pick(GLASS_OLD, r), trim: pick(CONCRETE, r), floorH: 2.75, groundH: 3.8, bayW: range(r, 3, 3.8), balcony: range(r, 0.45, 0.8), use: 1 }),
  hotel: (r) => ({ style: F.ConcreteSlab, wall: pick(PRECAST, r), glass: pick(GLASS_OLD, r), trim: pick(CONCRETE, r), floorH: 2.9, groundH: 5.2, bayW: range(r, 3.4, 4.2), balcony: 0, use: 2 }),
  victorian: (r) => {
    const t = r(), wall = pick(t < 0.48 ? RED_BRICK : t < 0.7 ? BUFF_BRICK : PAINTED, r);
    return { style: F.BrickVictorian, wall, glass: pick(GLASS_OLD, r), trim: pick(r() < 0.5 ? TRIM_STONE : TRIM_WOOD, r), floorH: range(r, 3.4, 3.8), groundH: range(r, 3.9, 4.4), bayW: range(r, 1.7, 2.4), balcony: 0, use: 3 };
  },
  warehouse: (r) => ({ style: F.BrickWarehouse, wall: pick(r() < 0.62 ? RED_BRICK : r() < 0.6 ? BUFF_BRICK : BROWN_BRICK, r), glass: pick(GLASS_OLD, r), trim: pick(r() < 0.6 ? TRIM_STONE : DARK_METAL, r), floorH: range(r, 3.8, 4.2), groundH: 4.6, bayW: range(r, 3.6, 4.8), balcony: 0, use: 0 }),
  classic: (r) => ({ style: F.LimestoneClassic, wall: pick(LIMESTONE, r), glass: pick(GLASS_OLD, r), trim: pick(TRIM_STONE, r), floorH: 3.8, groundH: 6, bayW: range(r, 2.4, 3.2), balcony: 0, use: 0 }),
  // Old Montréal: grey ashlar, tall windows close together, four to six storeys over a shop
  greystone: (r) => ({ style: r() < 0.72 ? F.LimestoneClassic : F.BrickWarehouse, wall: pick(r() < 0.86 ? GREYSTONE : RED_BRICK, r), glass: pick(GLASS_OLD, r), trim: pick(TRIM_STONE, r), floorH: range(r, 3.5, 4), groundH: range(r, 4.2, 4.9), bayW: range(r, 2, 2.8), balcony: 0, use: r() < 0.5 ? 3 : 0 }),
  // the row houses with a flat on every floor
  plex: (r) => { const t = r(); return { style: F.BrickHouse, wall: pick(t < 0.46 ? RED_BRICK : t < 0.66 ? BROWN_BRICK : t < 0.92 ? GREYSTONE : PAINTED, r), glass: pick(GLASS_OLD, r), trim: pick(TRIM_WOOD, r), floorH: 3.15, groundH: 3.5, bayW: range(r, 1.9, 2.5), balcony: 0, use: 1 }; },
  house: (r) => {
    const t = r(), wall = pick(t < 0.66 ? RED_BRICK : t < 0.8 ? BUFF_BRICK : PAINTED, r);
    return { style: F.BrickHouse, wall, glass: pick(GLASS_OLD, r), trim: pick(TRIM_WOOD, r), floorH: 3, groundH: 3.2, bayW: range(r, 1.9, 2.6), balcony: 0, use: 1 };
  },
  blank: (r) => ({ style: F.Blank, wall: pick(r() < 0.5 ? CONCRETE : PANELS, r), glass: pick(GLASS_OLD, r), trim: pick(DARK_METAL, r), floorH: 3.6, groundH: 4, bayW: 6, balcony: 0, use: 5 }),
  podium: (r) => ({ style: F.ModernPodium, wall: pick(PANELS, r), glass: pick(GLASS_CONDO, r), trim: pick(DARK_METAL, r), floorH: 4, groundH: 5, bayW: range(r, 2.6, 4), balcony: 0, use: 3 }),
  campus: (r) => ({ style: r() < 0.55 ? F.ConcreteSlab : F.ModernPodium, wall: pick(r() < 0.5 ? BUFF_BRICK : CONCRETE, r), glass: pick(GLASS_OLD, r), trim: pick(DARK_METAL, r), floorH: 3.9, groundH: 4.4, bayW: range(r, 2.6, 3.6), balcony: 0, use: 4 }),
  church: (r) => ({ style: F.LimestoneClassic, wall: pick(r() < 0.6 ? BUFF_BRICK : RED_BRICK, r), glass: [70, 62, 78], trim: pick(TRIM_STONE, r), floorH: 7, groundH: 7, bayW: 4.4, balcony: 0, use: 4 }),
  // subway entrances, ticket booths, pavilions in a square
  kiosk: (r) => ({ style: F.ModernPodium, wall: pick(r() < 0.6 ? PALE_METAL : DARK_METAL, r), glass: pick(GLASS_CONDO, r), trim: pick(DARK_METAL, r), floorH: 3.4, groundH: 3.2, bayW: 2.2, balcony: 0, use: 5 }),
  // open decks: concrete bands with dark, unglazed gaps
  parkade: (r) => ({ style: F.ConcreteSlab, wall: pick(r() < 0.62 ? CONCRETE : r() < 0.5 ? BROWN_BRICK : BUFF_BRICK, r), glass: [36, 38, 40], trim: pick(DARK_METAL, r), floorH: 3, groundH: 3.4, bayW: range(r, 5.4, 7.2), balcony: 0, use: 5 }),
  garage: (r) => ({ style: F.Blank, wall: pick(r() < 0.5 ? BUFF_BRICK : CONCRETE, r), glass: pick(GLASS_OLD, r), trim: pick(DARK_METAL, r), floorH: 3, groundH: 3, bayW: 3, balcony: 0, use: 5 }),
  mid_brick: (r) => ({ style: F.StoneGrid, wall: pick(r() < 0.55 ? RED_BRICK : BUFF_BRICK, r), glass: pick(GLASS_OLD, r), trim: pick(TRIM_STONE, r), floorH: 3.1, groundH: 4.2, bayW: range(r, 2.8, 3.6), balcony: range(r, 0, 0.3), use: 1 }),
};

export interface Site {
  tags: Tags; part: Tags;
  /** Height of the whole building, footprint area of the whole building. */ h: number; area: number;
  x: number; z: number; zone: Zone; seed: number;
  /** Faces a shopping street. */ retail: boolean;
  /** Longest side over shortest side of the footprint. */ slender: number;
}

const has = (v: string | undefined, re: RegExp) => !!v && re.test(v);

export function archetype(s: Site, r: Rand): Arch {
  const t = s.tags, b = t.building ?? '', h = s.h, year = Number.parseInt((t.start_date ?? '').replace(/[^\d]/g, ''), 10) || 0;
  const brick = has(t['building:material'] ?? s.part['building:material'], /brick/), glassy = has(t['building:material'] ?? s.part['building:material'], /glass/), stone = has(t['building:material'] ?? s.part['building:material'], /stone/);
  if (/^(church|cathedral|chapel|synagogue|temple|mosque)$/.test(b) || (t.amenity === 'place_of_worship' && h < 30)) return 'church';
  if (/^(garage|garages|shed|carport|hut|roof|toilets|service|greenhouse)$/.test(b) || (h < 5 && s.area < 90)) return /yonge|civic|financial|southcore|harbour|cityplace/.test(s.zone) && b !== 'garage' && b !== 'shed' && s.area > 12 && h > 2.6 ? 'kiosk' : 'garage';
  if (!b && h < 9 && s.area < 140 && /yonge|civic|financial|southcore|harbour|cityplace/.test(s.zone)) return 'kiosk';
  if (b === 'parking' || t.amenity === 'parking') return h > 5 ? 'parkade' : 'blank';
  if (s.zone === 'vieux' && !glassy && h > 6 && h < 48 && !/^(industrial|parking)$/.test(b)) return h > 34 && r() < 0.4 ? 'office_stone' : 'greystone';
  if (s.zone === 'plateau' && !glassy && h < 14.5 && s.area < 900 && !/^(school|university|college|hospital|industrial)$/.test(b)) return s.retail && h > 6 ? 'victorian' : 'plex';
  if (/^(house|semidetached_house|terrace|detached|rectory)$/.test(b)) return s.retail && h > 6 ? 'victorian' : 'house';
  if (/^(industrial|warehouse|hangar|transformer_tower)$/.test(b)) return h > 12 && !has(t['building:material'], /metal|steel/) ? 'warehouse' : brick ? 'mid_brick' : 'blank';
  if (/^(school|university|college|hospital|dormitory|public|civic|government)$/.test(b) || /^(hospital|university|school|college|library|community_centre|courthouse)$/.test(t.amenity ?? '')) {
    if (glassy) return h > 45 ? 'office_glass' : 'podium';
    if (stone) return 'classic';
    if (h > 45) return b === 'dormitory' ? 'slab' : r() < 0.5 ? 'office_stone' : 'campus';
    return brick && h < 20 ? 'mid_brick' : 'campus';
  }
  if (b === 'hotel' || t.tourism === 'hotel') return h > 90 && (glassy || r() < 0.4) ? 'condo_glass' : h < 28 && brick ? 'warehouse' : 'hotel';
  if (/^(apartments|residential)$/.test(b)) {
    if (h < 11) return s.retail ? 'victorian' : brick || r() < 0.7 ? 'house' : 'mid_brick';
    if (h < 26) return brick ? 'mid_brick' : s.zone === 'entertainment' || s.zone === 'eastbay' ? (r() < 0.6 ? 'podium' : 'condo_brick') : r() < 0.6 ? 'mid_brick' : 'condo_precast';
    if (h < 50) return brick ? 'condo_brick' : s.zone === 'oldtown' || s.zone === 'garden' || s.zone === 'moss' ? (r() < 0.55 ? 'condo_brick' : 'slab') : r() < 0.5 ? 'condo_glass' : 'condo_precast';
    if (year && year < 1985) return 'slab';
    if (h < 78 && /moss|garden|grange|hospital|chinatown/.test(s.zone) && !glassy) return r() < 0.6 ? 'slab' : 'condo_precast';
    return 'condo_glass';
  }
  if (/^(office|commercial)$/.test(b) || t.office) {
    if (h > 60) return glassy || (year && year > 1995) ? 'office_glass' : stone ? 'office_stone' : r() < 0.5 ? 'office_glass' : 'office_stone';
    if (stone) return 'classic';
    if (brick) return h > 11 ? 'warehouse' : 'victorian';
    if (h > 26) return s.zone === 'financial' ? (r() < 0.6 ? 'office_stone' : 'office_bronze') : r() < 0.5 ? 'office_stone' : 'office_glass';
    if (h > 12) return /entertainment|queenwest|chinatown/.test(s.zone) ? 'warehouse' : r() < 0.5 ? 'office_stone' : 'podium';
    return s.retail ? 'victorian' : 'podium';
  }
  if (b === 'retail') return h < 15 && s.area < 900 ? 'victorian' : 'podium';
  if (/^(train_station|transportation|stadium|conservatory)$/.test(b)) return 'podium';
  // building=yes or unmapped: let the district decide
  if (glassy) return h > 40 ? (/financial|southcore/.test(s.zone) ? 'office_glass' : 'condo_glass') : 'podium';
  if (stone) return 'classic';
  if (brick) return h > 40 ? 'condo_brick' : h > 11.5 && s.area > 260 ? 'warehouse' : s.retail ? 'victorian' : 'house';
  if (h < 15.5) {
    if (/financial|southcore|harbour|cityplace|eastbay/.test(s.zone)) return s.area < 60 ? 'garage' : s.area > 1500 ? (s.retail || r() < 0.5 ? 'podium' : 'blank') : r() < 0.8 ? 'podium' : 'office_stone';
    if (s.area > 1500) return s.retail || r() < 0.5 ? 'podium' : 'blank';
    if (s.retail) return 'victorian';
    if (/chinatown|grange|moss|garden|queenwest|plateau/.test(s.zone) || (MTL && s.zone === 'civic')) return s.area < 420 ? (MTL ? (s.zone === 'civic' ? 'greystone' : 'plex') : 'house') : 'mid_brick';
    return h > 9 ? (r() < 0.65 ? 'warehouse' : 'podium') : r() < 0.6 ? 'victorian' : 'podium';
  }
  if (h < 45) {
    if (/entertainment|queenwest|oldtown|chinatown/.test(s.zone)) return h < 32 && s.area > 300 && r() < 0.72 ? 'warehouse' : r() < 0.5 ? 'condo_brick' : h > 30 ? 'condo_glass' : 'podium';
    if (/financial|civic|yonge/.test(s.zone)) return r() < 0.45 ? 'classic' : 'office_stone';
    if (/moss|garden|grange|hospital|plateau/.test(s.zone)) return r() < 0.5 ? 'mid_brick' : 'slab';
    return r() < 0.5 ? 'condo_brick' : 'podium';
  }
  if (/financial/.test(s.zone)) return r() < 0.55 ? 'office_glass' : 'office_stone';
  if (/moss|garden|hospital|plateau/.test(s.zone) && h < 75) return 'slab';
  return 'condo_glass';
}

const NAMED: Record<string, RGB> = {
  red: [138, 82, 64], brown: [106, 78, 61], white: [226, 224, 216], beige: [196, 180, 150], black: [38, 38, 40], grey: [142, 142, 140], gray: [142, 142, 140], lightgrey: [196, 197, 196], darkgrey: [88, 89, 90], orange: [162, 110, 82], yellow: [186, 160, 116], maroon: [102, 56, 50], green: [82, 108, 92], blue: [84, 112, 146], cream: [222, 210, 182], silver: [190, 194, 196], ivory: [224, 218, 200], olive: [128, 122, 90], tan: [202, 178, 142],
};
export function parseColour(v: string | undefined): RGB | null {
  if (!v) return null;
  const m = /^#?([0-9a-f]{6})$/i.exec(v.trim());
  if (m) { const n = parseInt(m[1]!, 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
  return NAMED[v.trim().toLowerCase().replace(/[ _-]/g, '')] ?? null;
}

/** Mapped colours are often pure screen colours; pull them towards something a wall can be. */
function believable(c: RGB): RGB {
  const l = (c[0] + c[1] + c[2]) / 3, k = 0.62, d = c.map((v) => Math.max(26, Math.min(232, l + (v - l) * k)));
  const top = Math.max(...d), vivid = (top - Math.min(...d)) / top, f = vivid > 0.5 ? 0.5 / vivid : 1;
  return d.map((v) => clamp8(top - (top - v) * f)) as RGB;
}

/** Full look for a building; `force` overrules what the tags and the district suggest. */
export function lookFor(s: Site, force?: Arch): Look {
  const r = rng(s.seed * 7919 + 13), look = make[force ?? archetype(s, r)](r);
  if (look.style === F.ModernPodium && s.h > 40) look.style = F.ConcreteSlab; // shopfront glazing stops looking right on a tower
  const mat = s.part['building:material'] ?? s.tags['building:material'], col = parseColour(s.part['building:colour'] ?? s.tags['building:colour']);
  if (col) {
    const c = believable(col);
    if (mat === 'glass' || look.style === F.GlassCurtain || look.style === F.GlassCondo) { if (mat === 'glass') look.glass = c.map((v, i) => clamp8(v * 0.5 + look.glass[i]! * 0.5)) as RGB; } else look.wall = c;
  }
  const levels = Number(s.tags['building:levels']);
  if (levels > 1 && s.h > 6) {
    const f = (s.h - look.groundH) / Math.max(1, levels - 1);
    if (f > 2.5 && f < 5.2) look.floorH = Math.round(f * 100) / 100;
  }
  return look;
}

/** Podium under a condo or office tower: usually its own material. */
export function podiumLook(tower: Look, seed: number, h: number): Look {
  const r = rng(seed * 31 + 5);
  if (h < 4) return tower;
  if (tower.style === F.GlassCondo) {
    const t = r();
    const p = make[t < 0.62 ? 'podium' : t < 0.84 ? 'condo_brick' : 'warehouse'](r);
    return { ...p, use: tower.use, floorH: Math.min(p.floorH, 3.6), balcony: 0 };
  }
  return { ...tower, balcony: 0 };
}

/** Things that hang in the air: a thin roof is plain concrete or steel, a corridor between two towers is glazed. */
export function floatLook(body: Look, seed: number, thick: number, area: number): Look {
  const r = rng(seed * 13 + 7);
  if (thick < 2.6) return { ...body, style: F.Blank, wall: pick(r() < 0.6 ? CONCRETE : PALE_METAL, r), trim: pick(DARK_METAL, r), floorH: 3, groundH: 3, bayW: 6, balcony: 0, use: 5 };
  if (area < 900 && thick < 9) return { ...body, style: F.ModernPodium, wall: pick(PALE_METAL, r), glass: pick(GLASS_OFFICE, r), trim: pick(DARK_METAL, r), floorH: Math.max(2.8, Math.min(4.4, thick)), groundH: 3, bayW: 2, balcony: 0, use: 5 };
  return body;
}

export function mechanicalLook(body: Look, seed: number): Look {
  const r = rng(seed * 17 + 3);
  return { ...body, style: F.Mechanical, wall: body.style === F.BrickVictorian || body.style === F.BrickWarehouse || body.style === F.BrickHouse ? pick(CONCRETE, r) : body.wall.map((v) => clamp8(v * 0.86)) as RGB, trim: pick(DARK_METAL, r), floorH: 3.6, groundH: 3.6, bayW: 2.4, balcony: 0, use: 5 };
}
