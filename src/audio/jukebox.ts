/**
 * Music from the first click on, and the small sounds of buttons. The pieces are our own (tools/audio/score.ts). The browser plays them straight from the file, on a thread of its own: it takes hardly any memory, and nothing
 * stumbles while the page is busy building the city. No browser lets a page make a sound before somebody has clicked or pressed a key, so the first of these starts it.
 */
import { at } from '../shared/at.ts';

export type Piece = 'theme' | 'stroll' | 'cruise';
/** How loud each is against the main volume: alone on the start screen, behind the city outside. */ const LEVEL: Record<Piece, number> = { theme: 1, stroll: 0.34, cruise: 0.46 };
/** Seconds that one piece takes to give way to another. */ const FADE = 3.5;
/** A piece that is asked for has to be wanted for so long, or getting in and out of a car would chop up the music, seconds. */ const SURE = 2.5;
export type Cue = 'move' | 'press' | 'back' | 'open' | 'enter' | 'arrive';

class Jukebox {
  private readonly tapes = new Map<Piece, { a: HTMLAudioElement; g: number }>(); private want: Piece | null = null; private next: Piece | null = null; private since = 0; private timer = 0; private last = 0; private woken = false; private started = false;
  private volume = 0.7; private muted = false; private duck = 1; private behind = false; on = true; private ctx: AudioContext | null = null; private bus: GainNode | null = null; private idle = 0;

  /** Once, as the page opens. */
  start(): void {
    if (this.started) return; this.started = true;
    try { const v = Number(localStorage.getItem('to.volume')); if (v > 0 && v <= 1) this.volume = v; this.on = localStorage.getItem('to.music') !== 'off'; } catch { /* private window */ }
    const wake = (): void => { this.woken = true; for (const e of ['pointerdown', 'keydown', 'touchend']) removeEventListener(e, wake, true); this.turn(); }; for (const e of ['pointerdown', 'keydown', 'touchend']) addEventListener(e, wake, true);
    addEventListener('visibilitychange', () => { for (const { a } of this.tapes.values()) if (document.hidden) a.pause(); this.turn(); }); this.play('theme', true);
    addEventListener('pointerover', (e: PointerEvent) => { const b = this.button(e.target), from = this.button(e.relatedTarget); if (b && b !== from && e.pointerType === 'mouse') this.cue('move'); }); addEventListener('click', (e) => { const b = this.button(e.target); if (b) this.cue(b.classList.contains('o-go') ? 'enter' : b.classList.contains('w-back') ? 'back' : 'press'); }, true);
  }
  private button(t: EventTarget | null): Element | null { return t instanceof Element ? t.closest('button, [role="switch"], summary, a[href]') : null; }
  /** Which piece belongs to what is going on; it changes when that has lasted for a moment. */
  play(p: Piece | null, now = false): void {
    if (p === this.want) { this.next = null; return; } if (!now) { if (this.next !== p) { this.next = p; this.since = performance.now(); return; } if (performance.now() - this.since < SURE * 1000) return; }
    this.next = null; this.want = p; this.behind = p !== 'theme' || this.behind; this.turn();
  }
  /** From now on there is a city around the music, also for the theme. */
  outside(): void { this.behind = true; this.turn(); }
  /** Something else plays music close by, 0 to 1: a club, the fair. */
  yield(share: number): void { const d = 1 - 0.95 * Math.min(1, Math.max(0, share)); if (Math.abs(d - this.duck) > 0.02) { this.duck = d; this.turn(); } }
  level(volume: number, muted: boolean): void { this.volume = volume; this.muted = muted; this.turn(); }
  set(on: boolean): void { this.on = on; try { localStorage.setItem('to.music', on ? 'on' : 'off'); } catch { /* private window */ } this.turn(); }

  private aim(p: Piece): number { return !this.on || this.muted || document.hidden || p !== this.want ? 0 : Math.min(1, this.volume * this.duck * (p === 'theme' && this.behind ? 0.4 : LEVEL[p])); }
  /** Moves all levels to where they should be, and stops as soon as they are there. */
  private turn(): void {
    if (this.want && !this.tapes.has(this.want) && this.on && !this.muted) { const a = new Audio(at(`/audio/music-${this.want}.ogg`)); a.loop = true; a.preload = 'auto'; a.volume = 0; this.tapes.set(this.want, { a, g: 0 }); }
    if (!this.timer) { this.last = performance.now(); this.timer = window.setInterval(() => this.glide(), 50); }
  }
  private glide(): void {
    const t = performance.now(), dt = Math.min(0.5, (t - this.last) / 1000); this.last = t; let busy = false;
    for (const [p, q] of this.tapes) {
      const to = this.aim(p); if (to > 0 && q.a.paused && (this.woken || !q.a.dataset.tried)) { q.a.dataset.tried = '1'; q.a.play().then(() => { this.woken = true; }, () => { /* not before the first click */ }); }
      q.g += Math.max(-dt / FADE, Math.min(dt / (q.g < 0.001 && p === 'theme' ? 1.2 : FADE), to - q.g)); if (q.a.paused && to > 0) q.g = 0; q.a.volume = Math.max(0, Math.min(1, q.g)); if (to === 0 && q.g < 0.002 && !q.a.paused) q.a.pause(); if (Math.abs(to - q.g) > 0.002 && (this.woken || to === 0)) busy = true;
    }
    if (!busy) { clearInterval(this.timer); this.timer = 0; }
  }

  /** A small sound for something that was touched: a few soft tones, worked out on the spot. */
  cue(c: Cue): void {
    if (!this.woken || this.muted || document.hidden) return;
    try {
      const x = (this.ctx ??= new AudioContext({ latencyHint: 'interactive' })); if (!this.bus) { this.bus = x.createGain(); this.bus.connect(x.destination); } if (x.state !== 'running') void x.resume(); this.bus.gain.value = 0.5 * this.volume; const t = x.currentTime + 0.005;
      const tone = (hz: number, when: number, long: number, g: number, type: OscillatorType = 'sine', to = hz): void => { const o = x.createOscillator(), e = x.createGain(); o.type = type; o.frequency.setValueAtTime(hz, t + when); if (to !== hz) o.frequency.exponentialRampToValueAtTime(to, t + when + long); e.gain.setValueAtTime(0, t + when); e.gain.linearRampToValueAtTime(g, t + when + 0.006); e.gain.exponentialRampToValueAtTime(0.0004, t + when + long); o.connect(e).connect(this.bus!); o.start(t + when); o.stop(t + when + long + 0.02); };
      const air = (when: number, long: number, g: number, a: number, b: number): void => { const n = Math.round(x.sampleRate * long), s = x.createBuffer(1, n, x.sampleRate), d = s.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; const o = x.createBufferSource(), f = x.createBiquadFilter(), e = x.createGain(); o.buffer = s; f.type = 'bandpass'; f.Q.value = 0.9; f.frequency.setValueAtTime(a, t + when); f.frequency.exponentialRampToValueAtTime(b, t + when + long); e.gain.setValueAtTime(0.0004, t + when); e.gain.exponentialRampToValueAtTime(g, t + when + long * 0.45); e.gain.exponentialRampToValueAtTime(0.0004, t + when + long); o.connect(f).connect(e).connect(this.bus!); o.start(t + when); };
      if (c === 'move') tone(1320, 0, 0.05, 0.05); else if (c === 'press') { tone(660, 0, 0.09, 0.2, 'triangle'); tone(990, 0.045, 0.16, 0.15); } else if (c === 'back') { tone(740, 0, 0.09, 0.17, 'triangle'); tone(494, 0.05, 0.16, 0.15); } else if (c === 'open') { tone(523, 0, 0.12, 0.12); tone(784, 0.05, 0.2, 0.1); air(0, 0.16, 0.05, 900, 2600); }
      else if (c === 'enter') { [440, 554, 659, 880].forEach((f, i) => tone(f, i * 0.07, 0.9, 0.13)); air(0, 0.8, 0.12, 300, 3600); } else { [330, 440, 554, 659, 988].forEach((f, i) => tone(f, 0.1 + i * 0.05, 1.9, 0.11)); air(0, 1.3, 0.16, 3200, 260); }
      clearTimeout(this.idle); this.idle = window.setTimeout(() => void x.suspend(), 3000);
    } catch { /* then without */ }
  }
}
export const jukebox = new Jukebox();
