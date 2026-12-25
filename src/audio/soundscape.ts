/**
 * The sound of the city: recordings under CC0 (docs/credits/audio.md, cut and woven by tools/audio), played, bent and mixed here
 * after what the simulation does. Call `resume()` from a click, then `update()` every frame.
 */
import { rng } from '../core/geo.ts';
import { Bank, RATE } from './bank.ts';
import { Desk, Head } from './desk.ts';
import { Wheel } from './drive.ts';
import { Fairground } from './fairground.ts';
import { Birds, Weather, Wildlife } from './nature.ts';
import { Rotor } from './rotor.ts';
import { Scene, smoothstep, type AudioFrame } from './scene.ts';
import type { Around } from './space.ts';
import { Spots } from './spots.ts';
import { Steps } from './steps.ts';
import { Street } from './street.ts';
import { Town } from './town.ts';
import { Under } from './under.ts';
import { Nightlife } from './venues.ts';

export type { AudioFrame, AudioVehicle } from './scene.ts';

/** Seconds between control steps; the audio thread glides in between. */
const STEP = 1 / 32;
/** A street as any other, for whoever does not say where you are. */
const SOMEWHERE: Around = { closed: 0.55, deep: 0.35, roof: 0, walls: [99, 99, 99, 99] };

/** The echo of a station, and of the inside of a train. */ const HALL: Around = { closed: 1, deep: 0.9, roof: 1, walls: [6, 40, 6, 40] }, CAR: Around = { closed: 1, deep: 0.6, roof: 0, walls: [1.4, 12, 1.4, 12] };

export class Soundscape {
  private readonly bank: Bank; private readonly head = new Head(); private readonly scene = new Scene(this.head); private readonly rnd: () => number;
  private ctx: BaseAudioContext | null; private rig: { desk: Desk; steps: Steps; street: Street; town: Town; weather: Weather; wild: Wildlife; birds: Birds; night: Nightlife; spots: Spots; fair: Fairground; rotor: Rotor; under: Under; wheel: Wheel } | null = null;
  private volume = 0.7; private due = STEP; private lx = NaN; private lz = 0; private asleep = 0; private clock = -1; private stuck = 0; private lead = Infinity; /** Seconds since you were somewhere else entirely. */ private here = 9;

  /** Pass a context only to render somewhere else than to the speakers, and a bank to wait for all of its sounds first (tests do). */
  constructor(opts: { context?: BaseAudioContext; bank?: Bank; seed?: number } = {}) {
    this.ctx = opts.context ?? null; this.bank = opts.bank ?? new Bank(); this.rnd = rng(opts.seed ?? 416); if (this.ctx) this.build();
    if (!this.ctx && typeof document !== 'undefined') document.addEventListener('visibilitychange', () => this.settle());
  }

  /** Start or wake the sound. The first call must come from a click or key press. */
  async resume(): Promise<void> {
    if (!this.ctx) { try { this.ctx = new AudioContext({ latencyHint: 'playback', sampleRate: RATE }); } catch { this.ctx = new AudioContext(); } this.build(); }
    const c = this.ctx; if (c instanceof AudioContext && c.state !== 'running') await c.resume(); this.settle();
  }
  /** 1 = in the middle of loud music. */ get party(): number { return this.rig?.desk.party ?? 0; }
  /** 0 silent … 1 full; follows how loudness is felt. */
  setVolume(v: number): void { this.volume = Math.max(0, Math.min(1, v || 0)); this.settle(); }

  /** Once per frame. Returns at once until the sound has been started. */
  update(dt: number, f: AudioFrame): void {
    const g = this.rig, s = this.scene; if (!g || !(dt >= 0) || !Number.isFinite(f.x + f.z + f.yaw)) return;
    const d = g.desk, clock = d.ctx.currentTime;
    if (d.ctx instanceof AudioContext) {
      // a context can call itself running while its output device is stuck; whatever is scheduled then would only pile up
      if (clock !== this.clock) { this.clock = clock; this.stuck = 0; } else if ((this.stuck += dt) > 0.3) return;
      if (d.ctx.state !== 'running') return; d.now = this.even(clock, d.ctx.baseLatency);
    } else d.now = clock;
    this.head.look(f.x, f.y ?? 1.7, f.z, f.yaw);
    if (f.frozen) { d.setAir(900, 0.35); return; }
    g.steps.update(dt, f); for (let i = 0; i < f.events.length; i++) { const e = f.events[i]!; if (this.lx === this.lx) { g.town.event(e.kind, e.x, e.z, s, e.extra ?? 0, e.voice); g.birds.event(e.kind, e.x, e.z, s, e.extra ?? 0); } }
    if (f.drive?.knocks.length) g.wheel.knock(f.drive);
    if (f.metro && this.lx === this.lx) for (const e of f.metro.events) g.under.event(e.kind, e.x, e.y, e.z, e.mine, s);
    if ((this.due += dt) < STEP) return;
    s.set(f, Math.min(this.due, 0.25)); d.dt = s.dt; this.due = 0; const e = f.env; this.head.air.set(e.temperature, Math.min(95, 55 + 35 * e.wet + 20 * e.fog));
    // a jump across town: a breath of silence hides that everything changes at once
    if (Math.hypot(f.x - this.lx, f.z - this.lz) > 45) { g.street.scatter(); this.here = 0; } else this.here += s.dt; this.lx = f.x; this.lz = f.z;
    // snow swallows the treble and the echo; so does height
    const deep = f.metro?.deep ?? 0; d.setAir(deep > 0.98 ? 15000 : (1 - 0.85 * deep) * (15000 * (1 - 0.72 * smoothstep(0.1, 1, s.snow * 0.8 + e.snow * 0.5))) * (1 - 0.91 * d.shut) / (1 + s.h / 260), this.here < 0.12 ? 0 : 1); d.setRoom(deep > 0.5 ? (f.metro!.ride || f.metro!.lift ? CAR : HALL) : f.around ?? SOMEWHERE, (1 - 0.75 * s.snow) * s.low, this.head);
    g.under.update(s); g.street.update(s); g.town.update(s); g.weather.update(s); g.wild.update(s); g.birds.update(s); g.night.update(s); g.spots.update(s); g.fair.update(s); g.rotor.update(s); g.wheel.update(s, f.drive ?? null); d.settle(); this.bank.tidy(s.dt);
  }

  /**
   * The sound is mixed in blocks of about 30 ms: fewer wake-ups, and no crackle when a frame takes long. But the context's
   * clock moves on by a whole block at a time, and footsteps timed by it would limp. This one runs evenly, just ahead of the next block.
   */
  private even(clock: number, block: number): number {
    const b = Math.max(0.01, Math.min(0.2, block || 0)), t = performance.now() / 1000, off = clock - b / 2 - t - this.lead;
    this.lead = Math.abs(off) < 0.15 ? this.lead + off * 0.03 : clock - b / 2 - t; return Math.max(clock, t + this.lead + b) + 0.004;
  }

  private build(): void {
    if (this.rig || !this.ctx) return;
    const desk = new Desk(this.ctx, this.bank, this.rnd); this.rig = { desk, steps: new Steps(desk), street: new Street(desk), town: new Town(desk), weather: new Weather(desk), wild: new Wildlife(desk), birds: new Birds(desk), night: new Nightlife(desk), spots: new Spots(desk), fair: new Fairground(desk), rotor: new Rotor(desk), under: new Under(desk), wheel: new Wheel(desk) };
    this.settle(1.1); // rise slowly the first time
  }
  /** Bring the output level to where it should be, and let the audio thread sleep while nobody can hear it. */
  private settle(tau?: number): void {
    const c = this.ctx, d = this.rig?.desk; if (!c || !d) return; const live = !(c instanceof AudioContext), away = !live && document.hidden, v = away ? 0 : this.volume; d.now = c.currentTime + 0.01;
    d.setVolume(v ** 1.6, tau); clearTimeout(this.asleep); if (live) return;
    if (v > 0) { if (c.state !== 'running') void c.resume(); } else this.asleep = window.setTimeout(() => void c.suspend(), 700); // (a phone call leaves it "interrupted")
  }
}
