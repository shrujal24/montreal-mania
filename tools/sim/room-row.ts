/**
 * Are the rooms beside each other where everybody thinks they are? Compares roomRow() in src/shared/room-row.ts with its twin in front.wgsl, on every closed room behind a front of the city and on
 * 200,000 made-up ones, and looks for walls in doorways and for rooms of which too little is left. The shader reckons with 32 bits: where a hair more or less changes the number of rooms, that counts as a fault, too.
 *   bun tools/sim/room-row.ts        ends with 1 if something is wrong
 */
import '../lib/flat-canvas.ts';
import { LANDMARKS } from '../../src/models/landmarks/index.ts';
import { PrimList } from '../../src/render/bvh.ts';
import { ROW, ROW_CLEAR, ROW_WALL, roomRow, rowPlaces } from '../../src/shared/room-row.ts';
import type { RoomsFile } from '../../src/shared/rooms.ts';
import { buildCity, HF_H, HF_W } from '../../src/world/city.ts';
import { buildFronts, SHOP_BYTES } from '../../src/world/fronts.ts';
import { lobbyRecords, paneLobbies } from '../../src/world/lobbies.ts';
import { insideAny } from '../../src/world/rings.ts';

const root = Bun.fileURLToPath(new URL('../../', import.meta.url)), wgsl = await Bun.file(`${root}src/render/wgsl/front.wgsl`).text(), faults: string[] = [], fault = (s: string): void => { if (faults.push(s) < 20) console.log('  !', s); };
// the shader's version, read as JavaScript
const number = (n: string): number => Number(new RegExp(`const ${n}: f32 = ([\\d.]+);`).exec(wgsl)?.[1]);
for (const [n, v] of Object.entries({ ROW, ROW_WALL, ROW_CLEAR })) if (number(n) !== v) fault(`${n} is ${v} here and ${number(n)} in front.wgsl`);
interface V4 { x: number; y: number; z: number; w: number } interface Front { u0: number; u1: number; door: number; doorW: number }
const read = (name: string): string => { const m = new RegExp(`fn ${name}\\(([^)]*)\\) -> vec4f \\{\\n([\\s\\S]*?)\\n\\}`).exec(wgsl); if (!m) throw new Error(`no ${name} in front.wgsl`);
  return `const ${name} = (${m[1]!.replace(/: \w+/g, '')}) => {${m[2]!.replace(/\bfor \(var i\b/g, 'for (let i').replace(/\blet (?!i\b)/g, 'const ').replace(/\bvar\b/g, 'let').replace(/\bu32\(/g, 'Math.trunc(').replace(/\b(\d+)u\b/g, '$1')}};`; };
const twin = new Function('ROW_CLEAR', 'ROW_WALL', `const { max, min, abs, floor } = Math, vec4f = (x, y, z, w) => ({ x, y, z, w }), select = (a, b, c) => (c ? b : a), clamp = (v, a, b) => min(max(v, a), b); ${read('roomRow')} ${read('rowSpot')} return { roomRow, rowSpot };`)(ROW_CLEAR, ROW_WALL) as { roomRow: (W: number, w: number, door: number, doorW: number) => V4; rowSpot: (sh: Front, w: number, x: number) => V4 };

let rows = 0, rooms = 0, most = 1, least = 9, walls = 0, places = 0; const seen: Record<string, number> = {};
function look(name: string, W: number, w: number, door: number, doorW: number, cut: number, real: boolean): void {
  const r = roomRow(W, w, door, doorW, cut); if (!r) return; const s = twin.roomRow(Math.fround(W), Math.fround(w), Math.fround(door), Math.fround(doorW)), say = `${name} W ${W.toFixed(2)} w ${w} door ${door.toFixed(2)}`;
  if (Math.abs(s.x - r.first) > 2e-3 || Math.abs(s.y - r.pace) > 2e-3 || Math.abs(s.z - r.wide) > 1e-3 || s.w !== r.n) fault(`${say}: ${[r.first, r.pace, r.wide, r.n].map((v) => v.toFixed(3))} here, ${[s.x, s.y, s.z, s.w].map((v) => v.toFixed(3))} in the shader`);
  if (r.first > 1e-6 || r.first + r.n * r.pace < W - 1e-6) fault(`${say}: a gap at the end`); if (r.wide > 1.2501) fault(`${say}: pulled ${r.wide.toFixed(2)} times`);
  const ends = Math.min(r.first + r.pace, W - r.seams.at(-1)!); if (door > 0 && r.seams.some((x) => Math.abs(x - door) < doorW / 2 + ROW_WALL)) { walls++; if (real) fault(`${say}: a wall in the doorway`); }
  if (!real) return; for (const d of [-3e-5, 3e-5]) { const q = roomRow(W + d, w, door, doorW, cut); if (!q || q.n !== r.n || Math.abs(q.first - r.first) > 0.01) fault(`${say}: a hair changes the row`); }
  if (rowPlaces(r, w, false, 0).some((x, k) => Math.abs(x - (r.first + (k + (r.mirrored[k] ? 1 : 0)) * r.pace)) > 1e-9)) fault(`${say}: rowPlaces`); 
  // whoever sits at x in the room has to be seen at x in the picture: out with rowPlaces, back in with rowSpot
  for (const mirror of [false, true]) for (const x of [0.4, 0.31 * w, w - 0.4]) rowPlaces(r, w, mirror, x).forEach((at, k) => { if (at < 0.02 || at > W - 0.02) return; places++; const q = twin.rowSpot({ u0: 0, u1: W, door, doorW }, w, at), back = (q.z > 0.5) !== mirror ? w - q.x : q.x; if (q.w > 0.5) fault(`${say}: somebody in the wall`); else if (Math.abs(back - x) > 2e-3 || (q.z > 0.5) !== r.mirrored[k]) fault(`${say}: a place at ${x.toFixed(2)} is seen at ${back.toFixed(2)}`); });
  rows++; rooms += r.n; most = Math.max(most, r.wide); least = Math.min(least, ends / w); seen[r.n] = (seen[r.n] ?? 0) + 1;
}

const json = async (f: string): Promise<any> => JSON.parse(await Bun.file(`${root}public/${f}`).text()), file = (await json('textures/rooms/rooms.json')) as RoomsFile, marks = LANDMARKS.map((d) => ({ d, b: d.build() })), taken = marks.flatMap((m) => m.d.clear);
const city = buildCity(await json('data/buildings.json'), new PrimList(), { height: new Float32Array(HF_W * HF_H), skip: (b) => insideAny(taken, b.outer), extra: marks.flatMap((m) => m.b.buildings ?? []) });
const all = (name: string, records: ArrayBuffer, shop: boolean, windows: (i: number) => boolean): void => { const f = new Float32Array(records), u = new Uint32Array(records), size = SHOP_BYTES / 4; for (let o = 0, i = 0; o < f.length; o += size, i++) { const q = file.rooms[file.order[u[o + 4]! & 255]!], W = f[o + 1]! - f[o]!; if (!q || q.open || q.whole || windows(i)) continue; look(`${name} ${i} ${file.order[u[o + 4]! & 255]}`, W, q.room[0], f[o + 2]!, f[o + 3]!, shop && u[o + 4]! & (1 << 13) ? ((u[o + 14]! >>> 24) / 255) * W : 0, true); } };
const panes = paneLobbies(); all('shop', buildFronts(city.shops, file, null).shops, true, () => false); all('lobby', lobbyRecords(city.lobbies, file), false, (i) => !city.lobbies[i]!.room); all('pane', lobbyRecords(panes, file), false, () => false);
console.log(`${rows} fronts with ${rooms} rooms (${Object.entries(seen).map(([n, c]) => `${c} × ${n}`).join(', ')}), pulled ${most.toFixed(2)} times at most, at the ends at least ${(least * 100).toFixed(0)} % of a room; ${places} places go out and come back`);
let a = 7; const rnd = (): number => ((a = (Math.imul(a, 1664525) + 1013904223) >>> 0) / 2 ** 32); for (let i = 0; i < 2e5; i++) { const w = 3 + 6 * rnd(), W = w * (1 + 9 * rnd()); look('made up', W, w, rnd() < 0.2 ? -1 : (0.1 + 0.8 * rnd()) * W, 0.9 + 1.2 * rnd(), 0, false); }
console.log(`made up: ${((100 * walls) / 2e5).toFixed(2)} % with a wall in the doorway`); console.log(faults.length ? `${faults.length} faults` : 'both agree'); process.exit(faults.length ? 1 : 0);
