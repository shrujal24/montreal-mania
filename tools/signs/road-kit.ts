/** What the painters of the street signs share (road-art.ts: names, traffic-art.ts: traffic, transit-art.ts: stops): highway lettering, sheets, weather. */
import { fr } from '../../src/shared/french.ts';
import { spr, type Sprite } from './designs.ts';
import { at, fit, inkOf, noise, put, rr, type Face, type G, type Paint, type Rand } from './draw.ts';

export interface RoadPicture { s: Sprite; w: number; h: number }
/** Paints W × H pixels, `m` of them to the metre. */
export type Draw = (g: G, W: number, H: number, m: number, q: Rand) => void;
export const make = (id: string, w: number, h: number, ppm: number, cut: boolean, matte: string, d: Draw): RoadPicture => ({ w, h, s: spr(w, h, ppm, cut, matte, (g, W, H, q) => d(g, W, H, ppm, q), `road|${id}`) });

export const NAME: Face = { f: 'overpass', w: 700 }, BOLD: Face = { f: 'overpass', w: 800 };
export interface Bit { t: string; f: Face; /** capital height, pixels */ cap: number; /** lift above the baseline, pixels */ up?: number }
/** One line out of words of different sizes, centred on cx with the baseline at y: squeezed by `sx`, and further when it does not fit into w. */
export function line(g: G, bits: readonly Bit[], gap: number, cx: number, y: number, w: number, sx: number, fill: Paint): void {
  const ink = bits.map((q) => ({ ...q, t: fr(q.t) })).map((b) => { const i = inkOf(b.t, b.f), s = b.cap / i.cap; return { ...b, i, s, w: (i.l + i.r) * s }; }), tot = ink.reduce((a, b) => a + b.w, 0) + gap * (bits.length - 1), k = Math.min(sx, w / tot); let x = cx - (tot * k) / 2;
  for (const b of ink) { put(g, { t: b.t, face: b.f, size: b.s, sx: k, x, y: y - (b.up ?? 0), w: b.w * k, a: b.i.a * b.s, d: b.i.d * b.s, l: b.i.l * b.s * k, cap: b.cap }, { fill }); x += (b.w + gap) * k; }
}
/** Words in the middle of a box, as large as they fit. */
export const txt = (g: G, t: string, f: Face, c: Paint, cx: number, cy: number, w: number, h: number): void => put(g, at(fit(fr(t), f, w, h, 0.7), cx, cy), { fill: c });
/** Rain, dust and sun on a sheet that hangs outside for years: just enough to take the newness away. */
export const wear = (g: G, W: number, H: number, m: number, q: Rand, a = 1): void => { noise(g, 'blotch', '#3a3226', 0.07 * a, 0, 0, W, H, m / 260, q, 'source-atop'); noise(g, 'streak', '#241c14', 0.035 * a, 0, 0, W, H, m / 300, q, 'source-atop'); noise(g, 'grain', '#ffffff', 0.05 * a, 0, 0, W, H, m / 420, q, 'source-atop'); };
/** Sheet with round corners and, if wanted, a thin line inside its edge. */
export function sheet(g: G, W: number, H: number, m: number, bg: string, edge = '', r = 0.036): void { g.fillStyle = bg; rr(g, 0, 0, W, H, r * m); g.fill(); if (edge) { g.strokeStyle = edge; g.lineWidth = 0.011 * m; rr(g, 0.013 * m, 0.013 * m, W - 0.026 * m, H - 0.026 * m, (r - 0.012) * m); g.stroke(); } }
/** The two bolts that every sheet hangs on. */
export const bolts = (g: G, W: number, H: number, m: number, inset = 0.045): void => { for (const y of [inset * m, H - inset * m]) { g.fillStyle = 'rgba(30,32,36,.35)'; g.beginPath(); g.arc(W / 2 + 0.002 * m, y + 0.003 * m, 0.0095 * m, 0, 7); g.fill(); g.fillStyle = '#a9adb1'; g.beginPath(); g.arc(W / 2, y, 0.008 * m, 0, 7); g.fill(); } };
