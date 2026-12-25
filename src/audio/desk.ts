/**
 * The mixing desk: a bus for every kind of sound, the echo of the place you are in, the master, and the few building blocks every
 * layer uses. Whatever moves, moves through a time constant, so nothing clicks. Most controls move once per block of 128 samples
 * (3 ms): on noise and at these speeds nobody can hear the steps, and it costs a fraction of moving with every sample. Pure tones
 * and the main volume do move with every sample.
 */
import { smoothstep } from '../shared/env.ts';
import { Air, cornerGain, cornerTone, dip, falloff, impulse, narrow, ROOMS, SOUND, wallDelay, wallGain, type Room } from './acoustics.ts';
import type { Bank, SoundName } from './bank.ts';
import type { Around } from './space.ts';
import { LEAD } from './takes.ts';

export { falloff } from './acoustics.ts';
export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

/** A parameter that glides. It talks to the audio thread only when its target has really moved. */
export class Knob {
  private last = NaN;
  constructor(private readonly param: AudioParam, private readonly tau: number, start?: number, /** Relative change worth telling. */ private readonly step = 0.006) { if (start !== undefined) param.value = this.last = start; }
  to(v: number, now: number, tau = this.tau): void {
    if (Math.abs(v - this.last) <= Math.abs(v) * this.step + 1e-6) return;
    this.last = v; this.param.setTargetAtTime(v, now, tau);
  }
}

/** Where your ears are. `at` fills in distance and direction of a point without allocating. */
export class Head {
  x = 0; y = 1.7; z = 0; readonly air = new Air(); private s = 0; private c = 1;
  /** Metres. */ d = 0; /** -1 left … 1 right. */ pan = 0; /** 1 ahead … -1 behind. */ front = 1;
  look(x: number, y: number, z: number, yaw: number): void { this.x = x; this.y = y; this.z = z; this.s = Math.sin(yaw); this.c = Math.cos(yaw); }
  at(x: number, z: number, y = 1): this {
    const dx = x - this.x, dz = z - this.z; this.d = Math.hypot(dx, dz, y - this.y);
    const k = narrow(this.d) / (this.d + 1.2); // very close sources surround you instead of flipping sides, far ones are washed out
    this.pan = (dx * this.c - dz * this.s) * k; this.front = -(dx * this.s + dz * this.c) / (this.d + 1.2); return this;
  }
  /** Low-pass for the last point: air takes the treble over distance, your own head when it is behind you. */
  get tone(): number { return Math.max(420, Math.min(17000, this.air.tone(this.d)) * (this.front < 0 ? 1 + 0.42 * this.front : 1)); }
}

/** A gain that moves once per block. */
export const fader = (c: BaseAudioContext, v = 1): GainNode => { const g = c.createGain(); g.gain.value = v; g.gain.automationRate = 'k-rate'; return g; };
/** A low-pass without a bump. */
export const lowpass = (c: BaseAudioContext, hz: number): BiquadFilterNode => { const f = c.createBiquadFilter(); f.Q.value = -3; f.frequency.value = hz; f.frequency.automationRate = 'k-rate'; return f; };
export const panner = (c: BaseAudioContext): StereoPannerNode => { const p = c.createStereoPanner(); p.pan.automationRate = 'k-rate'; return p; };
const delay = (c: BaseAudioContext, t: number, most = 0.5): DelayNode => { const d = c.createDelay(most); d.delayTime.value = t; return d; };
const mono = (g: GainNode): GainNode => { g.channelCount = 1; g.channelCountMode = 'explicit'; return g; };

export interface LoopStyle { /** Seconds to follow a new level. */ tau?: number; /** A clear tone: fade with every sample. */ tone?: boolean; /** Sounds below the street, where the city does not. */ below?: boolean }

/**
 * An endless sound that costs nothing while it is silent: the source starts on demand, somewhere in the loop, and stops after
 * fading. `set` only says what it would like; at the end of every control step the desk lets the loudest ones play.
 */
export class Loop {
  private readonly g: GainNode; private readonly level: Knob; private readonly tau: number; private src: AudioBufferSourceNode | null = null; private speed!: Knob; private quiet = 0; private want = 0; private rate = 1; private readonly below: boolean;
  /** How loud it would be at your ear. */ weight = 0;
  constructor(private readonly desk: Desk, readonly name: SoundName, out: AudioNode, { tau = 0.25, tone = false, below = false }: LoopStyle = {}) {
    this.tau = tau; this.below = below; this.g = tone ? desk.ctx.createGain() : fader(desk.ctx); this.g.connect(out); this.level = new Knob(this.g.gain, tau, 0); desk.loops.push(this);
  }
  /** `reach` is what the way to your ear leaves of it. */
  set(level: number, rate = 1, reach = 1): void { if (!this.below) level *= this.desk.open; this.want = level; this.rate = rate; this.weight = level > 2e-4 ? level * reach : 0; }
  get playing(): boolean { return this.src !== null && !this.quiet; }
  /** Those who play already have a small advantage, so that two of the same loudness do not take turns. */
  get rank(): number { return this.playing ? this.weight * 1.5 : this.weight; }
  follow(allowed: boolean): void {
    const d = this.desk;
    if (allowed && this.weight > 0) {
      if (!this.src) { // starting on a whole sample lets a loop at natural speed play as a plain copy
        if (d.sources >= SOURCES) return; const b = d.bank.loop(this.name); if (!b) return; // (still on its way)
        const s = (this.src = d.ctx.createBufferSource()), n = d.bank.length(this.name); s.buffer = b; s.loop = true; s.loopStart = LEAD; s.loopEnd = LEAD + n; s.connect(this.g); d.bank.hold(this.name, 1); d.sources++;
        this.speed = new Knob(s.playbackRate, 0.05, this.rate, 0.002); s.start(0, LEAD + Math.floor(d.rnd() * n * b.sampleRate) / b.sampleRate);
      }
      this.quiet = 0; this.level.to(this.want, d.now); this.speed.to(this.rate, d.now);
    } else if (this.src) {
      this.level.to(0, d.now); this.quiet += d.dt;
      if (this.quiet > this.tau * 7 + 0.1) { this.src.stop(); this.src.disconnect(); this.src = null; d.bank.hold(this.name, -1); d.sources--; }
    }
  }
}

/**
 * Puts a mono sound somewhere around your head. The ear on the far side gets it later and without treble, through a path all
 * sounds share. A share goes to the walls and the echo of the street; what is behind a corner reaches you mostly that way.
 */
export class Place {
  readonly input: BiquadFilterNode;
  private readonly tone: Knob; private readonly l: Knob; private readonly r: Knob; private readonly farL: Knob; private readonly farR: Knob; private readonly wet: Knob; private readonly wall: Knob;
  constructor(private readonly desk: Desk, bus: Side = 'traffic') {
    const c = desk.ctx, f = (this.input = lowpass(c, 8000)), s = desk.sides[bus], send = (to: AudioNode, input = 0, tau = 0.045): Knob => { const g = fader(c); f.connect(g).connect(to, 0, input); return new Knob(g.gain, tau, 0); };
    this.tone = new Knob(f.frequency, 0.08, 8000, 0.03); this.l = send(s.ears, 0); this.r = send(s.ears, 1); this.farL = send(s.shade[0]); this.farR = send(s.shade[1]); this.wet = send(desk.echo, 0, 0.1); this.wall = send(desk.slap, 0, 0.1);
  }
  to(gain: number, pan: number, tone: number, echo: number, tau = 0.045): void {
    const now = this.desk.now, p = Math.min(1, Math.abs(pan)), a = (p + 1) * (Math.PI / 4), near = gain * Math.sin(a), far = gain * Math.cos(a), round = gain * 0.6 * Math.sin((p * Math.PI) / 2), right = pan > 0;
    this.tone.to(tone, now); this.wet.to(gain * echo, now); this.wall.to(gain * 0.7, now); this.l.to(right ? far : near, now, tau); this.r.to(right ? near : far, now, tau); this.farL.to(right ? round : 0, now, tau); this.farR.to(right ? 0 : round, now, tau);
  }
}

/** The nearest wall on one side: throws everything back once, later and duller, from where it stands. */
class Wall {
  private readonly late: Knob; private readonly level: Knob; private readonly pan: Knob; private d = 99; private wait = 0;
  constructor(private readonly desk: Desk, out: AudioNode, private readonly dx: number, private readonly dz: number) {
    const c = desk.ctx, t = delay(c, 0.05), g = fader(c, 0), p = panner(c); t.delayTime.automationRate = 'k-rate'; desk.slap.connect(t).connect(lowpass(c, 4800)).connect(g).connect(p).connect(out); this.late = new Knob(t.delayTime, 0.3, 0.05, 0.002); this.level = new Knob(g.gain, 0.12, 0); this.pan = new Knob(p.pan, 0.1, 0);
  }
  update(d: number, head: Head): void {
    const k = this.desk; head.at(head.x + this.dx * 9, head.z + this.dz * 9, head.y); this.pan.to(head.pan * 0.9, k.now);
    if (this.wait > 0) { if ((this.wait -= k.dt) > 0) return; this.late.to(wallDelay(Math.min(80, this.d)), k.now, 0.001); } // another wall now: silence, a jump, and back
    else if (Math.abs(d - this.d) > 4 && this.d < 70) { this.d = d; this.level.to(0, k.now, 0.03); this.wait = 0.15; return; } else { this.d += (d - this.d) * Math.min(1, k.dt * 4); this.late.to(wallDelay(Math.min(80, this.d)), k.now); }
    this.level.to(wallGain(this.d), k.now);
  }
}

/** The echo of the place: a street, a gorge between towers and a vault, mixed after what stands around you, and the four nearest walls. */
class Echo {
  private readonly rooms: Record<Room, Knob>; private readonly walls: Wall[]; readonly now: Around = { closed: 0.5, deep: 0.3, roof: 0, walls: [99, 99, 99, 99] };
  constructor(private readonly desk: Desk, out: AudioNode, rnd: () => number) {
    const c = desk.ctx, lazy = !(typeof OfflineAudioContext !== 'undefined' && c instanceof OfflineAudioContext); this.walls = ([[1, 0], [0, 1], [-1, 0], [0, -1]] as const).map(([x, z]) => new Wall(desk, out, x, z));
    this.rooms = Object.fromEntries((Object.keys(ROOMS) as Room[]).map((k, i) => {
      const v = c.createConvolver(), g = fader(c, 0), b = new AudioBuffer({ length: Math.round(ROOMS[k].length * c.sampleRate), numberOfChannels: 2, sampleRate: c.sampleRate }), ear = (e: number): void => { b.copyToChannel(impulse(k, c.sampleRate, rnd), e); if (e) v.buffer = b; };
      v.normalize = false; desk.echo.connect(v).connect(g).connect(out); for (const e of [0, 1]) if (lazy) setTimeout(() => ear(e), 60 + 50 * (2 * i + e)); else ear(e); return [k, new Knob(g.gain, 0.5, 0)]; // (a few milliseconds of work each, one at a time)
    })) as Record<Room, Knob>;
  }
  /** Moves towards what is around you now; `live` = 0 for a place without echo. */
  update(to: Around, live: number, head: Head): void {
    const n = this.now, k = 1 - Math.exp(-this.desk.dt / 0.5), t = this.desk.now; n.closed += (to.closed - n.closed) * k; n.deep += (to.deep - n.deep) * k; n.roof += (to.roof - n.roof) * k;
    const deep = smoothstep(0.22, 0.62, n.deep), open = (1 - n.roof) * live * (0.12 + 0.88 * n.closed); this.rooms.street.to(open * Math.sqrt(1 - deep), t); this.rooms.gorge.to(open * Math.sqrt(deep), t); this.rooms.vault.to(n.roof * live * 1.25, t); this.walls.forEach((w, i) => w.update(live > 0.1 ? to.walls[i]! : 99, head));
  }
}

export interface Shot {
  gain: number; pan?: number; rate?: number; /** This take; without it any but those heard lately. */ variant?: number;
  /** Seconds from now. */ after?: number;
  /** Low-pass in Hz. */ dark?: number;
  /** Seconds in which it swells up: takes the click off a hit and leaves its body. */ soft?: number;
  /** Share sent to the echo, and to the walls. */ echo?: number; slap?: number;
  /** Only this stretch of the take: from, seconds. */ part?: readonly [number, number];
  /** How far pitch (as a share) and level (dB) may stray, so that no two are the same. */ stray?: readonly [number, number];
  /** Seconds it may come too late when its recording is not decoded yet. */ late?: number;
  /** A bus, or somewhere of its own. */ out?: Bus | AudioNode; /** Sounds below the street. */ below?: boolean;
}

/** The kinds of sound there are. `sky` is thunder: above everything, and everything else makes room for it. */
export const BUSES = ['bed', 'traffic', 'people', 'nature', 'events', 'steps', 'music', 'sky', 'ui'] as const;
export type Bus = (typeof BUSES)[number];
/** Buses on which sounds stand at a place. */ const SIDES = ['traffic', 'music', 'events', 'people', 'nature'] as const; type Side = (typeof SIDES)[number];
/** How far each steps back for something close and loud: share of the dip. */
const YIELD: Record<Bus, number> = { bed: 1, traffic: 0.35, people: 0.7, nature: 0.8, events: 0, steps: 0, music: 0.5, sky: 0, ui: 0 };
/** How many dB each steps back for loud music where you stand: a horn or a streetcar is still heard, a shower too. */
const ROOM: Partial<Record<Bus, number>> = { bed: 6, traffic: 4, nature: 4.5, events: 3 };
/** Snow and height dull these. */
const OUTSIDE: ReadonlySet<Bus> = new Set<Bus>(['bed', 'traffic', 'people', 'events', 'music']);

/** Sources that may play at once: loops, single sounds, all together. */
export const LOOPS = 20, SHOTS = 9, SOURCES = 32;
/** What lies this far below everything together cannot be heard: a loop starts above the first and stops below the second (powers, −34 and −38 dB). */
const HEARD = 4e-4, LOST = 1.6e-4;
/** The master: a limiter that sleeps until something is far too loud, and what it adds by itself (0.6 · threshold · (1 − 1/ratio), fixed by the specification for a hard knee). */
/** Everything arrives at the limiter this much louder: recordings leave room for a bang, and without this a quiet street could not be heard on a laptop. */ const LOUD = 2.7;
const LIMIT = -4, RATIO = 20, TRIM = 10 ** ((0.6 * LIMIT * (1 - 1 / RATIO)) / 20);
/** The soft ceiling accepts peaks of up to four times full scale, is straight up to KNEE and never passes TOP (−1.2 dB). */
const HEADROOM = 4, KNEE = 0.68, TOP = 0.87;
/** Root mean square of a loop and of a single sound at gain 1, as tools/audio/build.ts makes them. */
const LOOP_LEVEL = 0.1, SHOT_LEVEL = 0.35;

interface Playing { gain: GainNode; src: AudioBufferSourceNode; loud: number; until: number }

export class Desk {
  /** When changes made now take effect, and seconds since the last control step. */ now = 0; dt = 0;
  readonly bus: Record<Bus, GainNode>; /** Every bus as it reaches the master, and the echo: for tests. */ readonly taps: Record<Bus | 'echo', GainNode>;
  /** Left and right ear of a bus, and for each the way round the head. */ readonly sides: Record<Side, { ears: ChannelMergerNode; shade: readonly [AudioNode, AudioNode] }>;
  /** Feeds the echo of the place, and the nearest walls. */ readonly echo: GainNode; readonly slap: GainNode;
  readonly loops: Loop[] = []; /** Everything that is playing. */ sources = 0; /** What the taps are multiplied with on their way out. */ monitor = 1; /** How much of the city arrives: 1 in the street, 0 deep below it (under.ts). */ open = 1; /** 1 = in the middle of loud music (venues.ts): everything else makes room for it. */ party = 0; /** 1 = inside a car with its doors shut (drive.ts): the city stays outside. */ shut = 0;
  private readonly space: Echo; private readonly volume: Knob; private readonly level: Knob; private readonly air: Knob[]; private readonly dips: Partial<Record<Bus, Knob>> = {}; private readonly world: GainNode;
  private readonly shots: Playing[] = []; private readonly order: Loop[] = []; /** Loudest thing close by, and loudest single sound among them; the bed; how far it is down. */ private front = 0; private event = 0; private bed = 0; private held = 1;

  constructor(readonly ctx: BaseAudioContext, readonly bank: Bank, readonly rnd: () => number) {
    const c = ctx, sum = c.createGain(), limit = c.createDynamicsCompressor(), out = c.createGain(), ceil = c.createWaveShaper(), hushes: BiquadFilterNode[] = []; this.world = c.createGain(); this.world.connect(sum);
    const strip = (name: Bus | 'echo'): [GainNode, GainNode] => { const i = fader(c), o = fader(c), to = name === 'sky' || name === 'ui' ? sum : this.world; if (name === 'echo' || OUTSIDE.has(name)) { const f = lowpass(c, 15000); hushes.push(f); i.connect(f).connect(o); } else i.connect(o); o.connect(to); return [i, o]; };
    const bus = {} as Record<Bus, GainNode>, taps = {} as Record<Bus | 'echo', GainNode>; for (const b of BUSES) { [bus[b], taps[b]] = strip(b); if (YIELD[b] || ROOM[b]) this.dips[b] = new Knob(taps[b].gain, 0.09, 1); } const [back, tap] = strip('echo'); taps.echo = tap; this.bus = bus; this.taps = taps;
    this.sides = Object.fromEntries(SIDES.map((b) => { const ears = c.createChannelMerger(2); ears.connect(bus[b]); const round = (ear: number): AudioNode => { const d = delay(c, 0.0005, 0.01); d.connect(lowpass(c, 900)).connect(ears, 0, ear); return d; }; return [b, { ears, shade: [round(0), round(1)] as const }]; })) as unknown as Desk['sides'];
    this.echo = fader(c); this.slap = mono(fader(c)); this.space = new Echo(this, back, rnd); bus.steps.connect(this.slap);
    this.air = hushes.map((f) => new Knob(f.frequency, 0.6, 15000, 0.02)); this.level = new Knob(sum.gain, 0.12, LOUD);
    limit.threshold.value = LIMIT; limit.knee.value = 0; limit.ratio.value = RATIO; limit.attack.value = 0.002; limit.release.value = 0.16; this.volume = new Knob(out.gain, 0.06, 0);
    const n = 8192, curve = new Float32Array(n + 1); for (let i = 0; i <= n; i++) { const x = (i / n) * 2 * HEADROOM - HEADROOM, a = Math.abs(x); curve[i] = a <= KNEE ? x : Math.sign(x) * (KNEE + (TOP - KNEE) * Math.tanh((a - KNEE) / (TOP - KNEE))); } ceil.curve = curve; ceil.oversample = '4x';
    sum.connect(limit).connect(out).connect(ceil).connect(c.destination);
  }

  setVolume(g: number, tau?: number): void { this.monitor = g; this.volume.to((g * TRIM) / HEADROOM, this.now, tau); }
  /** How far sound carries (Hz), and the level of everything. */
  setAir(hz: number, level: number): void { for (const a of this.air) a.to(hz, this.now); this.level.to(level * LOUD, this.now); }
  setRoom(a: Around, live: number, head: Head): void { this.space.update(a, live, head); }
  /** The place around you as the echo hears it. */ get around(): Around { return this.space.now; }
  /** Everything but the sky steps back for a moment, `after` seconds from now, and returns slowly: what a loud bang does to your ears. */
  bow(after: number, to: number, hold: number): void { const g = this.world.gain, t = this.now + after; g.setTargetAtTime(to, t, 0.05); g.setTargetAtTime(1, t + hold, hold * 0.8); }

  /** The end of a control step: the loudest loops play, and the bed makes room for what is close. Traffic does so for single sounds only, not for itself. */
  settle(): void {
    const w = this.order, now = this.now; w.length = 0; let bed = 0, sum = 0; for (const l of this.loops) sum += l.weight ** 2; for (const l of this.loops) if (l.weight ** 2 <= sum * (l.playing ? LOST : HEARD)) l.weight = 0; else w.push(l); let least = 0; if (w.length > LOOPS) { w.sort((a, b) => b.rank - a.rank); least = w[LOOPS - 1]!.rank; }
    for (const l of this.loops) { l.follow(l.weight > 0 && l.rank >= least); if (BED.has(l.name)) bed += l.weight ** 2; else if (CLOSE.has(l.name)) this.front = Math.max(this.front, l.weight * LOOP_LEVEL); }
    this.bed += (Math.sqrt(bed) * LOOP_LEVEL - this.bed) * Math.min(1, this.dt * 2); const under = Math.max(0.004, this.bed), k = dip(Math.max(this.front, this.event), under), e = dip(this.event, under), tau = k < this.held ? 0.07 : 0.5;
    for (const b in this.dips) this.dips[b as Bus]!.to((1 - (1 - (b === 'traffic' ? e : k)) * YIELD[b as Bus] * (b === 'music' ? 1 - this.party : 1)) * 10 ** ((-(ROOM[b as Bus] ?? 0) * this.party - 9 * this.shut) / 20), now, tau); this.held = k; const f = Math.exp(-this.dt / 0.35); this.front *= f; this.event *= f;
  }

  /** Play a single sound once. */
  shot(name: SoundName, o: Shot): void {
    if (!o.below && this.open < 1 && o.out !== 'steps' && o.out !== 'ui') { if (this.open < 0.02) return; o = { ...o, gain: o.gain * this.open, below: true }; } if (o.gain < 3e-4) return; const k = o.variant ?? this.bank.pick(name), t = this.bank.take(name, k);
    if (!t) { if (o.late) { const due = this.now + (o.after ?? 0), slack = o.late; void this.bank.ready(name, k).then(() => { if (this.ctx.currentTime - due < slack) this.shot(name, { ...o, variant: k, late: 0, after: Math.max(0, due - this.now) }); }); } return; }
    const c = this.ctx, r = this.rnd, [bend, sway] = o.stray ?? [0.035, 1.5], rate = (o.rate ?? 1) * (1 + bend * (2 * r() - 1)), gain = o.gain * 10 ** ((sway * (2 * r() - 1)) / 20), from = t.from + (o.part ? o.part[0] : 0), seconds = o.part ? Math.min(o.part[1], t.seconds - o.part[0]) : t.seconds, at = this.now + (o.after ?? 0), end = at + seconds / rate;
    const list = this.shots; if (this.sources >= SOURCES) return; if (list.length >= SHOTS) { let weak: Playing | null = null; for (const p of list) if (!weak || p.loud < weak.loud) weak = p; if (!weak || weak.loud > gain) return; this.drop(weak); }
    const s = c.createBufferSource(), g = c.createGain(), p = c.createStereoPanner(), all: AudioNode[] = [s, g, p]; let head: AudioNode = s;
    s.buffer = t.buffer; s.playbackRate.value = rate; g.gain.value = gain; p.pan.value = Math.max(-1, Math.min(1, o.pan ?? 0));
    if (o.dark && o.dark < 14000) { const f = lowpass(c, o.dark); head = s.connect(f); all.push(f); }
    const out = typeof o.out === 'string' ? this.bus[o.out] : (o.out ?? this.bus.events); head.connect(g).connect(p).connect(out); const send = (to: AudioNode, share: number): void => { const e = c.createGain(); e.gain.value = share; g.connect(e).connect(to); all.push(e); }; if (o.echo) send(this.echo, o.echo); if (o.slap) send(this.slap, o.slap);
    const me: Playing = { gain: g, src: s, loud: gain, until: end }; list.push(me); this.sources++; s.onended = () => { this.sources--; const i = list.indexOf(me); if (i >= 0) list.splice(i, 1); for (const n of all) n.disconnect(); };
    if (o.soft) { g.gain.setValueAtTime(gain * 0.08, at); g.gain.linearRampToValueAtTime(gain, at + o.soft); }
    if (o.part) { g.gain.setValueAtTime(gain, end - 0.06); g.gain.linearRampToValueAtTime(0, end); } s.start(at, from, seconds); if ((o.after ?? 0) < 0.3 && out !== this.bus.steps) this.event = Math.max(this.event, gain * SHOT_LEVEL);
  }
  private drop(p: Playing): void { const t = this.now; this.shots.splice(this.shots.indexOf(p), 1); p.gain.gain.cancelScheduledValues(t); p.gain.gain.setTargetAtTime(0, t, 0.006); p.src.stop(t + 0.04); }
  /** Play a sound at a point of the city; `extra` metres are the detour round a corner. */
  shotAt(name: SoundName, head: Head, x: number, z: number, ref: number, gain: number, echo: number, o: Partial<Shot> = {}, extra = 0, y = 1): void {
    head.at(x, z, y); const d = head.d + extra; if (d > 420) return; const wet = echo * (0.5 + smoothstep(5, 80, d)) * (extra > 0 ? 1.7 : 1);
    this.shot(name, { ...o, gain: gain * falloff(d, ref) * (1 - smoothstep(240, 420, d)) * cornerGain(extra), pan: head.pan, dark: Math.min(o.dark ?? 17000, head.tone, cornerTone(extra)), echo: wet, slap: o.slap ?? 0.6, after: (o.after ?? 0) + d / SOUND });
  }
}
/** Loops that make up the bed, and those that can be close enough to make it step back. */
const BED: ReadonlySet<SoundName> = new Set<SoundName>(['cityDay', 'cityNight', 'wetWash', 'wash', 'hvac', 'babble', 'rainLight', 'rainSteady', 'rainHeavy', 'waves', 'wind']);
const CLOSE: ReadonlySet<SoundName> = new Set<SoundName>(['tyre', 'tyreWet', 'diesel', 'tramRoll', 'squeal', 'trainRoll', 'siren', 'police', 'ambulance', 'fire', 'supercar', 'hammer']);
