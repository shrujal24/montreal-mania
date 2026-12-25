/** Draws the game's name into src/ui/wordmark.ts: outlines of Cinzel (SIL Open Font License), in one line and in two. `bun tools/montreal/wordmark.ts` */
import { Font } from '../landmarks/letters.ts';

const font = new Font(await Bun.file('public/fonts/Cinzel[wght].ttf').arrayBuffer(), { wght: 600 }), n = (v: number): string => String(Math.round(v * 10) / 10);
/** One line of capitals `size` high with its foot at `y`; gives the path and where it ends. */
function line(word: string, size: number, x: number, y: number, gap: number): { d: string; end: number } {
  const k = size / font.cap; let d = '', end = x;
  for (const ch of word) {
    if (ch === ' ') { x += size * 0.42; continue; } const g = font.outline(ch === 'É' ? 'E' : ch), at = (p: { x: number; y: number }): string => `${n(x + p.x * k)} ${n(y - p.y * k)}`; let from = 0;
    for (const e of g.ends) {
      const c = g.pts.slice(from, e + 1); from = e + 1; const full: typeof c = []; c.forEach((p, i) => { const q = c[(i + 1) % c.length]!; full.push(p); if (!p.on && !q.on) full.push({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, on: true }); });
      const s = full.findIndex((p) => p.on), r = [...full.slice(s), ...full.slice(0, s)]; d += `M${at(r[0]!)}`; for (let i = 1; i < r.length; i++) { const p = r[i]!; if (p.on) d += `L${at(p)}`; else { d += `Q${at(p)} ${at(r[(i + 1) % r.length]!)}`; i++; } } d += 'Z';
    }
    if (ch === 'É') { const m = x + (g.adv * k) / 2, u = size / 100; d += `M${n(m - 5 * u)} ${n(y - 108 * u)}L${n(m + 8 * u)} ${n(y - 128 * u)}L${n(m + 21 * u)} ${n(y - 126 * u)}L${n(m - 1 * u)} ${n(y - 107 * u)}Z`; }
    end = x + Math.max(...g.pts.map((p) => p.x)) * k; x += g.adv * k + gap * size;
  }
  return { d, end };
}
const one = line('MONTRÉAL MANIA', 100, 0, 100, 0.03), top = line('MONTRÉAL', 100, 0, 100, 0.03), bare = line('MANIA', 46, 0, 176, 0.42), x = (top.end - bare.end) / 2, low = line('MANIA', 46, x, 176, 0.42), rule = (a: number, b: number): string => `M${n(a)} 152H${n(b)}V154.6H${n(a)}Z`;
const svg = (w: number, h: number, d: string): string => `'<svg viewBox="0 -30 ${Math.ceil(w)} ${h}" preserveAspectRatio="xMinYMid meet" fill="currentColor"><path d="${d}"/></svg>'`;
await Bun.write('src/ui/wordmark.ts', `/** The game's name as drawn shapes (outlines of Cinzel, see docs/credits/signs.md), so that it stands there before any typeface has been loaded. Written by tools/montreal/wordmark.ts. */
export const NAME = 'Montréal Mania';
/** In one line. */
export const WORDMARK = ${svg(one.end, 138, one.d)};
/** In two lines, for the start screen. */
export const WORDMARK_TALL = ${svg(top.end, 214, top.d + low.d + rule(0, x - 26) + rule(low.end + 26, top.end))};
`);
