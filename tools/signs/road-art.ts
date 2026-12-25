/**
 * Paints the signs of the streets. Every picture is ordered by a line of text out of public/data/roadsigns.json, "kind|…", and comes back with
 * its real size. Shapes, colours and wording follow the City's signs and the Ontario Traffic Manual; the lettering is our own and no
 * emblem of the City or of a neighbourhood is copied: where the real panel has one, ours says the name in the same colours.
 */
import { FRENCH, plaque } from '../../src/shared/french.ts';
import { PANEL } from '../../src/world/roadsigns-types.ts';
import { brushed, inkOf, noise, panel, put, rr, type Face, type G } from './draw.ts';
import { BOLD, line, make, NAME, txt, wear, type Bit, type Draw, type RoadPicture } from './road-kit.ts';
import { CURB } from './curb-art.ts';
import { HIGHWAY } from './highway-art.ts';
import { TRAFFIC } from './traffic-art.ts';
import { TRANSIT } from './transit-art.ts';

// ---- the three-part sign: name, upper panel, number -----------------------------------------------------------------------------------------
const BLUE = '#1e4a8f', INK = '#1d2836', ALU = '#d3d6d8', WHITE = '#f4f4f0';
function name([main, type, dir, w]: string[], id: string): RoadPicture {
  return make(id, Number(w), PANEL.name, 300, false, BLUE, (g, W, H, m, q) => {
    g.fillStyle = BLUE; g.fillRect(0, 0, W, H); const cap = 0.62 * H, bits: Bit[] = [{ t: main!, f: NAME, cap }]; if (type) bits.push({ t: type, f: NAME, cap: cap * 0.72 }); if (dir) bits.push({ t: dir, f: NAME, cap });
    const low = /[gjpqy]/.test(main!) ? 0.055 * H : 0; line(g, bits, cap * 0.34, W / 2, H * 0.81 - low, W - 0.075 * m, 0.84, '#fbfbf8'); wear(g, W, H, m, q, 0.8);
  });
}
/** plaque|full name|width: a white plate of the City of Montréal, the kind of street small above its name, a red bar at the side. Its emblem is left out. */
const plaqueArt = ([full, w]: string[], id: string): RoadPicture => make(id, Number(w), PANEL.name, 300, false, '#f6f6f2', (g, W, H, m, q) => {
  const [kind, name] = plaque(full!), bar = 0.05 * m; g.fillStyle = '#f6f6f2'; g.fillRect(0, 0, W, H); g.fillStyle = '#d5232e'; g.fillRect(0, 0, bar, H); g.strokeStyle = '#1b1d21'; g.lineWidth = 0.004 * m; g.strokeRect(0.004 * m, 0.004 * m, W - 0.008 * m, H - 0.008 * m);
  const cx = (W + bar) / 2, room = W - bar - 0.07 * m, low = /[gjpqy]/.test(name) ? 0.04 * H : 0; if (kind) line(g, [{ t: kind, f: { f: 'overpass', w: 600 }, cap: 0.15 * H }], 0, cx, H * 0.3, room, 0.95, '#1b1d21'); line(g, [{ t: name, f: BOLD, cap: (kind ? 0.36 : 0.45) * H }], 0, cx, H * (kind ? 0.82 : 0.7) - low, room, 0.92, '#121316'); wear(g, W, H, m, q, 0.7);
});
/** Outline of the upper panel: straight below, an arch above, highest in the middle. */
const arch = (g: G, W: number, H: number, inset = 0): void => { const e = H * 0.64, r = H * 0.09, i = inset; g.beginPath(); g.moveTo(i, H - i); g.lineTo(i, H - e + r + i); g.quadraticCurveTo(i, H - e + i, r + i, H - e - r * 0.2 + i); g.quadraticCurveTo(W / 2, -H * 0.27 + i * 1.6, W - r - i, H - e - r * 0.2 + i); g.quadraticCurveTo(W - i, H - e + i, W - i, H - e + r + i); g.lineTo(W - i, H - i); g.closePath(); };
const JO = (w: number, ls = 0, up = false): Face => ({ f: 'jost', w, ls, up }), WIDE: Face = { f: 'archivo', w: 600, st: 'expanded', ls: 0.02 }, SERIF: Face = { f: 'playfair', w: 700 };
/** Ground and lettering of each quarter. `m` = pixels per metre, the panel is 17 cm high and hardly wider than the blade. */
const TOPS: Record<string, { bg: string; draw: Draw }> = {
  toronto: { bg: WHITE, draw: (g, W, H) => txt(g, 'Toronto', { f: 'archivo', w: 800, ls: 0.16, up: true }, BLUE, W / 2, H * 0.62, W * 0.62, H * 0.24) },
  financial: { bg: ALU, draw: (g, W, H) => { txt(g, 'Financial', JO(600, 0.22, true), '#26313c', W / 2, H * 0.46, W * 0.7, H * 0.23); g.fillStyle = '#a98a45'; g.fillRect(W * 0.2, H * 0.635, W * 0.6, H * 0.02); txt(g, 'District', JO(500, 0.42, true), '#26313c', W / 2, H * 0.8, W * 0.5, H * 0.14); } },
  entertainment: { bg: WHITE, draw: (g, W, H) => { txt(g, 'toronto', { f: 'grotesk', w: 500, ls: 0.06 }, '#9aa0a6', W * 0.3, H * 0.34, W * 0.3, H * 0.13); txt(g, 'entertainment', { f: 'unbounded', w: 500 }, '#17181b', W / 2, H * 0.61, W * 0.84, H * 0.25); txt(g, 'district', { f: 'grotesk', w: 500, ls: 0.06 }, '#9aa0a6', W * 0.72, H * 0.86, W * 0.3, H * 0.13); } },
  queenwest: { bg: ALU, draw: (g, W, H, m) => { g.fillStyle = '#b3202a'; arch(g, W, H, 0.016 * m); g.fill(); txt(g, 'queen street west', { f: 'fredoka', w: 300, ls: 0.03 }, '#fdf6ee', W / 2, H * 0.64, W * 0.82, H * 0.27); } },
  chinatown: { bg: ALU, draw: (g, W, H) => { txt(g, '唐人街', { f: 'tcsans', w: 800, ls: 0.12 }, '#1a1a1c', W / 2, H * 0.47, W * 0.6, H * 0.4); txt(g, 'Chinatown', JO(700, 0.3, true), '#b3202a', W / 2, H * 0.84, W * 0.6, H * 0.15); } },
  kensington: { bg: '#f5ecd0', draw: (g, W, H) => { const c = ['#c4392b', '#1d6b8f', '#d98a1c', '#2f7a4a', '#7a3b78'], t = 'Kensington', f: Face = { f: 'tiltwarp' }, i = inkOf(t, f), s = Math.min((W * 0.72) / (i.l + i.r), (H * 0.36) / i.cap); let x = W / 2 - ((i.l + i.r) * s) / 2; [...t].forEach((ch, k) => { const j = inkOf(ch, f), n = inkOf(t.slice(0, k + 1), f), b = k ? inkOf(t.slice(0, k), f) : null; void j; put(g, { t: ch, face: f, size: s, sx: 1, x: x + (b ? (b.l + b.r + 0.02) * s : 0), y: H * 0.62 + (k % 2 ? 0.02 : -0.015) * H, w: 0, a: 0, d: 0, l: 0, cap: n.cap * s }, { fill: c[k % c.length]! }); }); x = 0; txt(g, 'Market', JO(700, 0.36, true), '#3a3226', W / 2, H * 0.83, W * 0.4, H * 0.15); } },
  baldwin: { bg: WHITE, draw: (g, W, H) => { txt(g, 'Baldwin Village', { f: 'dmserif' }, '#2c5f45', W / 2, H * 0.63, W * 0.8, H * 0.34); } },
  yonge: { bg: WHITE, draw: (g, W, H) => { txt(g, 'Downtown', JO(500, 0.3, true), '#26282c', W / 2, H * 0.4, W * 0.48, H * 0.16); txt(g, 'Yonge', { f: 'archivo', w: 900, st: 'expanded', up: true, ls: 0.06 }, '#c8102e', W / 2, H * 0.72, W * 0.66, H * 0.3); } },
  garden: { bg: WHITE, draw: (g, W, H) => { g.fillStyle = '#2e6b3e'; g.fillRect(0, H * 0.9, W, H * 0.1); txt(g, 'Garden District', { f: 'playfair', w: 800 }, '#2e6b3e', W / 2, H * 0.6, W * 0.8, H * 0.32); } },
  fashion: { bg: '#cf5d85', draw: (g, W, H) => txt(g, 'Fashion District', SERIF, '#fff6f4', W / 2, H * 0.63, W * 0.82, H * 0.33) },
  wellington: { bg: '#dccba8', draw: (g, W, H) => txt(g, 'Wellington Place', { f: 'cinzel', w: 700 }, '#4a3524', W / 2, H * 0.64, W * 0.8, H * 0.27) },
  oldtown: { bg: '#b8925f', draw: (g, W, H) => { txt(g, 'Old Town Toronto', SERIF, '#fffaf0', W / 2, H * 0.43, W * 0.68, H * 0.25); g.fillStyle = '#a3222b'; g.fillRect(0, H * 0.67, W, H * 0.33); txt(g, 'St. Lawrence Market', { f: 'archivo', w: 800, ls: 0.08, up: true }, '#ffffff', W / 2, H * 0.835, W * 0.8, H * 0.155); } },
  cityplace: { bg: WHITE, draw: (g, W, H) => { const q = g.createLinearGradient(0, 0, W, 0); q.addColorStop(0, '#3f9b57'); q.addColorStop(1, '#1b6fae'); g.fillStyle = q; g.fillRect(0, H * 0.88, W, H * 0.12); txt(g, 'CityPlace', { f: 'archivo', w: 700, up: true, ls: 0.1 }, '#24303a', W / 2, H * 0.42, W * 0.52, H * 0.2); txt(g, 'Fort York', { f: 'archivo', w: 600, up: true, ls: 0.16 }, '#24303a', W / 2, H * 0.71, W * 0.44, H * 0.15); } },
  waterfront: { bg: '#1779a5', draw: (g, W, H) => { txt(g, 'the waterfront', { f: 'jost', w: 600, ls: 0.02 }, '#ffffff', W / 2, H * 0.56, W * 0.76, H * 0.3); g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = H * 0.028; g.beginPath(); for (let x = W * 0.16; x <= W * 0.84; x += 2) { const y = H * 0.85 + Math.sin((x / W) * 40) * H * 0.028; if (x < W * 0.165) g.moveTo(x, y); else g.lineTo(x, y); } g.stroke(); } },
};
function top([quarter, w]: string[], id: string): RoadPicture {
  const t = TOPS[quarter!] ?? TOPS.toronto!, W0 = Number(w) - PANEL.short;
  return make(id, W0, PANEL.top, 330, true, t.bg, (g, W, H, m, q) => { g.save(); arch(g, W, H); g.clip(); if (t.bg === ALU) brushed(g, W, H, ALU, m, q); else { g.fillStyle = t.bg; g.fillRect(0, 0, W, H); } t.draw(g, W, H, m, q); wear(g, W, H, m, q); g.restore(); g.strokeStyle = 'rgba(60,64,70,.55)'; g.lineWidth = 0.004 * m; arch(g, W, H, 0.002 * m); g.stroke(); });
}
const zh = ([t, w]: string[], id: string): RoadPicture => make(id, Number(w) - PANEL.short, PANEL.top, 330, true, ALU, (g, W, H, m, q) => { g.save(); arch(g, W, H); g.clip(); brushed(g, W, H, ALU, m, q); txt(g, t!, { f: 'tckai', w: 700, ls: 0.16 }, '#17181a', W / 2, H * 0.63, W * 0.8, H * 0.5); wear(g, W, H, m, q); g.restore(); g.strokeStyle = 'rgba(60,64,70,.55)'; g.lineWidth = 0.004 * m; arch(g, W, H, 0.002 * m); g.stroke(); });
/** Ten figures for all house numbers, dark and wide as on the lower panel. */
export const DIGIT = { w: 0.05, h: 0.062 } as const;
const digit = ([d]: string[], id: string): RoadPicture => make(id, DIGIT.w, DIGIT.h, 640, true, INK, (g, W, H) => { const f: Face = { f: 'archivo', w: 700 }, i = inkOf('0', f), s = (H * 0.94) / i.cap, k = inkOf(d!, f), w = (k.l + k.r) * s, sx = Math.min(1, (W * 0.94) / w); put(g, { t: d!, face: f, size: s, sx, x: (W - w * sx) / 2, y: H * 0.97, w: w * sx, a: k.a * s, d: k.d * s, l: k.l * s * sx, cap: i.cap * s }, { fill: INK }); });

// ---- the older cast sign with the acorn ----------------------------------------------------------------------------------------------------------
/** Outline of the plate without the acorn, in units of the width, y downwards from the tip; `i` = inset. */
function castShape(g: G, W: number, H: number, i: number): void {
  const x = (v: number) => i + v * (W - 2 * i), top = H * 0.36 + i * 0.6, peak = H * 0.17 + i * 1.3, low = H * 0.8 - i, tab = H * 0.985 - i, a = 0.31, b = 0.69;
  g.beginPath(); g.moveTo(x(0), top); g.quadraticCurveTo(x(0.26), top - H * 0.005, x(0.4), H * 0.25 + i); g.quadraticCurveTo(x(0.455), peak + H * 0.01, x(0.5), peak); g.quadraticCurveTo(x(0.545), peak + H * 0.01, x(0.6), H * 0.25 + i); g.quadraticCurveTo(x(0.74), top - H * 0.005, x(1), top);
  g.lineTo(x(1), low); g.lineTo(x(b + 0.05), low); g.quadraticCurveTo(x(b), low, x(b), low + H * 0.05); g.lineTo(x(b), tab - H * 0.03); g.quadraticCurveTo(x(b), tab, x(b - 0.02), tab); g.lineTo(x(a + 0.02), tab); g.quadraticCurveTo(x(a), tab, x(a), tab - H * 0.03); g.lineTo(x(a), low + H * 0.05); g.quadraticCurveTo(x(a), low, x(a - 0.05), low); g.lineTo(x(0), low); g.closePath();
}
/** The band of the quarter fills the upper part of the plate, down to `to`. */
const BANDS: Record<string, { to: number; draw: Draw }> = {
  oldtown: { to: 0.555, draw: (g, W, H) => { g.fillStyle = '#b8925f'; g.fillRect(0, 0, W, H * 0.48); g.fillStyle = '#a3222b'; g.fillRect(0, H * 0.455, W, H * 0.1); txt(g, '1793', { f: 'playfair', w: 700 }, '#fffaf0', W / 2, H * 0.278, W * 0.12, H * 0.05); txt(g, 'Old Town Toronto', SERIF, '#fffaf0', W / 2, H * 0.392, W * 0.62, H * 0.072); txt(g, 'St. Lawrence Market', { f: 'archivo', w: 800, ls: 0.1, up: true }, '#ffffff', W / 2, H * 0.505, W * 0.72, H * 0.054); } },
  fashion: { to: 0.5, draw: (g, W, H) => { g.fillStyle = '#cf5d85'; g.fillRect(0, 0, W, H * 0.5); txt(g, 'Fashion District', SERIF, '#fff6f4', W / 2, H * 0.41, W * 0.66, H * 0.095); } },
  entertainment: { to: 0.53, draw: (g, W, H) => { g.fillStyle = '#d9772a'; g.fillRect(0, 0, W, H * 0.53); txt(g, 'Entertainment', { f: 'archivo', w: 800, ls: 0.1, up: true }, '#ffffff', W / 2, H * 0.408, W * 0.6, H * 0.056); txt(g, 'District', { f: 'archivo', w: 800, ls: 0.3, up: true }, '#ffffff', W / 2, H * 0.488, W * 0.4, H * 0.045); } },
  kensington: { to: 0.5, draw: (g, W, H) => { g.fillStyle = '#2f6f78'; g.fillRect(0, 0, W, H * 0.5); txt(g, 'Kensington Market', { f: 'tiltwarp' }, '#fbe9b4', W / 2, H * 0.41, W * 0.7, H * 0.09); } },
  baldwin: { to: 0.5, draw: (g, W, H) => { g.fillStyle = '#2c5f45'; g.fillRect(0, 0, W, H * 0.5); txt(g, 'Baldwin Village', { f: 'dmserif' }, '#f6f1dd', W / 2, H * 0.41, W * 0.62, H * 0.1); } },
  garden: { to: 0.5, draw: (g, W, H) => { g.fillStyle = '#2e6b3e'; g.fillRect(0, 0, W, H * 0.5); txt(g, 'Garden District', SERIF, '#f6f6ea', W / 2, H * 0.41, W * 0.62, H * 0.095); } },
};
const cast = ([quarter, w]: string[], id: string): RoadPicture => { const h = Number(w) * 0.56, b = BANDS[quarter!]; return make(id, Number(w), h, 300, true, '#151618', (g, W, H, m, q) => {
  g.fillStyle = '#151618'; g.beginPath(); g.arc(W / 2, H * 0.075, H * 0.052, 0, 7); g.fill(); g.beginPath(); g.moveTo(W / 2 - H * 0.012, 0); g.lineTo(W / 2 + H * 0.012, 0); g.lineTo(W / 2 + H * 0.02, H * 0.05); g.lineTo(W / 2 - H * 0.02, H * 0.05); g.fill(); rr(g, W / 2 - H * 0.075, H * 0.105, H * 0.15, H * 0.035, H * 0.015); g.fill(); g.fillRect(W / 2 - H * 0.035, H * 0.13, H * 0.07, H * 0.07); // the acorn on its cap
  castShape(g, W, H, 0); g.fill(); noise(g, 'blotch', '#8a4d28', 0.45, 0, 0, W, H, m / 420, q, 'source-atop'); // rust on the frame
  g.save(); castShape(g, W, H, 0.019 * m); g.clip(); panel(g, W, H, '#f3f2ec', m, q); b?.draw(g, W, H, m, q); if (b) { g.fillStyle = '#151618'; g.fillRect(0, H * b.to, W, 0.007 * m); } wear(g, W, H, m, q, 1.5); g.restore();
}); };
function acorn([main, type, dir, w]: string[], id: string): RoadPicture {
  const caps = main!.length % 2 === 0; return make(id, Number(w) - 0.1, 0.125, 300, true, '#151618', (g, W, H) => { const cap = H * (caps ? 0.7 : 0.76), t = (s: string) => (caps ? s.toUpperCase().replace(/^MC/, 'Mc') : s), f: Face = caps ? { ...BOLD, w: 700, ls: 0.05 } : { ...BOLD, w: 600 }, bits: Bit[] = [{ t: t(main!), f, cap }]; if (type) bits.push({ t: t(type) + (caps ? '.' : ''), f, cap: cap * (caps ? 1 : 0.72) }); if (dir) bits.push({ t: caps ? `${dir}.` : dir, f, cap }); line(g, bits, cap * 0.4, W / 2, H * (caps ? 0.85 : 0.8), W * 0.99, 0.86, '#151618'); });
}

// ---- on the arm of the signal --------------------------------------------------------------------------------------------------------------------
const ARM = FRENCH ? '#0f6a43' : '#1743a8';
const armName = ([main, type, dir, w]: string[], id: string): RoadPicture => make(id, Number(w), 0.33, 230, true, ARM, (g, W, H, m, q) => {
  g.fillStyle = ARM; rr(g, 0, 0, W, H, 0.03 * m); g.fill(); g.strokeStyle = '#f4f6fa'; g.lineWidth = 0.009 * m; rr(g, 0.014 * m, 0.014 * m, W - 0.028 * m, H - 0.028 * m, 0.022 * m); g.stroke();
  const cap = 0.53 * H, small = cap * 0.6, bits: Bit[] = [{ t: main!, f: BOLD, cap }]; if (type) bits.push({ t: type, f: BOLD, cap: small, up: cap - small }); if (dir) bits.push({ t: dir, f: BOLD, cap });
  line(g, bits, cap * 0.32, W / 2, H * (/[gjpqy]/.test(main!) ? 0.735 : 0.765), W - 0.14 * m, 0.9, '#fbfcff'); wear(g, W, H, m, q, 0.7); g.fillStyle = '#9ba3ad'; for (const x of [0.045 * m, W - 0.045 * m]) for (const y of [0.05 * m, H - 0.05 * m]) { g.beginPath(); g.arc(x, y, 0.008 * m, 0, 7); g.fill(); }
});

const PAINT: Record<string, (a: string[], id: string) => RoadPicture> = { plaque: plaqueArt, name, top, zh, digit, cast, acorn, arm: armName, ...TRAFFIC, ...TRANSIT, ...CURB, ...HIGHWAY };
export function roadPicture(id: string): RoadPicture { const [kind, ...a] = id.split('|') as [string, ...string[]], f = PAINT[kind]; if (!f) throw new Error(`no such road sign: ${id}`); return f(a, id); }
