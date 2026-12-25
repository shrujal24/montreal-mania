/**
 * The hill of Canoe Landing Park, heaped up from what was dug out for the towers around it: a path climbs along its back to the red canoe, from where one looks over the
 * expressway to the lake. Course of the path, foot and edges of the hill from OpenStreetMap and Ontario's air photo of 2023; the
 * height beside the plaza follows from the 22 steps that lead up there, how much higher the canoe stands is a guess.
 *
 * With the new land the whole park and the campus beside it stand on terraces, as they do in reality: level with the boulevard in the north, five metres above the road along the
 * expressway in the south, held by walls, banks and steps. Their heights were read off the bare ground of Canada's elevation model (HRDEM Mosaic, 1 m, Open Government Licence – Canada),
 * a little lower in the north, where our boulevard is. They are metres above the shore like the land; what counts for the city is how much of it the land itself does not give.
 */
import { landBase, riseAt } from './rise.ts';
import { DOWNTOWN, LAND_FINE } from './sheets.ts';

/** The path on the back of the hill: x, z, metres above the pavement around the park. */
export const RIDGE: readonly (readonly [number, number, number])[] = [[-1522, 427, 0], [-1510.6, 459, 1.5], [-1503.4, 481, 3.3], [-1496.6, 504, 4.5], [-1490, 524, 5.3], [-1486.6, 541, 5.4]];
const HEAP = [-1547, 427, -1467, 552] as const;
/** Where the ground of the park is not that of the land. With the terraces its squares of 3 m begin at the faces of the walls. */
export const HILL_BOX: readonly [number, number, number, number] = !DOWNTOWN ? [1e9, 1e9, 1e9, 1e9] : LAND_FINE ? [-1548, 417, -1260, 576] : HEAP;
/** The two flights of steps on the way across the hill: foot x, z, head x, z, height, half its width. */
export const STAIRS = [[-1470.7, 481.1, -1478.7, 481.2, 3.3, 1.35], [-1524.7, 481.7, -1514.2, 481.6, 3.3, 1.35]] as const;
/** Terrace of the canoe, level with the end of the path, and the ring of stone blocks that holds its southern end: x, z round about, both convex. West, south and east of them the hill falls away. */
export const TERRACE = [[-1492.7, 523.6], [-1487.2, 541.5], [-1478.8, 538.8], [-1484.4, 521]] as const, STONES = [[-1489.3, 539.4], [-1489.1, 543.9], [-1476.5, 540.1], [-1478.4, 536.2]] as const;
const clamp = (t: number): number => (t < 0 ? 0 : t > 1 ? 1 : t), smooth = (t: number): number => { const v = clamp(t); return v * v * (3 - 2 * v); }, mix = (a: number, b: number, t: number): number => a + (b - a) * t;
/** How far inside such a ring a point lies, in metres; below 0 outside. */
const inside = (r: readonly (readonly [number, number])[], x: number, z: number): number => { let d = 99; for (let i = 0; i < r.length; i++) { const [ax, az] = r[i]!, [bx, bz] = r[(i + 1) % r.length]!, dx = bx - ax, dz = bz - az; d = Math.min(d, (dz * (x - ax) - dx * (z - az)) / Math.sqrt(dx * dx + dz * dz)); } return d; };
/** Metres that the hill rises above the ground around it, 0 beside it. */
export function heapHeight(x: number, z: number): number {
  if (x < HEAP[0] || x > HEAP[2] || z < HEAP[1] || z > HEAP[3]) return 0;
  let i = 0; while (i < RIDGE.length - 2 && z > RIDGE[i + 1]![1]) i++; const [ax, az, ay] = RIDGE[i]!, [bx, bz, by] = RIDGE[i + 1]!, t = clamp((z - az) / (bz - az)), rx = ax + (bx - ax) * t, top = ay + (by - ay) * t, flat = 2.6 + 2.6 * smooth((z - 512) / 10);
  // west: down to the path at the foot of the hill. East: the plate with the dog run ends at the planted bank above the playground, further south the lawn falls gently to the playing field
  const foot = z < 481 ? mix(-1539.5, -1526, (z - 426) / 55) : mix(-1526, -1511.5, (z - 481) / 70), plate = smooth((z - 451) / 9) * (1 - smooth((z - 484) / 13));
  const west = flat + 8.2 * smooth((z - 466) / 12) * (1 - smooth((z - 484) / 12)); // the way over the hill stays level up to the steps
  const edge = mix(rx + flat, -1480.8 + (z - 449) * 0.08, plate), end = z < 482 ? mix(-1479.5, -1474.4 + (z - 452.7) * 0.165, smooth((z - 446) / 9)) : mix(-1469.6, -1467.8, clamp((z - 482) / 12));
  let y = top * (x < rx ? 1 - smooth((rx - west - x) / Math.max(5, rx - west - foot)) : 1 - smooth((x - edge) / Math.max(4, end - edge)));
  if (z > 536) y *= 1 - smooth((z - 536) / 15.5);
  if (z > 520 && z < 545 && x > -1494 && x < -1475) y = mix(y, top, Math.max(clamp((inside(TERRACE, x, z) + 0.1) / 0.5), clamp((inside(STONES, x, z) - 0.53) / 0.22))); // level up to the railing
  for (const [x0, z0, x1, z1, h, half] of STAIRS) { const k = (x - x0) / (x1 - x0), off = Math.abs(z - (z0 + z1) / 2); if (k < 0 || k > 1 || off > half + 4) continue; y = mix(Math.max(0, h * k - 0.1), y, smooth((off - half - 1.55) / 2.45)); }
  return y;
}

/** Floor of the school yard and of the houses around it, metres above the shore; of the ground floor of the community centre at its corner to the boulevard; of the bridge between them. */
export const YARD = 6.6, CENTRE = 8.6, BRIDGE = 7.5;
/** The same of the way beside the field where the steps begin, and of the ground around the hill. */
const PLAZA = 8.95, HILL = 8.8;
/** Faces of the walls: the one east of the steps, the one below the way to the boulevard, the one towards the expressway. They stand on lines of the squares of 3 m, and the ground is high from WALL metres behind them. */
export const WALL = 0.62, WALL_X = -1371, WALL_N = 462, WALL_S = 561;
/** Steps from the way beside the field down to the yard: middle, half their width; first and last riser; three flights of five with level ground between them. The last one stands on a line of the squares of 3 m: between two of them the ground runs straight and would cover the lowest tread. */
export const YARD_STEPS = { x: -1376, half: 1.95, from: 469.12, to: 477, flight: 2.1, every: 3.1, risers: 5 } as const;
/** Height of one of them. */
export const RISER = (PLAZA - YARD) / 3 / YARD_STEPS.risers;
/** Steps from the foot of the hill down to Dan Leckie Way: foot x (on such a line too), head x, z, half their width. */
export const LECKIE_STEPS = { foot: -1542, head: -1535, z: 482, half: 1.5, risers: 12, rise: 1.85 } as const;
/** The way without steps from the sidewalk of Dan Leckie Way up to the foot of the hill, after the bare ground of the elevation model: along the bank to the north, round a corner in front of the steps, on to the hill. Three pieces of ground as wide as a square of 3 m, x0, z0, x1, z1: the place at the sidewalk, the long climb with the corner at its end, the short one. */
export const RAMP = [[-1545, 525, -1539, 528], [-1542, 489, -1539, 525], [-1539, 489, -1527, 492]] as const;
/** Height of the ramp at a place, metres above the shore, and how far beside it that is: 1 where the ground is as it was. Above the ramp the bank begins twice as far away. */
function rampAt(x: number, z: number): [number, number] {
  let off = 99; for (const q of RAMP) { const [x0, z0, x1, z1] = q; off = Math.min(off, Math.hypot(Math.max(x0 - x, x > x1 && q !== RAMP[2] ? (x - x1) / 2 : 0), Math.max(z0 - z, z - z1, 0))); } if (off >= 3) return [0, 1];
  const [foot, long, short] = RAMP, way = clamp((long[3] - z) / (long[3] - short[3])) * (long[3] - short[3]) + clamp((x - short[0]) / (short[2] - short[0])) * (z < short[3] + 3 ? short[2] - short[0] : 0);
  return [mix(riseAt(foot[0], (foot[1] + foot[3]) / 2), HILL, way / (long[3] - short[3] + short[2] - short[0])), off / 3];
}
/** x or z of a place and a value there, again and again; straight in between. */
const along = (l: readonly number[], t: number): number => { let i = 2; while (i < l.length - 2 && t > l[i]!) i += 2; return mix(l[i - 1]!, l[i + 1]!, clamp((t - l[i - 2]!) / (l[i]! - l[i - 2]!))); };
const UPPER = [-1474, HILL, -1455, 8.9, -1443, 9.1, -1384, 9.05, -1381, PLAZA, -1372, PLAZA, -1363, 8.75], LOWER = [-1474, HILL, -1455, 8.3, -1440, 7.6, -1420, 7.2, -1400, 6.85, -1385, YARD], EVEN = [-1455, 505, -1440, 500, -1420, 489, -1400, 484, -1385, 478, -1380, 476.9], EDGE = [-1400, 470, -1381, 468.6]; // … where it begins to fall, and where it has come down to the lower lawns
const KERB = [-1546, 435, -1537, 422, -1520, 418.7, -1480, 415.5, -1440, 415.3, -1400, 417.8, -1380, 421.3, -1360, 425], CREST = [440, -1540, 482, -1531, 553, -1513], BANK = [-1545, 553, -1470, 555, -1440, 556, -1400, 553, -1375, 552, -1363, 552.5, -1351, WALL_S - WALL - 0.05], FOOT = [-1545, 570, -1500, 572, -1440, 575, -1420, 573, -1400, 569, -1375, 566, -1363, 565, -1351, WALL_S - WALL];
/** How far down the steps to the yard one is, 0 at their head, 1 at the foot. */
export const yardWay = (z: number): number => { const s = YARD_STEPS, d = z - s.from; let k = 0; for (let i = 0; i < 3; i++) k += clamp((d - i * s.every) / s.flight); return k / 3; };
/** Metres that the steps to the yard, or the slope beside them, lie above the land. */
export const yardSlope = (x: number, z: number): number => (landBase() === null ? 0 : mix(PLAZA, YARD, yardWay(z)) - riseAt(x, z));
/** The same for the steps to Dan Leckie Way. */
export const leckieSlope = (x: number, z: number): number => { if (landBase() === null) return 0; const l = LECKIE_STEPS, foot = riseAt(l.foot, l.z); return mix(foot, HILL, clamp((x - l.foot) / (l.head - l.foot))) - riseAt(x, z); };
/** Metres that the terraces lie above the land, below it where that is less: 0 without the new land, and beside them. */
export function terraceHeight(x: number, z: number): number {
  if (!LAND_FINE || landBase() === null || x < HILL_BOX[0] || x > HILL_BOX[2] || z < HILL_BOX[1] || z > HILL_BOX[3]) return 0; const land = riseAt(x, z);
  if (x >= WALL_X - WALL && z >= WALL_N - WALL) { // yard, passage and the way behind the school, which comes down to the end of Brunel Court
    if (z >= WALL_S - WALL && x > -1351) return 0; if (x > -1355 && z < 464) return 0;
    const k = mix(clamp((-1263 - x) / 12), clamp((-1271 - x) / 70), clamp((z - 503) / 44)); return (YARD - land) * k * (1 - smooth((z - along(BANK, x)) / (along(FOOT, x) - along(BANK, x))));
  }
  if (x > -1355) return 0; let y = mix(along(UPPER, x), along(LOWER, x), clamp((z - along(EDGE, x)) / (along(EVEN, x) - along(EDGE, x))));
  const s = YARD_STEPS, beside = Math.abs(x - s.x) - s.half; if (beside < 3.2 && z > s.from - 4 && z < s.to + 4) y = mix(z >= s.to ? YARD : mix(PLAZA, YARD, yardWay(z)) - (z > s.from ? 0.2 : 0), y, smooth((beside - 0.8) / 2.4));
  const west = clamp((x + 1545.5) / (along(CREST, z) + 1545.5)); let h = (y - land) * smooth((z - along(KERB, x) - 3.2) / 12) * smooth(west) * (1 - smooth((z - along(BANK, x)) / (along(FOOT, x) - along(BANK, x))));
  if (x < RAMP[2][2] + 3) { const [level, side] = rampAt(x, z); if (side < 1) h = mix(level - land, h, smooth(side)); }
  const l = LECKIE_STEPS, off = Math.abs(z - l.z) - l.half; if (x > l.foot - 4.5 && x < l.head + 3 && off < 4) { const k = (x - l.foot) / (l.head - l.foot); return mix(leckieSlope(x, z) - (k > 0 && k < 1 ? 0.12 : 0), h, Math.max(smooth((off - 1.5) / 2.5), clamp(x - l.head - 2))); }
  return h;
}
/** Metres that both flights climb from their foot to a place on them, and what the steps are built on: that as long as the land is not known, which is how tools/data/footholds.ts sees them, then the slopes above. */
const yardClimb = (z: number): number => (PLAZA - YARD) * (1 - yardWay(z)), leckieClimb = (x: number): number => LECKIE_STEPS.rise * clamp((x - LECKIE_STEPS.foot) / (LECKIE_STEPS.head - LECKIE_STEPS.foot));
export const yardFlight = (x: number, z: number): number => (landBase() === null ? yardClimb(z) : yardSlope(x, z)), leckieFlight = (x: number, z: number): number => (landBase() === null ? leckieClimb(x) : leckieSlope(x, z));
/** Metres that what somebody built lies above where footholds.ts found it: on steps their climb is in there already, on a wall it is the ground behind it that counts. */
export function builtOn(x: number, z: number): number {
  const s = YARD_STEPS, l = LECKIE_STEPS; if (landBase() === null) return 0;
  if (Math.abs(x - s.x) < s.half && z > s.from && z < s.to) return yardSlope(x, z) - yardClimb(z); if (Math.abs(z - l.z) < l.half && x > l.foot - 0.4 && x < l.head + 1.9) return leckieSlope(x, z) - leckieClimb(x);
  const b = WALL + 0.06; if (z > WALL_S - b && z < WALL_S + 0.1 && x > -1352 && x < -1276.8) z = WALL_S - b; else if (x > WALL_X - b && x < -1358.3 && z > WALL_N - b && z < WALL_N + 0.1) z = WALL_N - b; else if (x > WALL_X - b && x < WALL_X + 0.1 && z > WALL_N - b && z < 477.7) x = WALL_X - b;
  return terraceHeight(x, z);
}
/** Metres that the park lies above the pavement, 0 around it. */
export const hillHeight = (x: number, z: number): number => heapHeight(x, z) + terraceHeight(x, z);
