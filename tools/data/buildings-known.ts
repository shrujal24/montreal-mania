/**
 * Buildings a Torontonian would recognise, described by hand: cladding, glass, module sizes and official roof heights.
 * Keys are OpenStreetMap ids. SPOTS catch new towers that the map still shows as the old house on their lot.
 */
import type { RGB } from '../../src/shared/city-types.ts';
import { RoofKind } from '../../src/shared/city-types.ts';
import type { Arch, Look } from './buildings-style.ts';
import { downtown } from '../../src/shared/sheets.ts';
import { MONTREAL_KNOWN } from '../montreal/known.ts';

export interface Known {
  ids: string[];
  name?: string;
  /** What the main volume is made of. */ arch: Arch;
  look?: Partial<Look>;
  /** Official height of the main roof; the upper storeys of the 3-D model are shifted to meet it. */ h?: number;
  /** Parts lower than `below` metres are something else (heritage base, retail podium). */ low?: { below: number; arch: Arch; look?: Partial<Look> };
  roof?: number;
}
type More = Partial<Omit<Known, 'ids' | 'arch'>>;

const c = (r: number, g: number, b: number): RGB => [r, g, b];
const k = (ids: string, arch: Arch, wall?: RGB, glass?: RGB, trim?: RGB, more: More = {}): Known => ({
  ids: ids.split(' '), arch, ...more, look: { ...(wall ? { wall } : {}), ...(glass ? { glass } : {}), ...(trim ? { trim } : {}), ...more.look },
});

// cladding that turns up again and again
const PALE = c(214, 216, 214), WHITE = c(232, 234, 232), STEEL = c(190, 196, 199), BLACK = c(27, 27, 29), BRONZE = c(60, 47, 35);
const mies = (ids: string, h: number, name?: string) => k(ids, 'office_glass', BLACK, BRONZE, c(20, 20, 22), { h, ...(name ? { name } : {}), look: { style: 2, floorH: 3.9, groundH: 8.6, bayW: 1.52 } });
const gold = (ids: string, h: number) => k(ids, 'office_glass', c(170, 130, 60), c(206, 160, 76), c(142, 106, 48), { h, look: { style: 5, floorH: 3.9, groundH: 9, bayW: 1.6 } });
const curtain = (ids: string, glass: RGB, more: More = {}, wall: RGB = PALE, trim: RGB = STEEL) => k(ids, 'office_glass', wall, glass, trim, { ...more, look: { floorH: 4, groundH: 8, bayW: 1.5, ...more.look } });
const condo = (ids: string, glass: RGB, balcony: number, more: More = {}, wall: RGB = c(218, 221, 220), trim: RGB = PALE) => k(ids, 'condo_glass', wall, glass, trim, { ...more, look: { balcony, ...more.look } });
/** Civic, theatre and hall interiors have tall storeys. */
const hall = (floorH: number, groundH: number, bayW: number, use = 4): More => ({ look: { use, floorH, groundH, bayW } });

const TABLE: Known[] = [
  // ------------------------------------------------------------------------------------------------ Financial District
  k('w27767627', 'office_stone', c(239, 239, 235), c(60, 68, 74), c(224, 226, 224), { h: 298, look: { floorH: 4.05, groundH: 10, bayW: 3 } }),
  k('w27767636', 'office_stone', c(214, 210, 200), c(72, 86, 94), c(196, 196, 190), { h: 146, look: { floorH: 3.95, groundH: 8, bayW: 3 } }),
  k('w366234303', 'office_stone', c(126, 62, 50), c(48, 38, 38), c(98, 48, 40), { h: 275, look: { style: 4, floorH: 3.98, groundH: 8, bayW: 2.4 } }),
  k('w43417401', 'classic', c(208, 196, 168), undefined, undefined, { h: 115, name: 'Bank of Nova Scotia Building' }),
  k('w27767628', 'office_stone', c(190, 197, 200), c(66, 74, 80), c(208, 212, 214), { h: 239, look: { floorH: 4.1, groundH: 9, bayW: 2.9 } }),
  k('w43417400', 'classic', c(199, 183, 150), undefined, c(176, 160, 128), { h: 145, look: { floorH: 3.9, groundH: 8, bayW: 2.6 } }),
  k('w142739261 w111661581 w350190676 w142739260 w142739262 w142739263', 'office_stone', c(196, 197, 192), c(72, 80, 84), STEEL, { look: { floorH: 4, bayW: 2.9 } }),
  mies('w141693728', 222.9), mies('w141693739', 182.9), mies('w27767631', 153.6), mies('w27767634', 128), mies('w141693951', 133.2),
  k('w110166031', 'office_glass', BLACK, BRONZE, c(20, 20, 22), { name: 'TD Banking Pavilion', look: { style: 2, floorH: 7.6, groundH: 7.6, bayW: 3.04 } }),
  k('w350196835', 'office_glass', BLACK, BRONZE, c(20, 20, 22), { look: { style: 2, floorH: 4.6, groundH: 4.6, bayW: 1.52, use: 3 } }),
  gold('w27767625', 180), gold('w27767624', 114), k('w151519194', 'office_glass', c(170, 130, 60), c(196, 158, 88), c(142, 106, 48), { name: 'Royal Bank Plaza', look: { style: 5, floorH: 5, groundH: 9, bayW: 2.4 } }),
  k('w34111207', 'office_stone', c(207, 202, 193), c(82, 108, 114), c(178, 184, 182), { h: 227, look: { floorH: 4, groundH: 9, bayW: 3 } }),
  k('w286525278', 'office_stone', c(200, 186, 172), c(84, 106, 112), c(180, 184, 182), { h: 207, name: 'Bay Wellington Tower', look: { floorH: 3.95, groundH: 9, bayW: 3 }, low: { below: 32, arch: 'office_stone', look: { wall: c(204, 192, 176) } } }),
  k('w62255416', 'classic', c(203, 187, 152), undefined, undefined, hall(7, 7.5, 4)),
  // granite, glass and the pale bank fronts kept around the galleria
  k('w34111206', 'podium', c(198, 184, 168), c(104, 124, 122), c(196, 200, 198), hall(4.4, 7, 3, 3)),
  k('w366222382 w61429747', 'podium', c(232, 233, 230), c(98, 112, 118), STEEL, { ...hall(4.6, 6.5, 3, 3), name: 'First Canadian Place' }),
  curtain('w25108215', c(120, 144, 156), { h: 218 }), curtain('w300884213', c(122, 146, 156), { h: 196 }), curtain('w176969075', c(114, 136, 148), { h: 140 }),
  curtain('w367347131', c(104, 126, 142), { h: 188, low: { below: 45, arch: 'classic', look: { wall: c(202, 190, 164) } } }),
  curtain('w680567507', c(110, 140, 156), { h: 241.4, name: 'CIBC Square (81 Bay)' }), curtain('w1551442415', c(110, 140, 156), { h: 241, name: 'CIBC Square (141 Bay)' }),
  curtain('w686163960', c(106, 132, 148), { h: 240 }), curtain('w44076453', c(116, 140, 152), { h: 185 }),
  curtain('w44076451', c(124, 152, 166), { h: 210, look: { use: 2, floorH: 3.6, balcony: 0.08 } }),
  curtain('w25491342', c(88, 120, 138), { h: 214, look: { use: 2, floorH: 3.2, balcony: 0.15 } }, c(120, 136, 146)),
  curtain('w25108216', c(92, 106, 114), { look: { use: 2, floorH: 3.9 }, low: { below: 40, arch: 'classic', look: { wall: c(196, 186, 168) } } }, c(178, 172, 162)),
  k('w43054561', 'office_stone', c(201, 190, 166), c(80, 88, 92), c(184, 172, 148), { h: 176, look: { use: 2, floorH: 3.35, groundH: 9, bayW: 2.4 } }),
  curtain('w27767637 w179222093 w179222094', c(66, 94, 128), {}, c(78, 100, 126), c(118, 132, 146)),
  k('w32742066', 'office_stone', c(200, 190, 180), c(104, 128, 142), c(184, 188, 188), { h: 148 }),
  k('w96144517', 'office_stone', c(207, 199, 187), c(92, 112, 124), c(186, 184, 178), { name: 'Metro Hall' }),
  k('w27767635', 'office_stone', c(168, 134, 120), c(86, 80, 78), undefined, { name: '121 King Street West' }),
  k('w27767633', 'office_glass', c(150, 146, 140), c(92, 108, 116)), k('w141693952', 'office_bronze'), k('w27767632', 'classic', c(202, 186, 154)),
  k('w951835034', 'classic', c(209, 194, 164)), k('w43417475', 'office_stone', c(196, 188, 174)), k('w27767639', 'office_stone', c(200, 190, 172), c(84, 78, 70), undefined, { h: 137 }),
  k('w61698598', 'office_stone', c(198, 177, 159), c(86, 104, 104)),
  // telephone exchange: tall storeys, narrow windows, buff brick
  k('w142432172 w951868037', 'office_stone', c(178, 156, 124), c(62, 60, 56), undefined, { look: { floorH: 4.7, bayW: 3.4, use: 5 } }),
  condo('w62255451', c(88, 100, 110), 0.4, { h: 157, low: { below: 24, arch: 'warehouse', look: { wall: c(158, 126, 98) } } }, c(74, 78, 82), c(60, 64, 68)),
  k('w62058576', 'classic', c(211, 199, 172)), k('w137923156', 'classic', c(224, 217, 200), undefined, c(206, 198, 180)), k('w137923159', 'classic', c(168, 134, 108), undefined, c(202, 184, 156)),
  k('w27767648', 'office_stone', c(174, 154, 144), c(80, 84, 88), undefined, { h: 129 }), k('w62057334', 'classic', c(188, 162, 124)), k('w41949966', 'classic', c(172, 162, 148)), k('w117236058', 'classic', c(176, 172, 162)),
  k('w41949957', 'office_stone', c(152, 144, 134), c(68, 70, 72)), k('w41949958', 'office_stone', c(198, 192, 182), c(88, 102, 110), undefined, { h: 120 }),
  k('w34587440', 'office_stone', c(198, 184, 160), c(64, 60, 56), undefined, { h: 144 }), k('w31728272', 'classic', c(209, 195, 164), undefined, undefined, { name: 'Simpson’s Department Store', look: { use: 3, floorH: 4.6, groundH: 6, bayW: 3.6 } }),
  k('w34551654', 'office_glass', c(188, 192, 192), c(96, 118, 128)), k('w31728090', 'classic', c(205, 193, 167), undefined, undefined, { look: { use: 4, bayW: 3 } }),
  k('w177980861', 'classic', c(146, 92, 74)), k('w32740772', 'mid_brick', c(142, 86, 68), undefined, c(214, 204, 184), { look: { use: 5, balcony: 0 } }),
  k('w31728160', 'classic', c(205, 189, 154), undefined, c(120, 144, 130), { look: { use: 2, floorH: 3.35, groundH: 8, bayW: 2.8 } }),
  k('w14744491', 'classic', c(202, 190, 162), undefined, undefined, hall(6.4, 8, 4.2)),
  // ------------------------------------------------------------------------------------------------ Queen & University
  k('w27767640', 'hotel', c(199, 191, 177), c(68, 74, 78)), k('w219070851 w367653677', 'hotel', c(172, 163, 150), c(66, 68, 70), undefined, { name: 'Sheraton Centre' }),
  k('w6694663', 'podium', c(68, 61, 58), c(122, 140, 146), c(60, 62, 64), hall(5, 7, 3)), k('w34121572', 'classic', c(207, 197, 173), undefined, undefined, { look: { bayW: 2.6 } }),
  k('r37964', 'classic', c(192, 170, 132), undefined, c(218, 208, 184), hall(5, 5, 3.4)), k('w27778549', 'house', c(142, 84, 68), undefined, c(228, 224, 212), { look: { use: 4 }, roof: RoofKind.Hip }),
  k('w58466567', 'classic', c(196, 188, 172), undefined, undefined, { look: { use: 4 } }), k('w25485823', 'campus', c(190, 180, 162), undefined, undefined, { look: { style: 6 } }),
  k('r3116', 'classic', c(150, 114, 90), undefined, c(128, 92, 74), hall(5.2, 5.6, 3)),
  k('w198500761', 'slab', c(208, 204, 194), c(98, 112, 120), c(214, 211, 203), { look: { use: 4, balcony: 0, floorH: 3.7, groundH: 7 } }),
  curtain('w1100719635', c(144, 160, 168), { look: { use: 4 } }, c(216, 216, 212)), curtain('w61759778', c(82, 112, 136), { h: 207, name: '488 University' }), k('w35024029', 'office_stone', c(188, 176, 158)),
  k('w61760417 w240835896', 'office_glass', c(140, 150, 156), c(84, 108, 122)), k('w60304156', 'office_stone', c(186, 172, 150)), k('w61760592', 'office_stone', c(150, 140, 130)),
  k('w24589772', 'office_glass', c(214, 217, 215), c(126, 152, 162), PALE, { look: { use: 4, floorH: 4.4 } }), k('w979832994', 'office_glass', c(206, 210, 210), c(132, 156, 166), undefined, { look: { use: 4, floorH: 4.3 } }),
  k('w43809864', 'campus', c(146, 114, 94), undefined, undefined, { look: { style: 6, floorH: 4 } }),
  k('w12906778', 'slab', c(190, 176, 152)), k('w27778689', 'hotel', c(206, 196, 176)), k('w25823475 w10443759', 'podium', c(168, 160, 150), c(104, 120, 126), undefined, { look: { use: 0 } }),
  // ---------------------------------------------------------------------------------------------------- Yonge & Dundas
  k('w4321312', 'podium', c(200, 198, 192), c(122, 142, 150), c(78, 80, 84), hall(5.2, 6, 4, 3)),
  // tan brick with stone trim, of the thirties
  k('w23447424', 'classic', c(198, 172, 134), undefined, undefined, { look: { floorH: 3.9, bayW: 2.9 } }),
  condo('w104934501', c(102, 120, 130), 0.85, { h: 207 }, WHITE, WHITE), k('w62004062', 'classic', c(132, 78, 64), undefined, c(168, 122, 98), hall(5, 5, 3.4)),
  k('w178090074', 'classic', c(140, 86, 68), undefined, c(112, 66, 54), { look: { floorH: 4.3, groundH: 5.2, bayW: 2.6 } }), k('w217672218', 'victorian', c(144, 84, 66), undefined, c(214, 200, 172), { look: { use: 0 } }),
  k('w104934500', 'classic', c(200, 186, 156), undefined, undefined, { look: { floorH: 5, groundH: 7 } }), k('w127288088', 'classic', c(190, 174, 144), undefined, undefined, { look: { use: 5, floorH: 5 } }),
  k('w366547307', 'podium', c(60, 62, 66), c(98, 110, 116), c(50, 52, 56), { look: { floorH: 5.5, groundH: 6, use: 3 } }), k('w27778593', 'office_glass', c(152, 150, 144), c(86, 104, 112), undefined, { look: { floorH: 4, groundH: 5 } }),
  k('w298926536', 'office_glass', c(214, 224, 228), c(160, 190, 200), c(224, 230, 232), { look: { use: 4, floorH: 4.4 } }), k('w23447362 w23447369 w23447384', 'campus', c(170, 162, 149), undefined, undefined, { look: { style: 6 } }),
  k('w23447476 w20061267 w23447478 w23447474', 'mid_brick', c(178, 156, 122), undefined, c(212, 204, 184), { look: { use: 4, balcony: 0, floorH: 4, bayW: 3 } }), k('w23448194', 'office_glass', c(222, 224, 222), c(112, 130, 138), WHITE, { look: { use: 4 } }),
  k('w61014077', 'warehouse', c(190, 170, 138), undefined, undefined, { look: { use: 1 } }),
  condo('w261802899', c(80, 110, 132), 0.45, { h: 272, low: { below: 40, arch: 'podium', look: { wall: c(196, 200, 202), glass: c(96, 122, 138) } } }), k('w27778414', 'hotel', c(196, 176, 146)),
  condo('w24589759', c(64, 72, 78), 0.4, {}, c(60, 62, 66), c(48, 50, 54)), condo('w35159806', c(108, 124, 132), 0.5),
  // ---------------------------------------------------------------------------------- Church Street and Garden District
  k('w34007361', 'church', c(186, 164, 128), undefined, c(212, 204, 184)), k('w43808581', 'church', c(190, 168, 128), undefined, c(150, 160, 150)), k('w35154281', 'church', c(184, 158, 116), undefined, c(214, 206, 186)),
  k('w34545830', 'church', c(182, 156, 116)), k('w43812164', 'church', c(170, 156, 132)), k('w43806427', 'church', c(150, 146, 138)), k('w43808601', 'church', c(144, 110, 94)), k('w88172341', 'campus', c(160, 116, 94), undefined, undefined, { look: { style: 6 } }),
  k('w156242947', 'mid_brick', c(138, 88, 70), undefined, undefined, { look: { use: 4, balcony: 0 } }), k('w33405981', 'office_glass', c(222, 226, 222), c(150, 176, 168), WHITE, hall(5, 5, 1.2, 5)),
  // --------------------------------------------------------------------------------------- Queen West, Grange, Chinatown
  k('w141693334', 'office_glass', c(74, 104, 144), c(86, 116, 150), c(96, 124, 156), { ...hall(5.4, 7, 3), low: { below: 30, arch: 'podium', look: { wall: c(178, 150, 116), glass: c(128, 146, 150), use: 4 } } }),
  k('w27616814', 'office_stone', c(238, 238, 232), c(38, 40, 44), c(40, 40, 44), hall(4.6, 4.6, 4.2)), k('w225377144', 'campus', c(142, 100, 82), undefined, undefined, { look: { style: 6 } }),
  k('w25822542', 'classic', c(228, 224, 210), undefined, undefined, { look: { use: 0, floorH: 4.4, groundH: 5 } }), k('w34587522', 'slab', c(160, 126, 102)), k('w22252459', 'podium', c(90, 92, 96), c(104, 118, 124)),
  k('r1457339', 'warehouse', c(140, 88, 70), undefined, c(196, 180, 150)), k('w161836042', 'warehouse', c(134, 80, 64)), k('w34614474', 'warehouse', c(172, 140, 110), undefined, c(210, 200, 176)), k('w122204579', 'warehouse', c(180, 152, 116)),
  k('w122204304', 'warehouse', c(186, 154, 108)), k('w102596804', 'warehouse', c(136, 80, 64)), k('w31727498', 'podium', c(190, 156, 138), c(110, 124, 126)), k('w7975140', 'podium', c(184, 168, 146), c(100, 116, 118)),
  // ---------------------------------------------------------------------------- King West, theatre district, Front Street
  k('w61429981', 'classic', c(208, 190, 157), undefined, undefined, hall(5, 5.5, 3)), k('w61429973', 'podium', c(168, 126, 100), c(120, 130, 132), undefined, hall(4, 6, 3)),
  k('w150431484', 'podium', c(96, 100, 106), c(112, 126, 134), undefined, hall(5, 6, 3)), condo('w7969169', c(98, 118, 128), 0.45, { h: 157 }, c(120, 126, 132)),
  k('w141694015', 'office_glass', c(74, 82, 88), c(112, 134, 144), c(66, 72, 76), hall(4, 5, 1.8)), condo('w22252078', c(116, 134, 142), 0.5),
  k('w7969162', 'office_stone', c(207, 205, 199), c(86, 98, 106), c(178, 46, 40), { look: { floorH: 4.6, groundH: 6, bayW: 4.2 } }), k('w32023077 w34320520', 'podium', c(196, 184, 164), c(104, 122, 130), undefined, hall(6, 7, 5, 5)),
  k('w179297875', 'hotel', c(192, 176, 148)), k('w197447638', 'blank', c(150, 164, 174), c(90, 118, 134), c(92, 104, 114), { look: { style: 12, use: 5, floorH: 6, groundH: 6, bayW: 5 } }), k('w24008403', 'warehouse', c(140, 86, 68), undefined, undefined, hall(5, 6, 4.4, 5)),
  k('w19882585', 'podium', c(196, 182, 154), c(100, 124, 136), c(120, 126, 130), hall(7, 8, 6, 5)), k('w7969701', 'blank', c(214, 210, 201), c(80, 92, 100), c(190, 190, 186), hall(7, 8, 7, 5)),
  curtain('w34320500 w231284912', c(100, 128, 142)), curtain('w34320502', c(116, 138, 148)), curtain('w231284913', c(104, 130, 144), { look: { use: 2, floorH: 3.4 } }), k('w170490459', 'office_stone', c(194, 178, 150)),
  curtain('w961465340', c(104, 124, 134), { name: 'The Well' }, c(146, 110, 90), c(92, 94, 98)), condo('w1385650394', c(112, 138, 150), 0.55, { h: 232, name: 'Concord Canada House' }, WHITE, WHITE),
  // ----------------------------------------------------------------------------------------------------------- Harbour
  condo('w943908287', c(114, 138, 148), 0.95, {}, WHITE, WHITE), condo('w301418954', c(96, 126, 142), 0.35, { h: 224 }, c(200, 208, 210)), condo('w301418957', c(104, 136, 152), 0.5, { name: 'Harbour Plaza', low: { below: 40, arch: 'office_glass', look: { glass: c(108, 134, 148) } } }, WHITE),
  curtain('w616121212', c(112, 138, 152)), condo('w173480043', c(120, 146, 156), 0.5), condo('w34769928 w34769931 w34769933 w34769930 r2306183', c(74, 122, 108), 0.55, {}, c(206, 208, 202)),
  condo('w990612883', c(102, 130, 146), 0.6, { name: 'Pinnacle One Yonge' }, WHITE), curtain('w943602453', c(100, 126, 146), {}, c(70, 78, 86), c(84, 92, 100)), condo('w425415470', c(116, 134, 142), 0.6, {}, WHITE),
  k('w34573775', 'office_stone', c(178, 172, 160), c(76, 82, 86), undefined, { h: 100, name: 'One Yonge Street' }), k('w168876332', 'hotel', c(200, 188, 168), c(74, 82, 86), undefined, { look: { balcony: 0.15 } }),
  k('w34615186 w34615187', 'office_stone', c(215, 199, 184), c(92, 118, 138), c(196, 190, 180), { look: { bayW: 3 } }), curtain('w231268036', c(94, 124, 144)),
  k('w34615193', 'slab', c(225, 219, 204), c(86, 124, 116), c(206, 206, 196), { look: { floorH: 4, groundH: 5, bayW: 4.6, balcony: 0, use: 0 } }), curtain('w34720688', c(122, 148, 152), { look: { floorH: 4.2 } }), k('w305420075', 'podium', c(188, 150, 112), c(120, 140, 146), undefined, { look: { use: 4 } }),
  // canopy and ticket hall along the north side of the square
  k('w1105572886 w61014138', 'kiosk', c(176, 180, 182), c(120, 140, 146), c(84, 88, 92)),
  k('w38745446', 'classic', c(200, 190, 168), undefined, c(176, 166, 146), { name: 'Toronto Coach Terminal', look: { use: 5, floorH: 3.6, groundH: 5, bayW: 3.4 } }),
  // concrete in the raw; both are stand-ins while the hand-built models load
  k('w32742038 w1086987729 w1343024798', 'blank', c(188, 184, 174), undefined, c(150, 148, 142)),
  // ------------------------------------------------------------------------------------------- Old Town and St. Lawrence
  condo('w965836277', c(112, 134, 144), 0.55),
  k('w341024684', 'blank', c(234, 235, 232), c(150, 160, 166), PALE, { look: { use: 3 } }),
  k('w24626769', 'warehouse', c(142, 86, 66), undefined, c(204, 176, 124), hall(7, 7, 4.6, 3)), k('w1290813314', 'podium', c(142, 98, 80), c(116, 140, 150), undefined, hall(5, 7, 4)),
  k('w24626954', 'classic', c(208, 196, 168), undefined, undefined, hall(4.8, 5.4, 2.8)), k('w300884214', 'victorian', c(140, 80, 64), undefined, c(200, 174, 142), { look: { use: 0, floorH: 3.9, groundH: 4.6, bayW: 2.1 }, roof: RoofKind.Mansard }),
  k('w62058559', 'classic', c(168, 126, 100), undefined, c(216, 204, 180), { look: { use: 2, floorH: 3.5, groundH: 6.5, bayW: 2.8 } }), k('w42334918', 'blank', c(212, 204, 186), c(96, 108, 112), c(170, 150, 112), hall(6, 6, 5)),
  k('w59259490', 'campus', c(174, 166, 152), undefined, undefined, { look: { style: 6 } }), curtain('w238264282', c(110, 140, 154), { h: 205, look: { use: 1, floorH: 3.05, balcony: 0.22 } }, c(190, 200, 204)),
  condo('w483341399', c(112, 128, 134), 0.3, { h: 204, low: { below: 40, arch: 'classic', look: { wall: c(196, 182, 154) } } }, c(196, 194, 188)), k('w33406514 w33406436', 'mid_brick', c(144, 90, 70)), k('w231770361', 'mid_brick', c(152, 106, 84)),
  condo('w475483985', c(98, 114, 124), 0.45, { h: 177 }, WHITE, WHITE), k('w672184849', 'classic', c(206, 192, 162)),
];

/** Towers newer than their map outline: anything taller than `above` metres near the spot. */
export const SPOTS: { x: number; z: number; r: number; above: number; name?: string; known: Known }[] = downtown([
  { x: 267, z: -1196, r: 34, above: 70, name: '8 Elm', known: condo('spot', c(110, 128, 136), 0.5, { h: 219 }, c(212, 210, 204)) },
  // the office towers that rise out of the Eaton Centre
  { x: 180, z: -610, r: 48, above: 80, name: 'Cadillac Fairview Tower', known: k('spot', 'office_stone', c(216, 216, 210), c(80, 90, 96), undefined, { look: { bayW: 2.8, floorH: 3.9 } }) },
  { x: 225, z: -925, r: 46, above: 80, name: 'One Dundas West', known: curtain('spot', c(140, 156, 164), {}, c(206, 210, 210)) },
  { x: 268, z: -780, r: 45, above: 80, name: '250 Yonge Street', known: curtain('spot', c(84, 112, 132), {}, c(110, 130, 144)) },
]);

/** Finished since the last survey and drawn by hand: boxes as shares [x0, z0, x1, z1] of the mapped outline's bounding box; null = the outline itself. */
export interface Extra { osm: string; name: string; blocks: { box: [number, number, number, number] | null; y0: number; y1: number }[]; known: Known }
export const EXTRAS: Extra[] = [
  {
    osm: 'w557180305', name: 'Sugar Wharf',
    blocks: [{ box: null, y0: 0, y1: 32 }, { box: [0.07, 0.12, 0.42, 0.5], y0: 32, y1: 230.2 }, { box: [0.58, 0.52, 0.93, 0.9], y0: 32, y1: 218.4 }],
    known: condo('w557180305', c(92, 110, 122), 0.6, { low: { below: 40, arch: 'podium', look: { wall: c(72, 76, 82), glass: c(104, 124, 132) } } }, c(206, 210, 212)),
  },
];

export const KNOWN: Known[] = [...MONTREAL_KNOWN, ...TABLE, ...EXTRAS.map((e) => ({ ...e.known, name: e.name }))];
