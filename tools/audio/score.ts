/**
 * The music of the game: three pieces of our own, written here note by note and played by the instruments of music.ts, which are nothing but arithmetic. No recording, no sample, nobody else's tune, so no rights are touched.
 * `theme` plays on the start and loading screens and in the air, `stroll` on foot, `cruise` at the wheel (src/audio/jukebox.ts). Each goes round without a seam.
 *   bun tools/audio/score.ts [name…]   writes public/audio/music-<name>.ogg
 */
import { join } from 'node:path';
import { encodeOpus } from './opus.ts';
import { RATE, type Take } from './dsp.ts';
import { clap, crash, cutHigh, cutLow, duck, env, Filter, finish, hat, kick, mix, openHat, piano, repeats, rhodes, ride, rim, room, saw, saws, shaker, Sheet, snare, steps, vibes, wide } from './music.ts';
import { loudness, truePeak } from './measure.ts';

const TAU = 2 * Math.PI, hz = (m: number): number => 440 * 2 ** ((m - 69) / 12), sin = (t: number): number => Math.sin(TAU * t);
type Chord = readonly [root: number, notes: readonly number[]];
/** Bar, sixteenth, sixteenths long, note. */ type Line = readonly (readonly [number, number, number, number])[];
/** A round bass that slides into its note. */
const bass = (f: number, hold: number) => { const g = new Filter(); let p = 0; return (t: number): number => { const v = f * (1 - 0.06 * Math.exp(-t * 60)); p += v / RATE; return (sin(p) + 0.32 * sin(2 * p) * Math.exp(-t * 3) + 0.35 * g.run(saw(p, v / RATE), 160 + 520 * Math.exp(-t * 8), 0.8).low) * env(t, 0.007, hold, 0.07); }; };
/** Slow strings that open and close. */
const strings = (r: () => number, m: number, long: number, bright: number) => saws(hz(m), 0.006, 5, r, (t) => bright * (0.7 + 0.5 * Math.min(1, t / 1.5)), (t) => Math.min(1, t / 0.7) * (t > long ? Math.max(0, 1 - (t - long) / 0.9) : 1), 0.0025);

/** Evening over the river: 88 beats a minute in A minor. An electric piano alone with strings, then bass, brushed drums and a vibraphone, then all of them with the tune higher up. */
export function theme(): Take {
  const s = new Sheet(24, 8184, 514, 0.56), r = s.r, n = s.n, drums = s.bus(), low = s.bus(), keys = s.bus(), pad = s.bus(), lead = s.bus(), grand = s.bus();
  const Q: readonly Chord[] = [[45, [55, 60, 64, 71]], [38, [53, 57, 60, 64]], [43, [53, 57, 59, 64]], [36, [52, 55, 59, 62]], [41, [52, 55, 57, 60]], [47, [50, 53, 57, 62]], [40, [50, 56, 59, 65]], [45, [52, 55, 59, 60]]];
  const TUNE: Line = [[0, 2, 4, 76], [0, 6, 2, 74], [0, 8, 6, 71], [1, 2, 4, 72], [1, 6, 2, 71], [1, 8, 7, 69], [2, 4, 2, 67], [2, 6, 2, 69], [2, 8, 4, 71], [2, 12, 4, 74], [3, 0, 10, 72], [4, 2, 3, 69], [4, 6, 2, 72], [4, 8, 6, 76], [5, 2, 4, 77], [5, 6, 2, 76], [5, 8, 6, 74], [6, 4, 3, 71], [6, 8, 3, 74], [6, 12, 4, 68], [7, 0, 12, 69]];
  for (let b = 0; b < 24; b++) {
    const [root, chord] = Q[b % 8]!, part = Math.floor(b / 8), last = b % 8 === 7;
    steps(b % 2 ? 'x.....x...x.....' : 'x.........x..x..', (k) => chord.forEach((m, i) => { const long = k === 0 ? 1.5 : 0.35; s.put(keys, s.at(b, k, 0.003) + i * 210, long + 0.7, (i - 1.5) * 0.28, 0.2 * (k ? 0.75 : 1), rhodes(hz(m), long, k ? 0.6 : 0.45)); }));
    chord.forEach((m, i) => s.put(pad, s.at(b, 0), 3.6, (i - 1.5) * 0.5, part === 2 ? 0.085 : 0.06, strings(r, m + (part === 2 && i > 1 ? 12 : 0), 2.6, part === 0 ? 900 : 1500)));
    [0, 6, 10].forEach((k, i) => part === 0 && s.put(grand, s.at(b, k + 1, 0.01), 2.4, 0.25 - i * 0.2, 0.17, piano(hz(chord[(i * 2 + b) % 4]! + 12), 1.1, 0.35, r)));
    if (part > 0) {
      steps(b % 2 ? 'r.....r.f.....o.' : 'r.....r...o..f..', (k, w) => s.put(low, s.at(b, k, 0.003), 0.95, 0, 0.72, bass(hz((w === 'f' ? root + 7 : w === 'o' ? root + 12 : root) - (root > 42 ? 12 : 0)), k ? 0.24 : 0.62)));
      steps(last ? 'x......x..x...x.' : 'x......x..x.....', (k) => s.put(drums, s.at(b, k), 0.4, 0, 0.72, kick(r, { f: 50, sweep: 70, fall: 30, decay: 9, click: 0.08, drive: 1.1 })));
      steps('....x.......x...', (k) => { s.put(drums, s.at(b, k, 0.002), 0.3, 0.04, 0.3, snare(r, { f: 196, body: 0.5, wires: 0.6, decay: 19 })); s.put(drums, s.at(b, k), 0.12, 0.2, 0.2, rim(r)); });
      for (let k = 0; k < 16; k += 2) s.put(drums, s.at(b, k, 0.003), 0.12, -0.25, (k % 4 ? 0.12 : 0.08) * (0.8 + 0.4 * r()), hat(r, 58)); if (part === 2) for (let q = 0; q < 4; q++) s.put(drums, s.at(b, q * 4), 0.9, 0.4, 0.1, ride(r));
    } else for (let k = 0; k < 16; k++) s.put(drums, s.at(b, k, 0.002), 0.09, 0.35, [0.07, 0.03, 0.1, 0.045][k % 4]! * Math.min(1, (b + 2) / 6), shaker(r));
    if (b === 8 || b === 16) s.put(drums, s.at(b, 0), 2.8, -0.1, 0.13, crash(r));
  }
  for (const [b, k, len, m] of TUNE) for (const part of [1, 2]) { const at = s.at(part * 8 + b, k, 0.005), long = len * 0.17; s.put(lead, at, long + 0.9, 0.15, 0.34, vibes(hz(m), long, 0.65)); if (part === 2) s.put(lead, at, long + 0.7, -0.25, 0.12, strings(r, m + 12, long, 2600)); }
  const echo = repeats(lead, 8184 * 3, 0.34, 3000), hall = room(mix(n, [keys, 0.45], [lead, 0.6], [grand, 0.8], [pad, 0.4], [cutLow(drums, 350), 0.25]), 2.1, 1.15, 4200, 0.022);
  return finish(mix(n, [drums, 1.05], [low, 0.62], [wide(keys, 1.6), 1.1], [wide(pad, 1.7), 0.9], [grand, 0.9], [lead, 0.85], [echo, 0.22], [wide(hall, 1.6), 0.55]), { low: -2, lufs: -18, head: 11, limit: 5 });
}

/** A walk in the afternoon: 78 beats a minute in F, soft and out of the way. */
export function stroll(): Take {
  const s = new Sheet(16, 9228, 1967, 0.6), r = s.r, n = s.n, drums = s.bus(), low = s.bus(), keys = s.bus(), pad = s.bus(), lead = s.bus();
  const Q: readonly Chord[] = [[41, [57, 60, 64, 67]], [40, [55, 59, 62, 66]], [38, [57, 60, 65, 69]], [43, [58, 62, 65, 69]], [46, [57, 62, 65, 67]], [45, [55, 60, 64, 67]], [43, [58, 62, 65, 69]], [36, [58, 62, 64, 69]]];
  const TUNE: Line = [[1, 6, 3, 74], [1, 10, 5, 71], [2, 4, 8, 72], [3, 10, 2, 70], [3, 12, 4, 69], [5, 2, 3, 72], [5, 6, 3, 76], [5, 10, 6, 79], [6, 6, 8, 77], [7, 6, 2, 74], [7, 10, 4, 76], [9, 6, 3, 74], [9, 10, 5, 78], [10, 4, 8, 76], [11, 8, 3, 74], [11, 12, 4, 72], [13, 2, 6, 79], [13, 10, 4, 76], [14, 4, 8, 74], [15, 4, 6, 72]];
  for (let b = 0; b < 16; b++) {
    const [root, chord] = Q[b % 8]!; steps(b % 2 ? 'x......x..x.....' : 'x.....x.........', (k) => chord.forEach((m, i) => { const long = k ? 0.4 : 1.6; s.put(keys, s.at(b, k, 0.004) + i * 260, long + 0.8, (i - 1.5) * 0.3, k ? 0.15 : 0.2, rhodes(hz(m), long, 0.45)); }));
    chord.forEach((m, i) => s.put(pad, s.at(b, 0), 4, (1.5 - i) * 0.5, 0.045, strings(r, m, 2.9, 800))); steps(b % 4 === 3 ? 'r......r..f...o.' : 'r......r..f.....', (k, w) => s.put(low, s.at(b, k, 0.004), 1.1, 0, 0.66, bass(hz((w === 'f' ? root + 7 : w === 'o' ? root + 12 : root) - (root > 42 ? 12 : 0)), k ? 0.25 : 0.8)));
    steps(b % 2 ? 'x.........x.....' : 'x......x..x.....', (k) => s.put(drums, s.at(b, k, 0.002), 0.35, 0, 0.6, kick(r, { f: 52, sweep: 55, fall: 26, decay: 11, click: 0.05, drive: 1.05 }))); steps('....x.......x...', (k) => s.put(drums, s.at(b, k, 0.004), 0.14, 0.1, 0.32, rim(r))); for (let k = 0; k < 16; k += 2) s.put(drums, s.at(b, k, 0.005), 0.1, 0.3, (k % 4 ? 0.09 : 0.05) * (0.7 + 0.6 * r()), shaker(r));
  }
  for (const [b, k, len, m] of TUNE) s.put(lead, s.at(b, k, 0.008), len * 0.19 + 1, 0.2, 0.26, vibes(hz(m), len * 0.19, 0.45));
  const hall = room(mix(n, [keys, 0.5], [lead, 0.7], [pad, 0.4]), 1.7, 1, 3600, 0.018); return finish(cutHigh(mix(n, [drums, 0.95], [low, 0.62], [wide(keys, 1.7), 1.15], [wide(pad, 1.7), 0.9], [lead, 0.8], [repeats(lead, 9228 * 3, 0.3, 2400), 0.2], [wide(hall, 1.6), 0.5]), 9000), { low: -2, lufs: -18, head: 11, limit: 5 });
}

/** The expressway after dark: 104 beats a minute in E minor. A pulse that never stops, wide chords, a drum with a room around it, and a slow tune above. */
export function cruise(): Take {
  const s = new Sheet(24, 6924, 1984), r = s.r, n = s.n, drums = s.bus(), low = s.bus(), arp = s.bus(), pad = s.bus(), lead = s.bus(), wet = s.bus(), kicks: number[] = [];
  const Q: readonly Chord[] = [[40, [59, 64, 67, 71]], [36, [60, 64, 67, 71]], [43, [59, 62, 67, 69]], [38, [57, 62, 66, 69]]]; const TUNE: Line = [[0, 0, 6, 71], [0, 6, 2, 74], [0, 8, 8, 76], [1, 0, 6, 79], [1, 6, 2, 78], [1, 8, 8, 74], [2, 0, 6, 71], [2, 6, 2, 69], [2, 8, 8, 67], [3, 0, 4, 69], [3, 4, 4, 71], [3, 8, 8, 66], [4, 0, 6, 71], [4, 6, 2, 74], [4, 8, 8, 76], [5, 0, 6, 79], [5, 6, 2, 81], [5, 8, 8, 83], [6, 0, 8, 81], [6, 8, 8, 79], [7, 0, 6, 78], [7, 6, 10, 74]];
  for (let b = 0; b < 24; b++) {
    const [root, chord] = Q[b % 4]!, part = Math.floor(b / 8), f = hz(root - 12), rise = 0.6 + 0.4 * Math.sin((TAU * b) / 24 - 1.2);
    for (let k = 0; k < 16; k += 2) s.put(low, s.at(b, k), 0.3, 0, k % 8 ? 0.5 : 0.62, (() => { const g = new Filter(); let p = 0; return (t: number) => { p += f / RATE; return (g.run(saw(p, f / RATE) + 0.6 * saw(p * 1.004 + 0.3, f / RATE), 220 + (520 + 500 * rise) * Math.exp(-t * 11), 1.1).low + 0.7 * sin(p)) * env(t, 0.004, 0.17, 0.035); }; })());
    for (let k = 0; k < 16; k++) { const m = chord[[0, 2, 1, 3, 2, 1, 3, 2][k % 8]!]! + (k % 8 > 5 ? 12 : 0), g = new Filter(); let p = r(); s.put(arp, s.at(b, k), 0.28, k % 2 ? 0.5 : -0.5, 0.15 * (k % 4 ? 0.75 : 1), (t) => { const v = hz(m) / RATE; p += v; return g.run(saw(p, v), 700 + 2600 * rise * Math.exp(-t * 13), 1).low * env(t, 0.003, 0.09, 0.06); }); }
    chord.forEach((m, i) => s.put(pad, s.at(b, 0), 3.1, (i - 1.5) * 0.6, 0.075, strings(r, m, 2.1, 1300 + 900 * rise)));
    if (part > 0 || b > 3) steps('x.......x.x.....', (k) => { const at = s.at(b, k); kicks.push(at); s.put(drums, at, 0.4, 0, 0.9, kick(r, { decay: 8, click: 0.2, drive: 1.4 })); });
    if (part > 0) { steps(b % 8 === 7 ? '....x.......x.xx' : '....x.......x...', (k) => { s.put(drums, s.at(b, k), 0.35, 0, 0.45, snare(r, { f: 178, decay: 11 })); s.put(wet, s.at(b, k), 0.35, 0, 0.4, snare(r, { f: 178, decay: 9 })); s.put(wet, s.at(b, k), 0.3, 0, 0.2, clap(r)); }); steps('..x...x...x...x.', (k) => s.put(drums, s.at(b, k), 0.2, 0.15, 0.13, openHat(r, 20))); }
    for (let k = 0; k < 16; k++) s.put(drums, s.at(b, k), 0.08, -0.2, k % 4 ? 0.05 : 0.09, hat(r)); if (b === 8 || b === 16) s.put(drums, s.at(b, 0), 3, 0.1, 0.18, crash(r));
  }
  for (const [b, k, len, m] of TUNE) { const long = len * 0.144, at = s.at(16 + b, k), g = new Filter(); let p = 0, q = 0; s.put(lead, at, long + 0.5, 0, 0.3, (t) => { const v = (hz(m) * (1 + 0.004 * Math.min(1, t * 2) * sin(5.3 * t))) / RATE; p += v; q += v * 1.006; return g.run(saw(p, v) + saw(q, v), 2400, 0.8).low * 0.5 * env(t, 0.02, long * 0.92, 0.12); }); }
  for (const x of [low, pad, arp]) duck(x, kicks, x === arp ? 0.25 : 0.4, 0.26); const hall = room(mix(n, [wet, 1], [lead, 0.5], [arp, 0.35], [pad, 0.3]), 1.8, 1.1, 5200, 0.02);
  return finish(mix(n, [drums, 1], [low, 0.6], [wide(arp, 1.4), 0.9], [wide(pad, 1.8), 1], [lead, 0.7], [repeats(lead, 6924 * 3, 0.4, 3400), 0.3], [repeats(arp, 6924 * 3, 0.35, 3000), 0.25], [wide(hall, 1.6), 0.55]), { low: 0, lufs: -18, head: 10, limit: 5 });
}

if (import.meta.main) {
  const only = process.argv.slice(2), all = { theme, stroll, cruise };
  for (const [name, f] of Object.entries(all)) {
    if (only.length && !only.includes(name)) continue; const t0 = performance.now(), x = f(), l = loudness(x, RATE), file = join(import.meta.dir, `../../public/audio/music-${name}.ogg`), size = await encodeOpus(file, x, 80);
    console.log(`${name.padEnd(7)} ${(x[0]!.length / RATE).toFixed(1)} s, ${l.integrated.toFixed(1)} LUFS, range ${l.range.toFixed(1)}, peak ${truePeak(x).toFixed(1)}, ${(size / 1e6).toFixed(2)} MB (${((performance.now() - t0) / 1000).toFixed(0)} s)`);
  }
}
