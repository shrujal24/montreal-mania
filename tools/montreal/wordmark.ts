/** Draws the game's name into src/ui/wordmark.ts: outlines of Montserrat (SIL Open Font License), in one line and as the cut one of the start screen. `bun tools/montreal/wordmark.ts` */
import { Font } from '../landmarks/letters.ts';

const load = async (file: string, wght: number): Promise<Font> => new Font(await Bun.file(`public/fonts/${file}`).arrayBuffer(), { wght }), heavy = await load('Montserrat[wght].ttf', 900), n = (v: number): string => String(Math.round(v * 10) / 10);
/** One line with capitals `size` high with its foot at `y`; gives the path and where it ends. */
function line(font: Font, word: string, size: number, x: number, y: number, gap: number): { d: string; end: number } {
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
const GAP = 0.03, one = line(heavy, 'MONTRÉAL MANIA', 100, 0, 100, GAP), top = line(heavy, 'MONTRÉAL', 100, 0, 100, GAP), size = (100 * top.end) / line(heavy, 'MANIA', 100, 0, 100, GAP).end, foot = 118 + size, low = line(heavy, 'MANIA', size, 0, foot, GAP), sj = line(heavy, 'SJ STUDIOS', 100, 0, 100, 0.06);
/** One flat layer with a slanting cut from side to side: what lies below the cut has slipped a little. `y` = where the cut is on the left, `rise` = how much higher on the right. */
const cut = (id: string, d: string, wide: number, y: number, rise: number, gap: number, slip: number): string => { const l = -20, r = Math.ceil(wide) + 20, Y = (v: number): string => `${l} ${n(y + v)}L${r} ${n(y - rise + v)}`; return `<clipPath id="${id}-a"><path d="M${l} -60L${r} -60L${r} ${n(y - rise - gap / 2)}L${l} ${n(y - gap / 2)}Z"/></clipPath><clipPath id="${id}-b"><path d="M${Y(gap / 2)}L${r} 260L${l} 260Z"/></clipPath><path clip-path="url(#${id}-a)" d="${d}"/><g clip-path="url(#${id}-b)"><path transform="translate(${slip} 0)" d="${d}"/></g>`; };
const tall = cut('nm', top.d, top.end, 64, 16, 6, 6) + cut('nn', low.d, low.end, 118 + size * 0.63, 16, 6, 6), studio = cut('st', sj.d, sj.end, 64, 16, 6, 6);
const svg = (x: number, w: number, h: number, inner: string): string => `'<svg viewBox="${x} -40 ${Math.ceil(w)} ${h}" preserveAspectRatio="xMinYMid meet" fill="currentColor">${inner}</svg>'`;
await Bun.write('src/ui/wordmark.ts', `/** The game's name as drawn shapes (outlines of Montserrat, see docs/credits/signs.md), so that it stands there before any typeface has been loaded. Written by tools/montreal/wordmark.ts. */
export const NAME = 'Montréal Mania';
/** In one line. */
export const WORDMARK = ${svg(0, one.end, 148, `<path d="${one.d}"/>`)};
/** In two lines with a cut through the letters, for the start screen. */
export const WORDMARK_TALL = ${svg(-2, Math.max(top.end, low.end) + 10, Math.ceil(foot) + 44, tall)};
/** Who presents it. */
export const STUDIO = ${svg(-2, sj.end + 10, 178, studio)};
`);
