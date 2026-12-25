/**
 * Works in the street: three to five small sites in the whole city. The calendar says where: every kind lasts some days, then the next one turns up elsewhere, and on a given date
 * everybody finds them in the same places. They are chosen from the map where a stretch of curb lane or parking lane, a wall or a utility box is straight, long enough and has nothing
 * in the way. A site says what stands where, who works there and when, and what may no longer be driven on, parked on or walked through. The models come from app/works.ts, and only
 * once somebody gets near.
 */
import type { StreetsFile } from '../shared/city-types.ts';
import { CURB_H } from '../shared/geo-ref.ts';
import { SHEET } from '../shared/sheets.ts';
import { cartPlaces } from '../shared/stands.ts';
import type { Ctx } from './ctx.ts';
import type { Doors } from './doors.ts';
import type { Parked } from './parked.ts';
import type { Prebuilt } from './prebuilt.ts';
import { F, LANE, type Net } from './lanes.ts';
import { KERB_Y, PASS, type Peds } from './peds.ts';
import type { Traffic } from './traffic.ts';
import { ACT, LIGHT, VT, WHO, type VehicleState } from './types.ts';
import { Buckets, Rand, hash2, hypot, wrap } from './util.ts';
import type { Walk } from './walk.ts';

/** Where the beacon lies flat on the roof: how high, and how far in front of the middle; van, then pickup. */
const ROOF = [2.505, 0.1, 1.921, -0.3];
/** A trench along the curb, a utility box that somebody has opened, a scaffold with a way through under it, a crew at a manhole; and, as everybody in Montréal knows them, cones around a closed piece of street with nobody there. */
export const WORK = { Trench: 0, Box: 1, Scaffold: 2, Manhole: 3, Cones: 4 } as const;
/** What somebody there has in both hands. */
export const TOOL = { None: 0, Shovel: 1, Breaker: 2, Paddle: 3, Levers: 4 } as const;

/** One model: which, where, and the options of Placement in world/objects.ts. */
export interface Thing { m: string; x: number; y: number; z: number; yaw: number; sx?: number; sy?: number; tint?: number; bits?: number; seed?: number }
export interface Man { x: number; z: number; yaw: number; /** Metres above the sidewalk. */ high: number; /** What they do while nothing is in their hands, in turns. */ acts: readonly number[]; tool: number; /** Who that is in Peds, or 0 while nobody is there, and the place in its list. */ id: number; at: number; look: number; t: number }
export interface Site {
  /** Name of the street, and the first and the last day, as in shared/calendar.ts. */ street: string; begins: number; ends: number;
  kind: number; /** Middle, a circle around everything, and the direction of the street. */ x: number; z: number; r: number; yaw: number;
  things: Thing[]; men: Man[]; cars: { type: number; x: number; z: number; yaw: number; tint: number }[];
  /** Circles to walk around: x, z, radius. */ round: [number, number, number][]; /** Circles in which nobody may park or stand. */ keep: [number, number, number][];
  /** The lane that is closed, or -1, and from where to where. */ el: number; from: number; to: number;
  /** The excavator, looking along the trench, and how far it turns to the left to dig and to empty its bucket. */ dig: { x: number; z: number; yaw: number; cut: number; tip: number } | null;
  /** Amber lamps that throw light on the street at night: x, y, z, seed of the flashing. */ amber: [number, number, number, number][]; /** Lamps under a roof. */ glow: [number, number, number][];
}

const MTL = SHEET.id === 'montreal';
/** Nobody works on these days either. */ const FREE = ['01-01', '07-01', '12-25', '12-26', ...(MTL ? ['06-24'] : [])];
/** Ids of the vehicles of a crew; everything from 0x80000000 on has nobody inside. */ const CREW = 0xc0000000;
/** So near a crew turns up, so far away it goes. */ const COME = 225, GO = 270;
/** Metres from one site to the next. */ const APART = MTL ? 125 : 260;
/** What there is of each kind: for how many days, and how often at all; the last two not in winter. Those that stay longest choose first. */
const ROTA: readonly (readonly [kind: number, days: number, chance: number])[] = MTL ? [...Array.from({ length: 4 }, () => [WORK.Scaffold, 19, 1] as const), ...Array.from({ length: 6 }, () => [WORK.Trench, 9, 1] as const), ...Array.from({ length: 11 }, () => [WORK.Cones, 9, 1] as const), ...Array.from({ length: 4 }, () => [WORK.Manhole, 5, 1] as const), [WORK.Box, 3, 1], [WORK.Box, 3, 1]]
  : [[WORK.Scaffold, 19, 1], [WORK.Trench, 6, 1], [WORK.Box, 3, 1], [WORK.Trench, 5, 0.45], [WORK.Manhole, 2, 0.6]];
/** The most there can be at a time. */ export const MOST_SITES = ROTA.length;

/** Do they work at this hour? On weekdays by day; at night and at the weekend only the closure stays, with its lamps. */
export const working = (kind: number, hour: number, weekday: number, storm: number): boolean => storm < 0.6 && weekday > 0 && weekday < 6 && (kind === WORK.Trench ? hour > 7 && hour < 17.5 : kind === WORK.Scaffold ? hour > 7.5 && hour < 16.5 : hour > 8 && hour < 16);

/** The round of the excavator, seconds: from the trench (0) to the heap (1), boom above level, stick and bucket forward of straight down in radians, and how full the bucket is. Worked out from where the teeth have to be (DIGGER in models/props/works.ts): along the slope at the end of the trench, then up. */
const ROUND: readonly (readonly [number, number, number, number, number, number])[] = [
  [0, 0, 0.35, 0.5, 0.85, 0], [1.8, 0, -0.18, 0.54, 0.5, 0], [3.8, 0, 0.05, 0.34, -0.2, 0.35], [5, 0, 0.05, 0.4, -0.8, 0.8], [6.3, 0, 0.32, -0.15, -1.35, 1], [7.8, 0.3, 0.86, 0.5, -1.4, 1], [9.8, 1, 1, 0.64, -1.35, 1], [11, 1, 0.97, 0.57, 0.3, 0.35], [11.9, 1, 0.98, 0.55, 0.6, 0], [14.2, 0.1, 0.68, 0.51, 0.8, 0], [16, 0, 0.35, 0.5, 0.85, 0],
];
/** Boom, stick and bucket put down on the ground for the night. */ const PARKED = [0, 0.27, -0.61, 0.1, 0] as const;
/** Where the machine is in its round: turn, boom, stick, bucket, load. */
function digging(clock: number, on: boolean, cut: number, tip: number, out: Float64Array): void {
  if (!on) { for (let k = 0; k < 5; k++) out[k] = PARKED[k]!; return; }
  const t = clock % ROUND[ROUND.length - 1]![0]; let i = 1; while (ROUND[i]![0] < t) i++; const a = ROUND[i - 1]!, b = ROUND[i]!, u = (t - a[0]) / (b[0] - a[0]), s = u * u * (3 - 2 * u);
  for (let k = 0; k < 5; k++) out[k] = a[k + 1]! + (b[k + 1]! - a[k + 1]!) * s; out[0] = cut + (tip - cut) * out[0]!;
}

/** A site while it is laid out: metres along the street from where it begins, and to the right. */
class Plan {
  readonly s: Site; readonly yaw: number;
  constructor(readonly street: string, kind: number, readonly ox: number, readonly oz: number, readonly tx: number, readonly tz: number, long: number, mid: number, readonly R: Rand) {
    this.yaw = Math.atan2(-tx, -tz); this.s = { street, begins: 0, ends: 0, kind, x: this.X(long / 2, mid), z: this.Z(long / 2, mid), r: long / 2 + 4, yaw: this.yaw, things: [], men: [], cars: [], round: [], keep: [], el: -1, from: 0, to: 0, dig: null, amber: [], glow: [] };
  }
  X(t: number, u: number): number { return this.ox + this.tx * t - this.tz * u; }
  Z(t: number, u: number): number { return this.oz + this.tz * t + this.tx * u; }
  /** `turn`: 0 looks along the street, half a turn at those who come, a quarter to the left. */
  put(m: string, t: number, u: number, y = 0, turn = 0, more: Partial<Thing> = {}): this { this.s.things.push({ m, x: this.X(t, u), y, z: this.Z(t, u), yaw: this.yaw + turn, ...more }); return this; }
  /** A lamp that flashes: `bits` 4 is the left indicator in uber.wgsl. */
  flash(m: string, t: number, u: number, y = 0, turn = 0): this { const seed = Math.floor(this.R.next() * 64) / 64; return this.put(m, t, u, y, turn, { bits: 4, seed }); }
  man(t: number, u: number, turn: number, tool: number, acts: readonly number[] = [ACT.Idle], high = 0): this { this.s.men.push({ x: this.X(t, u), z: this.Z(t, u), yaw: wrap(this.yaw + turn), high, acts, tool, id: 0, at: -1, look: 0, t: 0 }); return this; }
  car(type: number, t: number, u: number): this { this.s.cars.push({ type, x: this.X(t, u), z: this.Z(t, u), yaw: this.yaw + (this.R.next() - 0.5) * 0.02, tint: 0.02 + 0.1 * this.R.next() }); return this; }
  round(t: number, u: number, r: number): this { this.s.round.push([this.X(t, u), this.Z(t, u), r]); return this; }
}

export interface WorksWish {
  seed: number; /** Roofs: metres above the street at x, z. */ heightAt: (x: number, z: number) => number;
  /** What else stands in the streets, tables of restaurants, and places around which there should be no works (each x, z, …). */ more?: ArrayLike<number>; tables?: ArrayLike<number>; shun?: ArrayLike<number>;
  /** Also where the camera stands at the start: somebody asked for these very sites. */ everywhere?: boolean;
}

export class Works {
  /** Those of this visit. They stay until the end of it, even if the clock runs past midnight. */ readonly sites: Site[] = [];
  private folk: Peds | null = null; private places: Places | null = null; private readonly known = new Map<number, Site | null>(); private readonly shut = new Set<number>(); private readonly R: Rand; private readonly A = new Float64Array(5);

  constructor(readonly wish: WorksWish, readonly s: StreetsFile, readonly net: Net, readonly walk: Walk, readonly ctx: Ctx, readonly traffic: Traffic, private readonly parked: Parked, readonly solid: readonly (readonly number[])[], readonly made: Prebuilt | null) { this.R = new Rand(wish.seed); }

  // --- the calendar
  /** Row k of the rota begins with a new site on this day, which is number i of that row. */
  private first(k: number, i: number): number { return i * ROTA[k]![1] - Math.floor(hash2(this.wish.seed + 31, k) * ROTA[k]![1]); }
  private number(k: number, date: number): number { return Math.floor((date + Math.floor(hash2(this.wish.seed + 31, k) * ROTA[k]![1])) / ROTA[k]![1]); }
  /** Site i of row k: nowhere near those of the rows before it that are there on any of its days, and in another street. */
  private site(k: number, i: number): Site | null {
    const key = i * 32 + k; let q = this.known.get(key); if (q !== undefined) return q; const [kind, days, chance] = ROTA[k]!, a = this.first(k, i), R = new Rand(Math.floor(hash2(this.wish.seed + k * 7, i) * 0x7fffffff)); q = null;
    if (R.next() < chance) {
      const others: Site[] = []; for (let j = 0; j < k; j++) for (let n = this.number(j, a); n <= this.number(j, a + days - 1); n++) { const o = this.site(j, n); if (o) others.push(o); }
      this.places ??= new Places(this); q = this.places.find(kind, R, (x, z) => others.every((o) => hypot(o.x - x, o.z - z) > APART), (street) => others.every((o) => o.street !== street)); if (q) { q.begins = a; q.ends = a + days - 1; }
    }
    this.known.set(key, q); return q;
  }
  /** All sites of a date. */
  on(date: number, winter = false): Site[] { const o: Site[] = []; for (let k = 0; k < (winter && !MTL ? 3 : ROTA.length); k++) { const q = this.site(k, this.number(k, date)); if (q) o.push(q); } return o; }

  /** Opens the sites, once it is known what day it is. */
  begin(folk: Peds): void {
    this.folk = folk; if (this.sites.length) return; const c = this.ctx, round: [number, number, number][] = [];
    for (const q of this.on(Math.max(0, c.date), c.day < 80 || c.day > 334 || c.snowCover > 0.3)) {
      if (!this.wish.everywhere && hypot(q.x - c.x, q.z - c.z) < q.r + 6) continue; // somebody stands there already
      this.sites.push(q); round.push(...q.round); for (const [x, z, r] of q.keep) { folk.posts.clear(x, z, r); this.parked.bar(x, z, r); } if (q.el >= 0) this.shut.add(this.net.edge[q.el]!);
    }
    this.places = null; if (round.length) this.walk.block(round);
  }
  /** Closes the lanes, after the streets have been emptied. */
  close(): void { for (const q of this.sites) if (q.el >= 0) { this.traffic.shut(q.el, q.from, q.to); const b = this.net.beside[q.el]!; if (b >= 0) this.traffic.shut(b, q.from, q.to); } }
  /** Is there a closed lane beside lane el? */
  closed(el: number): boolean { return this.shut.has(this.net.edge[el]!); }
  busy(q: Site): boolean { const c = this.ctx, d = c.date < 0 ? '' : new Date(c.date * 864e5).toISOString().slice(5, 10); return !FREE.includes(d) && working(q.kind, c.hour, c.weekday, c.storm); }
  /** How the excavator of a site stands now: turn, boom, stick, bucket, load. False = nobody works. */
  pose(q: Site, out: Float64Array): boolean { const on = this.busy(q); if (q.dig) digging(this.ctx.clock, on, q.dig.cut, q.dig.tip, out); return on; }
  /** Everybody was sent away: the crews are there from the start. */
  fill(): void { for (const q of this.sites) for (const m of q.men) m.id = 0; this.update(0, true); }

  update(dt: number, now = false): void {
    const c = this.ctx, F = this.folk; if (!F) return;
    for (const q of this.sites) {
      const d = hypot(q.x - c.cx, q.z - c.cz), on = this.busy(q), came = on && d < COME; if (d > GO + 60 && !q.men.some((m) => m.id)) continue; if (q.dig) this.pose(q, this.A);
      for (const m of q.men) {
        const i = m.id ? F.find(m.id, m.at) : -1; m.at = i; if (i < 0) m.id = 0;
        if (i < 0) { if (came && (now || c.quiet || c.hidden(m.x, m.z, 40, 200))) this.come(m, F); continue; }
        if (d > GO || (!on && c.hidden(m.x, m.z, 30, 200))) { F.dismiss(i); m.id = 0; continue; }
        if (m.tool === TOOL.Levers) { const yaw = q.yaw + this.A[0]!, s = Math.sin(yaw), k = Math.cos(yaw), ox = SEAT.x, oz = SEAT.z; F.x[i] = q.dig!.x + k * ox + s * oz; F.z[i] = q.dig!.z - s * ox + k * oz; F.yaw[i] = wrap(yaw); F.stand(i, wrap(yaw)); F.pass[i] = PASS.Stay | PASS.Stairs; }
        else if ((m.t -= dt) < 0) { m.t = this.R.range(9, 34); F.act[i] = m.tool ? ACT.Idle : m.acts[this.R.int(m.acts.length)]!; }
      }
    }
  }
  private come(m: Man, F: Peds): void {
    const i = F.hire(m.x, m.z, m.yaw, 0, 0, WHO.Worker); if (i < 0) { F.makeRoom(); return; } m.id = F.id[i]!; m.at = i; m.look = F.look[i]!; m.t = this.R.range(4, 30);
    F.act[i] = m.tool === TOOL.Levers ? ACT.Sit : m.tool ? ACT.Idle : m.acts[0]!; if (m.high) { F.floor(i, m.high); F.pass[i] = PASS.Stay | PASS.Stairs; }
  }

  /** The vans of the crews, among the vehicles near the camera. */
  write(o: VehicleState, n: number, max: number): number {
    const c = this.ctx; let k = 0;
    for (const q of this.sites) for (const v of q.cars) {
      k++; if (n >= max || hypot(v.x - c.x, v.z - c.z) > 420) continue; o.id[n] = CREW | k; o.type[n] = v.type; o.x[n] = v.x; o.y[n] = 0; o.z[n] = v.z; o.yaw[n] = v.yaw; o.pitch[n] = 0; o.speed[n] = 0; o.dist[n] = 0; o.steer[n] = 0; o.tint[n] = v.tint; o.lights[n] = this.busy(q) ? LIGHT.Left | LIGHT.Right : 0; n++;
    }
    return n;
  }
}
/** Where the operator sits on the turning house, and how high the floor under the feet is. */ export const SEAT = { x: -0.12, z: 0.26, floor: 0.66 } as const;

/** Looks for places. Only used at the start. */
class Places {
  private readonly stuff: Buckets; private readonly trees: Buckets; private readonly crossings: Buckets; private readonly doors: Buckets | null; private readonly kerbs: number[] = []; private readonly paths: number[] = []; private readonly boxes: number[] = []; /** Outlines of houses, by squares of 40 m. */ private readonly houses = new Map<number, number[]>(); private readonly X: number[] = []; private readonly Z: number[] = [];
  /** Stops; and where taxis, vans and food trucks have to get to the curb, among them the entrances of hotels. */ private readonly stops: number[]; private readonly kept: number[] = []; private readonly tables: ArrayLike<number>; /** Hot dog carts, where people stand in line. */ private readonly carts: number[]; private readonly shun: number[]; private readonly solid: readonly (readonly number[])[]; private readonly d: Doors | null;
  constructor(readonly w: Works) {
    const { s, net: n, walk, wish, made } = w, X = this.X, Z = this.Z, add = (x: number, z: number): void => { X.push(x); Z.push(z); }, more = wish.more ?? [], d = (this.d = made?.doors ?? null); this.solid = w.solid; this.tables = wish.tables ?? []; this.carts = cartPlaces(s.furniture).flatMap((q) => [q[1], q[2]]);
    for (const t of s.trees) add(t[0], t[1]); for (const t of s.lamps) add(t[0], t[1]); for (const t of s.signals) add(t[0], t[1]); s.furniture.forEach((f, i) => { if (f[0] === 'utility_box') this.boxes.push(i); if (f[0] === 'food_truck') this.kept.push(f[1], f[2]); if (f[0] !== 'manhole' && f[0] !== 'pigeon' && f[0] !== 'gull') add(f[1], f[2]); }); for (const p of (s as unknown as { columns?: number[][] }).columns ?? []) add(p[0]!, p[1]!); for (const p of s.pillars ?? []) add(p[0]!, p[1]!); for (let i = 0; i < more.length; i += 2) add(more[i]!, more[i + 1]!);
    this.trees = new Buckets(X, Z, s.trees.length, 8); this.stuff = new Buckets(X, Z, X.length, 8); this.doors = d && new Buckets(d.x, d.z, d.n, 8); this.crossings = new Buckets(n.crossings.map((q) => q.ax + q.dx * q.len * 0.5), n.crossings.map((q) => q.az + q.dz * q.len * 0.5), n.crossings.length, 32);
    this.stops = s.stops.flatMap((q) => (q.kind === 'subway' ? [] : [q.x, q.z])); for (const v of made?.bays?.keep ?? []) this.kept.push(v);
    this.shun = [...Array.from(wish.shun ?? []).flatMap((v, i, a) => (i % 2 ? [] : [v, a[i + 1]!, 45])), ...corner(s, /^King Street/, /^Bathurst Street/).flatMap(([x, z]) => [x, z, 130])]; // (a subway station is being built there: src/models/landmarks)
    for (let l = 0; l < n.nLanes; l++) { const e = s.edges[n.edge[l]!]!; if (n.kind[l] === LANE && n.right[l]! < 0 && !(n.flag[l]! & (F.Bike | F.Rail | F.Elevated | F.Trap | F.Exit | F.Entry | F.Tram)) && !e.elev && !e.tram && !e.bike && e.name && e.cls !== 'motorway' && e.cls !== 'service' && e.cls !== 'pedestrian' && n.len[l]! > 60 && !/Gardiner|Lake Shore/.test(e.name)) this.kerbs.push(l); }
    for (let e = 0; e < walk.nE; e++) if (walk.kind[e] === 0 && !walk.shut[e] && !walk.lane[e] && walk.kerb[e] && walk.len[e]! > 15 && walk.dens[e]! > 0.03) this.paths.push(e);
    this.solid.forEach((p, i) => { let a = 1e9, b = 1e9, c = -1e9, e = -1e9; for (let k = 0; k < p.length; k += 2) { a = Math.min(a, p[k]!); c = Math.max(c, p[k]!); b = Math.min(b, p[k + 1]!); e = Math.max(e, p[k + 1]!); } for (let u = Math.floor((a - 3) / 40); u <= Math.floor((c + 3) / 40); u++) for (let v = Math.floor((b - 3) / 40); v <= Math.floor((e + 3) / 40); v++) { const k = u * 4096 + v, l = this.houses.get(k); if (l) l.push(i); else this.houses.set(k, [i]); } });
  }
  private any2(list: ArrayLike<number>, x: number, z: number, r: number): boolean { for (let i = 0; i < list.length; i += 2) if (hypot(list[i]! - x, list[i + 1]! - z) < r) return true; return false; }
  private stop(x: number, z: number, r = 34): boolean { return this.any2(this.stops, x, z, r); }
  private patio(x: number, z: number, r: number): boolean { return this.any2(this.tables, x, z, r); }
  /** Do taxis, vans or guests of a hotel need this place? */ private hotel(x: number, z: number): boolean { return this.any2(this.kept, x, z, 13); }
  /** The street that a place on the sidewalk belongs to. */
  private street(x: number, z: number): string { let best = 30, name = ''; for (const e of this.w.s.edges) { if (!e.name || e.elev || e.cls === 'service') continue; const p = e.pts; for (let k = 0; k + 3 < p.length; k += 2) { const ax = p[k]!, az = p[k + 1]!, dx = p[k + 2]! - ax, dz = p[k + 3]! - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))), d = hypot(ax + dx * t - x, az + dz * t - z); if (d < best) { best = d; name = e.name; } } } return name; }
  private near(b: Buckets | null, X: ArrayLike<number>, Z: ArrayLike<number>, x: number, z: number, r: number): boolean { return !!b && b.some(x, z, r, (i) => (X[i]! - x) ** 2 + (Z[i]! - z) ** 2 < r * r); }
  /** Is anything in the way within r? */ private any(x: number, z: number, r: number): boolean { return this.near(this.stuff, this.X, this.Z, x, z, r); }

  find(kind: number, R: Rand, apart: (x: number, z: number) => boolean, other: (street: string) => boolean): Site | null {
    const road = kind === WORK.Trench || kind === WORK.Manhole || kind === WORK.Cones, from = road ? this.kerbs : kind === WORK.Box ? this.boxes : this.paths, n = this.w.net, w = this.w.walk, f = this.w.s.furniture; if (!from.length) return null;
    for (let k = 0; k < 6000; k++) {
      const i = from[R.int(from.length)]!, x = road ? n.cx[i]! : kind === WORK.Box ? f[i]![1] : w.X[w.A[i]!]!, z = road ? n.cz[i]! : kind === WORK.Box ? f[i]![2] : w.Z[w.A[i]!]!;
      // more of them where more people come by; in the outer parts one would hardly see any
      if (R.next() > 0.02 + (MTL ? Math.exp(-((x - 250) ** 2 + (z + 60) ** 2) / 1150 ** 2) : Math.exp(-((x + 350) ** 2 + (z + 330) ** 2) / 950 ** 2)) || !apart(x, z)) continue;
      const q = kind === WORK.Trench ? this.trench(i, R) : kind === WORK.Manhole ? this.manhole(i, R) : kind === WORK.Box ? this.box(i, R) : kind === WORK.Cones ? this.cones(i, R) : this.scaffold(i, R); if (!q || !apart(q.x, q.z) || !other(q.street)) continue;
      let ok = true; for (let j = 0; j < this.shun.length; j += 3) if (hypot(this.shun[j]! - q.x, this.shun[j + 1]! - q.z) < this.shun[j + 2]!) ok = false; if (ok) return q;
    }
    return null;
  }

  /** A straight stretch at the curb, `long` metres with the way in: where it begins on the lane, and how far the curb is from the lane's path; wide = 0 if there is none. */
  private stretch(l: number, R: Rand, long: (park: boolean) => number): { s: number; kerb: number; wide: number; park: boolean; tx: number; tz: number; x: number; z: number } | null {
    const { net: n, s: S } = this.w, e = S.edges[n.edge[l]!]!, lay = n.layouts[n.edge[l]!]!, back = n.dir[l] === 1, park = e.parking[back ? 1 : 0], L = long(park), room = n.len[l]!, ahead = park ? 9 : 46, after = park ? 12 : 32;
    if (room < ahead + L + after || (!park && (n.cnt[l]! < 2 || n.left[l]! < 0 || n.flag[n.left[l]!]! & F.Tram || this.w.traffic.busEdge[n.edge[l]!]))) return null;
    const s = R.range(ahead, room - after - L), kerb = e.width / 2 + (back ? lay.back[0]! : -lay.fwd[0]!), P = [0, 0], a = [0, 0]; at(n, l, s, a); at(n, l, s + L, P); const D = hypot(P[0]! - a[0]!, P[1]! - a[1]!) || 1, tx = (P[0]! - a[0]!) / D, tz = (P[1]! - a[1]!) / D, road = n.road;
    if (this.stop(a[0]! + tx * L * 0.5, a[1]! + tz * L * 0.5)) return null;
    for (let t = park ? -4 : -24; t <= L + 6; t += 1) {
      if (t % 4 === 0) { at(n, l, s + t, P); if (Math.abs(-(P[0]! - a[0]!) * tz + (P[1]! - a[1]!) * tx) > 0.13) return null; } if (t < -3) continue;
      const x = a[0]! + tx * t, z = a[1]! + tz * t, on = (u: number): boolean => road.at(x - tz * u, z + tx * u); if (!on(kerb - 0.5) || on(kerb + 0.7) || on(kerb + 1.4)) return null; // a driveway, or a bend of the curb
      if (t % 5 === 0 && (this.patio(x - tz * kerb, z + tx * kerb, 13) || this.near(this.crossings, this.crossings.x, this.crossings.z, x, z, 24))) return null;
    }
    for (let i = 0; i < this.kept.length; i += 2) { const dx = this.kept[i]! - a[0]!, dz = this.kept[i + 1]! - a[1]!, t = dx * tx + dz * tz; if (t > -16 && t < L + 16 && Math.abs(dx * tz - dz * tx) < 9) return null; } // taxis and vans have to get in and out
    return { s, kerb, wide: park ? 2.3 : kerb + n.laneW[l]! / 2 - 0.12, park, tx, tz, x: a[0]!, z: a[1]! };
  }
  /** Signs on the sidewalk before the site, where nothing else stands. */
  private signs(p: Plan, K: number, list: readonly (readonly [string, number])[]): void { for (const [m, at] of list) for (const d of [0, 1.5, -1.5, 3, -3, 4.5]) { const t = at + d, u = K + 0.62, x = p.X(t, u), z = p.Z(t, u); if (this.any(x, z, 1.1) || this.any2(this.carts, x, z, 5) || this.w.net.road.at(x, z) || this.w.walk.noGo.at(x, z)) continue; p.put(m, t, u, CURB_H, Math.PI).round(t, u, 0.34); break; } }
  /** The way in: from the curb over to the edge of what is closed. */
  private taper(p: Plan, K: number, W: number, T: number, step: number, m: string, lit: number): void { const n = Math.round(T / step); for (let i = 0; i <= n; i++) { const t = (i * T) / n, u = K - 0.42 - (W - 0.74) * (i / n); if (lit && i % lit === 0) p.flash(m + '_lit', t, u, 0, Math.PI); else p.put(m, t, u, 0, p.R.next() * 6); } }

  /** A row of barrels or cones. Where something else stands (`shut`: middle and half the length) they move to its nearer end, and never closer together than 1.4 m. */
  private row(p: Plan, m: string, u: number, from: number, to: number, step: number, shut: readonly (readonly [number, number])[], high = (_: number): number => 0): void {
    let last = -9; for (let a = from; a < to; a += step) { let t = a; for (const [c, h] of shut) if (Math.abs(t - c) < h) t = t < c ? c - h : c + h; if (t - last < 1.4 || t > to || shut.some(([c, h]) => Math.abs(t - c) < h - 1e-6)) continue; last = t; p.put(m, t, u, high(t), p.R.next() * 6); }
  }
  private trench(l: number, R: Rand): Site | null {
    const q = this.stretch(l, R, (park) => (park ? 39 : 57)); if (!q) return null; const K = q.kerb, W = q.wide, T = q.park ? 8 : 20, long = q.park ? 39 : 57, p = new Plan(this.w.s.edges[this.w.net.edge[l]!]!.name, WORK.Trench, q.x, q.z, q.tx, q.tz, long, K - W / 2, R), S = p.s, mid = K - W / 2 - (q.park ? 0 : 0.12), k = q.park ? 0.76 : 1, L = 8.4 * k; let t = T + (q.park ? 1.6 : 2.6);
    this.taper(p, K, W, T, q.park ? 2.7 : 3.4, 'w_barrel', 2); this.signs(p, K, q.park ? [['w_dig', -9]] : [['w_dig', -32], ['w_merge', -13]]);
    if (!q.park) { p.flash('w_arrow', t, mid, 0, Math.PI); S.amber.push([p.X(t - 0.4, mid), 2.2, p.Z(t - 0.4, mid), S.things[S.things.length - 1]!.seed!]); t += 2.6; } else { p.put('w_barrier', t, mid, 0, Math.PI, { sx: 0.95 }); t += 1.2; }
    // the van stands between the traffic and those who work
    p.car(R.next() < 0.5 ? VT.Van : VT.Pickup, t + 3, mid); { const v = S.cars[0]!, h = v.type === VT.Van ? ROOF[0]! : ROOF[2]!, at = t + 3 + (v.type === VT.Van ? ROOF[1]! : ROOF[3]!); p.flash('w_beacon', at, mid, h); S.amber.push([p.X(at, mid), h + 0.15, p.Z(at, mid), S.things[S.things.length - 1]!.seed!]); } t += 7;
    const m = t + 1.2, tu = K - (q.park ? 0.75 : 0.98), d0 = m + 2.5, pile = K - W + (q.park ? 0.55 : 0.88), a0 = m + 2.75; S.dig = { x: p.X(m, mid), z: p.Z(m, mid), yaw: p.yaw, cut: -Math.atan2(tu - mid, 3.4), tip: Math.atan2(mid - pile, 2.75) }; p.put('w_ex_base', m, mid); p.man(m, mid, 0, TOOL.Levers, [ACT.Sit], SEAT.floor - KERB_Y);
    p.put('w_trench', d0 + L / 2, tu, 0, 0, { sx: k, sy: 1 }).put('w_plate', d0 + L + 1.24 * k, tu, 0, R.range(-0.04, 0.04), { sx: k, sy: 1 }).put('w_earth', a0, pile, 0, R.next() < 0.5 ? 0 : Math.PI, { sx: q.park ? 0.62 : 0.86 });
    const pipes = d0 + L - (q.park ? 1.8 : 3.4), end = d0 + L, stones = end + 4.7; p.put('w_pipes', pipes, K - W + (q.park ? 0.42 : 0.98)).put('w_gravel', stones, K - Math.min(1.35, W / 2), 0, R.next() * 6, { sx: q.park ? 0.8 : 1 });
    const barrow = R.next() < 0.7; if (barrow) p.put('w_barrow', end + (q.park ? 3.1 : 3.2), K - W + (q.park ? 0.48 : 0.62), 0, R.range(-0.12, 0.12)); // the shovel is emptied to the left, into it
    // an orange net between those who walk and the hole, as long as the hole; barrels everywhere else, barriers at the far end
    const n = Math.ceil((L + 0.6) / 2.4), f0 = d0 + L / 2 - n * 1.2; for (let i = 0; i < n; i++) p.put('w_mesh', f0 + 1.2 + i * 2.4, K - 0.17, 0, Math.PI / 2); const guard: [number, number] = [m - 1.75, 0.75], edge = end + 2.48 * k;
    this.row(p, 'w_barrel', K - 0.42, T + 5, long - 3, 4, [[f0 + n * 1.2, n * 1.2 + 0.7], [edge, 0.34], [stones, q.park ? 1.35 : 1.6], guard, ...(W < 3.3 ? [[m - 5.2, 3.35]] as [number, number][] : []), ...(q.park ? [[m - 0.15, 1.6], [end + 2.95, 0.8]] as [number, number][] : [])], (a) => (a > end && a < edge ? 0.03 : 0)); // (one of them on the steel plate)
    // towards the traffic: where a whole lane is closed barrels; beside a row of parked cars cones, and only in the gaps, for cyclists ride close by there
    if (q.park) this.row(p, 'w_cone', K - W + 0.24, T + 2.6, long - 3, 1.9, [[m - 5.2, 3.2], [m - 0.15, 1.6], [a0, 1.2], [pipes, 2.95], ...(barrow ? [[end + 3.1, 1.2]] as [number, number][] : [])]); else this.row(p, 'w_barrel', K - W + 0.3, T + 4.6, long - 3, 4.6, [[a0, 1.8], [end + 0.9, 0.8], ...(W < 3.56 ? [[m - 5.2, 3.35]] as [number, number][] : []), ...(barrow ? [[end + 3.2, 1.35]] as [number, number][] : [])]); p.put('w_barrier', long - 2.4, mid, 0, 0, { sx: q.park ? 0.95 : 1 }).flash('w_barrel_lit', long - 1.6, K - W + 0.34); if (!q.park) p.put('w_barrel', long - 1.4, K - 0.5);
    p.man(end + (q.park ? 2.75 : 2.95), K - W + (q.park ? 1.5 : 1.6), -0.1, TOOL.Shovel); if (!q.park) p.man(8.6, K - 1.05, Math.PI, TOOL.Paddle);
    if (!q.park && R.next() < 0.75) p.man(d0 + L + 0.9, K - W + 0.72, -Math.PI / 2 - 0.35, TOOL.Breaker); if (R.next() < 0.8 || q.park) p.man(m - 1.75, K - 0.66, -0.15, TOOL.None, [ACT.Guard, ACT.Phone, ACT.Drink, ACT.Guard, ACT.Idle]);
    this.close(S, l, q, long, p, K, W); return S;
  }
  /** Tells the traffic about it, and keeps parked cars away. */
  private close(S: Site, l: number, q: { s: number; park: boolean }, long: number, p: Plan, K: number, W: number): void {
    if (!q.park) { S.el = l; S.from = q.s; S.to = q.s + long; } for (let t = q.park ? -2 : 0; t <= long + 2; t += 3) S.keep.push([p.X(t, K - W / 2), p.Z(t, K - W / 2), 4.4]);
  }

  private manhole(l: number, R: Rand): Site | null {
    const q = this.stretch(l, R, (park) => (park ? 24 : 33)); if (!q) return null; const K = q.kerb, W = q.wide, T = q.park ? 5 : 13, long = q.park ? 24 : 33, p = new Plan(this.w.s.edges[this.w.net.edge[l]!]!.name, WORK.Manhole, q.x, q.z, q.tx, q.tz, long, K - W / 2, R), S = p.s, mid = K - W / 2 - (q.park ? 0 : 0.1);
    this.taper(p, K, W, T, q.park ? 1.7 : 2.2, 'w_cone', 0); this.signs(p, K, q.park ? [['w_dig', -7]] : [['w_dig', -26], ['w_merge', -11]]); p.flash('w_barrel_lit', T + 1.4, mid);
    const v = T + 5.6; p.car(VT.Van, v, mid).flash('w_beacon', v + ROOF[1]!, mid, ROOF[0]!); S.amber.push([p.X(v + ROOF[1]!, mid), 2.8, p.Z(v + ROOF[1]!, mid), S.things[S.things.length - 1]!.seed!]);
    const h = v + 6.4; p.put('w_hole', h, mid).put('w_tent', h, mid).put('w_reel', h - 2.3, K - 0.62, 0, R.next()).put('w_generator', h + 2.5, K - 0.62, 0, Math.PI / 2 + R.range(-0.2, 0.2));
    p.put('w_barrier', long - 1.2, mid, 0, 0, { sx: q.park ? 0.95 : 1 });
    this.row(p, 'w_cone', K - W + 0.24, T + 2.4, long - 1, q.park ? 2.1 : 2.6, q.park ? [[v, 3.2], [h, 1.22]] : []);
    p.man(h - 1.55, mid + 0.25, 0.1, TOOL.None, [ACT.Idle, ACT.Guard, ACT.Idle, ACT.Drink]).man(h - 2.15, mid - 0.62, -0.5, TOOL.None, [ACT.Talk, ACT.Phone, ACT.Idle]); this.close(S, l, q, long, p, K, W); return S;
  }

  /** A closed piece of curb with a row of orange cones around it, a barrier, and a steel plate or a heap of gravel in the middle. Whoever put it there has gone. */
  private cones(l: number, R: Rand): Site | null {
    const size = R.range(0, 9), q = this.stretch(l, R, (park) => (park ? 17 : 27) + size); if (!q) return null; const K = q.kerb, W = q.wide, T = q.park ? 5 : 13, long = (q.park ? 17 : 27) + size, p = new Plan(this.w.s.edges[this.w.net.edge[l]!]!.name, WORK.Cones, q.x, q.z, q.tx, q.tz, long, K - W / 2, R), S = p.s, mid = K - W / 2 - (q.park ? 0 : 0.1), what = R.next();
    this.taper(p, K, W, T, q.park ? 1.6 : 2.1, 'w_cone', 0); this.signs(p, K, q.park ? [['w_dig', -7]] : [['w_dig', -26], ['w_merge', -11]]); p.flash('w_barrel_lit', T + 1.3, mid);
    this.row(p, 'w_cone', K - W + 0.24, T + 1.7, long - 0.6, 1.9, []); this.row(p, 'w_barrel', K - 0.45, T + 4, long - 2, 5.5, []); const m = (T + long) / 2 + 1; if (what < 0.45) p.put('w_plate', m, mid, 0, R.range(-0.06, 0.06)); else if (what < 0.75) p.put('w_gravel', m, mid, 0, R.next() * 6, { sx: 0.8 }); else p.put('w_barrier', m, mid, 0, Math.PI / 2 + R.range(-0.5, 0.5), { sx: 0.95 });
    p.put('w_barrier', long - 0.7, mid, 0, 0, { sx: q.park ? 0.95 : 1 }).put('w_cone', long + 0.1, K - W + 0.4, 0, 2); this.close(S, l, q, long, p, K, W); return S;
  }

  /** One of the grey cabinets on the sidewalk, open, behind a small folding guard; people get by on one side of it. */
  private box(i: number, R: Rand): Site | null {
    const [, x, z, yaw] = this.w.s.furniture[i]!, w = this.w.walk, road = this.w.net.road, tx = -Math.sin(yaw), tz = -Math.cos(yaw), WIDE = 1.9, DEEP = 1.75, p = new Plan(this.street(x, z), WORK.Box, x, z, tx, tz, 0, 0, R), S = p.s; S.x = p.X(1, 0); S.z = p.Z(1, 0); S.r = 5; if (!p.street || this.patio(x, z, 9) || this.stop(x, z, 16) || this.hotel(x, z) || this.near(this.crossings, this.crossings.x, this.crossings.z, x, z, 10)) return null;
    // room for the guard and those inside: sidewalk, and nothing else on it
    for (let t = 0.4; t <= 0.3 + DEEP + 0.3; t += 0.3) for (let u = -WIDE / 2 - 0.2; u <= WIDE / 2 + 0.21; u += 0.3) { const a = p.X(t, u), b = p.Z(t, u); if (road.at(a, b) || w.noGo.at(a, b) || this.near(this.doors, this.d?.x ?? [], this.d?.z ?? [], a, b, 1.6) || this.stuff.some(a, b, 0.45, (j) => hypot(this.X[j]! - x, this.Z[j]! - z) > 0.2 && hypot(this.X[j]! - a, this.Z[j]! - b) < 0.45)) return null; }
    // and on every path beside it people must still get by
    const mx = p.X(1.05, 0), mz = p.Z(1.05, 0), R1 = 1.25; let beside = false; for (let e = 0; e < w.nE; e++) {
      if (w.kind[e] === 1 || w.shut[e]) continue; const a = w.A[e]!, dx = mx - w.X[a]!, dz = mz - w.Z[a]!, s = dx * w.ux[e]! + dz * w.uz[e]!, l = -dx * w.uz[e]! + dz * w.ux[e]!; if (s < -R1 || s > w.len[e]! + R1 || l < w.lo[e]! - R1 || l > w.hi[e]! + R1) continue; beside = true; if (w.gap(e, [[l - R1 - 0.35, l + R1 + 0.35]]) < 0.5) return null;
    }
    if (!beside) return null; const H = CURB_H, t0 = 0.34, t1 = t0 + DEEP, r = WIDE / 2;
    p.put('w_cabinet', 0, 0, H).put('w_guard', t0 + DEEP / 2, 0, H).put('w_tools', t0 + 1.3, -0.5, H, 0.4).put('w_cone', t1 + 0.55, -r + 0.1, H, 1).put('w_cone', t1 + 0.5, r - 0.05, H, 4); p.flash('w_barrel_lit', t0 + 0.2, r + 0.5, H);
    p.man(0.86, -0.06, Math.PI, TOOL.None, [ACT.Work, ACT.Work, ACT.Phone]).man(t1 - 0.35, 0.5, Math.PI - 0.6, TOOL.None, [ACT.Guard, ACT.Phone, ACT.Drink, ACT.Talk]);
    for (let a = -r; a <= r + 0.01; a += WIDE / 4) p.round(t1, a, 0.24); for (const s of [-r, r]) for (let a = t0; a < t1; a += 0.45) p.round(a, s, 0.24); p.round(t0 + 0.2, r + 0.5, 0.4).round(t1 + 0.55, -r + 0.1, 0.2).round(t1 + 0.5, r - 0.05, 0.2);
    S.keep.push([p.X(1, 0), p.Z(1, 0), 2.4]); return S;
  }

  /** In front of a straight wall without shop doors: legs to the left and right of those who walk, a roof, and above it the scaffold for whoever works at the wall. */
  private scaffold(e: number, R: Rand): Site | null {
    const w = this.w.walk, road = this.w.net.road, a = w.A[e]!, len = w.len[e]!, BAY = 2.4, DEEP = 2.3, n = Math.min(7, Math.floor((len - 1.2) / BAY)), sg = -w.kerb[e]!, ux = w.ux[e]!, uz = w.uz[e]!, X = w.X[a]!, Z = w.Z[a]!, long = n * BAY, t0 = R.range(0.6, len - 0.6 - long); if (n < 6 || w.hi[e]! - w.lo[e]! < 2.2) return null;
    const wall = this.wall(X, Z, ux, uz, sg, t0 - 0.4, t0 + long + 0.4, sg > 0 ? w.hi[e]! : -w.lo[e]!); if (!wall) return null; const p = new Plan(this.street(X + ux * len * 0.5, Z + uz * len * 0.5), WORK.Scaffold, X, Z, ux, uz, 0, 0, R), S = p.s, c = wall.u - sg * (0.42 + DEEP / 2), out = c - (sg * DEEP) / 2, m = t0 + long / 2; S.x = p.X(m, c); S.z = p.Z(m, c); S.r = long / 2 + 3;
    if (!p.street || this.patio(S.x, S.z, 20) || this.stop(S.x, S.z) || this.hotel(S.x, S.z)) return null;
    for (let t = t0 - 0.6; t <= t0 + long + 0.6; t += 0.8) for (let k = 0; k <= 5; k++) { const u = wall.u - sg * (0.5 + ((DEEP + 0.3) * k) / 5), x = p.X(t, u), z = p.Z(t, u); if (road.at(x, z) || (k > 0 && w.noGo.at(x, z)) || this.any(x, z, k > 3 ? 1.1 : 0.7) || (k === 5 && this.near(this.trees, this.X, this.Z, x, z, 2)) || (k === 0 && this.near(this.doors, this.d?.x ?? [], this.d?.z ?? [], x, z, 2.2))) return null; }
    const face = sg > 0 ? Math.PI / 2 : -Math.PI / 2, H = CURB_H, up = Math.max(1, Math.min(4, Math.floor((wall.high - 4.6) / 2))), R0 = 3.02;
    for (let i = 0; i < n; i++) { const t = t0 + BAY * (i + 0.5); p.put(i === (sg > 0 ? 0 : n - 1) ? 'w_walkway_end' : i === (sg > 0 ? n - 1 : 0) ? 'w_walkway_tail' : 'w_walkway', t, c, H, face); if (i % 3 === 1) S.glow.push([p.X(t, c), H + 2.7, p.Z(t, c)]); for (let k = 0; k < up; k++) if (k < up - 1 || (i > 0 && i < n - 1)) p.put('w_lift', t, wall.u - sg * 0.93, H + R0 + k * 2, face); }
    for (let i = 0; i <= n; i++) p.round(t0 + BAY * i, c + (sg * DEEP) / 2, 0.07).round(t0 + BAY * i, out, 0.07);
    p.man(t0 + long * R.range(0.3, 0.7), wall.u - sg * 0.62, face + Math.PI, TOOL.None, [ACT.Work], R0 + 0.06).man(t0 - 0.95, wall.u - sg * 0.55, Math.PI * 0.75, TOOL.None, [ACT.Guard, ACT.Phone, ACT.Drink]); if (up > 1 && R.next() < 0.6) p.man(t0 + long * 0.55, wall.u - sg * 0.62, face + Math.PI, TOOL.None, [ACT.Work, ACT.Idle], R0 + 2.06);
    for (let t = t0; t <= t0 + long; t += 2) S.keep.push([p.X(t, c), p.Z(t, c), 1.7]); return S;
  }
  /** The house that stands along a footpath: how far its wall is from the path's line, right positive, and how high it is. */
  private wall(X: number, Z: number, ux: number, uz: number, sg: number, t0: number, t1: number, half: number): { u: number; high: number } | null {
    const mx = X + (ux * (t0 + t1)) / 2 - uz * sg * half, mz = Z + (uz * (t0 + t1)) / 2 + ux * sg * half;
    for (const i of this.houses.get(Math.floor(mx / 40) * 4096 + Math.floor(mz / 40)) ?? []) {
      const p = this.solid[i]!;
      for (let k = 0; k < p.length; k += 2) {
        const j = (k + 2) % p.length, ax = p[k]! - X, az = p[k + 1]! - Z, bx = p[j]! - X, bz = p[j + 1]! - Z, ta = ax * ux + az * uz, tb = bx * ux + bz * uz, ua = -ax * uz + az * ux, ub = -bx * uz + bz * ux;
        if (Math.min(ta, tb) > t0 || Math.max(ta, tb) < t1 || Math.abs(ub - ua) > 0.02 * Math.abs(tb - ta)) continue; const at = (t: number): number => ua + ((ub - ua) * (t - ta)) / (tb - ta), u = sg > 0 ? Math.min(at(t0), at(t1)) : Math.max(at(t0), at(t1)); if (u * sg < half - 0.3 || u * sg > half + 1.6) continue; let high = 1e9; for (const f of [0.1, 0.5, 0.9]) { const s = t0 + (t1 - t0) * f, v = u + sg * 1.6; high = Math.min(high, this.w.wish.heightAt(X + ux * s - uz * v, Z + uz * s + ux * v)); } if (high > 9) return { u, high };
      }
    }
    return null;
  }
}

/** Where two streets cross. */
function corner(s: StreetsFile, a: RegExp, b: RegExp): [number, number][] { const on = (re: RegExp): Set<number> => new Set(s.edges.filter((e) => re.test(e.name)).flatMap((e) => [e.a, e.b])), B = on(b); return [...on(a)].filter((i) => B.has(i)).map((i) => [s.nodes[i]!.x, s.nodes[i]!.z]); }
/** Point on the path of a lane. */
function at(n: Net, el: number, s: number, out: number[]): void { const m = n.pn[el]!, f = Math.max(0, s / n.ds[el]!), i = Math.min(m - 2, Math.floor(f)), a = n.p0[el]! + i, t = f - i; out[0] = n.X[a]! + (n.X[a + 1]! - n.X[a]!) * t; out[1] = n.Z[a]! + (n.Z[a + 1]! - n.Z[a]!) * t; }
