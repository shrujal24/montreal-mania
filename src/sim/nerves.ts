/**
 * What makes the animals of wildlife.ts uneasy: the player first of all, then people, dogs, bicycles and cars. A threat counts by its distance, its speed
 * and where it is heading: somebody who walks past is less of one than somebody who comes straight on. The player is followed frame by frame, the others
 * are looked up for one flock at a time and carried on along their way until the next look. Nothing allocates.
 */
import { landAt } from '../shared/land.ts';
import { BEAST, WILD_MAX, type WildState } from './beasts.ts';
import type { Ctx } from './ctx.ts';
import { ACT, VT, type PedState, type VehicleState } from './types.ts';
import { clamp, hypot, smooth, yawOf } from './util.ts';
import { lowDown } from './spare.ts';

/** How much a bird minds: not at all, a head goes up, it steps aside, it takes off. */
export const FEELS = { Calm: 0, Alert: 1, Aside: 2, Fly: 3 } as const;
/** By kind, for the player, in metres: head up; aside for a stroller; takes off for a stroller, how much sooner for a runner, for a jump close by; how near somebody may stand at first and in the end. Sparrows never walk off, they are gone; gulls take their time. */
const BIRD: ({ up: number; aside: number; slow: number; fast: number; leap: number; stand: number; used: number; folk: number } | null)[] = [
  { up: 5.8, aside: 2.9, slow: 0.75, fast: 6.9, leap: 4.4, stand: 1.7, used: 0.95, folk: 1 }, { up: 5, aside: 2.3, slow: 1.1, fast: 3.9, leap: 3.2, stand: 2, used: 1.3, folk: 1 }, null, null, null, { up: 7.2, aside: 0, slow: 3.5, fast: 5.2, leap: 6, stand: 2.6, used: 1.8, folk: 2.4 },
];
const KIND = { Stands: 0, Walks: 1, Jogs: 2, Dog: 3, Bike: 4, Car: 5 } as const;
/** The others, whom city birds know: head up, aside, takes off, that much more for every m/s and at most; full measure for whoever passes within `near` metres, next to none beyond `wide`. */
const OTHER = [
  { up: 0, aside: 0.55, fly: 0, more: 0, most: 0, near: 9, wide: 10 }, { up: 3, aside: 1.45, fly: 0.36, more: 0, most: 1, near: 0.6, wide: 2.2 }, { up: 6, aside: 2.1, fly: 0.6, more: 0.65, most: 3.2, near: 0.7, wide: 2.6 },
  { up: 5.5, aside: 2.6, fly: 1.1, more: 0.95, most: 5, near: 0.9, wide: 2.8 }, { up: 6.5, aside: 1.5, fly: 0.8, more: 0.8, most: 6.5, near: 0.6, wide: 1.9 }, { up: 5, aside: 1.5, fly: 0.8, more: 0.65, most: 8, near: 1.3, wide: 2.5 },
] as const;
/** Others remembered per flock. */ const MANY = 6;

export class Nerves {
  // the player, or the camera that flies: place, speed over ground and in all, for how long it has not moved
  x = 0; y = 1e9; z = 0; private vx = 0; private vy = 0; private vz = 0; speed = 0; still = 0;
  /** Seconds in which nothing counts: after loading, and after a leap over the map. */ private hush = 2; /** seconds for which a jump is remembered; how far it has gone up without a pause */ private leapt = 0; private rise = 0;
  // the others, home by home
  private readonly n: Uint8Array; private readonly when: Float32Array; private readonly ox: Float32Array; private readonly oz: Float32Array; private readonly ovx: Float32Array; private readonly ovz: Float32Array; private readonly ok: Uint8Array;
  /** The answer to `feel`: how far off it is, where to go (yaw), 0..1 how pressing that is, whether it is coming on, whether it is only somebody strolling, how far off a bird of average nerve takes to its wings, and where it is and goes. */
  d = 99; yaw = 0; press = 0; coming = false; soft = false; reach = 0; tx = 0; tz = 0; tvx = 0; tvz = 0;

  constructor(homes: number) { const f = (): Float32Array => new Float32Array(homes * MANY); this.n = new Uint8Array(homes); this.when = new Float32Array(homes); this.ox = f(); this.oz = f(); this.ovx = f(); this.ovz = f(); this.ok = new Uint8Array(homes * MANY); }

  /** The player is suddenly somewhere else: wherever that is, it was no movement. */
  start(c: Ctx, hush: number): void { this.x = c.x; this.y = c.y; this.z = c.z; this.vx = this.vy = this.vz = this.speed = this.still = this.leapt = this.rise = 0; this.hush = hush; }
  forget(h: number): void { this.n[h] = 0; }

  /** Once per frame. */
  sense(c: Ctx, dt: number): void {
    const dx = c.x - this.x, dy = c.y - this.y, dz = c.z - this.z; const m = hypot(hypot(dx, dz), dy); if (!(m < 3 + 60 * dt) || (m > 1 && m > (2 * this.speed + 12) * dt)) { this.start(c, 1.2); return; } // (nobody gets that fast from one frame to the next)
    this.x = c.x; this.y = c.y; this.z = c.z; this.hush -= dt; this.leapt -= dt; const k = 1 - Math.exp(-dt * 9); this.vx += (dx / dt - this.vx) * k; this.vy += (dy / dt - this.vy) * k; this.vz += (dz / dt - this.vz) * k;
    this.speed = hypot(hypot(this.vx, this.vz), Math.max(0, Math.abs(this.vy) - 1.2)); this.still = this.speed < 0.3 ? this.still + dt : this.speed > 1 ? 0 : Math.max(0, this.still - dt * 4);
    // a jump: up faster and further than any kerb or stair takes one, and not high above the ground
    if (dy > 1.2 * dt && c.y - landAt(c.x, c.z) < 4) { if ((this.rise += dy) > 0.27) { this.leapt = 0.4; this.rise = 0; } } else this.rise = 0;
  }

  /** Who is around the flock `h`, within `r` metres of its middle and a bit? */
  gather(h: number, x: number, z: number, r: number, clock: number, p: PedState, v: VehicleState | null, s: WildState): void {
    this.n[h] = 0; this.when[h] = clock; const R = r + 7, F = r + 15;
    for (let j = 0; j < p.count; j++) { const dx = p.x[j]! - x, dz = p.z[j]! - z; if (dx > R || dx < -R || dz > R || dz < -R) continue; const a = p.action[j]!, q = p.speed[j]!; if (lowDown(a) || a === ACT.Sit || a === ACT.Table || a === ACT.Stool || a === ACT.Cab) continue; this.add(h, x, z, p.x[j]!, p.z[j]!, p.yaw[j]!, q, q < 0.25 ? KIND.Stands : a === ACT.Jog || q > 2.1 ? KIND.Jogs : KIND.Walks); }
    for (let i = WILD_MAX; i < s.n; i++) { if (s.kind[i] === BEAST.None) continue; const dx = s.x[i]! - x, dz = s.z[i]! - z; if (dx > R || dx < -R || dz > R || dz < -R) continue; const j = s.lead[i]!; this.add(h, x, z, s.x[i]!, s.z[i]!, s.yaw[i]!, j >= 0 && j < p.count ? p.speed[j]! : 0, KIND.Dog); }
    if (v) for (let j = 0; j < v.count; j++) { const dx = v.x[j]! - x, dz = v.z[j]! - z; if (dx > F || dx < -F || dz > F || dz < -F) continue; const t = v.type[j]!, q = v.speed[j]!; if (q < 1 || (t > VT.Bus && t !== VT.Police && t !== VT.Ambulance && t !== VT.TallHatch && t !== VT.Wagon && t !== VT.Cyclist)) continue; this.add(h, x, z, v.x[j]!, v.z[j]!, v.yaw[j]!, q, t === VT.Cyclist ? KIND.Bike : KIND.Car); }
  }
  /** Room for a few: the nearest stay, and speed brings somebody nearer. */
  private add(h: number, cx: number, cz: number, x: number, z: number, yaw: number, v: number, kind: number): void {
    const o = h * MANY, far = (X: number, Z: number, q: number): number => hypot(X - cx, Z - cz) - q; let at = o + this.n[h]!; if (this.n[h]! < MANY) this.n[h]!++; else { let worst = far(x, z, v); at = -1; for (let q = o; q < o + MANY; q++) { const d = far(this.ox[q]!, this.oz[q]!, hypot(this.ovx[q]!, this.ovz[q]!)); if (d > worst) { worst = d; at = q; } } if (at < 0) return; }
    this.ox[at] = x; this.oz[at] = z; this.ovx[at] = -Math.sin(yaw) * v; this.ovz[at] = -Math.cos(yaw) * v; this.ok[at] = kind;
  }

  /** Metres between a place and the player, who is a body from the soles to the eyes. */
  apart(x: number, y: number, z: number): number { const gap = Math.max(0, y - this.y, this.y - 1.75 - y); return hypot(hypot(x - this.x, z - this.z), gap); }

  /** How a bird of the flock `h` feels where it is. `nerve`: 1 as usual, less for a bold one. */
  feel(h: number, k: number, x: number, y: number, z: number, nerve: number, clock: number): number {
    const B = BIRD[k]!; let level = this.player(B, x, y, z, nerve); if (level === FEELS.Fly) return level; const o = h * MANY, t = clock - this.when[h]!;
    if (y < 3) for (let q = o; q < o + this.n[h]!; q++) {
      const O = OTHER[this.ok[q]!]!, vx = this.ovx[q]!, vz = this.ovz[q]!, X = this.ox[q]! + vx * t, Z = this.oz[q]! + vz * t, dx = x - X, dz = z - Z; if (Math.abs(dx) + Math.abs(dz) > 14) continue; const v = hypot(vx, vz), d = hypot(dx, dz), on = v < 0.25 || vx * dx + vz * dz > 0, miss = v < 0.25 ? d : Math.abs(vx * dz - vz * dx) / v, g = (on ? 0.15 + 0.85 * smooth(O.wide, O.near, miss) : 0.15) * nerve * B.folk;
      const now = d < Math.min(O.most, O.fly + O.more * v) * g ? FEELS.Fly : B.aside && d < O.aside * (v < 0.25 ? nerve : g) ? FEELS.Aside : d < O.up * g ? FEELS.Alert : FEELS.Calm; if (now <= level) continue;
      level = now; this.point(X, Z, vx, vz, v, d, dx, dz, on); this.press = clamp((O.aside * g - d) / Math.max(0.3, O.aside * g - 0.4), 0, 1); this.soft = this.ok[q]! < KIND.Jogs; this.reach = Math.min(O.most, O.fly + O.more * v) * B.folk;
    }
    return level;
  }
  private player(B: NonNullable<(typeof BIRD)[number]>, x: number, y: number, z: number, nerve: number): number {
    if (this.hush > 0) return FEELS.Calm; const dx = x - this.x, dz = z - this.z; if (dx > 20 || dx < -20 || dz > 20 || dz < -20) return FEELS.Calm;
    const d = this.apart(x, y, z), v = this.speed, w = hypot(this.vx, this.vz), stands = v < 0.3, on = w < 0.3 || this.vx * dx + this.vz * dz > 0, miss = w < 0.3 ? 0 : Math.abs(this.vx * dz - this.vz * dx) / w, leap = this.leapt > 0;
    const g = on ? 0.42 + 0.58 * smooth(4.2, 0.9, miss) : 0.38, slow = stands ? B.slow * 0.45 : on ? B.slow : B.slow * 0.6, fly = Math.max(leap ? B.leap : 0, slow, v > 2.3 ? (B.slow + B.fast * smooth(2.3, 5, v) + clamp((v - 5.5) * 0.35, 0, 7)) * g : 0);
    const aside = !B.aside ? 0 : stands ? B.stand + (B.used - B.stand) * smooth(2, 20, this.still) : B.aside * (on ? 0.3 + 0.7 * smooth(2.6, 0.8, miss) : 0.25), up = stands ? (this.still < 2.5 ? B.up * 0.55 : 0) : Math.min(11, B.up * (0.5 + 0.5 * g) + 0.9 * Math.max(0, v - 2));
    const level = d < fly * nerve ? FEELS.Fly : d < aside * nerve ? FEELS.Aside : d < up * nerve ? FEELS.Alert : FEELS.Calm; if (level === FEELS.Calm) return level;
    this.point(this.x, this.z, this.vx, this.vz, w, d, dx, dz, on && !stands); this.press = clamp((aside * nerve - d) / Math.max(0.3, aside * nerve - 0.6), 0, 1); this.soft = v < 2.3 && !leap && B.aside > 0; this.reach = Math.max(fly, B.slow * 2); return level;
  }
  /** Out of the way: to the side one is on already, and a little ahead of whoever comes. From somebody who stands there: straight away. */
  private point(tx: number, tz: number, vx: number, vz: number, v: number, d: number, dx: number, dz: number, on: boolean): void {
    this.tx = tx; this.tz = tz; this.tvx = vx; this.tvz = vz; this.d = d; this.coming = on && v > 0.25; const l = hypot(dx, dz) || 1e-3; if (!this.coming) { this.yaw = yawOf(dx, dz); return; }
    const nx = -vz / v, nz = vx / v, side = dx * nx + dz * nz >= 0 ? 1 : -1; this.yaw = yawOf(nx * side + (dx / l) * 0.55, nz * side + (dz / l) * 0.55);
  }

  /** The nearest of the others who walks, stands or is led by, for animals that keep to the ground: fills in `d` and `yaw` away from them. */
  person(h: number, x: number, z: number, clock: number): void {
    const o = h * MANY, t = clock - this.when[h]!; let best = 9; this.d = 99; for (let q = o; q < o + this.n[h]!; q++) { if (this.ok[q]! > KIND.Dog) continue; const dx = x - this.ox[q]! - this.ovx[q]! * t, dz = z - this.oz[q]! - this.ovz[q]! * t, d = dx * dx + dz * dz; if (d < best) { best = d; this.d = Math.sqrt(d); this.yaw = yawOf(dx, dz); } }
  }
}
