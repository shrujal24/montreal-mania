/**
 * Parade in CityPlace in buildings.json (OpenStreetMap w237613281, w289292038, w115685714), as the start page, the map and all other scripts read it. The SkyBridge lay on the ground as a house of
 * two storeys: it goes up to where it hangs. The round tower is cut in two above its ground floor, because a restaurant is in that; edges and shops stay as they are and the new part comes last in the file,
 * so that no number changes. The square tower gets its name. In the city itself the landmark `parade` (src/models/landmarks/parade.ts) draws the bridge and everything above the ground floor in their place.
 * May run again at any time: bun tools/data/parade.ts [--check]; then tools/data/footholds.ts.
 */
import type { BuildingRec } from '../../src/shared/city-types.ts';
import { BRIDGE, ROUND } from '../../src/models/landmarks/parade.ts';

const FILE = Bun.fileURLToPath(new URL('../../public/data/buildings.json', import.meta.url)), check = process.argv.includes('--check'), text = await Bun.file(FILE).text(), file = JSON.parse(text) as { buildings: BuildingRec[] }, all = file.buildings;
if (JSON.stringify(file) !== text.trim()) console.log('note: the file is written in another way than JSON.stringify does');
const said: string[] = [], only = (what: string, l: BuildingRec[]): BuildingRec[] => { if (l.length !== 1) console.log(`${what} was found ${l.length} times`); return l; };
for (const b of only('the bridge', all.filter((q) => q.osm === 'w115685714' && (q.y0 === BRIDGE.y0 || (q.y0 === 0 && Math.abs(q.y1 - 8.57) < 0.05))))) if (b.y0 === 0) { Object.assign(b, { ...BRIDGE, tier: 1, balcony: 0 }); said.push('the SkyBridge hangs between its towers'); }
for (const b of only('the foot of the round tower', all.filter((q) => q.osm === 'w237613281' && q.y0 === 0))) if (b.y1 > 100) {
  const outer = Array.from({ length: 26 }, (_, i) => { const a = (i / 26) * 2 * Math.PI; return [ROUND.x + ROUND.r * Math.sin(a), ROUND.z + ROUND.r * Math.cos(a)]; }).flat().map((v) => Math.round(v * 100) / 100);
  all.push({ ...structuredClone(b), outer, y0: ROUND.foot, tier: 1, frontage: [] }); b.y1 = ROUND.foot; said.push('the round tower is cut above its ground floor');
}
for (const b of only('the square tower', all.filter((q) => q.osm === 'w289292038'))) if (!b.name) { b.name = 'Parade'; said.push('the square tower has a name'); }
console.log(said.length ? said.join(', ') : 'nothing to do'); if (said.length && !check) await Bun.write(FILE, JSON.stringify(file) + (text.endsWith('\n') ? '\n' : ''));
