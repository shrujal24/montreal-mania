/** Draws the game's name into src/ui/wordmark.ts: outlines of Cinzel and Playball (SIL Open Font License), in one line and as the double-layered one of the start screen. `bun tools/montreal/wordmark.ts` */
import { Font } from '../landmarks/letters.ts';

const load = async (file: string, wght: number): Promise<Font> => new Font(await Bun.file(`public/fonts/${file}`).arrayBuffer(), { wght }), plain = await load('Cinzel[wght].ttf', 600), heavy = await load('Cinzel[wght].ttf', 800), script = await load('Playball-Regular.ttf', 400), n = (v: number): string => String(Math.round(v * 10) / 10);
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
const one = line(plain, 'MONTRÉAL MANIA', 100, 0, 100, 0.03), top = line(heavy, 'MONTRÉAL', 100, 0, 100, 0.045), bare = line(script, 'Mania', 118, 0, 196, 0), low = line(script, 'Mania', 118, top.end - bare.end + 14, 196, 0);
const stops = (id: string, y0: number, y1: number, ...c: [number, string][]): string => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${y0}" x2="0" y2="${y1}">${c.map(([o, v]) => `<stop offset="${o}" stop-color="${v}"/>`).join('')}</linearGradient>`;
/** From the back: a dark edge, a wide layer in the colours of the evening with a pale rim, set down and to the right, and the letters before it. */
const layers = (d: string, back: string, front: string, wide: number, by: number): string => { const at = `transform="translate(${by} ${n(by * 1.1)})" fill="none" stroke-linejoin="round"`; return `<path d="${d}" ${at} stroke="#2A0F45" stroke-width="${wide + 9}"/><path d="${d}" ${at} stroke="#FFF3E0" stroke-width="${wide + 3}"/><path d="${d}" ${at} stroke="url(#${back})" stroke-width="${wide}"/><path d="${d}" fill="#2A0F45" stroke="#2A0F45" stroke-width="3.5" stroke-linejoin="round"/><path d="${d}" fill="url(#${front})"/>`; };
const tall = `<defs>${stops('nm-sky', -30, 112, [0, '#4B3FD1'], [0.35, '#B03BC4'], [0.68, '#F2588F'], [1, '#FF9A4A'])}${stops('nm-pale', 0, 100, [0, '#FFFFFF'], [1, '#FFE9C9'])}${stops('nm-fire', 92, 205, [0, '#FFD45E'], [0.5, '#FF8A3D'], [1, '#F23C7E'])}${stops('nm-deep', 92, 215, [0, '#7A2BC0'], [1, '#3B2AA8'])}</defs>${layers(top.d, 'nm-sky', 'nm-pale', 13, 4)}${layers(low.d, 'nm-deep', 'nm-fire', 11, 4)}`;
const sj = line(heavy, 'SJ STUDIOS', 100, 0, 100, 0.1), studio = `<defs>${stops('st-sky', -10, 112, [0, '#4B3FD1'], [0.35, '#B03BC4'], [0.68, '#F2588F'], [1, '#FF9A4A'])}${stops('st-pale', 0, 100, [0, '#FFFFFF'], [1, '#FFE9C9'])}</defs>${layers(sj.d, 'st-sky', 'st-pale', 12, 4)}`;
const svg = (x: number, w: number, h: number, inner: string): string => `'<svg viewBox="${x} -40 ${Math.ceil(w)} ${h}" preserveAspectRatio="xMinYMid meet" fill="currentColor">${inner}</svg>'`;
await Bun.write('src/ui/wordmark.ts', `/** The game's name as drawn shapes (outlines of Cinzel and Playball, see docs/credits/signs.md), so that it stands there before any typeface has been loaded. Written by tools/montreal/wordmark.ts. */
export const NAME = 'Montréal Mania';
/** In one line. */
export const WORDMARK = ${svg(0, one.end, 148, `<path d="${one.d}"/>`)};
/** Double-layered, for the start screen. */
export const WORDMARK_TALL = ${svg(-12, low.end + 34, 262, tall)};
/** Who presents it. */
export const STUDIO = ${svg(-14, sj.end + 36, 170, studio)};
`);
