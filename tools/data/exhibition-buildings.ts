/**
 * Facades of the lasting buildings of Exhibition Place in buildings.json, after photographs on Wikimedia Commons (docs/credits/landmarks.md): walls, frames, storeys. Found by their
 * number in OpenStreetMap; order, outlines and heights stay. The round tops of the Government Building and of the Horticulture Building, flat drums in the City's massing, become domes of the same height; the exhibit hall of the Queen Elizabeth Building ends where its folded roof begins (queen-elizabeth.ts), the brick towers of the Coliseum at the cornice under their domes, and its upper hall behind the gable of the north entrance (coliseum-towers.ts, coliseum-north.ts). May run again at any time: bun tools/data/exhibition-buildings.ts [--check]
 */
import { FacadeStyle as S, RoofKind, type BuildingRec, type RGB } from '../../src/shared/city-types.ts';

const FILE = Bun.fileURLToPath(new URL('../../public/data/buildings.json', import.meta.url)), check = process.argv.includes('--check'), text = await Bun.file(FILE).text(), file = JSON.parse(text) as { buildings: BuildingRec[] };
if (JSON.stringify(file) !== text.trim()) console.log('note: the file is written in another way than JSON.stringify does');
type Look = Partial<Pick<BuildingRec, 'name' | 'style' | 'wall' | 'glass' | 'trim' | 'floorH' | 'groundH' | 'bayW'>>;
const BUFF: RGB = [196, 160, 108], STONE: RGB = [176, 166, 148], GREEN: RGB = [58, 92, 80], DARK: RGB = [58, 66, 68];
const LOOKS: Record<string, Look> = {
  /* Government Building of 1912: buff brick, stone, a dome. */ w34530511: { style: S.LimestoneClassic, wall: BUFF, trim: [214, 204, 184], glass: DARK },
  /* Horse Palace of 1931: buff brick over grey stone, green window frames. */ w149476923: { style: S.BrickWarehouse, wall: [186, 158, 112], trim: GREEN, glass: DARK, bayW: 5.2 },
  /* Horticulture Building of 1907: pale render and glass domes. */ w34530523: { style: S.LimestoneClassic, wall: [214, 206, 188], trim: [226, 220, 206], glass: DARK },
  /* Queen Elizabeth Building of 1956: yellow brick between white ribs, a glass front. */ w34530513: { style: S.ModernPodium, wall: [205, 176, 120], trim: [222, 218, 206], glass: [62, 78, 88] },
  /* Coliseum of 1921: buff brick, green copper and frames. */ w227711310: { style: S.BrickWarehouse, wall: BUFF, trim: GREEN, glass: DARK, bayW: 5.4 },
  /* Enercare Centre of 1997: buff masonry behind the glass front (landmark enercare). */ w227711309: { wall: [196, 163, 112], trim: [92, 104, 100], glass: [70, 92, 84] },
  /* Better Living Centre of 1962: white glazed brick. */ w149476927: { wall: [214, 212, 204], trim: [88, 96, 98] },
  /* Food Building of 1954: panels of pale concrete, hardly a window; its glazed entrance is the landmark food-building. */ w34530514: { name: 'Food Building', style: S.Blank, wall: [198, 188, 168], trim: [92, 124, 112], glass: [96, 136, 138], bayW: 4.2 },
  /* Press Building of 1905: tan brick, white frames. */ w43804604: { style: S.LimestoneClassic, wall: [176, 136, 84], trim: [228, 226, 218], glass: [92, 104, 110], floorH: 4.4, groundH: 4.6, bayW: 3.6 },
  /* Stanley Barracks of 1841: grey limestone. */ w34530532: { wall: STONE, trim: [226, 222, 212] },
};
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b), said = new Map<string, number>(); let n = 0;
for (const b of file.buildings) { const look = b.osm ? LOOKS[b.osm] : undefined; if (!look || b.style === S.Mechanical) continue; let changed = false; for (const k of Object.keys(look) as (keyof Look)[]) if (!same(b[k], look[k]) && (k !== 'name' || b.name)) { (b as unknown as Record<string, unknown>)[k] = look[k]; changed = true; } if (changed) { n++; said.set(b.osm!, (said.get(b.osm!) ?? 0) + 1); } }
for (const b of file.buildings) if ((b.osm === 'w34530511' || b.osm === 'w34530523') && b.y0 > 0 && b.roof !== RoofKind.Dome) { b.roof = RoofKind.Dome; n++; said.set(`dome on ${b.osm}`, 1); }
for (const b of file.buildings) if (b.osm === 'w34530513' && b.y0 === 0 && b.y1 === 12.01) { b.y1 = 9.6; n++; said.set('hall under the folded roof', 1); }
for (const b of file.buildings) if (b.osm === 'w227711310' && b.outer.length === 8 && b.y0 === 0 && b.y1 > 30) { b.y1 = 24.2; n++; said.set('towers of the Coliseum up to the cornice', 2); }
for (const b of file.buildings) if (b.osm === 'w227711310' && b.y0 === 12.05 && b.outer.length === 24) { b.outer = b.outer.slice(6, 22); n++; said.set('the hall of the Coliseum ends behind its north entrance', 1); }
/* Ticket gates beside the Dufferin Gate: one storey (OpenStreetMap, photographs), 9 to 10 m in the massing. The landmark draws them; low and blank here, so that no ivy and no painting is hung on walls that are not there. */
for (const b of file.buildings) if ((b.osm === 'w806532816' || b.osm === 'w357025083') && b.y1 > 5) { b.y1 = 3.9; b.style = S.Blank; n++; said.set('low ticket gates at the Dufferin Gate', (said.get('low ticket gates at the Dufferin Gate') ?? 0) + 1); }
for (const id of Object.keys(LOOKS)) if (!file.buildings.some((b) => b.osm === id)) console.log(`${id} is not in the file`);
console.log(n ? [...said].map(([k, v]) => `${k}: ${v}`).join(', ') : 'nothing to do'); if (n && !check) await Bun.write(FILE, JSON.stringify(file) + (text.endsWith('\n') ? '\n' : ''));
