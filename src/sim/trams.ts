/**
 * Streetcars. In traffic each is one 30 m vehicle that follows a fixed chain of elements (lanes.ts, layRails) and obeys
 * the same rules as everybody else; here it gets its timetable, its stops and its body: five sections, coupled end to
 * end on the rails themselves, so the car bends through curves like the real one.
 */
import { CONN, F, RULE, type Net } from './lanes.ts';
import { GREEN, type Signals } from './signals.ts';
import type { Ctx } from './ctx.ts';
import type { Traffic } from './traffic.ts';
import type { Route } from './tracks.ts';
import { at24 } from './demand.ts';
import { LIGHT, VT, type VehicleState } from './types.ts';
import { faceOf, faceTint } from '../shared/ttc.ts';
import { WIRE_Y, wireHeight, type LowWire } from '../world/wire-height.ts';
import { Rand, clamp, hypot, smooth } from './util.ts';

export const SECTION = 6.04, SECTIONS = 5, TRAM_LEN = SECTION * SECTIONS;
/** The pantograph's head, behind the middle of the first section (m). */
export const PAN_BACK = 1.43;
const INF = 1e9, NONE = 0, OPENING = 1, OPEN = 2, CLOSING = 3;
/** Metres between cars of one line, by hour. */
const HEADWAY = [1500, 1700, 1900, 1900, 1700, 1200, 800, 560, 480, 560, 640, 640, 620, 620, 600, 540, 480, 480, 540, 640, 740, 860, 1000, 1200] as const;
/** Doors, metres behind the front bumper (right-hand side). */
export const TRAM_DOORS = [2.43, 9.06, 15.1, 21.14, 27.77] as const;
const REACH = 540;

export class Trams {
  readonly cap: number;
  /** Vehicle index in Traffic per car, dense. */ readonly car: Int32Array; n = 0;
  private readonly phase: Uint8Array; private readonly timer: Float32Array; private readonly held: Float32Array;
  /** Lanes blocked by open doors, three per car. */ private readonly shut: Int32Array;
  private readonly rnd: Rand; private nextTry = 0;
  /** Coupling points of the car being posed: x, y, z of each. */ private readonly C = new Float64Array((SECTIONS + 1) * 3);
  private readonly P = new Float64Array(3);
  /** Route stops as front bumper positions. */ readonly stops: Float64Array[];
  /** Bridges under which the contact wire hangs lower, from extras.json. */ low: readonly LowWire[] = [];

  constructor(readonly net: Net, readonly sig: Signals, readonly ctx: Ctx, readonly tr: Traffic, readonly routes: readonly Route[], cap: number, seed: number) {
    this.cap = cap; this.car = new Int32Array(cap); this.phase = new Uint8Array(cap); this.timer = new Float32Array(cap); this.held = new Float32Array(cap); this.shut = new Int32Array(cap * 3).fill(-1); this.rnd = new Rand(seed ^ 0x7a11);
    this.stops = routes.map((r, q) => Float64Array.from(this.berths(r, q)));
    tr.tramRoute = (v) => { const l = net.lines[tr.tram[v]!]!, p = tr.tramPos[v]!; for (let k = 0; k < 4; k++) tr.route[v * 4 + k] = p + 1 + k < l.el.length ? l.el[p + 1 + k]! : -1; };
  }

  /** Where the front bumper stands at each stop: the first door at the pole, no part of the car in a junction. */
  private berths(r: Route, q: number): number[] {
    const l = this.net.lines[q]!, out: number[] = [];
    for (const pole of r.stops) {
      let at = pole + 2.4, k = 0; while (k < l.el.length - 1 && l.at[k + 1]! <= at) k++;
      if (this.net.kind[l.el[k]!] === CONN) { const before = l.at[k]! - 0.9, after = l.at[k + 1]! + TRAM_LEN + 1.5; if (at - before < after - at || k + 1 >= l.el.length || l.at[k + 2]! < after) { at = before; k--; } else { at = after; k++; } }
      if (k < 0) continue;
      const front = l.at[k + 1]! - 0.9, tail = l.at[k]! + TRAM_LEN + 1.5;
      if (at < tail && at > l.at[k]! + 2) at = Math.min(front, tail);
      at = Math.min(at, front);
      if (at < 35 || at > r.n - 5 || (out.length && at - out[out.length - 1]! < 60)) continue;
      out.push(at);
    }
    return out;
  }

  /** Front bumper of car v along its route. */
  along(v: number): number {
    const l = this.net.lines[this.tr.tram[v]!]!, k = this.tr.tramPos[v]!, a = l.at[k]!;
    return a + ((this.tr.odo[v]! - this.tr.base[v]!) / this.net.len[l.el[k]!]!) * (l.at[k + 1]! - a);
  }
  /** Point on a route; lines that go underground sink into the ramp. */
  private point(q: number, s: number): void {
    const r = this.routes[q]!, i = s <= 0 ? 0 : s >= r.n - 1 ? r.n - 2 : Math.floor(s), t = s - i, P = this.P;
    P[0] = r.x[i]! + (r.x[i + 1]! - r.x[i]!) * t; P[2] = r.z[i]! + (r.z[i + 1]! - r.z[i]!) * t;
    const d = Math.min(r.rimStart ? INF : s, r.rimEnd ? INF : r.n - 1 - s);
    P[1] = d < 70 ? -0.075 * ((70 - d) * smooth(0, 12, 70 - d)) : 0;
  }

  // ------------------------------------------------------------------------------------------------ timetable

  /** The coarse simulation has the others, all over town, and hands them over as they come near (far.ts). */ far: { addTram(q: number, k: number, s: number, v: number): void } | null = null;
  spacing(q: number): number { return at24(HEADWAY, this.ctx.hour) / this.routes[q]!.weight; }

  /** Fresh start: cars already spread along the lines. */
  fill(): void {
    if (this.far) return; // (it has filled the lines already, see giveBack)
    for (let i = this.n - 1; i >= 0; i--) this.leave(i);
    for (let q = 0; q < this.routes.length * 6 && this.n < this.cap; q++) this.trySpawn(q % this.routes.length, false);
  }
  private trySpawn(q: number, careful: boolean): boolean {
    const r = this.routes[q]!, l = this.net.lines[q]!, c = this.ctx, tr = this.tr, D = this.spacing(q); if (this.n >= this.cap || !l.el.length) return false;
    if (this.rnd.next() > this.routes[q]!.weight * 2) return false;
    // which part of the line is in reach?
    const g = 64; let count = 0, s = -1;
    for (let k = 0; k < g; k++) { const i = Math.floor(((k + this.rnd.next()) * r.n) / g), d = hypot(r.x[i]! - c.cx, r.z[i]! - c.cz); if (d > REACH - 60 || (this.far && i > 45)) continue; count++; if (this.rnd.next() * count < 1) s = i; }
    if (s < 0) return false;
    let k = 0; while (k < l.el.length - 1 && l.at[k + 1]! <= s) k++;
    if (this.net.kind[l.el[k]!] === CONN) { k++; if (k >= l.el.length) return false; s = l.at[k]!; }
    const el = l.el[k]!, len = this.net.len[el]!, open = k === 0 ? 4 : TRAM_LEN + 1; if (len < open + 3) return false;
    const sl = clamp(s - l.at[k]!, open, len - 2); s = l.at[k]! + sl;
    if (!r.rimStart && s < 5) return false;
    // keep the headway to cars of this line and to others on the same rails
    for (let i = 0; i < this.n; i++) {
      const v = this.car[i]!, o = this.along(v); if (tr.tram[v] === q) { if (Math.abs(o - s) < D * 0.75) return false; continue; }
      const j = clamp(Math.floor(s), 1, r.n - 2), d = hypot(tr.x[v]! - r.x[j]!, tr.z[v]! - r.z[j]!), yaw = tr.yaw[v]!, dot = -Math.sin(yaw) * (r.x[j + 1]! - r.x[j]!) - Math.cos(yaw) * (r.z[j + 1]! - r.z[j]!);
      if (d < (dot > 0.6 ? 0.45 * D : 75)) return false;
    }
    if (careful) for (let b = 0; b <= TRAM_LEN; b += TRAM_LEN / 2) { this.point(q, s - b); if (this.P[1]! > -4 && !(s < 40 && r.rimStart && hypot(this.P[0]! - c.x, this.P[2]! - c.z) > 60) && !c.hidden(this.P[0]!, this.P[2]!, 60, 504)) return false; }
    // room on the rails?
    let b = -1, a = tr.elRear[el]!; while (a >= 0 && tr.odo[tr.enV[a]!]! - tr.enBase[a]! < sl) { b = a; a = tr.enAhead[a]!; }
    let V = 7; if (a >= 0) { const w = tr.enV[a]!, gap = tr.odo[w]! - tr.enBase[a]! - tr.len[w]! - sl; if (gap < 5) return false; V = Math.min(V, gap / 2.5); }
    if (b >= 0) { const w = tr.enV[b]!, gap = sl - TRAM_LEN - (tr.odo[w]! - tr.enBase[b]!); if (gap < 4 + tr.vel[w]! * 1.4) return false; }
    V = Math.min(V, Math.sqrt(2 * Math.max(0, len - sl - 1)), this.net.V[this.net.p0[el]! + Math.min(this.net.pn[el]! - 1, Math.round(sl / this.net.ds[el]!))]!);
    const v = tr.spawn(VT.TramFront, el, sl, V, TRAM_LEN, q, k); if (v < 0) return false;
    const i = this.n++; this.car[i] = v; this.phase[i] = NONE; this.timer[i] = 0; this.held[i] = 0; this.nextStop(v, s + 8);
    this.place(v);
    return true;
  }
  /** All of them to the coarse simulation, before the camera is somewhere else. */
  giveBack(): void { const tr = this.tr; for (let i = this.n - 1; i >= 0; i--) { const v = this.car[i]!, q = tr.tram[v]!, k = tr.tramPos[v]!, at = tr.odo[v]! - tr.base[v]!, w = tr.vel[v]!; this.leave(i); this.far?.addTram(q, k, at, w); } }
  /** One of the coarse simulation comes near. */
  join(q: number, k: number, s: number, speed: number): boolean {
    if (this.n >= this.cap) return false; const l = this.net.lines[q]!, v = this.tr.spawn(VT.TramFront, l.el[k]!, s, speed, TRAM_LEN, q, k); if (v < 0) return false; const i = this.n++; this.car[i] = v; this.phase[i] = NONE; this.timer[i] = 0; this.held[i] = 0; this.nextStop(v, this.along(v) + 2); this.place(v); return true;
  }
  private nextStop(v: number, from: number): void { const l = this.stops[this.tr.tram[v]!]!; let k = 0; while (k < l.length && l[k]! < from) k++; this.tr.stopIdx[v] = k < l.length ? k : -1; this.tr.stopAt[v] = INF; }
  /** Car i leaves the simulation. */
  private leave(i: number): void { this.unblock(i); this.tr.kill(this.car[i]!); this.forget(i); }
  private forget(i: number): void {
    const m = --this.n; if (i === m) return;
    this.car[i] = this.car[m]!; this.phase[i] = this.phase[m]!; this.timer[i] = this.timer[m]!; this.held[i] = this.held[m]!; for (let k = 0; k < 3; k++) { this.shut[i * 3 + k] = this.shut[m * 3 + k]!; this.shut[m * 3 + k] = -1; }
  }
  /** End of the line reached. */
  exit(v: number): void { for (let i = 0; i < this.n; i++) if (this.car[i] === v) { this.leave(i); return; } }

  // ------------------------------------------------------------------------------------------------ stops

  private block(i: number): void {
    const v = this.car[i]!, n = this.net, tr = this.tr, el = tr.el[v]!; if (n.kind[el] === CONN || n.flag[el]! & F.Rail) return;
    const s = tr.odo[v]! - tr.base[v]!; let k = 0;
    for (let q = n.right[el]!; q >= 0 && k < 3; q = n.right[q]!) this.shutLane(i, k++, q, n.across(el, q, s));
    let kerb = el; while (n.right[kerb]! >= 0) kerb = n.right[kerb]!;
    const bike = n.beside[kerb]!; if (bike >= 0 && k < 3) this.shutLane(i, k, bike, n.across(el, bike, s));
  }
  private shutLane(i: number, k: number, lane: number, s: number): void { if (this.tr.doorAt[lane]! > 0) return; this.tr.doorAt[lane] = Math.max(0.5, s - TRAM_DOORS[4] - 2.6); this.tr.doorsOpen++; this.shut[i * 3 + k] = lane; }
  private unblock(i: number): void { for (let k = i * 3; k < i * 3 + 3; k++) { const l = this.shut[k]!; if (l >= 0) { this.tr.doorAt[l] = 0; this.tr.doorsOpen--; this.shut[k] = -1; } } }
  /** Doors of car i are open. */
  isOpen(i: number): boolean { return this.phase[i] === OPEN; }
  /** World position of door d of car i (just outside it), into out[0..1]. */
  doorPos(i: number, d: number, out: Float64Array): void {
    const v = this.car[i]!, q = this.tr.tram[v]!, s = this.along(v) - TRAM_DOORS[d]!; this.point(q, s + 1); const x1 = this.P[0]!, z1 = this.P[2]!; this.point(q, s - 1); const dx = (x1 - this.P[0]!) / 2, dz = (z1 - this.P[2]!) / 2;
    out[0] = (x1 + this.P[0]!) / 2 - dz * 1.45; out[1] = (z1 + this.P[2]!) / 2 + dx * 1.45;
  }

  update(dt: number): void {
    const tr = this.tr, c = this.ctx;
    for (let i = this.n - 1; i >= 0; i--) {
      const v = this.car[i]!, q = tr.tram[v]!, s = this.along(v), stop = tr.stopIdx[v]!, ph = this.phase[i]!;
      if ((c.frame + i * 7) % 30 === 0) {
        const mid = hypot(tr.x[v]! - c.cx, tr.z[v]! - c.cz); if (mid > REACH + 40 && (this.far ? this.net.kind[tr.el[v]!] !== CONN : c.hidden(tr.x[v]!, tr.z[v]!, 60, 520))) { const k = tr.tramPos[v]!, at = tr.odo[v]! - tr.base[v]!, w = tr.vel[v]!; this.leave(i); this.far?.addTram(q, k, at, w); continue; }
        if (s > this.routes[q]!.n - 4) { this.leave(i); continue; }
      }
      if (stop >= 0 && ph === NONE) {
        const to = this.stops[q]![stop]! - s; tr.stopAt[v] = to < 90 ? tr.odo[v]! + Math.max(0, to) : INF;
        if (to < 1.1 && tr.vel[v]! < 0.04) { this.phase[i] = OPENING; this.timer[i] = 0.7; }
      } else if (ph === OPENING) {
        if ((this.timer[i] = this.timer[i]! - dt) <= 0) { this.phase[i] = OPEN; tr.doors[v] = 1; this.timer[i] = this.rnd.range(14, 19) * (c.hour > 1 && c.hour < 6 ? 0.6 : 1); this.held[i] = 0; if (c.rush > 0) this.timer[i] = this.timer[i]! * (1 + 0.4 * c.rush * this.rnd.next()) + (this.rnd.next() < 0.1 * c.rush ? 18 : 0); /* full cars, and now and then the ramp for a wheelchair */ this.block(i); this.ring(v, 'door', 4.4); }
      } else if (ph === OPEN) {
        this.timer[i] = this.timer[i]! - dt; this.held[i] = this.held[i]! + dt;
        // no point in closing the doors at a red light
        if (this.timer[i]! <= 0 && (this.held[i]! > 42 || !this.redAhead(v))) { this.phase[i] = CLOSING; this.timer[i] = 2; tr.doors[v] = 0; this.ring(v, 'door', 4.4); }
      } else if (ph === CLOSING) {
        if ((this.timer[i] = this.timer[i]! - dt) <= 0) { this.phase[i] = NONE; this.unblock(i); this.nextStop(v, s + 25); this.ring(v, 'bell', 0); }
      }
      this.place(v);
    }
    if (this.routes.length && c.clock > this.nextTry) { this.nextTry = c.clock + 0.4; this.trySpawn(this.rnd.int(this.routes.length), true); }
  }
  private redAhead(v: number): boolean { const n = this.net, el = this.tr.el[v]!; return n.rule[el] === RULE.Signal && n.len[el]! - (this.tr.odo[v]! - this.tr.base[v]!) < 14 && this.sig.light(n.leg[el]!) !== GREEN; }
  private ring(v: number, kind: 'bell' | 'door', back: number): void { this.point(this.tr.tram[v]!, this.along(v) - back); if (hypot(this.P[0]! - this.ctx.x, this.P[2]! - this.ctx.z) < 160) this.ctx.emit(kind, this.P[0]!, this.P[2]!); }
  /** Position as others see it: the middle of the car. */
  private place(v: number): void {
    const tr = this.tr, q = tr.tram[v]!, s = this.along(v); this.point(q, s - TRAM_LEN / 2 + 3); const x = this.P[0]!, z = this.P[2]!; this.point(q, s - TRAM_LEN / 2 - 3);
    tr.x[v] = (x + this.P[0]!) / 2; tr.z[v] = (z + this.P[2]!) / 2; tr.yaw[v] = Math.atan2(this.P[0]! - x, this.P[2]! - z);
  }

  // ------------------------------------------------------------------------------------------------ body

  /** Append the sections of all cars to the output; returns the new count. */
  write(o: VehicleState, at: number): number {
    const tr = this.tr, c = this.ctx, C = this.C, P = this.P;
    for (let i = 0; i < this.n && at + SECTIONS <= o.id.length; i++) {
      const v = this.car[i]!, q = tr.tram[v]!; let s = this.along(v);
      let to = ''; for (const g of this.routes[q]!.signs) if (s >= g.from) to = g.to; const face = faceTint(faceOf(this.routes[q]!.line, to, c.hour)), blank = faceTint(0); // what the displays read; the second and the fourth section have none
      for (let k = 0; k <= SECTIONS; k++) {
        if (k) {
          // the next coupling lies one section length away in a straight line, a little more along a curve
          let e = SECTION; for (let g = 0; g < 2; g++) { this.point(q, s - e); const d = Math.hypot(P[0]! - C[k * 3 - 3]!, P[1]! - C[k * 3 - 2]!, P[2]! - C[k * 3 - 1]!); e += SECTION - d; }
          s -= e;
        }
        this.point(q, s); C[k * 3] = P[0]!; C[k * 3 + 1] = P[1]!; C[k * 3 + 2] = P[2]!;
      }
      const dark = c.night > 0.25 || c.storm > 0.5 || c.fog > 0.4, base = LIGHT.Head | (dark ? LIGHT.Interior : 0), brake = tr.brakeT[v]! > 0 ? LIGHT.Brake : 0, turn = tr.blink[v]!, nose = clamp(tr.acc[v]! * 0.0016, -0.004, 0.003);
      for (let k = 0; k < SECTIONS; k++, at++) {
        const a = k * 3, b = a + 3, dx = C[a]! - C[b]!, dy = C[a + 1]! - C[b + 1]!, dz = C[a + 2]! - C[b + 2]!;
        o.id[at] = (0x40000000 | ((tr.id[v]! & 0x3ffffff) << 3) | k) >>> 0; o.type[at] = k === 0 ? VT.TramFront : k === SECTIONS - 1 ? VT.TramRear : VT.TramMid;
        o.x[at] = (C[a]! + C[b]!) / 2; o.y[at] = (C[a + 1]! + C[b + 1]!) / 2; o.z[at] = (C[a + 2]! + C[b + 2]!) / 2;
        o.yaw[at] = Math.atan2(-dx, -dz); o.pitch[at] = Math.atan2(dy, hypot(dx, dz)) + nose; o.speed[at] = tr.vel[v]!; o.dist[at] = tr.odo[v]! % 100000; o.steer[at] = k || !this.low.length ? 0 : WIRE_Y - wireHeight(this.low, o.x[at]! - (dx / SECTION) * PAN_BACK, o.z[at]! - (dz / SECTION) * PAN_BACK); o.tint[at] = k & 1 ? blank : face; o.lights[at] = base | brake | turn;
      }
    }
    return at;
  }
}
