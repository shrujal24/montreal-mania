/**
 * Who does business where in Montréal, and where every house number is: the two small tables the buildings are baked with (tools/data/shops-real.ts).
 *   SHEET=montreal bun tools/montreal/shops.ts
 * Shops: OpenStreetMap (ODbL), names as they stand there. House numbers: the city's address points (Ville de Montréal, CC-BY 4.0). Corrections by hand: tools/data/places/montreal.ts.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { toWorld, WORLD } from '../../src/shared/geo-ref.ts';
import { loadOsm } from '../data/buildings-osm.ts';
import { OSM_PBF, RAW } from '../data/buildings-source.ts';
import { DOORS, LIST, write, type Biz } from '../data/shops-merge.ts';
import { mapped, streetKey } from '../data/shops-source.ts';
import { tradeOf } from '../data/shops-trades.ts';

const inside = (x: number, z: number, m = 40) => x > WORLD.minX - m && x < WORLD.maxX + m && z > WORLD.minZ - m && z < WORLD.maxZ + m, osm = loadOsm(OSM_PBF, join(RAW, 'osm-crop.json')), out: Biz[] = []; let none = 0;
for (const r of mapped(osm)) {
  if (r.gone || !inside(r.x, r.z)) continue; const name = (r.tags?.name ?? r.name).replace(/\s+/g, ' ').trim(), t = tradeOf(name, r.tags, undefined, []); if (!t || !name || name.length > 40) { none++; continue; }
  if (/^(school|place_of_worship|parking|fire_station|police)$/.test(r.tags?.amenity ?? '')) continue;
  out.push({ name, kind: t.kind, type: t.type, tier: t.tier, no: r.no, suf: r.suf, street: r.street, level: r.level, x: r.x, z: r.z, exact: r.id[0] === 'n', from: 'm', seen: r.seen.slice(0, 7), trust: 2.4, ...(r.tags?.tourism === 'hotel' ? { house: true } : {}) });
}
writeFileSync(LIST, write(out).replace(/^# .*$/m, '# Businesses of downtown Montréal. Made by tools/montreal/shops.ts from OpenStreetMap (ODbL), not by hand; corrections: places/montreal.ts.'));
const rows = new Map<string, Map<string, string>>(); let n = 0;
for (const l of readFileSync(resolve(import.meta.dir, '../../data/raw/montreal/adresses.csv'), 'utf8').split(/\r?\n/).slice(1)) {
  const f = l.match(/("[^"]*"|[^,]*)(,|$)/g)?.map((v) => v.replace(/,$/, '').replaceAll('"', '')) ?? []; if (f.length < 14) continue; const [x, z] = toWorld(Number(f[13]), Number(f[12])); if (!inside(x, z)) continue;
  const side = ({ O: ' Ouest', E: ' Est', N: ' Nord', S: ' Sud' } as Record<string, string>)[f[3]!] ?? '', link = f[4]!, key = streetKey(`${f[6]} ${link}${link && !/['’]$/.test(link) ? ' ' : ''}${f[2]}${side}`), m = /^(\d+)([A-Z]?)$/.exec(f[8]!); if (!m) continue;
  const row = rows.get(key) ?? rows.set(key, new Map()).get(key)!; row.set(f[8]!, `${f[8]}:${Math.round(x)},${Math.round(z)}`); n++;
}
writeFileSync(DOORS, '# Where the house numbers are, by street: number:x,z in metres of the world. From the address points of the Ville de Montréal (CC-BY 4.0), made by tools/montreal/shops.ts.\n' + [...rows].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}\t${[...v.values()].sort((a, b) => parseInt(a, 10) - parseInt(b, 10)).join(' ')}`).join('\n') + '\n');
const kinds = new Map<string, number>(); for (const b of out) kinds.set(b.type, (kinds.get(b.type) ?? 0) + 1);
console.log(`${out.length} businesses (${none} without a trade), ${n} house numbers in ${rows.size} streets: ${[...kinds].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v} ${k}`).join(', ')}`);
