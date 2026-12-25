/**
 * Lawns, asphalt yards and courts between the houses, as tools/data/yards.ts packs them. They lie a hair's breadth on top of the pavement of streets.json, which goes on
 * underneath: whoever walks, parks or puts something down need not know them. One file for each square of the map, so that the squares can come one after the other.
 */
import { ask } from '../shared/ask.ts';
import { at } from '../shared/at.ts';
import type { Poly, StreetsFile, Yards } from '../shared/city-types.ts';
import { CURB_H, WORLD } from '../shared/geo-ref.ts';

export const YARD_MARK = 0x44524159, /** corners per metre */ YARD_UNIT = 20, /** numbers of the things in the file: only ever add to the end */ YARD_THINGS = ['planter', 'bench', 'picnic_table', 'play_tower', 'play_swings', 'ball_hoop'];
export const yardFile = (square: number): string => `/data/yards${square ? `-${square}` : ''}.bin`;

/** Mark, middle of the square, then the five lists: number of polygons, each with its number of rings, each ring with its number of corners, the first corner and steps from one to the next (a byte each way, or −128 and two words). After them
 * what stands there (kind, x, z, yaw / 10000), parked cars (x, z, yaw, rank / 255) white lines (x, z of both ends)
 * and trees (x, z, height * 8, crown * 16, kind), each with its number in front. */
export function unpackYards(buf: ArrayBuffer): Yards {
  const v = new DataView(buf); if (buf.byteLength < 20 || v.getUint32(0, true) !== YARD_MARK) throw new Error('no yards in this file'); const cx = v.getFloat32(4, true), cz = v.getFloat32(8, true); let o = 12;
  const ring = (): number[] => {
    const n = v.getUint16(o, true), r = new Array<number>(n * 2); let x = v.getInt16(o + 2, true), z = v.getInt16(o + 4, true); o += 6; r[0] = cx + x / YARD_UNIT; r[1] = cz + z / YARD_UNIT;
    for (let i = 1; i < n; i++) { const d = v.getInt8(o); if (d === -128) { x += v.getInt16(o + 1, true); z += v.getInt16(o + 3, true); o += 5; } else { x += d; z += v.getInt8(o + 1); o += 2; } r[i * 2] = cx + x / YARD_UNIT; r[i * 2 + 1] = cz + z / YARD_UNIT; } return r;
  };
  const list = (): Poly[] => { const n = v.getUint32(o, true); o += 4; return Array.from({ length: n }, () => { const m = v.getUint16(o, true); o += 2; const outer = ring(), holes = Array.from({ length: m - 1 }, ring); return holes.length ? { outer, holes } : { outer }; }); };
  const grass = list(), lot = list(), paved = list(), sand = list(), gravel = list(), many = <T>(size: number, read: () => T): T[] => { const n = v.getUint32(o, true); o += 4; return Array.from({ length: n }, () => { const q = read(); o += size; return q; }); }, X = (k: number): number => cx + v.getInt16(o + k, true) / YARD_UNIT, Z = (k: number): number => cz + v.getInt16(o + k, true) / YARD_UNIT, yaw = (k: number): number => v.getInt16(o + k, true) / 10000;
  return { grass, lot, paved, sand, gravel, things: many(7, () => [YARD_THINGS[v.getUint8(o)]!, X(1), Z(3), yaw(5)]), stalls: many(7, () => [X(0), Z(2), yaw(4), v.getUint8(o + 6) / 255]), lines: many(8, () => [X(0), Z(2), X(4), Z(6)]), trees: many(7, () => [X(0), Z(2), v.getUint8(o + 4) / 8, v.getUint8(o + 5) / 16, v.getUint8(o + 6)]) };
}
/** Lays them into the streets: what stands there joins the furniture, cars and lines those of the car parks. */
export function addYards(s: StreetsFile, y: Yards | undefined): void {
  if (!y) return; const was = s.yards; if (was) { was.grass.push(...y.grass); was.lot.push(...y.lot); was.paved.push(...y.paved); was.sand.push(...y.sand); was.gravel.push(...y.gravel); was.things.push(...y.things); was.stalls.push(...y.stalls); was.lines.push(...y.lines); was.trees.push(...y.trees); } else s.yards = y;
  s.trees.push(...y.trees); s.furniture.push(...y.things); (s.stalls ??= []).push(...y.stalls); for (const p of y.lines) s.markings.push({ t: 0, p, w: 0.1, y: CURB_H + 0.003 });
}
/** How many files the ground between the houses of this sheet has, one for each square from east to west. A file reaches 1638 m to either side of its middle, steps of 5 cm in 16 bits, and the map goes on for 60 m beyond its edge. */
export const SQUARES = Math.max(1, Math.round((WORLD.maxX - WORLD.minX) / (WORLD.maxZ - WORLD.minZ)), Math.ceil((WORLD.maxX - WORLD.minX + 120) / 3200));
export const ALL_YARDS: readonly string[] = Array.from({ length: SQUARES }, (_, k) => yardFile(k));
/** All of them. */
export const fetchAllYards = (): Promise<(Yards | undefined)[]> => Promise.all(ALL_YARDS.map((_, k) => fetchYards(k)));
/** Nothing if there is no such file: then everything stays pavement. */
export const fetchYards = async (square = 0): Promise<Yards | undefined> => { try { const r = await ask(at(yardFile(square))); return r.ok ? unpackYards(await r.arrayBuffer()) : undefined; } catch { return undefined; } };
