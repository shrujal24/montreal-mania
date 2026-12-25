/** Stroke lettering and invented posters, drawn as geometry in the local XY plane facing +Z. */
import type { V2 } from '../../core/geo.ts';
import { fr } from '../../shared/french.ts';
import type { Kit } from './kit.ts';
import { P } from './mats.ts';

/** Strokes on a 4 × 6 grid, "xy xy …|…". */
const GLYPH: Record<string, string> = {
  A: '00 26 40|12 32', B: '00 06 36 45 44 33 42 41 30 00|03 33', C: '41 30 10 01 05 16 36 45', D: '00 06 26 45 41 20 00', E: '46 06 00 40|03 33', F: '46 06 00|03 33', G: '45 36 16 05 01 10 30 41 43 23', H: '00 06|40 46|03 43', I: '00 06',
  J: '46 41 30 10 01', K: '00 06|46 02|24 40', L: '06 00 40', M: '00 06 23 46 40', N: '00 06 40 46', O: '10 01 05 16 36 45 41 30 10', P: '00 06 36 45 44 33 03', Q: '10 01 05 16 36 45 41 30 10|22 40', R: '00 06 36 45 44 33 03|23 40', S: '45 36 16 05 04 13 33 42 41 30 10 01',
  T: '06 46|26 20', U: '06 01 10 30 41 46', V: '06 20 46', W: '06 10 24 30 46', X: '00 46|06 40', Y: '06 23 46|23 20', Z: '06 46 00 40', '0': '10 01 05 16 36 45 41 30 10', '1': '05 16 10', '2': '05 16 36 45 44 00 40', '3': '05 16 36 45 44 33 42 41 30 10 01|33 13', '4': '30 36 02 42', '5': '46 06 03 33 42 41 30 10 01',
  '6': '45 36 16 05 01 10 30 41 42 33 03', '7': '06 46 10', '8': '13 04 05 16 36 45 44 33 13 02 01 10 30 41 42 33', '9': '01 10 30 41 45 36 16 05 04 13 43', '&': '50 14 15 26 36 45 44 12 11 20 30 52', $: '45 36 16 05 04 13 33 42 41 30 10 01|27 2-', '-': '13 33', '!': '26 22|20 21', "'": '26 25',
};
const advance = (c: string): number => (c === ' ' ? 3 : c === 'I' || c === "'" || c === '!' ? (c === 'I' ? 1.7 : 4) : c === '1' ? 3 : c === 'M' || c === 'W' ? 6 : c === '&' ? 6.7 : 5.7);

export interface TextOpts { /** Stroke width in grid units (cap height = 6). */ weight?: number; z?: number; align?: 'l' | 'c' | 'r'; /** Horizontal squeeze. */ narrow?: number; /** Keep letters at street distance too. */ keep?: boolean }
/** Capital letters of cap height h with the baseline at y. Further away each word becomes a bar. */
export function text(k: Kit, s: string, x: number, y: number, h: number, o: TextOpts = {}): void {
  const own = fr(s); s = own === s ? s : own.normalize('NFD').replace(/\p{M}/gu, ''); // (these strokes have no accents)
  const u = h / 6, n = u * (o.narrow ?? 0.82), w = (o.weight ?? 1.05) * u, z = o.z ?? 0, gap = Math.max(0, (o.weight ?? 1.05) - 1.05) * 1.1, W = ([...s].reduce((q, c) => q + advance(c) + gap, 0) - 1.7 - gap) * n;
  let q = x - (o.align === 'c' ? W / 2 : o.align === 'r' ? W : 0);
  if (!k.near && !(o.keep && k.mid)) { if (!k.mid && h < 0.1) return; for (const word of s.split(' ')) { const l = [...word].reduce((a, c) => a + advance(c) + gap, 0) * n; k.rect(q, y + h * 0.12, l - 1.7 * n, h * 0.76, z); q += l + advance(' ') * n; } return; }
  for (const c of s) {
    for (const part of (GLYPH[c] ?? '').split('|')) if (part) {
      const p = part.split(' ').map((t): V2 => [q + Number(t[0]) * n, y + (t[1] === '-' ? -1 : Number(t[1])) * u]), a = p[0]!, b = p.at(-1)!, closed = p.length > 3 && a[0] === b[0] && a[1] === b[1];
      k.stroke(closed ? p.slice(0, -1) : p, w, z, closed);
    }
    q += (advance(c) + gap) * n;
  }
}

interface Tones { white: number; gold: number; coral: number; teal: number; blue: number; ink: number; red: number }
const LIT: Tones = { white: P.boxWhite, gold: P.boxGold, coral: P.boxCoral, teal: P.boxTeal, blue: P.boxBlue, ink: P.boxInk, red: P.boxRed };
const PRINT: Tones = { white: P.white, gold: P.clothYellow, coral: P.orange, teal: P.teal, blue: P.blue, ink: P.ink, red: P.red };

/** Adverts for things that do not exist. Lower left corner at (x, y); `lit` ones glow at night. */
export function poster(k: Kit, x: number, y: number, w: number, h: number, kind: 0 | 1 | 2 | 3, lit: boolean, z = 0): void {
  const T = lit ? LIT : { ...PRINT, gold: P.yellow }, p = (u: number, v: number): V2 => [x + u * w, y + v * h], q = (l: number) => z + 0.004 * l, m = Math.min(w, h), wide = w > h * 1.4;
  const box = (u: number, v: number, a: number, b: number, l: number) => k.rect(...p(u, v), a * w, b * h, q(l));
  if (kind === 0) { // cold brew by the lake
    k.mat(T.teal); box(0, 0, 1, 1, 0); const cx = wide ? 0.78 : 0.5, cy = wide ? 0.5 : 0.52; k.mat(T.gold).dot(...p(cx, cy), m * (wide ? 0.42 : 0.4), q(1), 40);
    const c = p(cx, cy), s = m * (wide ? 0.62 : 0.56), at = (a: number, b: number): V2 => [c[0] + a * s, c[1] + b * s];
    k.mat(T.white).poly([at(-0.2, -0.45), at(0.2, -0.45), at(0.27, 0.28), at(-0.27, 0.28)], q(2)).poly([at(-0.31, 0.3), at(0.31, 0.3), at(0.27, 0.4), at(-0.27, 0.4)], q(2)); if (k.mid) k.stroke([at(0.06, 0.4), at(0.13, 0.62), at(0.24, 0.66)], s * 0.045, q(2)).mat(T.coral).poly([at(-0.232, -0.1), at(0.232, -0.1), at(0.255, 0.14), at(-0.255, 0.14)], q(3));
    k.mat(T.white); if (wide) { text(k, 'LOON LAKE', ...p(0.05, 0.56), h * 0.24, { z: q(1), weight: 1.25, keep: true }); text(k, 'COLD BREW', ...p(0.05, 0.24), h * 0.2, { z: q(1), keep: true }); } else { text(k, 'LOON LAKE', ...p(0.5, 0.84), w * 0.13, { z: q(1), align: 'c', weight: 1.25, keep: true }); text(k, 'COLD BREW', ...p(0.5, 0.08), w * 0.1, { z: q(1), align: 'c', keep: true }); }
  } else if (kind === 1) { // concert
    k.mat(T.ink); box(0, 0, 1, 1, 0); const c = p(wide ? 0.74 : 0.5, wide ? 0.1 : 0.42); for (let i = 0; i < k.pick(5, 3, 2); i++) { const r = m * (0.44 - i * 0.082) * (wide ? 1.6 : 1); k.mat([T.coral, T.gold, T.red, T.white, T.teal][i]!).ring(c[0], c[1], r * 0.86, r, q(1), 28, 0, Math.PI); }
    k.mat(T.white); if (wide) { text(k, 'NIGHT FERRY', ...p(0.05, 0.6), h * 0.2, { z: q(1), weight: 1.3, keep: true }); if (k.near) k.print(...p(0.05, 0.42), w * 0.36, h * 0.24, 3, 4, q(1)); } else { text(k, 'NIGHT', ...p(0.5, 0.275), w * 0.165, { z: q(1), align: 'c', weight: 1.3, narrow: 1, keep: true }); text(k, 'FERRY', ...p(0.5, 0.13), w * 0.165, { z: q(1), align: 'c', weight: 1.3, narrow: 1, keep: true }); if (k.near) k.print(...p(0.14, 0.09), w * 0.72, h * 0.05, 2, 4, q(1)); }
  } else if (kind === 2) { // northern rail trip
    k.mat(T.blue); box(0, 0, 1, 1, 0); k.mat(T.gold).dot(...p(0.7, 0.68), m * 0.13, q(1), 24);
    k.mat(T.white).poly([p(0, 0.3), p(0.16, 0.56), p(0.24, 0.47), p(0.42, 0.74), p(0.6, 0.46), p(0.72, 0.57), p(1, 0.28), p(1, 0.2), p(0, 0.2)], q(2)); k.mat(T.teal).poly([p(0, 0.2), p(0.2, 0.33), p(0.45, 0.24), p(0.7, 0.36), p(1, 0.22), p(1, 0), p(0, 0)], q(3));
    k.mat(T.white); text(k, 'GO NORTH', ...p(0.5, wide ? 0.06 : 0.07), wide ? h * 0.13 : w * 0.125, { z: q(4), align: 'c', weight: 1.25, keep: true }); if (!wide) text(k, 'BY RAIL', ...p(0.5, 0.88), w * 0.09, { z: q(1), align: 'c', keep: true });
  } else { // gallery night
    k.mat(T.coral); box(0, 0, 1, 1, 0); k.mat(T.white).dot(...p(0.36, 0.62), m * 0.24, q(1), 26); k.mat(T.ink).poly([p(0.42, 0.36), p(0.86, 0.36), p(0.64, 0.84)], q(2)); k.mat(T.blue).rect(...p(0.16, 0.36), w * 0.3, h * 0.2, q(3));
    k.mat(T.ink); text(k, 'OPEN STUDIO', ...p(0.5, 0.2), Math.min(w * 0.105, h * 0.2), { z: q(1), align: 'c', weight: 1.2, keep: true }); if (k.near) k.print(...p(0.12, 0.15), w * 0.76, h * 0.08, 2, 7, q(1));
  }
}
