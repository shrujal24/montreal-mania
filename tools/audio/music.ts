/**
 * What bars, clubs and rooftops play: pieces of our own, worked out here from nothing but arithmetic, so that no rights are touched and nobody knows the tune. No recording, no voice.
 * Everything is written into loops that go round: a note that still sounds at the end sounds on at the beginning, and echo, compressor and limiter run round twice before they count. So there is no seam.
 * `club`, `deep`, `disco`, `clubSlow` and `clubIsland` run at 120 beats a minute like the lights and the dancers.
 */
import { rng } from '../../src/core/geo.ts';
import { BANDS, RATE, shape, spectrum, type Mono, type Take } from './dsp.ts';
import { loudness } from './measure.ts';

export type Pair = [Mono, Mono]; type Rnd = () => number;
const TAU = 2 * Math.PI, hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12), sin = (turns: number): number => Math.sin(TAU * turns);

// ---- the sheet: bars of sixteen steps, going round
export class Sheet {
  readonly n: number; readonly r: Rnd;
  /** `step`: samples of a sixteenth, a multiple of six so that the loop is whole at 24, 32 and 48 kHz; `swing`: where the second of two sixteenths falls, 0.5 = straight. */
  constructor(readonly bars: number, readonly step: number, seed: number, private readonly swing = 0.5) { this.n = bars * 16 * step; this.r = rng(seed); }
  bus(): Pair { return [new Float32Array(this.n), new Float32Array(this.n)]; }
  /** Sample at which a step of a bar begins; `loose` seconds early or late, as hands are. */
  at(bar: number, step: number, loose = 0): number { const s = Math.floor(step), odd = s % 2 ? (this.swing - 0.5) * 2 : 0; return Math.round((bar * 16 + step + odd) * this.step + (this.r() - 0.5) * 2 * loose * RATE); }
  /** Adds a sound of so many seconds. */
  put(b: Pair, at: number, seconds: number, pan: number, gain: number, f: (t: number, i: number) => number): void {
    const n = this.n, len = Math.round(seconds * RATE), l = gain * Math.cos(((pan + 1) * Math.PI) / 4) * Math.SQRT2, q = gain * Math.sin(((pan + 1) * Math.PI) / 4) * Math.SQRT2, end = Math.min(len, 240); let j = ((at % n) + n) % n;
    for (let i = 0; i < len; i++) { const v = f(i / RATE, i) * Math.min(1, (len - i) / end); b[0][j] = b[0][j]! + v * l; b[1][j] = b[1][j]! + v * q; if (++j === n) j = 0; }
  }
}
/** Calls back for every step that is not a dot. */
const steps = (pattern: string, f: (step: number, what: string) => void): void => { const p = pattern.replace(/ /g, ''); for (let i = 0; i < p.length; i++) if (p[i] !== '.') f(i, p[i]!); };

// ---- small parts
/** A filter whose corner may move: low, band and high at once. */
export class Filter {
  private a = 0; private b = 0; low = 0; band = 0; high = 0;
  run(x: number, f: number, q = 0.7): this { const g = Math.tan((Math.PI * Math.min(f, 21000)) / RATE), k = 1 / q, a1 = 1 / (1 + g * (g + k)), v3 = x - this.b, v1 = a1 * (this.a + g * v3), v2 = this.b + g * v1; this.a = 2 * v1 - this.a; this.b = 2 * v2 - this.b; this.low = v2; this.band = v1; this.high = x - k * v1 - v2; return this; }
}
/** A saw without the false tones that corners bring with them. */
export const saw = (p: number, d: number): number => { const x = p - Math.floor(p); let v = 2 * x - 1; if (x < d) { const t = x / d; v -= t + t - t * t - 1; } else if (x > 1 - d) { const t = (x - 1) / d; v -= t * t + t + t + 1; } return v; };
/** Rises in `a` seconds, falls after `hold` in about `rel`. */
export const env = (t: number, a: number, hold: number, rel: number): number => (t < a ? t / a : 1) * (t > hold ? Math.exp(-(t - hold) / rel) : 1);

// ---- drums
const kick = (r: Rnd, o: { f?: number; sweep?: number; fall?: number; decay?: number; click?: number; drive?: number } = {}) => { const { f = 47, sweep = 120, fall = 32, decay = 7, click = 0.22, drive = 1.5 } = o; return (t: number): number => Math.tanh(drive * sin(f * t + (sweep / fall) * (1 - Math.exp(-fall * t)) + 1.4 * (1 - Math.exp(-260 * t)))) * Math.exp(-decay * t) * Math.min(1, t * 1500) + click * (r() - 0.5) * Math.exp(-t * 320); };
const clap = (r: Rnd, tail = 15) => { const f = new Filter(), g = new Filter(); return (t: number): number => { const e = t < 0.027 ? Math.exp(-((t % 0.0105) * 260)) : Math.exp(-(t - 0.027) * tail) * 0.8; return g.run(f.run((r() - 0.5) * 2, 1350, 0.9).band, 700, 0.7).high * e * 1.5; }; };
const snare = (r: Rnd, o: { f?: number; body?: number; wires?: number; decay?: number } = {}) => { const { f = 188, body = 0.7, wires = 0.8, decay = 15 } = o, a = new Filter(), b = new Filter(); return (t: number): number => { const n = (r() - 0.5) * 2, w = a.run(n, 2100, 0.6).band * 0.9 + b.run(n, 5200, 0.7).high * 0.35; return Math.tanh(1.3 * (body * (sin(f * t + 0.9 * (1 - Math.exp(-90 * t))) * Math.exp(-t * 21) + 0.45 * sin(f * 1.74 * t) * Math.exp(-t * 32)) + wires * w * Math.exp(-t * decay) * Math.min(1, t * 900))); }; };
/** Thin metal: six tones that fit nowhere, and hiss. */
const METAL = [2.0, 3.0, 4.16, 5.43, 6.79, 8.21] as const;
const metal = (r: Rnd, base: number, above: number, decay: number, hiss = 0.6) => { const f = new Filter(), g = new Filter(); return (t: number): number => { let m = 0; for (const k of METAL) m += sin(base * k * t) > 0 ? 1 : -1; return g.run(f.run(m * 0.14 * (1 - hiss) + (r() - 0.5) * 1.7 * hiss, above, 0.8).high, above * 0.8, 0.7).high * Math.exp(-t * decay) * Math.min(1, t * 2500); }; };
const hat = (r: Rnd, decay = 62) => metal(r, 331, 7600, decay, 0.75), openHat = (r: Rnd, decay = 9) => metal(r, 331, 7000, decay, 0.7);
const shaker = (r: Rnd) => { const f = new Filter(); return (t: number): number => f.run((r() - 0.5) * 2, 7600, 1.1).band * Math.min(1, t / 0.014) * Math.exp(-Math.max(0, t - 0.014) * 42) * 1.3; };
const ride = (r: Rnd, bright = 1) => { const a = metal(r, 517, 4200, 3.4, 0.45), f = new Filter(); return (t: number): number => 0.55 * a(t) * bright + 0.5 * f.run(sin(3150 * t) * 0.3 + sin(4270 * t) * 0.24 + sin(5390 * t) * 0.2 + (r() - 0.5) * 0.7, 4300, 1.6).band * Math.exp(-t * 17); };
const crash = (r: Rnd) => { const a = metal(r, 407, 3300, 1.9, 0.72); return (t: number): number => a(t) * 0.9; };
const conga = (r: Rnd, f: number, slap = 0.2) => { const q = new Filter(); return (t: number): number => sin(f * t + 0.16 * (1 - Math.exp(-55 * t))) * Math.exp(-t * 12.5) + slap * q.run((r() - 0.5) * 2, 1500, 1.2).band * Math.exp(-t * 75); };
const rim = (r: Rnd) => (t: number): number => 0.7 * sin(1720 * t) * Math.exp(-t * 130) + 0.5 * sin(486 * t) * Math.exp(-t * 85) + 0.12 * (r() - 0.5) * Math.exp(-t * 260);
const tom = (r: Rnd, f: number) => (t: number): number => sin(f * t + 0.7 * (1 - Math.exp(-26 * t))) * Math.exp(-t * 7.5) + 0.12 * (r() - 0.5) * Math.exp(-t * 60);

// ---- instruments
/** An electric piano: a tone that bends another one, less and less, and the little bar above it. */
const rhodes = (f: number, hold: number, touch = 0.7) => { const tine = Math.min(14, Math.floor(8200 / f)); return (t: number): number => { const i = (0.35 + 1.15 * touch * Math.exp(-t * 2.4)) / TAU, m = sin(f * t + 0.028 * touch * Math.exp(-t * 11) * sin(tine * f * t)); return Math.tanh(1.1 * (sin(f * t * 1.0006 + i * m) + 0.16 * touch * sin(2 * f * t + 1.6 * i * m) * Math.exp(-t * 3))) * Math.exp(-t * (0.75 + f / 850)) * env(t, 0.003, hold, 0.07); }; };
/** Several saws a little out of tune behind a filter: pads, strings, stabs. */
const saws = (f: number, spread: number, voices: number, r: Rnd, cut: (t: number) => number, amp: (t: number) => number, wobble = 0) => { const p = Array.from({ length: voices }, () => r()), d = Array.from({ length: voices }, (_, i) => (f * (1 + spread * ((2 * i) / Math.max(1, voices - 1) - 1))) / RATE), a = new Filter(), b = new Filter(), late = r(); return (t: number): number => { let x = 0; const w = wobble ? 1 + wobble * Math.min(1, t * 3) * sin(5.4 * t + late) : 1; for (let k = 0; k < voices; k++) { p[k] = p[k]! + d[k]! * w; x += saw(p[k]!, d[k]!); } const c = cut(t); return (b.run(a.run(x / Math.sqrt(voices), c, 0.6).low, c, 0.9).low) * amp(t); }; };
/** Hammer and strings of a piano: overtones that lie a little too high and die the sooner the higher they are. */
const piano = (f: number, hold: number, touch: number, r: Rnd) => { const parts = Array.from({ length: Math.min(12, Math.floor(9500 / f)) }, (_, k) => { const m = k + 1; return { f: f * m * Math.sqrt(1 + 0.00045 * m * m), a: (Math.abs(Math.sin((Math.PI * m) / 7.6)) + 0.05) * m ** (-0.75 - 0.75 * (1 - touch)), d: 0.55 + (0.28 * m + 0.4) * (f / 260) ** 0.6, p: r() }; }); return (t: number): number => { let x = 0; for (const q of parts) x += q.a * sin(q.f * t + q.p) * (0.75 * Math.exp(-t * q.d * 2.2) + 0.25 * Math.exp(-t * q.d * 0.5)); return (x * 0.6 + 0.09 * touch * (r() - 0.5) * Math.exp(-t * 150)) * env(t, 0.0015, hold, 0.09); }; };
/** Metal bars over tubes that open and close. */
const vibes = (f: number, hold: number, touch: number) => (t: number): number => (sin(f * t) * Math.exp(-t * 1.5) + 0.24 * touch * sin(4 * f * t) * Math.exp(-t * 5) + 0.07 * touch * sin(9.9 * f * t) * Math.exp(-t * 26)) * (0.84 + 0.16 * sin(4.7 * t)) * env(t, 0.0015, hold, 0.16);
/** A string that is pulled: a burst of noise goes round and loses a little of its height with every turn (Karplus and Strong). */
function string(f: number, seconds: number, r: Rnd, o: { damp?: number; ring?: number; pick?: number; soft?: number } = {}): Mono {
  const { damp = 0.35, ring = 3, pick = 0.14, soft = 0.5 } = o, period = RATE / f, whole = Math.floor(period - damp - 0.3), rest = period - damp - whole, c = (1 - rest) / (1 + rest), g = 10 ** (-3 / (f * ring)), n = Math.round(seconds * RATE), y = new Float32Array(n), line = new Float32Array(whole), m = Math.round(period), raw = new Float32Array(m); let a = 0, w = 0, last = 0, pass = 0, before = 0, mean = 0;
  for (let i = 0; i < m; i++) { a += (r() * 2 - 1 - a) * soft; raw[i] = a; mean += a / m; } const off = Math.max(1, Math.round(m * pick)); let top = 1e-6; const burst = raw.map((v, i) => v - mean - (i >= off ? raw[i - off]! - mean : 0)); for (const v of burst) top = Math.max(top, Math.abs(v));
  for (let i = 0; i < n; i++) { const tap = line[w]!, z = c * (tap - pass) + before; before = tap; pass = z; const v = g * ((1 - damp) * z + damp * last) + (i < m ? burst[i]! / top : 0); last = z; line[w] = v; if (++w === whole) w = 0; y[i] = v; } return y;
}
const from = (x: Mono) => (_: number, i: number): number => x[i] ?? 0;

// ---- what lies over a bus
/** Runs a bus through something with a memory: once round to fill it, once more to keep. */
const twice = (n: number, f: (i: number, keep: boolean) => void, rounds = 2): void => { for (let k = 0; k < rounds; k++) for (let i = 0; i < n; i++) f(i, k === rounds - 1); };
/** A room of eight delays that feed each other; only the echo comes back. */
export function room(x: Pair, seconds: number, size = 1, dull = 4200, before = 0.012): Pair {
  const n = x[0].length, len = [1433, 1601, 1867, 2053, 2251, 2399, 2617, 2797].map((v) => Math.round(v * size)), lines = len.map((l) => new Float32Array(l)), at = len.map(() => 0), low = new Float64Array(8), k = 1 - Math.exp((-TAU * dull) / RATE), g = len.map((l) => 10 ** ((-3 * l) / (seconds * RATE))), v = new Float64Array(8), pre = Math.round(before * RATE), out: Pair = [new Float32Array(n), new Float32Array(n)];
  twice(n, (i, keep) => {
    for (let j = 0; j < 8; j++) { low[j] = low[j]! + (lines[j]![at[j]!]! - low[j]!) * k; v[j] = low[j]! * g[j]!; } if (keep) { out[0][i] = v[0]! + v[2]! - v[4]! + v[6]!; out[1][i] = v[1]! - v[3]! + v[5]! + v[7]!; }
    for (const s of [1, 2, 4]) for (let j = 0; j < 8; j++) if (!(j & s)) { const a = v[j]!, b = v[j | s]!; v[j] = a + b; v[j | s] = a - b; } const p = (i - pre + n) % n, l = x[0][p]!, q = x[1][p]!;
    for (let j = 0; j < 8; j++) { lines[j]![at[j]!] = v[j]! * 0.35355 + (j % 2 ? q : l) * 0.5; if (++at[j]! === len[j]) at[j] = 0; }
  }); return out;
}
/** Repeats that jump from ear to ear. */
function repeats(x: Pair, delay: number, back: number, dull = 2600): Pair {
  const n = x[0].length, d = Math.round(delay), a = new Float32Array(d), b = new Float32Array(d), f = new Filter(), g = new Filter(), out: Pair = [new Float32Array(n), new Float32Array(n)]; let w = 0;
  twice(n, (i, keep) => { const l = a[w]!, q = b[w]!; if (keep) { out[0][i] = l; out[1][i] = q; } a[w] = f.run((x[0][i]! + x[1][i]!) * 0.5 + q * back, dull).low; b[w] = g.run(l * back, dull).low; if (++w === d) w = 0; }, 3); return out;
}
/** Everything else gives way to the kick and comes back: what makes this music breathe. */
function duck(x: Pair, kicks: readonly number[], depth: number, seconds: number): void { const n = x[0].length, g = new Float32Array(n).fill(1), len = Math.round(seconds * RATE), pre = 120; for (const k of kicks) for (let i = -pre; i < len; i++) { const j = (k + i + n) % n, t = i < 0 ? (i + pre) / pre : 1 - i / len, v = 1 - depth * (i < 0 ? t : t * t * (3 - 2 * t)); if (v < g[j]!) g[j] = v; } for (const c of x) for (let i = 0; i < n; i++) c[i] = c[i]! * g[i]!; }
export const mix = (n: number, ...parts: readonly (readonly [Pair, number])[]): Pair => { if (process.env.TELL) console.log('    parts', parts.map(([p, g]) => (loudness(p, RATE).integrated + 20 * Math.log10(g)).toFixed(0)).join(' ')); const o: Pair = [new Float32Array(n), new Float32Array(n)]; for (const [p, g] of parts) for (const c of [0, 1] as const) { const x = p[c], y = o[c]; for (let i = 0; i < n; i++) y[i] = y[i]! + x[i]! * g; } return o; };
/** What the ears have apart from each other, `k` times as much. */ export const wide = (x: Pair, k: number): Pair => [x[0].map((l, i) => ((l + x[1][i]!) + k * (l - x[1][i]!)) / 2), x[0].map((l, i) => ((l + x[1][i]!) - k * (l - x[1][i]!)) / 2)];
const each = (x: Pair, make: () => (v: number) => number): Pair => x.map((c) => { const f = make(), y = new Float32Array(c.length); twice(c.length, (i, keep) => { const v = f(c[i]!); if (keep) y[i] = v; }); return y; }) as Pair;
const cutLow = (x: Pair, f: number): Pair => each(x, () => { const a = new Filter(); return (v) => a.run(v, f).high; }), cutHigh = (x: Pair, f: number): Pair => each(x, () => { const a = new Filter(), b = new Filter(); return (v) => b.run(a.run(v, f, 0.6).low, f, 0.9).low; });

// ---- the master
/** Level of a third of an octave in a finished record against the loudest, dB, by octaves from 31 Hz: full below, falling gently, with a little room between 1 and 4 kHz where people talk. */ const RECORD = [-4, 0.5, -1.5, -5, -7.5, -9.5, -12, -14, -16.5, -24];
const wanted = (f: number, low: number): number => { const p = Math.max(0, Math.min(8.999, Math.log2(f / 31.25))), i = Math.floor(p); return RECORD[i]! + (RECORD[i + 1]! - RECORD[i]!) * (p - i) + low * Math.max(0, 1 - p / 3.2); }; // (31, 62, 125 Hz …)
/** All pieces leave here with the colour of a record, equally loud (LUFS, both ears together), peaks at most `head` dB above that. `low`: more or less bass than a dance record has. */
export function finish(x: Take, { low = 0, lufs = -20, head = 9, limit = 7 }: { low?: number; lufs?: number; head?: number; limit?: number } = {}): Take {
  const n = x[0]!.length, pad = 8192, round = (y: Mono, f: (z: Mono) => Mono): Mono => { const z = new Float32Array(n + 2 * pad); for (let i = 0; i < z.length; i++) z[i] = y[(i - pad + n) % n]!; return f(z).slice(pad, pad + n); };
  const mid = x[0]!.map((v, i) => (v + x[1]![i]!) / 2), have = spectrum(mid).map((h, i, a) => (i ? h : a[1]!)), want = BANDS.map((f) => wanted(f, low)), mean = (v: number[]) => v.slice(1, 24).reduce((a, b) => a + b, 0) / 23, off = mean(want) - mean(have), d = have.map((h, i) => Math.max(-limit, Math.min(limit, (want[i]! - h - off) * 0.85))), s = d.map((_, i) => (d[Math.max(0, i - 1)]! + 2 * d[i]! + d[Math.min(d.length - 1, i + 1)]!) / 4);
  if (process.env.TELL) console.log('    needs', have.map((h, i) => i % 3 === 0 ? `${Math.round(BANDS[i]!)}:${(want[i]! - h - off).toFixed(0)}` : '').filter(Boolean).join(' '));
  let y = x.map((c) => round(c, (z) => shape(z, (f) => { const b = Math.max(0, Math.min(s.length - 1.001, 3 * Math.log2(Math.max(40, f) / 40))), i = Math.floor(b), t = b - i; return 10 ** ((s[i]! * (1 - t) + s[i + 1]! * t) / 20) / Math.sqrt(1 + (31 / Math.max(1, f)) ** 8); }))) as Pair;
  // glue: two to one above the middle loudness, as a whole
  const e = Math.sqrt((y[0].reduce((a, v) => a + v * v, 0) + y[1].reduce((a, v) => a + v * v, 0)) / (2 * n)); let c = e * e; const up = 1 - Math.exp(-1 / (0.012 * RATE)), down = 1 - Math.exp(-1 / (0.16 * RATE)), g = new Float32Array(n); twice(n, (i, keep) => { const p = (y[0][i]! ** 2 + y[1][i]! ** 2) / 2; c += (p - c) * (p > c ? up : down); if (keep) g[i] = Math.max(1, Math.sqrt(c) / (e * 1.1)) ** -0.5; }); y = y.map((q) => q.map((v, i) => v * g[i]!)) as Pair;
  // loud enough, then a limiter that sees 3 ms ahead, and once more, because it takes a little away
  for (let k = 0; k < 3; k++) { const by = 10 ** ((lufs - loudness([...y].map((q) => { const z = new Float32Array(n * 2); z.set(q); z.set(q, n); return z; }), RATE).integrated) / 20); y = limiter(y.map((q) => q.map((v) => v * by)) as Pair, 10 ** ((lufs + head) / 20)); } return y;
}
function limiter(x: Pair, top: number): Pair {
  const n = x[0].length, B = 48, m = Math.ceil(n / B), need = new Float32Array(m).fill(1); for (let i = 0; i < n; i++) { const p = Math.max(Math.abs(x[0][i]!), Math.abs(x[1][i]!)), k = Math.floor(i / B); if (p > top) need[k] = Math.min(need[k]!, top / p); }
  const hold = need.map((_, k) => { let v = 1; for (let q = -3; q <= 5; q++) v = Math.min(v, need[(k + q + m) % m]!); return v; }); let g = 1; const slow = new Float32Array(m); for (let k = 0; k < 2 * m; k++) { const v = hold[k % m]!; g = v < g ? v : g + (v - g) * 0.02; slow[k % m] = g; } const w = [1, 2, 3, 2, 1], soft = slow.map((_, k) => w.reduce((a, q, i) => a + q * slow[(k + i - 2 + m) % m]!, 0) / 9);
  return x.map((c) => c.map((v, i) => { const p = i / B - 0.5, k = Math.floor(p), t = p - k; const y = v * (soft[(k + m) % m]! * (1 - t) + soft[(k + 1) % m]! * t), a = Math.abs(y); return a < top * 0.9 ? y : Math.sign(y) * top * (0.9 + 0.12 * Math.tanh((a / top - 0.9) / 0.12)); })) as Pair;
}

// ---- the pieces
/** House for a dark room: an organ below, short chords between the beats, from the ninth bar on a figure that runs above them. */
export function house(): Take {
  const s = new Sheet(16, 6000, 1201, 0.54), r = s.r, drums = s.bus(), low = s.bus(), chords = s.bus(), pad = s.bus(), lead = s.bus(), wet = s.bus(), kicks: number[] = [];
  const BARS = [[45, [60, 64, 67, 71]], [45, [60, 64, 67, 69]], [41, [57, 60, 64, 67]], [43, [59, 62, 64, 67]]] as const, RUN = [76, 79, 83, 81, 79, 76, 74, 71];
  for (let b = 0; b < 16; b++) {
    const [root, chord] = BARS[b % 4]!, second = b >= 8, last = b % 8 === 7;
    steps(last ? 'x...x...x..x....' : 'x...x...x...x...', (k) => { const at = s.at(b, k); kicks.push(at); s.put(drums, at, 0.42, 0, 1, kick(r)); });
    steps('....x.......x...', (k) => { s.put(drums, s.at(b, k), 0.4, 0.05, 0.42, clap(r)); s.put(wet, s.at(b, k), 0.3, -0.1, 0.16, clap(r)); });
    steps('..x...x...x...x.', (k) => s.put(drums, s.at(b, k), 0.2, -0.12, 0.3, openHat(r, 15))); steps(second ? 'x.xxx.xxx.xxx.xx' : 'x..xx..xx..xx..x', (k) => s.put(drums, s.at(b, k), 0.07, 0.3, 0.11 + 0.05 * r(), hat(r)));
    for (let k = 0; k < 16; k++) s.put(drums, s.at(b, k), 0.09, -0.45, [0.1, 0.05, 0.14, 0.06][k % 4]! * (second ? 1.2 : 0.8), shaker(r)); if (second) steps('x...x...x...x...', (k) => s.put(drums, s.at(b, k), 0.7, 0.4, 0.13, ride(r))); if (b % 8 === 0) s.put(drums, s.at(b, 0), 2.2, 0.25, 0.2, crash(r));
    if (last) for (let k = 10; k < 16; k++) s.put(drums, s.at(b, k), 0.16, 0.1, 0.1 + 0.05 * (k - 10), snare(r)); steps('......x..x....x.', (k) => s.put(drums, s.at(b, k, 0.002), 0.2, -0.35, 0.13, conga(r, k === 9 ? 262 : 208)));
    // an organ's bass: the tone, its octave and the fifth above that, short
    steps(b % 2 ? '..r..rr...r..fo.' : '..r...r..rr...r.', (k, w) => { const f = hz((w === 'f' ? root + 7 : w === 'o' ? root + 12 : root) - 12), len = w === 'r' && k % 4 === 2 ? 0.2 : 0.13; s.put(low, s.at(b, k), len + 0.12, 0, 0.62, (t) => Math.tanh(1.25 * (sin(f * t) + 0.42 * sin(2 * f * t) + 0.16 * sin(3 * f * t))) * env(t, 0.004, len, 0.035) * (0.8 + 0.4 * Math.exp(-t * 22))); });
    steps(b % 2 ? '...x..x...x..x..' : '...x..x....x....', (k) => chord.forEach((m, i) => { const long = k === 6 && !second ? 0.26 : 0.15, c = second ? 5200 : 3400; for (const w of [-0.85, 0.85]) s.put(chords, s.at(b, k), long + 0.2, w, 0.13, saws(hz(m) * (w > 0 ? 1.002 : 0.998), 0.004, 3, r, (t) => 700 + c * Math.exp(-t * 10), (t) => env(t, 0.003, long, 0.05))); }));
    if (b % 2 === 0) for (const [i, m] of BARS[b % 4 === 0 ? 0 : 2]![1].entries()) s.put(pad, s.at(b, 0), 4.6, (i - 1.5) * 0.5, second ? 0.07 : 0.045, saws(hz(m), 0.006, 4, r, (t) => 700 + 260 * sin(t / 8 + b / 16), (t) => Math.min(1, t / 0.5) * (t > 3.9 ? Math.max(0, 1 - (t - 3.9) / 0.7) : 1), 0.0015));
    if (second) steps(b % 4 === 3 ? 'x..x..x.x.......' : 'x..x..x...x..x..', (k) => { const m = RUN[(k * 5 + b * 3) % 8]!, off = (q: number): number => Math.abs(((q - m + 126) % 12) - 6), f = hz(chord.reduce((a: number, q) => (off(q) < off(a) ? q : a), chord[0]!) + 12); /* always a tone of the chord */ s.put(lead, s.at(b, k), 0.5, 0.15, 0.13, (t) => (sin(f * t + 0.3 * Math.exp(-t * 14) * sin(2 * f * t)) + 0.25 * sin(3 * f * t) * Math.exp(-t * 18)) * Math.exp(-t * 7) * Math.min(1, t * 500)); });
  }
  duck(low, kicks, 0.55, 0.2); duck(chords, kicks, 0.35, 0.24); duck(pad, kicks, 0.6, 0.32); const echo = repeats(lead, 6000 * 3, 0.45), hall = room(mix(s.n, [cutLow(chords, 220), 0.5], [wet, 1], [lead, 0.6], [pad, 0.4], [echo, 0.4]), 1.5, 0.9);
  return finish(mix(s.n, [drums, 0.85], [low, 0.55], [chords, 1.35], [wide(pad, 1.6), 1.2], [lead, 1.3], [wide(echo, 1.4), 0.9], [wide(hall, 1.7), 0.8]), { head: 9 });
}

/** For the hour when the sun goes down over a roof: soft chords of an electric piano, a deep round bass, hands on drums, and a short call that the echo answers. */
export function deep(): Take {
  const s = new Sheet(16, 6000, 2203, 0.57), r = s.r, drums = s.bus(), low = s.bus(), keys = s.bus(), pad = s.bus(), lead = s.bus(), wet = s.bus(), kicks: number[] = [];
  const BARS = [[41, [56, 60, 63, 67]], [37, [56, 60, 63, 65]], [34, [56, 61, 63, 65]], [36, [58, 62, 63, 67]]] as const, CALL: readonly string[] = ['....c..e..f.....', '....g...f..c....', '......c.b..a....', '................'], NOTE: Record<string, number> = { a: 68, b: 70, c: 72, e: 75, f: 77, g: 79 };
  for (let b = 0; b < 16; b++) {
    const [root, chord] = BARS[b % 4]!, later = b >= 8, last = b % 8 === 7; steps('x...x...x...x...', (k) => { const at = s.at(b, k); if (last && k === 12) return; kicks.push(at); s.put(drums, at, 0.4, 0, 0.9, kick(r, { f: 45, sweep: 85, fall: 28, decay: 8, click: 0.1, drive: 1.15 })); });
    steps('....x.......x...', (k) => { s.put(drums, s.at(b, k), 0.3, 0.05, 0.22, clap(r, 20)); s.put(drums, s.at(b, k), 0.1, 0.05, 0.26, rim(r)); s.put(wet, s.at(b, k), 0.2, 0, 0.12, clap(r, 20)); }); steps('..x...x...x...x.', (k) => s.put(drums, s.at(b, k, 0.002), 0.16, -0.18, 0.2, openHat(r, 21)));
    for (let k = 0; k < 16; k++) s.put(drums, s.at(b, k, 0.002), 0.09, 0.42, [0.1, 0.05, 0.13, 0.075][k % 4]! * (0.8 + 0.4 * r()), shaker(r));
    steps(b % 2 ? '..h..l.h..h.l..h' : '..h..l....h.l...', (k, w) => { s.put(drums, s.at(b, k, 0.004), 0.3, w === 'h' ? -0.5 : -0.3, (w === 'h' ? 0.17 : 0.24) * (0.8 + 0.4 * r()), conga(r, w === 'h' ? 304 : 203, w === 'h' ? 0.35 : 0.12)); }); if (later) steps(b % 2 ? '.......x..x.....' : '...x......x...x.', (k) => s.put(drums, s.at(b, k), 0.1, 0.55, 0.11, rim(r)));
    steps(['r......r..o...r.', 'r......r..r..f..', 'r......r..o...f.', 'r.....r...r.f.o.'][b % 4]!, (k, w) => { const f = hz((w === 'f' ? root + 7 : w === 'o' ? root + 12 : root) - (root > 38 ? 12 : 0)), len = k === 0 ? 0.62 : 0.2, g = new Filter(); let p = 0; s.put(low, s.at(b, k), len + 0.15, 0, 0.7, (t) => { p += f / RATE; return (sin(p) + 0.3 * g.run(saw(p, f / RATE), 190 + 420 * Math.exp(-t * 9), 0.9).low) * env(t, 0.008, len, 0.045); }); });
    // the hands do not come down all at once
    steps(b % 2 ? '..x....x..x.....' : 'x.....x....x....', (k) => chord.forEach((m, i) => { const long = k === 0 ? 0.95 : k === 2 ? 0.5 : 0.2, at = s.at(b, k, 0.002) + i * 130, f = hz(m), v = 0.17 * (k === 0 || k === 2 ? 1 : 0.8), q = rhodes(f, long, k === 0 ? 0.55 : 0.75), w = 0.35 * (i % 2 ? 1 : -1); s.put(keys, at, long + 0.35, w, v, q); }));
    if (b % 4 === 0) BARS.forEach(([, c], j) => c.forEach((m, i) => s.put(pad, s.at(b + j, 0), 2.5, (i - 1.5) * 0.55, later ? 0.07 : 0.05, saws(hz(m), 0.007, 4, r, (t) => 900 + 350 * sin((j * 2 + t) / 8), (t) => Math.min(1, t / 0.45) * (t > 2 ? Math.max(0, 1 - (t - 2) / 0.5) : 1), 0.002))));
    if (b >= 4 && b % 8 >= 4) steps(CALL[b % 4]!, (k, w) => { const f = hz(NOTE[w]!); s.put(lead, s.at(b, k, 0.004), 0.9, -0.1, 0.16, (t) => { const v = f * (1 + 0.003 * Math.min(1, t * 4) * sin(5 * t)); return (sin(v * t) + 0.18 * sin(2 * v * t) + 0.05 * sin(3 * v * t)) * env(t, 0.018, 0.22, 0.16); }); });
  }
  const n = s.n; for (let i = 0; i < n; i++) { const w = 0.24 * Math.sin((TAU * i * 64) / n); keys[0][i] = keys[0][i]! * (1 + w); keys[1][i] = keys[1][i]! * (1 - w); } // (its own slow swaying from side to side, four turns a bar)
  duck(low, kicks, 0.5, 0.19); duck(pad, kicks, 0.65, 0.36); duck(keys, kicks, 0.22, 0.2); const echo = repeats(mix(n, [lead, 1], [keys, 0.12]), 6000 * 3, 0.52, 2200), hall = room(mix(n, [keys, 0.45], [lead, 0.7], [wet, 1], [pad, 0.5], [echo, 0.4]), 2.1, 1.05, 3600);
  return finish(mix(n, [drums, 0.9], [low, 0.5], [wide(keys, 1.5), 1.6], [wide(pad, 1.7), 1.5], [lead, 1.15], [wide(echo, 1.4), 0.8], [wide(hall, 1.7), 0.8]), { head: 9, limit: 9 });
}

/** Disco: the bass jumps in octaves, a guitar scratches, strings answer in the second half of every eight bars. */
export function disco(): Take {
  const s = new Sheet(16, 6000, 3307, 0.51), r = s.r, drums = s.bus(), low = s.bus(), chop = s.bus(), keys = s.bus(), strings = s.bus(), wet = s.bus(), kicks: number[] = [];
  const BARS = [[36, [60, 63, 67, 70]], [32, [60, 63, 67, 68]], [34, [58, 62, 65, 69]], [31, [58, 62, 65, 67]]] as const;
  /** Strings: bar, step, length in steps, note. */ const LINE = [[4, 0, 6, 79], [4, 6, 2, 77], [4, 8, 8, 75], [5, 0, 10, 72], [5, 10, 2, 74], [5, 12, 4, 75], [6, 0, 6, 77], [6, 6, 2, 74], [6, 8, 8, 70], [7, 0, 6, 74], [7, 8, 1, 74], [7, 9, 1, 75], [7, 10, 1, 77], [7, 11, 1, 79], [7, 12, 4, 82]] as const;
  for (let b = 0; b < 16; b++) {
    const [root, chord] = BARS[b % 4]!, last = b % 8 === 7; steps('x...x...x...x...', (k) => { const at = s.at(b, k); kicks.push(at); s.put(drums, at, 0.3, 0, 0.85, kick(r, { f: 54, sweep: 95, fall: 40, decay: 12, click: 0.3, drive: 1.3 })); });
    steps('....x.......x...', (k) => { s.put(drums, s.at(b, k), 0.3, 0.05, 0.42, snare(r, { f: 205, decay: 17 })); s.put(drums, s.at(b, k), 0.3, -0.1, 0.2, clap(r, 18)); s.put(wet, s.at(b, k), 0.3, 0, 0.16, snare(r, { f: 205, decay: 17 })); }); steps('x.o.x.o.x.o.x.o.', (k, w) => s.put(drums, s.at(b, k), w === 'o' ? 0.2 : 0.06, 0.25, w === 'o' ? 0.3 : 0.16, w === 'o' ? openHat(r, 13) : hat(r)));
    steps('.x.x.x.x.x.x.x.x', (k) => s.put(drums, s.at(b, k), 0.05, 0.25, 0.08, hat(r, 80))); for (let k = 0; k < 16; k += 2) s.put(drums, s.at(b, k), 0.12, -0.5, k % 8 === 4 ? 0.2 : 0.09, metal(r, 611, 8200, 34, 0.5)); if (last) [[10, 170], [11, 170], [12, 130], [13, 130], [14, 98], [15, 98]].forEach(([k, f], i) => s.put(drums, s.at(b, k!), 0.3, 0.5 - i * 0.2, 0.36, tom(r, f!))); if (b % 8 === 0) s.put(drums, s.at(b, 0), 2, -0.3, 0.24, crash(r));
    steps(['l.h.l.h.l.hlf.h.', 'l.h.l.hhl.h.l.7h', 'l.h.l.h.l.hlf.h.', 'l.h.l.h.f.h.7.h.'][b % 4]!, (k, w) => { const f = hz(root + (w === 'h' ? 12 : w === 'f' ? 7 : w === '7' ? 10 : 0)), len = w === 'h' ? 0.095 : 0.15, a = new Filter(); let p = 0; s.put(low, s.at(b, k, 0.002), len + 0.08, 0, w === 'h' ? 0.5 : 0.66, (t) => { p += f / RATE; return Math.tanh(1.6 * (0.75 * sin(p) + 0.7 * a.run(saw(p, f / RATE), 260 + 1500 * Math.exp(-t * 26), 1).low)) * env(t, 0.003, len, 0.02); }); });
    // a guitar whose strings are let go at once; the strong strokes ring a little
    steps('s.mS.mS.s.mS.mSm', (k, w) => { const ring = w === 'S' ? 0.13 : w === 's' ? 0.06 : 0.025; chord.forEach((m, i) => s.put(chop, s.at(b, k, 0.002) + i * 110, ring + 0.05, -0.55, w === 'S' ? 0.3 : w === 's' ? 0.2 : 0.12, from(string(hz(m + 12), ring + 0.05, r, { damp: 0.18, ring: w === 'm' ? 0.12 : 0.8, pick: 0.1, soft: 0.8 })))); });
    steps(b % 2 ? '...x..x...x.....' : 'x.....x..x......', (k) => chord.forEach((m, i) => s.put(keys, s.at(b, k, 0.002) + i * 60, 0.5, 0.45, 0.13, rhodes(hz(m), 0.18, 0.95))));
  }
  for (const round of [0, 8]) for (const [b, k, len, m] of LINE) for (const [up, g] of [[0, 0.16], [-12, 0.1]] as const) for (const w of [-0.6, 0.55]) { const sec = (len * 6000) / RATE; s.put(strings, s.at(b + round, k), sec + 0.3, w, g, saws(hz(m + up), 0.0045, 5, r, () => 4300, (t) => env(t, 0.055, sec - 0.02, 0.09), 0.0035)); }
  const n = s.n, sharp = cutLow(chop, 420); duck(low, kicks, 0.3, 0.12); duck(strings, kicks, 0.18, 0.2); const hall = room(mix(n, [strings, 0.7], [wet, 1], [keys, 0.35], [sharp, 0.12]), 1.7, 1, 5000);
  return finish(mix(n, [drums, 0.95], [low, 0.85], [sharp, 1.45], [keys, 1.1], [wide(strings, 1.6), 0.72], [wide(hall, 1.6), 0.6]), { low: -1, head: 9.5 });
}

/** A band in a pub, guitars left and right: eight bars held back, eight bars wide open. */
export function rock(): Take {
  const s = new Sheet(16, 5454, 4409), r = s.r, drums = s.bus(), low = s.bus(), left = s.bus(), right = s.bus(), clean = s.bus(), n = s.n, six = s.step / RATE;
  /** Root of every bar. */ const ROOTS = [40, 40, 43, 45, 40, 40, 48, 47, 45, 45, 40, 40, 43, 43, 50, 47];
  /** A tune for one guitar over the open half: bar, step, steps long, note. */ const TUNE = [[8, 0, 3, 76], [8, 3, 3, 74], [8, 6, 6, 72], [8, 12, 4, 69], [9, 2, 6, 72], [9, 8, 8, 74], [10, 0, 3, 71], [10, 3, 5, 67], [10, 8, 8, 64], [11, 4, 4, 67], [11, 8, 4, 71], [11, 12, 4, 72], [12, 0, 6, 74], [12, 6, 6, 71], [12, 12, 4, 67], [13, 4, 6, 71], [13, 10, 6, 74], [14, 0, 8, 78], [14, 8, 4, 76], [14, 12, 4, 74], [15, 0, 10, 75], [15, 10, 6, 71]] as const;
  for (let b = 0; b < 16; b++) {
    const root = ROOTS[b]!, open = b >= 8, last = b % 8 === 7; steps(open ? (b % 2 ? 'x.....x.x.x.....' : 'x.....x.x.......') : b % 2 ? 'x.......x..x....' : 'x.......x.......', (k) => s.put(drums, s.at(b, k, 0.003), 0.3, 0, 0.95, kick(r, { f: 58, sweep: 90, fall: 46, decay: 13, click: 0.5, drive: 1.6 })));
    steps(last ? '....x.......xxxx' : '....x.......x...', (k) => s.put(drums, s.at(b, k, 0.003), 0.32, 0.04, k > 12 ? 0.5 : 0.72, snare(r, { f: 192, body: 0.8, wires: 0.95, decay: 13 }))); if (last) [[8, 160], [9, 160], [10, 122], [11, 122]].forEach(([k, f], i) => s.put(drums, s.at(b, k!, 0.003), 0.35, 0.45 - i * 0.25, 0.5, tom(r, f!)));
    steps('x.x.x.x.x.x.x.x.', (k) => (open ? s.put(drums, s.at(b, k, 0.003), 0.6, 0.38, k % 4 ? 0.15 : 0.23, ride(r, 1.3)) : s.put(drums, s.at(b, k, 0.003), 0.07, 0.32, k % 4 ? 0.13 : 0.2, hat(r, 48)))); if (b % 4 === 0 && (open || b === 0)) s.put(drums, s.at(b, 0), 2.4, -0.4, 0.34, crash(r));
    steps('x.x.x.x.x.x.x.x.', (k) => { const f = hz((k === 14 && b % 2 ? root - 5 : root) - (root > 46 ? 24 : 12)), len = 2 * six * 0.92, a = new Filter(), x = string(f, len + 0.05, r, { damp: 0.4, ring: 2.4, pick: 0.2, soft: 0.6 }); s.put(low, s.at(b, k, 0.003), len + 0.05, 0, k % 4 ? 0.62 : 0.75, (t, i) => Math.tanh(1.8 * (0.6 * sin(f * t) + a.run(x[i] ?? 0, 1500, 0.7).low * 0.8)) * env(t, 0.002, len, 0.012)); });
    // two guitarists, each a little different: root, fifth, octave
    for (const [bus, off] of [[left, 0], [right, 1]] as const) steps(open ? (b % 2 ? 'S.....s.S.s.s.s.' : 'S.....s.S.....s.') : 'm.m.m.m.m.m.m.m.', (k, w) => { const long = w === 'm' ? 0.13 : (w === 'S' ? 5.6 : 1.8) * six; for (const [i, up] of (w === 'm' ? [0, 7] : [0, 7, 12, 19]).entries()) s.put(bus, s.at(b, k, 0.005) + i * (w === 'm' ? 60 : 180) + off * 90, long + 0.04, 0, 0.42, from(string(hz(root + up + (off ? 0.04 : -0.03)), long + 0.04, r, { damp: w === 'm' ? 0.5 : 0.3, ring: w === 'm' ? 0.35 : 3, pick: 0.12, soft: 0.65 }))); });
    if (!open) steps(b % 2 ? 'a..b..c...b..a..' : 'c..b..a...a..b..', (k, w) => { const m = root + (w === 'a' ? 24 : w === 'b' ? 31 : 36) - (root > 46 ? 12 : 0); s.put(clean, s.at(b, k, 0.004), 1.1, 0.2, 0.36, from(string(hz(m), 1.1, r, { damp: 0.25, ring: 2, pick: 0.18, soft: 0.5 }))); });
  }
  const tune = s.bus(); for (const [b, k, len, m] of TUNE) s.put(tune, s.at(b, k, 0.004), len * six + 0.06, 0, 0.8, from(string(hz(m), len * six + 0.06, r, { damp: 0.22, ring: 4, pick: 0.15, soft: 0.7 })));
  /** The amplifier: too much of everything, and a loudspeaker that knows no treble. */ const amp = (x: Pair, drive: number, top: number): Mono => each([x[0], x[0]], () => { const a = new Filter(), b = new Filter(), c = new Filter(), d = new Filter(); return (v) => { const y = Math.tanh(drive * a.run(v, 130).high + 0.12) - 0.12, w = b.run(y, 2500, 0.9).band * 0.35 + y; return d.run(c.run(w, top, 0.75).low, top * 1.15, 0.7).low; }; })[0];
  const gl = amp(left, 7, 4300), gr = amp(right, 8, 4000), solo = amp(tune, 5, 4800), guitars: Pair = [gl.map((v, i) => v + 0.18 * gr[i]!), gr.map((v, i) => v + 0.18 * gl[i]!)], front: Pair = [solo, solo.slice()], hall = room(mix(n, [cutLow(drums, 160), 0.45], [front, 0.35], [clean, 0.6], [guitars, 0.06]), 0.9, 0.7, 5200), echo = repeats(front, 5454 * 6, 0.3);
  return finish(mix(n, [drums, 1.05], [low, 0.72], [wide(guitars, 1.25), 0.27], [clean, 0.8], [front, 0.27], [echo, 0.14], [wide(hall, 1.5), 0.7]), { low: -2, head: 9.5, limit: 5 });
}

/** Hip-hop at ninety: drums that lag behind, a round bass, dusty chords, twelve bars. */
export function hiphop(): Take {
  const s = new Sheet(12, 7998, 5501, 0.6), r = s.r, drums = s.bus(), low = s.bus(), keys = s.bus(), bells = s.bus(), dust = s.bus(), n = s.n, kicks: number[] = [];
  const BARS = [[36, [58, 62, 63, 67]], [32, [60, 63, 67, 70]], [41, [56, 60, 63, 67]], [31, [59, 62, 65, 68]]] as const, TUNE = ['g...f.e.c.......', '......c.e...f.e.', 'g.....c...b.c...', '..............d.'], NOTE: Record<string, number> = { b: 70, c: 72, d: 74, e: 75, f: 77, g: 79 };
  for (let b = 0; b < 12; b++) {
    const [root, chord] = BARS[b % 4]!, last = b % 4 === 3; steps(b % 2 ? 'x..x...x..x.....' : 'x......x..x.....', (k) => { const at = s.at(b, k, 0.003); kicks.push(at); s.put(drums, at, 0.4, 0, k === 3 || k === 7 ? 0.75 : 1, kick(r, { f: 50, sweep: 80, fall: 34, decay: 8.5, click: 0.35, drive: 2.2 })); });
    steps(last ? '....x.......x..g' : '....x..g.g..x...', (k, w) => { const at = s.at(b, k) + 420; s.put(drums, at, 0.35, 0.03, w === 'g' ? 0.14 : 0.8, snare(r, { f: 176, body: 0.9, wires: 0.9, decay: 15 })); if (w === 'x') s.put(drums, at, 0.3, -0.1, 0.2, clap(r, 20)); }); // (a hair late, on purpose)
    steps('x.x.x.xxx.x.x.x.', (k) => s.put(drums, s.at(b, k, 0.003), 0.08, 0.22, (k % 4 ? 0.2 : 0.3) * (0.85 + 0.3 * r()), hat(r, 46))); if (b % 2) s.put(drums, s.at(b, 14), 0.25, 0.22, 0.17, openHat(r, 12));
    steps(['r......r..o.....', 'r..r...r..f.....', 'r......r..o...7.', 'r......r..r...h.'][b % 4]!, (k, w) => { const f = hz(root + (w === 'o' ? 12 : w === 'f' ? 7 : w === '7' ? 10 : w === 'h' ? 4 : 0) - (root > 38 ? 12 : 0)), len = k === 0 ? 0.55 : k === 7 ? 0.28 : 0.38; let p = 0; s.put(low, s.at(b, k, 0.003), len + 0.12, 0, 0.8, (t) => { p += (f * (1 + 0.05 * Math.exp(-t * 40))) / RATE; return Math.tanh(1.7 * (sin(p) + 0.22 * sin(2 * p) + 0.07 * sin(3 * p))) * env(t, 0.006, len, 0.05); }); });
    steps(b % 2 ? '..x.......x.....' : 'x.........x.....', (k) => chord.forEach((m, i) => s.put(keys, s.at(b, k, 0.004) + i * 240, 1.5, (i - 1.5) * 0.3, 0.2, rhodes(hz(m), k === 10 ? 0.4 : 1.05, 0.6)))); if (b >= 4) steps(TUNE[b % 4]!, (k, w) => s.put(bells, s.at(b, k, 0.005), 1.1, 0.3, 0.17, vibes(hz(NOTE[w]!), 0.5, 0.8)));
  }
  const click = new Filter(); let pop = 0; for (let i = 0; i < n; i++) { if (r() < 9 / RATE) pop = (r() - 0.5) * 0.5; const v = click.run(pop + (r() - 0.5) * 0.02, 3600, 0.8).band; pop *= 0.55; dust[0][i] = v * 0.16; dust[1][i] = v * 0.13; }
  const worn = cutHigh(keys, 4200); duck(worn, kicks, 0.35, 0.24); duck(low, kicks, 0.25, 0.09); const echo = repeats(bells, 7998 * 3, 0.38, 2000), hall = room(mix(n, [cutLow(drums, 250), 0.16], [worn, 0.35], [bells, 0.6]), 1.2, 0.85, 3800);
  return finish(mix(n, [drums, 1.05], [low, 0.52], [wide(worn, 1.7), 1.3], [bells, 1.05], [wide(echo, 1.4), 0.55], [wide(hall, 1.7), 0.9], [dust, 7]), { low: 1, head: 9, limit: 9 });
}

/** A small jazz band for a quiet bar: brushes, a walking double bass, piano, and vibes that say something now and then. */
export function jazz(): Take {
  const s = new Sheet(16, 6000, 6607, 0.5), r = s.r, drums = s.bus(), low = s.bus(), keys = s.bus(), bars = s.bus(), n = s.n;
  /** Root, chord for the left hand, and what the bass may step on. */ const Q: Record<string, readonly [number, readonly number[], readonly number[]]> = { Dm: [38, [53, 57, 60, 64], [0, 3, 7, 10]], G7: [31, [53, 57, 59, 64], [0, 4, 7, 10]], C: [36, [52, 55, 59, 62], [0, 4, 7, 9]], A7: [33, [49, 55, 58, 64], [0, 4, 7, 10]], Em: [40, [55, 59, 62, 66], [0, 3, 7, 10]], F: [41, [52, 57, 60, 64], [0, 4, 7, 9]], Bb: [34, [56, 60, 62, 67], [0, 4, 7, 10]], Fm: [41, [51, 56, 60, 62], [0, 3, 7, 9]] };
  const CHANGES = ['Dm', 'G7', 'C', 'A7', 'Dm', 'G7', 'Em', 'A7', 'F', 'Fm', 'Em', 'A7', 'Dm', 'Bb', 'C', 'A7'] as const;
  /** Swing: the second of two eighths comes on the last third of the beat. A step here is an eighth. */ const eighth = (b: number, e: number, loose = 0.006): number => s.at(b, Math.floor(e / 2) * 4 + (e % 2 ? 2.62 : 0), loose);
  /** Bar, eighth, eighths long, note. */ const SAY = [[0, 1, 1, 69], [0, 2, 1, 72], [0, 3, 3, 76], [0, 7, 1, 74], [1, 0, 3, 71], [1, 5, 1, 69], [1, 6, 3, 67], [2, 3, 4, 71], [3, 2, 1, 70], [3, 3, 1, 73], [3, 4, 3, 76], [4, 1, 5, 77], [4, 7, 1, 76], [5, 0, 1, 74], [5, 1, 3, 71], [5, 5, 3, 68], [6, 2, 5, 67], [8, 1, 1, 72], [8, 2, 1, 76], [8, 3, 4, 79], [9, 1, 1, 80], [9, 2, 1, 77], [9, 3, 4, 74], [10, 0, 1, 74], [10, 1, 1, 71], [10, 2, 4, 67], [11, 3, 1, 70], [11, 4, 1, 69], [11, 5, 3, 73], [12, 0, 5, 74], [13, 1, 1, 77], [13, 2, 1, 80], [13, 3, 4, 82], [14, 0, 1, 79], [14, 1, 5, 74], [15, 4, 1, 73], [15, 5, 1, 76], [15, 6, 1, 79]] as const;
  const next = (b: number): number => Q[CHANGES[(b + 1) % 16]!]![0];
  for (let b = 0; b < 16; b++) {
    const [root, chord, tones] = Q[CHANGES[b]!]!; for (let q = 0; q < 4; q++) {
      const to = next(b), m = q === 0 ? root : q === 3 ? (to > root ? to - 1 : to + 1) : root + tones[q === 1 ? (b % 3 ? 1 : 2) : b % 2 ? 2 : 3]!, f = hz(m), a = new Filter(); s.put(low, eighth(b, q * 2, 0.008), 0.62, 0, 0.85 * (0.9 + 0.2 * r()), (t) => (sin(f * t) * Math.exp(-t * 2.4) + 0.5 * sin(2 * f * t + 0.1) * Math.exp(-t * 3.8) + 0.3 * sin(3 * f * t) * Math.exp(-t * 5.5) + 0.16 * sin(4 * f * t) * Math.exp(-t * 7) + 0.09 * sin(5.02 * f * t) * Math.exp(-t * 9) + 0.25 * a.run((r() - 0.5) * 2, 900, 1).band * Math.exp(-t * 70)) * env(t, 0.006, 0.46, 0.05));
      s.put(drums, eighth(b, q * 2), 0.9, 0.35, q % 2 ? 0.2 : 0.16, ride(r)); if (q % 2) { s.put(drums, eighth(b, q * 2 + 1), 0.8, 0.35, 0.12, ride(r)); s.put(drums, eighth(b, q * 2), 0.06, -0.3, 0.16, hat(r, 70)); } s.put(drums, eighth(b, q * 2), 0.14, 0, 0.16, kick(r, { f: 60, sweep: 30, decay: 16, click: 0.05, drive: 1 }));
      const f1 = new Filter(); s.put(drums, eighth(b, q * 2) - 1500, 0.42, -0.15, q % 2 ? 0.3 : 0.17, (t) => f1.run((r() - 0.5) * 2, 3300 + 1500 * Math.sin(Math.min(1, t / 0.4) * Math.PI), 0.7).band * Math.sin(Math.min(1, t / 0.42) * Math.PI) ** 1.3); // the brush goes round
    }
    if (r() < 0.55) s.put(drums, eighth(b, [3, 5, 7][Math.floor(r() * 3)]!), 0.2, -0.05, 0.2, snare(r, { f: 210, body: 0.5, wires: 0.7, decay: 24 }));
    const comp = [[0, 3], [1, 5], [3], [0, 5], [2, 5], [1, 3], [3, 6], [0, 3]][b % 8]!; for (const e of comp) { const long = e === 0 ? 0.7 : e === 3 ? 0.45 : 0.22; chord.forEach((m, i) => s.put(keys, eighth(b, e) + i * 90, long + 0.4, -0.35 + 0.12 * i, 0.3, piano(hz(m), long, 0.5, r))); }
  }
  for (const [b, e, len, m] of SAY) s.put(bars, eighth(b, e, 0.01), len * 0.25 + 0.5, 0.25, 0.42 * (0.85 + 0.3 * r()), vibes(hz(m), len * 0.25, 0.7)); const hall = room(mix(n, [keys, 0.4], [bars, 0.55], [cutLow(drums, 300), 0.35], [low, 0.05]), 1.1, 0.75, 4600);
  return finish(mix(n, [drums, 1.7], [low, 0.45], [wide(keys, 1.8), 1.1], [bars, 0.75], [wide(hall, 1.6), 0.5]), { low: -3, head: 11, limit: 5 });
}

/** For score.ts. */ export { clap, crash, cutHigh, cutLow, duck, hat, kick, openHat, piano, repeats, rhodes, ride, rim, saws, shaker, snare, steps, string, vibes };
if (import.meta.main) { // bun tools/audio/music.ts <folder> [name…]: the pieces as .wav, and what the meters say; with TELL=1 also how loud every part is and what the master had to correct
  const { crest, octaves, stereo, truePeak } = await import('./measure.ts'), { wav } = await import('./listen.ts'), all = { house, deep, disco, rock, hiphop, jazz }, [out = '.', ...only] = process.argv.slice(2);
  for (const [name, f] of Object.entries(all)) { if (only.length && !only.includes(name)) continue; const t0 = performance.now(), x = f(), l = loudness(x, RATE), w = stereo(x), seam = Math.max(...x.map((c) => Math.abs(c[0]! - c.at(-1)!))), jump = Math.max(...x.map((c) => { let m = 0; for (let i = 1; i < c.length; i++) m = Math.max(m, Math.abs(c[i]! - c[i - 1]!)); return m; })); await wav(`${out}/${name}.wav`, x, RATE); console.log(`${name.padEnd(7)} ${(x[0]!.length / RATE).toFixed(3)} s, ${l.integrated.toFixed(1)} LUFS, range ${l.range.toFixed(1)}, peak ${truePeak(x).toFixed(1)}, crest ${crest(x).toFixed(1)}, width ${w.width.toFixed(2)}, seam ${seam.toFixed(3)} of ${jump.toFixed(3)}, octaves ${octaves(x, RATE).map((v) => v.toFixed(0)).join(' ')}  (${((performance.now() - t0) / 1000).toFixed(1)} s)`); }
}
