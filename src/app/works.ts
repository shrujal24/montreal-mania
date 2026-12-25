/**
 * What there is to see and to bump into where the street is dug up (sim/works.ts; its sound: audio/spots.ts). Nothing of it exists until somebody comes near one:
 * then a worker puts its models together, whatever never moves as one piece for every thirty metres of the street, and they join the other
 * objects. The excavator, the tools and the hard hats move, and so they are instances of their own.
 */
import { hire } from '../shared/room.ts';
import { DIGGER, BREAKER, RAMS, SHOVEL } from '../models/props/works-size.ts';
import '../models/props/works-mats.ts'; // (they have to be known before the table of materials goes to the graphics chip)
import { at } from '../shared/at.ts';
import type { EnvState } from '../shared/env.ts';
import type { PedState } from '../sim/types.ts';
import { MOST_SITES, SEAT, TOOL, type Man, type Site, type Thing, type Works } from '../sim/works.ts';
import type { Crowd } from '../world/crowd.ts';
import type { Pieces } from '../world/cuts.ts';
import type { Knocked } from '../world/knocked.ts';
import type { Objects, Placement } from '../world/objects.ts';
import { adopt } from '../world/pack.ts';
import type { Relief } from '../world/relief.ts';
import type { WorksAsk, WorksMade } from '../workers/works.ts';
import type { Collider } from './collide.ts';
import { LEAN } from '../shared/device.ts';

const asked = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('works');
/** Where they dig depends on the date alone; `?works=7` is another calendar, and then they also dig where the camera stands; `?works=0`: nobody digs. */
export const WORKS = asked === null ? 11 : Math.max(0, Math.floor(Number(asked)) || 0), WORKS_ASKED = asked !== null;

/** Metres from its edge at which a site is put together. */ const NEAR = 130;
/** Slots for what stands still on one site, and how many sites there can be. */ const FIXED = 14, SITES = MOST_SITES; /** Things on one site that a car can knock over; phones leave them where they are. */ const LIGHT = LEAN ? 0 : 80;
/** What moves, and how many of it there can be near the camera. */
const MOVES = { w_ex_house: 2, w_ex_boom: 2, w_ex_stick: 2, w_ex_bucket: 2, w_ex_load: 2, w_ex_ram: 4, w_ex_rod: 4, w_shovel: 4, w_breaker: 3, w_paddle: 3, w_hat: 20 } as const; type Move = keyof typeof MOVES;
export const WORKS_FIXED = (FIXED + LIGHT) * SITES, WORKS_MOVING = Object.values(MOVES).reduce((n, k) => n + k, 0);
/** Climbed onto with the heights of their models. */
const BLOCKS = new Set(['w_barrel', 'w_barrel_lit', 'w_barrier', 'w_earth', 'w_gravel', 'w_pipes', 'w_plate', 'w_barrow', 'w_reel', 'w_generator', 'w_ex_base', 'w_arrow', 'w_tent']);
/** Only in the way: radius in metres. */ const POSTS: Record<string, number> = { w_cone: 0.17, w_dig: 0.34, w_merge: 0.34, w_tools: 0.2 };
/** Hard hats (sRGB, 0xBBGGRR): white for whoever is in charge, otherwise yellow, orange, blue. */ const HATS = [0xeef0f0, 0x1fb8f0, 0x1fb8f0, 0x2070f0, 0x22b4ee, 0xb06a2c, 0xe8ebec];

/** One round with the shovel, by hundredths: tip and upper end from the feet of the one who holds it (right, up, ahead), and how far the back is bent. */
const SCOOP: readonly (readonly number[])[] = [[0, 0.02, 0.1, 1.0, 0.16, 0.95, 0.24, 0.32], [22, 0, -0.04, 1.2, 0.14, 0.78, 0.34, 0.5], [30, 0, -0.04, 1.2, 0.14, 0.74, 0.32, 0.5], [46, -0.05, 0.42, 1.12, 0.2, 0.74, 0.14, 0.4], [62, -1.0, 0.8, 0.72, 0.3, 0.96, 0.2, 0.14], [72, -1.1, 0.45, 0.6, 0.3, 1.0, 0.22, 0.12], [100, 0.02, 0.1, 1.0, 0.16, 0.95, 0.24, 0.32]];
/** Leaning on it for a while. */ const REST = [0.3, 0, 0.36, 0.27, 1.4, 0.3, 0.04];

interface Hold { at: Float64Array; bow: number; twist: number }

export class WorksView {
  private readonly state: { asked: boolean; there: boolean; pose: Float64Array; fresh: boolean }[] = []; private readonly model = new Map<Move, number>(); private readonly first = {} as Record<Move, number>; private readonly n = {} as Record<Move, number>;
  private readonly was: Float32Array; private readonly from: number; private readonly todo: (() => void)[] = []; private readonly target = new Float64Array(5); private readonly holds = new Map<number, Hold>(); private wait = 0; private t = 0; private readonly S = new Float64Array(7);
  private readonly head: [number, number, number] = [0, 0, 0]; private readonly look: [number, number, number] = [0, 0, 0];

  constructor(private readonly obj: Objects, private readonly fixed: number, moving: number, private readonly collider: Collider, private readonly sim: Works, private readonly knocked: Knocked | null = null) {
    this.from = moving; this.was = new Float32Array(WORKS_MOVING * 5); for (const k in MOVES) { this.first[k as Move] = moving; moving += MOVES[k as Move]; }
  }

  // --- putting a site together
  private load(k: number, q: Site): void {
    const s = this.state[k]!, w = hire(at('/workers/works.js'), { type: 'module' }), lamp = (t: Thing): string => (t.m === 'w_barrel_lit' ? 'w_lamp' : `${t.m}_lamps`), lamps = q.things.filter((t) => t.bits), end = (why: unknown): void => { w.terminate(); console.warn('a construction site was left out:', why); }; s.asked = true;
    const single = new Set(lamps.map(lamp)); if (!this.model.size) for (const m in MOVES) single.add(m); this.model.set('w_hat', this.model.get('w_hat') ?? -1);
    w.onerror = (e) => end(e.message); w.onmessage = (e: MessageEvent<{ value?: WorksMade; error?: string }>) => {
      const v = e.data.value; if (!v) { end(e.data.error); return; } w.terminate(); adopt([...v.parts, ...Object.values(v.single)].flatMap((m) => m.lods), v.mats); let slot = this.fixed + k * FIXED;
      const add = (id: string, m: { lods: WorksMade['parts'][number]['lods'] }, o: { lodDist: number[]; maxDist: number; shadow: number; cuts?: boolean }, list: Placement[], then?: (model: number, first: number) => void): void => { const first = slot; slot += list.length; if (slot > this.fixed + (k + 1) * FIXED) { console.warn('too many lamps on a construction site'); slot = first; return; } this.todo.push(() => { const i = this.obj.join(id, m.lods, o, first, list); if (id in MOVES) this.model.set(id as Move, i); then?.(i, first); }); };
      const ids = v.parts.map(() => -1), lit = new Map<Thing, { model: number; slot: number }>(); v.parts.forEach((p, n) => add('works', p, { lodDist: [35, 95], maxDist: 340, shadow: 130, cuts: !!v.cuts }, [{ x: p.x, y: 0, z: p.z, yaw: 0 }], (i) => { ids[n] = i; }));
      for (const id in v.single) { const m = v.single[id]!, l = lamps.filter((t) => lamp(t) === id); add(id, m, { lodDist: m.lodDist, maxDist: m.maxDist, shadow: id in MOVES ? 90 : 0 }, l.map((t) => ({ x: t.x, y: t.y, z: t.z, yaw: t.yaw, bits: t.bits, seed: t.seed })), (model, first) => l.forEach((t, n) => lit.set(t, { model, slot: first + n }))); }
      const marks = this.wall(q, v.solid); this.todo.push(() => { s.there = s.fresh = true; this.loosen(k, q, v, ids, marks, lit); });
    };
    w.postMessage({ things: q.things, x: q.x, z: q.z, yaw: q.yaw, single: [...single], solid: [...new Set(q.things.map((t) => t.m).filter((m) => BLOCKS.has(m)))], loose: LIGHT > 0 && !!this.knocked?.cuts } satisfies WorksAsk);
  }
  /** Makes it solid for whoever walks: barrels, heaps and fences can be climbed, nobody falls into the trench. */
  private wall(q: Site, solid: Record<string, Relief>): [number, number][] {
    const C = this.collider, fence = (t: Thing, long: number, high: number, b: number): void => { const s = Math.sin(t.yaw), c = Math.cos(t.yaw), nx = Math.round(long / 0.1); C.block({ x: -long / 2, z: -0.1, nx, nz: 2, h: new Float32Array(nx * 2).fill(high), reach: Math.hypot(long / 2, 0.1) }, t.x + s * b, t.y, t.z + c * b, t.yaw); };
    const marks = [C.mark()]; for (const t of q.things) {
      const s = Math.sin(t.yaw), c = Math.cos(t.yaw), w = t.sx ?? 1, on = (a: number, b: number): [number, number] => [t.x + c * a + s * b, t.z - s * a + c * b], r = POSTS[t.m];
      if (t.m === 'w_trench') { const a = 0.56 * w, b = 4.22 * w; C.ring([...on(-a, b), ...on(a, b), ...on(a, -b), ...on(-a, -b)]); } else if (t.m === 'w_mesh') fence(t, 2.4 * w, 1.05, 0); else if (t.m === 'w_guard') { const [a, b] = [0.95, 0.875]; C.ring([...on(-a, b), ...on(a, b), ...on(a, -b), ...on(-a, -b)]); }
      else if (t.m.startsWith('w_walkway')) { fence(t, 2.4, 1.07, -1.1); for (const a of t.m === 'w_walkway_tail' ? [-1.2, 1.2] : [-1.2]) for (const b of [-1.1, 1.1]) C.circle(...on(a, b), 0.05); } else if (r) C.circle(t.x, t.z, r); else if (solid[t.m]) C.block(solid[t.m]!, t.x, t.y, t.z, t.yaw, w);
      marks.push(C.mark());
    } return marks;
  }

  /** Cones, barrels, light barriers and the signs that stand on their own feet give way to a car. They are baked into the parts, so each gets a place that is never drawn and only says where it stands. */
  private loosen(k: number, q: Site, v: WorksMade, ids: number[], marks: [number, number][], lit: Map<Thing, { model: number; slot: number }>): void {
    const K = this.knocked, cuts = K?.cuts as Pieces | null | undefined, o = this.obj, w = this.fixed + SITES * FIXED + k * LIGHT; if (!K || !cuts || !v.cuts) return; for (const id in v.shapes) K.learn(id, v.shapes[id]!); const from = cuts.add(v.cuts, ids, Float32Array.from(v.parts, (p) => p.x), Float32Array.from(v.parts, (p) => p.z), false), down: { e: number; t: Thing }[] = [];
    v.light.forEach((n, i) => { if (i >= LIGHT) return; const t = q.things[n]!, a = (w + i) * 16, f = o.floats, lamp = lit.get(t); f[a] = f[a + 4] = t.x; f[a + 1] = f[a + 5] = t.y; f[a + 2] = f[a + 6] = t.z; f[a + 3] = f[a + 7] = t.yaw; f[a + 8] = f[a + 9] = t.sx ?? 1; const e = K.add(t.m, -1, w + i, POSTS[t.m] ?? 0, marks[n]!, marks[n + 1]!, lamp ? [lamp] : [], null, [from + i]); if (lamp && e >= 0) down.push({ e, t }); });
    this.lamps[k] = q.amber.map(([x, , z]) => down.find((d) => Math.hypot(d.t.x - x!, d.t.z - z!) < 0.7)?.e ?? -1);
  }
  /** For every amber lamp of a site the thing it is on, −1 = something solid. */ private readonly lamps: number[][] = [];

  // --- every frame
  private put(m: Move, x: number, y: number, z: number, yaw: number, pitch = 0, size = 1, tint = 0xffffff): void {
    const k = this.n[m]; if (k >= MOVES[m]) return; this.n[m] = k + 1; const i = this.first[m] + k, o = i * 16, b = (i - this.from) * 5, f = this.obj.floats, u = this.obj.uints, w = this.was, old = w[b + 4]! === this.t - 1 && Math.abs(w[b]! - x) + Math.abs(w[b + 1]! - y) + Math.abs(w[b + 2]! - z) < 0.6; let py = old ? w[b + 3]! : yaw; if (py - yaw > Math.PI) py -= Math.PI * 2; else if (yaw - py > Math.PI) py += Math.PI * 2;
    f[o] = x; f[o + 1] = y; f[o + 2] = z; f[o + 3] = yaw; f[o + 4] = old ? w[b]! : x; f[o + 5] = old ? w[b + 1]! : y; f[o + 6] = old ? w[b + 2]! : z; f[o + 7] = py; f[o + 8] = f[o + 9] = size; f[o + 10] = pitch; f[o + 11] = 0; u[o + 12] = tint; u[o + 13] = 0; f[o + 14] = 0.5; f[o + 15] = 0; w[b] = x; w[b + 1] = y; w[b + 2] = z; w[b + 3] = yaw; w[b + 4] = this.t;
  }
  /** Loads what comes near, moves the machine and the tools, and tells the arms where to be. Before Crowd.update. */
  before(P: PedState, crowd: Crowd, env: EnvState, dt: number, cam: { x: number; y: number; z: number }): void {
    this.todo.shift()?.(); this.t = (this.t + 1) % 1e6; for (const m in MOVES) this.n[m as Move] = 0; const list = this.sim.sites; while (this.state.length < list.length) this.state.push({ asked: false, there: false, pose: new Float64Array(5), fresh: true });
    if ((this.wait -= dt || 0.02) < 0) { this.wait = 0.25; const k = list.findIndex((q, i) => i < SITES && !this.state[i]!.asked && Math.hypot(q.x - cam.x, cam.y, q.z - cam.z) < q.r + NEAR); if (k >= 0) this.load(k, list[k]!); }
    list.forEach((q, k) => {
      const s = this.state[k]!; if (!s.there || Math.hypot(q.x - cam.x, cam.y - 1, q.z - cam.z) > q.r + 340) return; const on = this.sim.pose(q, this.target), A = s.pose; if (q.dig) { for (let j = 0; j < 5; j++) { const e = (j === 3 ? 2.4 : 1) * dt; A[j] = s.fresh ? this.target[j]! : A[j]! + Math.max(-e, Math.min(e, this.target[j]! - A[j]!)); } s.fresh = false; this.machine(q, A, on ? env.time : -1); }
      for (const m of q.men) { if (!m.id || !m.tool) continue; const i = this.seek(P, m); if (i >= 0) this.tool(q, m, P, i, env.time, crowd, A); }
    });
  }
  private seek(P: PedState, m: Man): number { if (m.at >= 0 && m.at < P.count && P.id[m.at] === m.id) return m.at; for (let i = 0; i < P.count; i++) if (P.id[i] === m.id) return i; return -1; }
  /** The house turns, on it hang boom, stick and bucket. It trembles a little while the engine runs. */
  private machine(q: Site, A: Float64Array, time: number): void {
    const d = q.dig!, D = DIGGER, yaw = d.yaw + A[0]!, s = Math.sin(yaw), c = Math.cos(yaw), y0 = time < 0 ? 0 : 0.0025 * Math.sin(time * 71), a1 = D.foot[0] + D.boom * Math.cos(A[1]!), y1 = D.foot[1] + D.boom * Math.sin(A[1]!) + y0, a2 = a1 + D.stick * Math.sin(A[2]!), y2 = y1 - D.stick * Math.cos(A[2]!), e = 0.27 * (1 - A[4]!);
    this.put('w_ex_house', d.x, y0, d.z, yaw); this.put('w_ex_boom', d.x - s * D.foot[0], D.foot[1] + y0, d.z - c * D.foot[0], yaw, A[1]!); this.put('w_ex_stick', d.x - s * a1, y1, d.z - c * a1, yaw, A[2]!); this.put('w_ex_bucket', d.x - s * a2, y2, d.z - c * a2, yaw, A[3]!);
    const ram = (f0: number, h0: number, f1: number, h1: number, size: number): void => { const p = Math.atan2(h1 - h0, f1 - f0); this.put('w_ex_ram', d.x - s * f0, h0, d.z - c * f0, yaw, p, size); this.put('w_ex_rod', d.x - s * f1, h1, d.z - c * f1, yaw, p, size); }, C = Math.cos(A[1]!), N = Math.sin(A[1]!), [lf, lh, bf, bh] = RAMS.lift, [gf, gh, , th] = RAMS.pull;
    ram(lf, lh + y0, D.foot[0] + bf * C - bh * N, D.foot[1] + bf * N + bh * C + y0, 1); ram(D.foot[0] + gf * C - gh * N, D.foot[1] + gf * N + gh * C + y0, a1 - th * Math.sin(A[2]!), y1 + th * Math.cos(A[2]!), RAMS.big);
    if (A[4]! > 0.08) { const a = a2 + e * Math.sin(A[3]!); this.put('w_ex_load', d.x - s * a, y2 - e * Math.cos(A[3]!), d.z - c * a, yaw, A[3]!, A[4]!); }
  }
  private tool(q: Site, m: Man, P: PedState, i: number, time: number, crowd: Crowd, A: Float64Array): void {
    let h = this.holds.get(m.id); if (!h) { if (this.holds.size > 40) this.holds.clear(); this.holds.set(m.id, (h = { at: new Float64Array(6), bow: 0, twist: 0 })); } const H = h.at, x = P.x[i]!, y = P.y[i]!, z = P.z[i]!, yaw = P.yaw[i]!, s = Math.sin(yaw), c = Math.cos(yaw), own = (m.id * 0.61803) % 1, clock = time + own * 40;
    const hand = (side: 0 | 1, a: number, b: number, f: number): void => { H[side * 3] = x + c * a - s * f; H[side * 3 + 1] = y + b; H[side * 3 + 2] = z - s * a - c * f; };
    if (m.tool === TOOL.Shovel) {
      // some scoops, then a break
      const T = clock % 58, u = ((T % 3.4) / 3.4) * 100, S = this.S; let k = 1; while (SCOOP[k]![0]! < u) k++; const a = SCOOP[k - 1]!, b = SCOOP[k]!, v = (u - a[0]!) / (b[0]! - a[0]!), e = v * v * (3 - 2 * v), r = Math.min(1, Math.max(0, (T - 44.2) / 1.2)) * Math.min(1, (58 - T) / 1.2), w = r * r * (3 - 2 * r); for (let j = 0; j < 7; j++) S[j] = (a[j + 1]! + (b[j + 1]! - a[j + 1]!) * e) * (1 - w) + REST[j]! * w;
      const dx = S[0]! - S[3]!, dy = S[1]! - S[4]!, df = S[2]! - S[5]!, l = Math.hypot(dx, dy, df) || 1, flat = Math.hypot(dx, df), low = 0.16 + 0.5 * (1 - w); h.bow = S[6]!; h.twist = 0.5; hand(1, S[3]! + (dx / l) * 0.07, S[4]! + (dy / l) * 0.07, S[5]! + (df / l) * 0.07); hand(0, S[3]! + (dx / l) * low, S[4]! + (dy / l) * low, S[5]! + (df / l) * low);
      this.put('w_shovel', x + c * S[3]! - s * S[5]!, y + S[4]!, z - s * S[3]! - c * S[5]!, yaw - Math.atan2(dx, df), Math.atan2(flat, -dy) * (df < 0 && Math.abs(dx) < 0.05 ? -1 : 1)); if (l > SHOVEL * 1.3) h.bow = S[6]!;
    } else if (m.tool === TOOL.Breaker) {
      // it hammers for ten seconds, then it is set down a little further on
      const T = clock % 13, k = Math.floor(clock / 13), side = (((k * 0.7548) % 1) - 0.5) * 0.3, last = ((((k - 1) * 0.7548) % 1) - 0.5) * 0.3, go = Math.min(1, T / 1.6), a = last + (side - last) * go * go * (3 - 2 * go), up = 0.1 * Math.sin(Math.PI * go) + (T > 1.8 && T < 11.6 ? 0.0035 * Math.sin(time * 173) - 0.03 * Math.min(1, (T - 1.8) / 8) : 0), lean = 0.1; h.bow = 0.24 - 0.1 * go * (1 - go); h.twist = 0.9; const f = 0.5;
      this.put('w_breaker', x + c * a - s * f, y + up, z - s * a - c * f, yaw, lean); for (const d of [0, 1] as const) hand(d, a + (d ? 0.23 : -0.23), up + BREAKER * Math.cos(lean) + 0.02, f - BREAKER * Math.sin(lean));
    } else if (m.tool === TOOL.Paddle) { const a = 0.36, f = 0.14, w = 0.05 * Math.sin(clock * 0.7); this.put('w_paddle', x + c * a - s * f, y, z - s * a - c * f, yaw + w); h.bow = 0; h.twist = 0.6; hand(1, a, 1.16, f); H[0] = NaN; }
    else { // the operator: one hand on each lever, which move along with the machine
      const d = q.dig!, u = d.yaw + A[0]!, S = Math.sin(u), C = Math.cos(u); h.bow = 0.08; h.twist = 0.2; for (const k of [0, 1] as const) { const a = SEAT.x + (k ? 0.3 : -0.3), b = -0.03 + 0.03 * Math.sin(clock * (k ? 1.9 : 1.3)); H[k * 3] = d.x + C * a + S * b; H[k * 3 + 1] = DIGGER.pivot + 0.88; H[k * 3 + 2] = d.z - S * a + C * b; }
    }
    crowd.grips.set(m.id, h);
  }
  /** Hard hats on their heads. After Crowd.update. */
  after(P: PedState, crowd: Crowd, cam: { x: number; y: number; z: number }): void {
    this.sim.sites.forEach((q, k) => { if (this.state[k]?.there && Math.hypot(q.x - cam.x, cam.y - 1, q.z - cam.z) < q.r + 110) for (const m of q.men) { const i = m.id ? this.seek(P, m) : -1, at = this.head, d = this.look; if (i < 0 || !crowd.grip(i, 'helmet', at, d)) continue; this.put('w_hat', at[0], at[1], at[2], Math.atan2(-d[0], -d[2]), Math.asin(Math.max(-1, Math.min(1, d[1]))), 1, HATS[m.id % HATS.length]!); } });
    for (const m in MOVES) { const i = this.model.get(m as Move); if (i !== undefined && i >= 0) this.obj.setDynamic(i, this.first[m as Move], this.n[m as Move]); }
  }
  /** Their lamps, after those of the vehicles in the same list. */
  light(to: { readonly lights: Float32Array; lightCount: number }, env: EnvState, cam: { x: number; z: number }): void {
    if (env.night < 0.04) return; const put = (x: number, y: number, z: number, range: number, r: number, g: number, b: number, cone: number, dx: number, dy: number, dz: number): void => { if ((to.lightCount + 1) * 12 > to.lights.length) return; const l = Math.hypot(dx, dy, dz) || 1; to.lights.set([x, y, z, range, r * env.night, g * env.night, b * env.night, cone, dx / l, dy / l, dz / l, 0], to.lightCount++ * 12); }, t = env.time % 3600;
    this.sim.sites.forEach((q, k) => {
      if (!this.state[k]?.there || Math.hypot(q.x - cam.x, q.z - cam.z) > q.r + 100) return;
      q.amber.forEach(([x, y, z, seed], n) => { const e = this.lamps[k]?.[n] ?? -1; if ((t * 1.35 + seed * 7) % 1 >= 0.5 && (e < 0 || !this.knocked!.isDown(e))) put(x, y, z, 13, 9, 1.4, 0.02, -1, 0, -1, 0); }); for (const [x, y, z] of q.glow) put(x, y, z, 8, 3.4, 3.1, 2.6, -1, 0, -1, 0);
    });
  }
}
