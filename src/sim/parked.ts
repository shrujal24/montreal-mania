/** Parked cars: fixed slots along streets with a parking lane. They never move; the nearest ones fill what is left of the vehicle budget. */
import { F, LANE, type Net } from './lanes.ts';
import { KEEP, STATION } from './bays.ts';
import { truckRoom } from '../shared/food-trucks.ts';
import { CURB_H, worldGrid } from '../shared/geo-ref.ts';
import type { Ctx } from './ctx.ts';
import { DIMS, VT, type VehicleState } from './types.ts';
import { Buckets, along, clamp, hash2, hypot, polyLength } from './util.ts';
import { mixColours } from './colours.ts';
import { garaged, parkRare } from './rare.ts';
import type { Doors } from './doors.ts';
import { older } from './older.ts';

/** How far around they stand, and from where on they may come and go in plain view (src/app/living.ts does not draw them any more there). */
const REACH = 290; export const SEEN = 270;
const model = (r: number): number => (r < 0.3 ? VT.Sedan : r < 0.325 ? VT.Electric : r < 0.46 ? VT.Hatch : r < 0.785 ? VT.Suv : r < 0.797 ? VT.Wagon : r < 0.822 ? VT.Crossover : r < 0.84 ? VT.Fastback : r < 0.92 ? VT.Pickup : r < 0.975 ? VT.Van : r < 0.992 ? VT.Taxi : VT.Police);

/** Share of a car park that is taken, by the hour. */
const FULL: [number, number][] = [[0, 0.16], [6, 0.14], [8, 0.55], [10, 0.86], [15, 0.88], [18, 0.66], [21, 0.52], [24, 0.16]];
const full = (h: number): number => { const i = Math.max(1, FULL.findIndex((q) => q[0] >= h)), [a, b] = [FULL[i - 1]!, FULL[i]!]; return a[1] + ((b[1] - a[1]) * (h - a[0])) / (b[0] - a[0]); };

export class Parked {
  /** All occupied slots. */ readonly count: number;
  readonly x: Float32Array; readonly z: Float32Array; readonly yaw: Float32Array; readonly type: Uint8Array; readonly tint: Float32Array; readonly steer: Float32Array;
  private readonly start: Int32Array; private readonly list: Int32Array; private readonly on: Uint8Array;
  /** Slots from this one on lie in open-air car parks, at kerb height. */ private readonly lots: number;
  /** Car parks that fill and empty with the day: a slot is taken while its rank is below `full(hour)`. -1 = always. */ private readonly rank: Float32Array;
  /** Slots shown at the moment. */ readonly shown: Int32Array; n = 0;
  private readonly heap: Int32Array; private readonly score: Float32Array; private wait = 0;
  static readonly GRID = worldGrid(40, 120, 280);

  /** `kept` = places that taxis and vans need, see Bays.keep. */
  constructor(readonly net: Net, readonly ctx: Ctx, cap: number, seed: number, kept?: Float32Array, doors?: Doors | null) {
    const S = net.streets, X: number[] = [], Z: number[] = [], Y: number[] = [], T: number[] = [], C: number[] = [], W: number[] = [];
    // moving traffic and everything one must not park next to
    const need = new Float32Array(net.X.length); for (let i = 0; i < net.n; i++) if (!(net.flag[i]! & F.Elevated)) need.fill(net.flag[i]! & F.Bike ? 1.3 : 2.05, net.p0[i]!, net.p0[i]! + net.pn[i]!);
    const lanes = new Buckets(net.X, net.Z, net.X.length, 4), clear = (x: number, z: number) => !lanes.some(x, z, 2.05, (k) => (net.X[k]! - x) ** 2 + (net.Z[k]! - z) ** 2 < need[k]! * need[k]!);
    const keep: { x: number; z: number; r: number }[] = [...S.stops.filter((q) => q.kind !== 'subway').map((q) => ({ x: q.x, z: q.z, r: 15 })), ...S.furniture.filter((q) => q[0] === 'hydrant').map((q) => ({ x: q[1], z: q[2], r: 4.6 })), ...S.furniture.filter((q) => STATION.test(q[0]) && net.road.at(q[1], q[2])).map((q) => ({ x: q[1], z: q[2], r: 3.7 })), ...S.furniture.filter((q) => q[0] === 'food_truck').flatMap((q) => truckRoom(q[1], q[2], q[3]).map(([x, z, r]) => ({ x, z, r })))];
    for (const q of net.crossings) keep.push({ x: q.ax, z: q.az, r: 8 }, { x: q.ax + q.dx * q.len, z: q.az + q.dz * q.len, r: 8 });
    if (kept) for (let i = 0; i < kept.length; i += 2) keep.push({ x: kept[i]!, z: kept[i + 1]!, r: KEEP });
    const posts = (S.pillars ?? []).filter((p) => p[3] < 1), solid = new Buckets(posts.map((p) => p[0]), posts.map((p) => p[1]), posts.length, 6);
    const free = new Buckets(keep.map((q) => q.x), keep.map((q) => q.z), keep.length, 15);
    S.edges.forEach((e, i) => {
      if (e.elev || e.cls === 'pedestrian' || e.cls === 'motorway') return; const lay = net.layouts[i]!, L = polyLength(e.pts), a = net.legs[i * 2]?.trim ?? 8, b = net.legs[i * 2 + 1]?.trim ?? 8;
      for (const side of [0, 1] as const) {
        const o = side ? lay.parkL : lay.parkR; if (Number.isNaN(o)) continue;
        const from = a + 7, to = L - b - 7, n = Math.floor((to - from) / 6.4); if (n < 1) continue;
        for (let k = 0; k < n; k++) {
          const h = (m: number) => hash2(i * 512 + k * 2 + side, seed + m); if (h(1) > 0.8) continue;
          const s = from + ((k + 0.5) * (to - from)) / n + (h(2) - 0.5) * 0.7, q = along(e.pts, s), r = h(3), type = model(r); // (now and then a patrol car, its crew having a coffee)
          const wide = DIMS[type]!.width, off = o + Math.sign(o || 1) * (0.98 - wide / 2) * (0.5 + 0.5 * h(4)), x = q[0] - q[3] * off, z = q[1] + q[2] * off;
          const back = side === 1 ? e.back > 0 || !e.fwd : !e.fwd, dir = back ? -1 : 1, half = DIMS[type]!.length / 2;
          let ok = true; for (const t of [-half, 0, half]) if (!net.road.at(x + q[2] * t - q[3] * Math.sign(o || 1) * 0.8, z + q[3] * t + q[2] * Math.sign(o || 1) * 0.8) || !clear(x + q[2] * t, z + q[3] * t) || solid.some(x + q[2] * t, z + q[3] * t, 3, (j) => hypot(posts[j]![0] - x - q[2] * t, posts[j]![1] - z - q[3] * t) < posts[j]![2] + wide / 2 + 0.4)) ok = false;
          if (!ok || free.some(x, z, 15, (i) => { const m = keep[i]!; return (m.x - x) ** 2 + (m.z - z) ** 2 < m.r * m.r; })) continue;
          X.push(x); Z.push(z); Y.push(Math.atan2(-q[2] * dir, -q[3] * dir) + (h(5) - 0.5) * 0.045); T.push(type); C.push(h(6)); W.push(h(7) < 0.3 ? (h(8) - 0.5) * 0.9 : 0);
        }
      }
    });
    this.lots = X.length; const rank: number[] = []; (S.stalls ?? []).forEach(([x, z, yaw, r], k) => { const h = (q: number) => hash2(900001 + k, seed + q); if (r === undefined && h(1) > 0.7) return; rank[X.length] = r ?? -1; X.push(x + (h(2) - 0.5) * 0.3); Z.push(z + (h(4) - 0.5) * 0.4); Y.push(yaw + (h(5) < 0.25 ? Math.PI : 0) + (h(7) - 0.5) * 0.05); T.push(model(h(3) * 0.97)); C.push(h(6)); W.push(0); });
    mixColours(X, Z, T, C);
    T.forEach((k, i) => { T[i] = older(k, i); });
    this.count = X.length; this.x = Float32Array.from(X); this.z = Float32Array.from(Z); this.yaw = Float32Array.from(Y); this.type = Uint8Array.from(T); parkRare(this.lots, this.x, this.z, this.type, doors, seed); this.tint = Float32Array.from(C); this.steer = Float32Array.from(W);
    this.rank = Float32Array.from({ length: this.count }, (_, i) => rank[i] ?? -1);
    this.on = new Uint8Array(this.count); this.shown = new Int32Array(Math.max(1, cap)); this.heap = new Int32Array(this.count); this.score = new Float32Array(this.count);
    // grid
    const { cell: G, x0, z0, w: cols, h: rows } = Parked.GRID, cells: number[][] = Array.from({ length: cols * rows }, () => []);
    for (let i = 0; i < this.count; i++) cells[clamp(Math.floor((this.z[i]! - z0) / G), 0, rows - 1) * cols + clamp(Math.floor((this.x[i]! - x0) / G), 0, cols - 1)]!.push(i);
    this.start = new Int32Array(cols * rows + 1); for (let i = 0; i < cols * rows; i++) this.start[i + 1] = this.start[i]! + cells[i]!.length; this.list = Int32Array.from(cells.flat());
    void LANE;
  }

  /** Nobody parks within r of x, z any more (works.ts). */
  bar(x: number, z: number, r: number): void { for (let i = 0; i < this.count; i++) if (hypot(this.x[i]! - x, this.z[i]! - z) < r) this.rank[i] = 2; }
  /** Does something stand on that place that does not belong there (own.ts)? */ taken: ((s: number) => boolean) | null = null;
  /** Height a parked car stands at. */ level(s: number): number { return s < this.lots ? 0 : CURB_H; }
  /** Somebody drives off with it, or it is back: until then nobody stands there. */ private readonly lent = new Map<number, number>();
  lend(s: number, on: boolean): void { if (on) { if (!this.lent.has(s)) this.lent.set(s, this.rank[s]!); this.rank[s] = 2; const k = this.shown.indexOf(s); if (this.on[s] && k >= 0 && k < this.n) { this.on[s] = 0; this.shown[k] = this.shown[--this.n]!; } } else if (this.lent.has(s)) { this.rank[s] = this.lent.get(s)!; this.lent.delete(s); } }
  /** Choose the slots to show: near and visible first; changes only happen out of sight. */
  update(room: number, now: boolean): void {
    if (!now && (this.wait -= this.ctx.dt) > 0) return; this.wait = 0.3;
    const c = this.ctx, { cell: G, x0, z0, w: W, h: H } = Parked.GRID, max = Math.min(room, this.shown.length), i0 = clamp(Math.floor((c.cx - x0 - REACH) / G), 0, W - 1), i1 = clamp(Math.floor((c.cx - x0 + REACH) / G), 0, W - 1), j0 = clamp(Math.floor((c.cz - z0 - REACH) / G), 0, H - 1), j1 = clamp(Math.floor((c.cz - z0 + REACH) / G), 0, H - 1);
    if (now) { for (let k = 0; k < this.n; k++) this.on[this.shown[k]!] = 0; this.n = 0; }
    // out: too far away, or more than there is room for
    for (let k = this.n - 1; k >= 0; k--) {
      const s = this.shown[k]!, d = hypot(this.x[s]! - c.cx, this.z[s]! - c.cz), away = c.hidden(this.x[s]!, this.z[s]!, 70, SEEN);
      if ((away && (d > REACH + 20 || d > 150 || this.n > max || this.rank[s]! > full(c.hour) || (this.type[s] === VT.Supercar && garaged(c)))) || this.n > this.shown.length) { this.on[s] = 0; this.shown[k] = this.shown[--this.n]!; }
    }
    if (this.n >= max) return;
    let m = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (let k = this.start[j * W + i]!; k < this.start[j * W + i + 1]!; k++) {
      const s = this.list[k]!; if (this.on[s] || this.rank[s]! > full(c.hour) || (this.type[s] === VT.Supercar && garaged(c))) continue; const d = hypot(this.x[s]! - c.cx, this.z[s]! - c.cz); if (d > REACH) continue;
      if ((!now && !c.hidden(this.x[s]!, this.z[s]!, 70, SEEN)) || this.taken?.(s)) continue;
      this.score[s] = d * (d > 40 && c.high < 0.5 && !c.inSight(this.x[s]!, this.z[s]!) ? 2.4 : 1); this.heap[m++] = s;
    }
    // smallest scores first, without sorting everything
    while (m > 0 && this.n < max) { let b = 0; for (let q = 1; q < m; q++) if (this.score[this.heap[q]!]! < this.score[this.heap[b]!]!) b = q; const s = this.heap[b]!; this.heap[b] = this.heap[--m]!; this.on[s] = 1; this.shown[this.n++] = s; }
  }

  write(o: VehicleState, at: number, max: number): number {
    for (let k = 0; k < this.n && at < max; k++, at++) {
      const s = this.shown[k]!; o.id[at] = (0x80000000 | s) >>> 0; o.type[at] = this.type[s]!; o.x[at] = this.x[s]!; o.y[at] = s < this.lots ? 0 : CURB_H; o.z[at] = this.z[s]!; o.yaw[at] = this.yaw[s]!; o.pitch[at] = 0; o.speed[at] = 0; o.dist[at] = 0; o.steer[at] = this.steer[s]!; o.tint[at] = this.tint[s]!; o.lights[at] = 0;
    }
    return at;
  }
}
