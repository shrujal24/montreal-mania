/**
 * Ground of the Princes' Gates in streets.json: the end of the road under the arch becomes part of the plaza, a way for people leads through the arch, and the poles,
 * benches, posts and troughs that the model brings itself leave the furniture,
 * the walls that the map draws round the basins of the fountains leave fences.json. Changes nothing else and may run again at any time: bun tools/data/exhibition.ts [--check]
 */
import { diff, inter, polySet, polysToSet, rect, setArea, toPolys, union, type Line } from './streets-geom.ts';
import { worldRing } from '../../src/models/landmarks/kit.ts';

type Poly = { outer: Line; holes?: Line[] };
interface Streets { road: Poly[]; plaza: Poly[]; furniture: [string, number, number, number, ...unknown[]][]; flags?: [number, number, string, number?][]; walkNodes: { x: number; z: number }[]; walkEdges: { a: number; b: number; kind: number; width: number }[] }
const FILE = Bun.fileURLToPath(new URL('../../public/data/streets.json', import.meta.url)), check = process.argv.includes('--check'), s = (await Bun.file(FILE).json()) as Streets, r2 = (v: number): number => Math.round(v * 100) / 100;
const W = worldRing(-2592.9, 640, -1.513), at = (x: number, z: number): [number, number] => { const p = W([x, z]); return [r2(p[0]!), r2(p[1]!)]; }, inside = (x: number, z: number, r: Line): boolean => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1]! > z !== r[j + 1]! > z && x < ((r[j]! - r[i]!) * (z - r[i + 1]!)) / (r[j + 1]! - r[i + 1]!) + r[i]!) c = !c; return c; }, on = (p: Poly, x: number, z: number): boolean => inside(x, z, p.outer) && !(p.holes ?? []).some((h) => inside(x, z, h));
const said: string[] = [];

// 1. the road under the arch
const [ax, az] = at(0, -10), road = s.road.find((p) => on(p, ax, az));
if (road) {
  const part = rect(-2601.2, 631.5, -2569.6, 652.5), touch = (h: Line): boolean => inter(polySet([[h]]), part).length > 0, own = (road.holes ?? []).filter(touch), rest = (road.holes ?? []).filter((h) => !touch(h));
  const held = union(...own.map((h) => polySet([[h.slice()]]).map((p) => p))), add = diff(part, held), grown = toPolys(union(held, part)); if (grown.length !== 1 || grown[0]!.holes?.length) throw new Error(`the islands beside the arch do not become one: ${grown.length}`);
  if (setArea(diff(part, polySet([[road.outer]]))) !== 0) throw new Error('the plaza reaches beyond the road'); const was = setArea(polysToSet([road as never]));
  road.holes = [...rest, grown[0]!.outer]; for (const p of toPolys(add)) s.plaza.push(p as Poly); const now = setArea(polysToSet([road as never])); said.push(`road ${(was - now).toFixed(1)} m2 smaller, plaza ${setArea(add).toFixed(1)} m2 larger, ${own.length} islands are now one of ${grown[0]!.outer.length / 2} points`); if (Math.abs(was - now - setArea(add)) > 1) throw new Error('areas do not agree');
}
// 2. what the model brings itself
const ring = [at(-41, -24), at(-41, 4), at(41, 4), at(41, -24)].flat(), MINE = new Set(['flagpole', 'bench', 'bollard', 'planter']), before = s.furniture.length; s.furniture = s.furniture.filter((f) => !(MINE.has(f[0]) && inside(f[1], f[2], ring))); if (before !== s.furniture.length) said.push(`${before - s.furniture.length} pieces of furniture gone`);
const flew = s.flags?.length ?? 0; if (s.flags) { s.flags = s.flags.filter((f) => !inside(f[0], f[1], ring)); if (flew !== s.flags.length) said.push(`${flew - s.flags.length} flags gone`); }
// 3. a way through the arch, between the troughs and round the foot of a column
const find = (x: number, z: number): number => s.walkNodes.findIndex((n) => Math.hypot(n.x - x, n.z - z) < 0.02), way = [at(2.05, -22), at(2.05, -9), at(2.05, 0), at(2.05, 7.4), at(8.6, 7.4)];
if (find(...way[0]!) < 0) {
  const from = [find(-2570.73, 647.35), find(-2570.66, 633.33)], to = find(-2597.83, 650.89); if (from.some((i) => i < 0) || to < 0) throw new Error('the ways beside the arch are not where they were'); const first = s.walkNodes.length; for (const [x, z] of way) s.walkNodes.push({ x, z });
  const link = (a: number, b: number): void => { s.walkEdges.push({ a, b, kind: 2, width: 2.4 }); }; for (const i of from) link(i, first); for (let i = 1; i < way.length; i++) link(first + i - 1, first + i); link(first + way.length - 1, to); said.push(`${way.length} places and ${from.length + way.length} ways for people`);
}
// 4. OpenStreetMap draws the basins of the two fountains as walls; the model has them already
interface Fences { solids: [number, number, number, number, number, number, number][]; runs: number[][] }
const FENCES = Bun.fileURLToPath(new URL('../../public/data/fences.json', import.meta.url)), f = (await Bun.file(FENCES).json()) as Fences, basins = [at(-39.2, -6), at(39.2, -6)], stood = f.solids.length;
f.solids = f.solids.filter((q) => !basins.some(([x, z]) => Math.hypot((q[2] + q[4]) / 2 - x, (q[3] + q[5]) / 2 - z) < 6)); if (stood !== f.solids.length) { said.push(`${stood - f.solids.length} pieces of wall before the fountains gone`); if (!check) await Bun.write(FENCES, JSON.stringify(f)); }
console.log(said.length ? said.join('\n') : 'nothing to do'); if (said.length && !check) await Bun.write(FILE, JSON.stringify(s));
