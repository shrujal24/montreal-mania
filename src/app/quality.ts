/**
 * Finds the best picture this machine can draw at a steady frame rate, and keeps it.
 *
 * All settings that cost graphics time sit on one ladder, ordered so that every rung looks better than the one below. A small model of what
 * a rung costs lets it go straight to the right one when a machine is too slow, instead of stuttering down step by step. The first guess
 * comes from the kind of graphics chip or from the last visit, is corrected behind the loading screen, and followed from then on.
 *
 * It listens to the rhythm of the frames, not to the GPU timers alone: a graphics chip that is not busy lowers its clock, so at 60 Hz the
 * timers read 8 to 10 ms whether the picture is small or large. They only serve as an upper limit.
 *
 * To spare a battery browsers hand out only 30 frames a second. No smaller picture changes that, so then 30 is the goal and the picture stays as it was.
 */
import type { QualityId } from '../ui/api.ts';
import { LEAN } from '../shared/device.ts';
import { easy } from '../shared/easy.ts';

/**
 * `base` × `scale`² pixels are worked out with all light in them, `out` pixels are rebuilt from them over time; `lod` above 1 switches to simpler models sooner.
 * Compared with a perfect picture, at rest and walking, a larger rebuilt picture gains more than the same time spent on more pixels inside: a pixel of `out` costs a seventh.
 */
interface Rung { base: number; scale: number; out: number; lod: number }
const LADDER: Rung[] = [
  { base: 0.6e6, scale: 0.5, out: 0.9e6, lod: 1.8 },
  { base: 0.97e6, scale: 0.5, out: 1.5e6, lod: 1.6 }, { base: 1.5e6, scale: 0.5, out: 2.3e6, lod: 1.45 }, { base: 2.3e6, scale: 0.5, out: 3.0e6, lod: 1.3 }, { base: 2.3e6, scale: 0.55, out: 3.7e6, lod: 1.15 },
  { base: 2.3e6, scale: 0.62, out: 4.4e6, lod: 1.05 }, { base: 2.3e6, scale: 0.7, out: 5.3e6, lod: 1 }, { base: 2.3e6, scale: 0.77, out: 5.3e6, lod: 1 }, { base: 2.3e6, scale: 0.88, out: 5.3e6, lod: 1 },
  { base: 2.3e6, scale: 1, out: 5.3e6, lod: 0.9 }, { base: 3.1e6, scale: 1, out: 8.3e6, lod: 0.8 },
];
/** On a small graphics chip a pixel of `out` costs as much as one inside, and an even motion is worth more than fine edges: nearly every pixel is worked out, but there are fewer. */
const SOFT: Rung[] = [{ base: 0.6e6, scale: 0.5, out: 0.6e6, lod: 2.2 }, { base: 0.8e6, scale: 0.56, out: 0.8e6, lod: 2 }, { base: 1e6, scale: 0.6, out: 1e6, lod: 1.8 }, { base: 1.3e6, scale: 0.6, out: 1.3e6, lod: 1.6 }, { base: 1.8e6, scale: 0.56, out: 2.1e6, lod: 1.4 }, ...LADDER.slice(5)];
const rungs = (): Rung[] => (easy() ? SOFT : LADDER);
/** From here on the canvas has every pixel of the screen; below, even filling them costs too much. */
const NATIVE = 4, SCREEN = 8.4e6;
interface Preset { min: number; max: number; start: number; /** Follow a fast screen all the way instead of settling for a steady 60. */ race?: boolean }
/** Phones and tablets stay on the lower rungs: above, the pictures the renderer works in would need more memory than such a device gives a page. */
const SMALL: Record<QualityId, Preset> = { auto: { min: 0, max: 3, start: 0 }, performance: { min: 0, max: 1, start: 0 }, balanced: { min: 0, max: 3, start: 1 }, ultra: { min: 0, max: 4, start: 3 } };
const PRESETS: Record<QualityId, Preset> = LEAN ? SMALL : { /* light on purpose: a laptop keeps its fans quiet, and whoever wants more picks Ultra in the menu */ auto: { min: 1, max: 6, start: 3 }, performance: { min: 0, max: 5, start: 4, race: true }, balanced: { min: 0, max: 6, start: 6 }, ultra: { min: 5, max: 10, start: 9 } };
/** Below 60 frames a second everything gives way; to follow a faster screen the picture only gets a little softer. */
const FLOOR = 1000 / 60;
/** Seconds between two tries of the full rate: after a failure this long, then twice as long each time, so that nobody sees the picture go to and fro. */
const REST = 60, RESTED = 600;
/** Frames of the question whether the browser spares the battery, see answer(); the first one still belongs to the time before. */ const ASK = 5;
/** Share of late frames that means trouble; of the frame time the GPU may use according to its timers, should use after stepping down, and may use after stepping up. */
const TROUBLE = 0.12, HIGH = 0.92, AIM = 0.84, ROOM = 0.77;
/** Frames that come late although the graphics chip needs less than this share of the time are held up by something else, and fewer pixels would only blur the picture. */
const IDLE = 0.75;
/** For so many seconds after the start what fails says little: files are still being unpacked and handed to the graphics chip. A rung that failed then is tried again at once, and the way up goes in long strides. */
const YOUNG = 3, EARLY = 30;

/** First guess for a graphics chip, by what the browser tells about it. */
export function guess(vendor: string, kind: string, small: boolean): number {
  const v = vendor.toLowerCase(), k = kind.toLowerCase(); if (small || /arm|qualcomm|img|samsung|mali|adreno/.test(v)) return 3;
  if (/software|swiftshader|basic|llvm/.test(k + v)) return 0; if (/intel/.test(v)) return /arc|xe-?(hpg|2)/.test(k) ? 6 : 2; if (/nvidia/.test(v)) return /maxwell|kepler|pascal/.test(k) ? 6 : 8; if (/amd|ati/.test(v)) return /rdna-?[234]/.test(k) ? 7 : 4; return 7;
}

export class Quality {
  id: QualityId = 'auto';
  /** Draw every n-th refresh of the screen: 2 on a 120 Hz screen gives an even 60. */ divisor = 1;
  private step = PRESETS.auto.start; private first = PRESETS.auto.start; private ema = 0; private slow = 0; private late = 0; private slip = 0; private mean = 0; private calm = 0; private m = 0; private hold = 0.35; private clock = 0;
  private readonly beats = new Float32Array(90); private n = 0; private twice = 0; private period = 16.67;
  /** When a rung that failed may be tried again, and how long it then has to wait next time. */
  private readonly until = LADDER.map(() => 0); private readonly wait = LADDER.map(() => 8);
  /** Running at the full rate of a fast screen; when to try that again, and how long to wait after the next failure. */
  private full = false; private fullAt = 6; private fullWait = REST;
  /** The picture at the even 60 before that try, and what was known about the rungs: if the try fails, all of it comes back. */ private from = 0; private kept: [number[], number[]] = [[], []];
  /** Too slow for 60 even at the bottom: an even 30 with a better picture. When to try 60 again, and how long to wait after the next failure. */
  private easy = false; private stuck = 0; private easyAt = 0; private easyWait = 60;
  /** The browser hands out 30 frames a second and no more; the best rung meanwhile, the one from before. */ private spared = false; private top = 0;
  /** Frames in a row that came at 30 a second; frames left of the question whose fault that is, what they took, when it may be asked again, and how long to wait after a yes. */
  private even = 0; private ask = 0; private heard: number[] = []; private askAt = 0; private sureWait = 2 * REST;
  /** The rung that has held for a while: worth remembering for the next visit. */ proven = -1;
  /** No long stride has failed yet. */ private bold = true;
  /** Pixels the window has, set by whoever knows. */ window = Infinity;

  get rung(): number { return this.step; }
  /** The setting that the rung comes closest to. */ get level(): Exclude<QualityId, 'auto'> { return this.step > 7 ? 'ultra' : this.step > 5 ? 'balanced' : 'performance'; }
  get preset(): Preset { return PRESETS[this.id]; }
  get scale(): number { return rungs()[this.step]!.scale; }
  get lod(): number { return rungs()[this.step]!.lod; }
  /** Pixels the inner resolution is a share of. */ get pixels(): number { return rungs()[this.step]!.base; }
  /** Pixels the picture is rebuilt with. */ get output(): number { return rungs()[this.step]!.out; }
  /** Pixels of the canvas: those of the screen, unless every single one hurts. */ get canvas(): number { return this.step < NATIVE ? this.output : SCREEN; }
  /** The picture cannot get any cheaper; it is as good as this machine was thought to manage. */ get bottom(): boolean { return this.step <= this.preset.min || this.easy; } get fine(): boolean { return !this.easy && this.step >= Math.min(this.preset.max, Math.max(this.preset.start, this.first)) - 1; }
  /** Time a frame should take, ms. */ get goal(): number { return this.spared ? 2 * FLOOR : Math.max(FLOOR, this.period * this.divisor); }
  get gpuMs(): number { return this.slow; }
  /** Refresh rate of the screen as measured. */ get hertz(): number { return 1000 / this.period; }

  /** Where to begin: a rung from the last visit, or a guess. */
  begin(rung: number): void { this.first = Math.min(LADDER.length - 1, Math.max(0, Math.round(rung))); if (this.id === 'auto') { this.step = this.first; this.settle(0.35); } }
  set(id: QualityId): void { this.id = id; this.step = id === 'auto' ? this.first : PRESETS[id].start; this.until.fill(0); this.wait.fill(8); this.full = this.easy = this.spared = false; this.ask = this.even = 0; this.fullAt = this.clock + 4; this.fullWait = REST; this.stuck = 0; this.easyWait = 60; this.settle(1); if (PRESETS[id].race) this.divisor = 1; }
  private settle(s: number): void { this.hold = s; this.late = this.slip = 0; this.calm = 0; this.ema = 0; this.m = 0; this.mean = 0; }

  /** What a rung costs in this window, in arbitrary units: a fixed part for all the triangles, the light per inner pixel, the rebuilding per output pixel. */
  cost(i: number): number {
    const l = rungs()[i]!, w = this.window, out = Math.min(l.out, w), inner = Math.min(l.base, w) * l.scale ** 2; return 2 / Math.sqrt(l.lod) + (5 * inner + 0.6 * out + 0.12 * Math.min(w, i < NATIVE ? l.out : SCREEN)) / 1e6;
  }

  /** Feed one frame. `gpu` = GPU time by its timers in ms (0 if unknown), `interval` = time since the last frame, `cpu` = script time. True when something changed. */
  update(gpu: number, interval: number, dt: number, cpu = 0): boolean {
    if (interval > 250) { this.settle(1); return false; } // the tab was in the background
    this.clock += interval / 1000; this.beats[this.n++] = interval / this.divisor;
    const beat = this.n === this.beats.length ? this.beats.slice().sort()[18]! : 0; if (beat) { this.n = 0; this.period = Math.min(17.2, Math.max(4, beat)); }
    if (gpu > 0) { if (this.m) gpu = Math.min(gpu, this.ema * 1.6 + 2); /* one hiccup says nothing about the picture's cost */ this.ema += (gpu - this.ema) * Math.max(0.08, 1 / ++this.m); this.slow = this.slow ? this.slow + (gpu - this.slow) * 0.03 : gpu; }
    this.mean = this.mean ? this.mean + (interval - this.mean) * 0.1 : interval;
    // the window has moved to a slower screen: do not sit through every second refresh there
    const late = interval / this.period; this.twice = this.divisor === 2 && !this.easy && ((late > 3.4 && late < 4.6) || (late > 7.2 && late < 8.8)) ? this.twice + 1 : 0; if (this.twice > 8) { this.period = FLOOR; return this.pace(1); }
    if (this.ask) { if (this.ask < ASK) this.heard.push(interval); return --this.ask ? false : this.answer(); }
    if (this.spared && beat && beat < 25) { this.spared = false; this.sureWait = 2 * REST; return this.pace(1); }
    const each = interval / this.divisor; this.even = each > 29.5 && each < 37 && (this.divisor === 1 || this.easy) ? this.even + 1 : 0;
    if (this.clock > this.askAt && cpu < FLOOR * 0.6 && (this.spared ? this.ema > FLOOR * HIGH : this.even > 5)) { this.ask = ASK; this.heard = []; this.even = 0; this.divisor = 3 - this.divisor; return true; }
    if ((this.hold -= dt) > 0) return false;

    const p = this.preset, fast = this.period < 8.9, target = this.spared ? 2 * FLOOR : this.period * this.divisor;
    if (this.full && !fast) return this.leave(1); // the window has moved to a slower screen
    if (!this.easy && (this.divisor === 1 ? fast && !p.race && !this.full : !fast)) return this.pace(3 - this.divisor); // also when the window moves to another screen
    const goal = Math.max(target, FLOOR); this.late += ((interval > goal * 1.35 ? 1 : 0) - this.late) * 0.03; this.slip += ((interval > target * 1.35 ? 1 : 0) - this.slip) * 0.03; this.calm = this.slip < 0.065 ? this.calm + dt : 0;

    const bad = (this.late > TROUBLE && !(this.ema > 0 && this.ema < goal * IDLE)) || this.ema > goal * HIGH, behind = (this.slip > TROUBLE && !(this.ema > 0 && this.ema < target * IDLE)) || this.ema > target * HIGH;
    if (bad || behind) {
      if (cpu > target * 0.6) { // fewer pixels do not help a busy processor, but an even 30 does: pictures that come after 40 ms, then 55, then 38 look worse than that
        if (this.full) return this.leave(2); if (!bad || this.easy || this.spared || this.mean < FLOOR * 1.4 || (this.stuck += dt) < 2) return false;
        this.easy = true; this.stuck = 0; this.easyAt = this.clock + this.easyWait; this.easyWait = Math.min(900, this.easyWait * 2); this.until.fill(0); return this.pace(Math.max(2, Math.round(33.4 / this.period)));
      }
      if (this.full && this.step <= this.soft) return this.leave(2); // rather an even 60 with the better picture
      const least = this.full ? this.soft : bad || p.race ? p.min : Math.max(p.min, Math.min(p.start, this.first) - 1); if (this.step <= least) {
        if (this.easy && bad) { if ((this.stuck += dt) > 5) { this.easy = false; this.stuck = -60; return this.pace(1); } return false; } // (not even 30: then every picture as soon as it is ready)
        if (!bad || this.easy || this.spared || this.mean < FLOOR * 1.12 || (this.stuck += dt) < 4) return false;
        this.easy = true; this.stuck = 0; this.easyAt = this.clock + this.easyWait; this.easyWait = Math.min(900, this.easyWait * 2); this.until.fill(0); return this.pace(Math.max(2, Math.round(33.4 / this.period)));
      }
      // straight to the rung that should fit; without timers the rhythm tells, though it only knows whole refreshes
      const now = this.ema || Math.max((this.full ? target : goal) * HIGH, this.mean * 0.75), fits = (bad && !this.full ? goal : target) * AIM; let to = this.step - 1; while (to > least && (now * this.cost(to)) / this.cost(this.step) > fits) to--;
      const young = this.clock < YOUNG; for (let i = to + 1; i <= this.step; i++) this.until[i] = this.clock + (young ? 1 : this.wait[i]!); if (!young) { this.bold = false; this.wait[this.step] = Math.min(240, this.wait[this.step]! * 2); } this.step = to; this.settle(0.8); return true;
    }
    if (this.calm > 20) { if (!this.full) { if (!this.spared) this.proven = this.step; } else if (this.calm > 120) this.fullWait = REST; if (!this.full || this.calm > 60) this.wait[this.step] = 8; }
    const early = this.bold && this.clock < EARLY && this.step < this.first - 1; if (this.calm < (early ? 1 : 3)) return false;
    let up = this.step + 1; if (early) while (up < this.first - 1 && this.clock > this.until[up + 1]! && (this.ema < target * IDLE || (this.ema * this.cost(up + 1)) / this.cost(this.step) < target * ROOM)) up++;
    // a chip with little to do lowers its clock, and its timers then read 8 to 12 ms for the smallest picture too: when everything has been smooth for a while, only trying tells
    const room = up <= (this.spared ? Math.min(p.max, this.top) : p.max) && ((this.ema * this.cost(up)) / this.cost(this.step) < target * ROOM || (this.calm > (early ? 1 : 6) && this.ema < target * HIGH * 0.87 && this.step < Math.max(p.start, this.first, this.full ? this.from : 0)));
    if (room && this.clock > this.until[up]!) { this.step = up; this.settle(1); return true; }
    if (this.easy) { if (this.clock > this.easyAt && this.ema && (this.ema * this.cost(p.min)) / this.cost(this.step) < FLOOR * ROOM) { this.easy = false; this.step = p.min; return this.pace(fast ? 2 : 1); } return false; }
    // Sharp enough and steady: try the full rate of the screen, from the softest picture that is good enough for it, and climb from there. Up to some 10 ms the timers say nothing at an even 60
    // (see above), so only a chip that is really busy rules the try out, and the frames themselves decide. Phones stay at 60: they get hot.
    if (!LEAN && this.divisor === 2 && this.step >= Math.min(6, p.max) && this.clock > this.fullAt && cpu < this.period * 0.55 && (this.ema < FLOOR * 0.62 || (this.ema * this.cost(this.soft)) / this.cost(this.step) < this.period * HIGH)) {
      this.from = this.step; this.kept = [this.until.slice(), this.wait.slice()]; this.full = true; this.step = this.soft; return this.pace(1);
    }
    return false;
  }
  /**
   * Frames that take 33 ms: is the chip too slow for 60, or does the browser spare the battery? For a few frames every second refresh is drawn instead of each one, or the other way round. A chip
   * that is too slow is just as fast then, refreshes that take 33 ms themselves show at once.
   */
  private answer(): boolean {
    const m = this.heard.sort((a, b) => a - b)[this.heard.length >> 1]!, back = 3 - this.divisor, yes = this.divisor === 2 ? m > 58 && m < 76 : m < 37;
    if (!yes) { this.spared = false; this.sureWait = 2 * REST; this.askAt = this.clock + 20; this.divisor = back; this.n = 0; this.settle(0.1); return true; }
    if (!this.spared) { this.top = Math.max(this.step, Math.min(this.first, this.preset.max)); this.until.fill(0); } this.spared = true; this.easy = this.full = false; this.askAt = this.clock + this.sureWait; this.sureWait = Math.min(900, this.sureWait * 2); return this.pace(1);
  }
  /** The least picture for the full rate of a fast screen: one rung below where this setting starts, which has as many pixels on the screen. */
  private get soft(): number { const p = this.preset; return Math.max(p.min, Math.min(this.full ? this.from : this.step, p.start - 1)); }
  /** Ends the full rate: back to every d-th refresh, and to the picture from before. */
  private leave(d: number): boolean {
    this.full = false; this.fullAt = this.clock + this.fullWait; this.fullWait = Math.min(RESTED, this.fullWait * 2); this.step = this.from; const [u, w] = this.kept; for (let i = 0; i < u.length; i++) { this.until[i] = u[i]!; this.wait[i] = w[i]!; } return this.pace(d);
  }
  private pace(d: number): boolean { this.divisor = d; this.n = 0; this.twice = 0; this.settle(1); return true; }
}
