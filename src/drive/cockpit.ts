/**
 * What a driver has around them: dashboard with instruments, screen and vents, steering wheel, pillars, headliner, doors, seats and mirror. The body of a car is drawn from outside only,
 * so from the driver's seat there would be nothing but the road. The same numbers that place seats and dashboard behind the glass (models/vehicles/kit/cabins.ts) place them here,
 * so that whoever gets in finds what could be seen through the window. Metres in the space of the vehicle, which looks along -Z; every face looks inwards.
 */
import { MODELLED } from '../models/vehicles/modelled.ts';
import { Geo, m4, type V3 } from '../core/geo.ts';
import { defineMaterial, Emit } from '../core/materials.ts';
import { type Cabin, type CabinKind, CABINS, WHEEL } from '../models/vehicles/kit/cabins.ts';
import type { Nav } from './navigator.ts';
import { text } from '../models/vehicles/kit/parts.ts';

const mat = (name: string, color: V3, rough: number, more: object = {}): number => defineMaterial(`cockpit.${name}`, { color, rough, noSnow: true, ...more });
export const C = {
  soft: mat('soft', [0.085, 0.087, 0.092], 0.82), hard: mat('hard', [0.15, 0.152, 0.158], 0.7), grey: mat('grey', [0.3, 0.3, 0.305], 0.78), beige: mat('beige', [0.55, 0.49, 0.41], 0.72), cream: mat('cream', [0.8, 0.775, 0.73], 0.55), tan: mat('tan', [0.47, 0.27, 0.14], 0.55), red: mat('red', [0.5, 0.035, 0.035], 0.55),
  cloth: mat('cloth', [0.2, 0.203, 0.212], 0.95), weave: mat('weave', [0.31, 0.312, 0.32], 0.97), black: mat('leather', [0.06, 0.06, 0.064], 0.48), lining: mat('lining', [0.63, 0.62, 0.595], 0.97), dark: mat('lining.dark', [0.11, 0.11, 0.115], 0.97),
  alloy: mat('alloy', [0.62, 0.63, 0.645], 0.34, { metal: 0.85 }), /* (too rough for a mirror: on a wheel that turns, reflections turn into grain) */ satin: mat('satin', [0.5, 0.51, 0.53], 0.64, { metal: 0.35 }), wood: mat('wood', [0.3, 0.17, 0.09], 0.35, { coat: 0.6 }), carbon: mat('carbon', [0.045, 0.047, 0.052], 0.22, { coat: 0.7 }), gloss: mat('gloss', [0.016, 0.016, 0.018], 0.09), gap: mat('gap', [0.012, 0.012, 0.013], 0.95), rim: mat('rim', [0.05, 0.05, 0.053], 0.5), yellow: mat('yellow', [0.88, 0.62, 0.05], 0.45), blue: mat('seat.blue', [0.07, 0.15, 0.33], 0.93),
  glass: mat('mirror', [0.93, 0.94, 0.95], 0.015, { metal: 1 }), face: mat('dial', [0.02, 0.021, 0.024], 0.6), mark: mat('mark', [0.88, 0.89, 0.9], 0.6, { emissive: [0.9, 0.94, 1], emit: 0.5, channel: Emit.Always }), needle: mat('needle', [0.85, 0.12, 0.04], 0.5, { emissive: [1, 0.16, 0.05], emit: 1.1, channel: Emit.Always }), redline: mat('redline', [0.7, 0.05, 0.04], 0.6, { emissive: [1, 0.08, 0.05], emit: 0.5, channel: Emit.Always }),
  map: mat('screen.map', [0.03, 0.055, 0.11], 0.12, { emissive: [0.06, 0.12, 0.25], emit: 0.5, channel: Emit.Always }), street: mat('screen.street', [0.2, 0.27, 0.4], 0.12, { emissive: [0.32, 0.42, 0.62], emit: 0.55, channel: Emit.Always }), route: mat('screen.route', [0.1, 0.45, 0.95], 0.12, { emissive: [0.14, 0.5, 1], emit: 1.1, channel: Emit.Always }), lit: mat('screen.white', [0.8, 0.84, 0.9], 0.12, { emissive: [0.8, 0.88, 1], emit: 0.8, channel: Emit.Always }), park: mat('screen.park', [0.05, 0.16, 0.1], 0.12, { emissive: [0.08, 0.26, 0.16], emit: 0.5, channel: Emit.Always }), digits: mat('digits.red', [0.5, 0.03, 0.02], 0.3, { emissive: [1, 0.09, 0.04], emit: 1.6, channel: Emit.Always }),
} as const;

/** `dials`: round ones with needles, a flat display, or nothing in front of the driver; `screen`: width of the one in the middle; `wheel`: which steering wheel. */
export interface Style { dash: number; door: number; seat: number; panel: number; band: number; roof: number; dials: 'round' | 'flat' | 'none'; screen: number; wheel: WheelKind; extra?: 'meter' | 'laptop' | 'switches' }
export type WheelKind = 'car' | 'sport' | 'plain' | 'big';
export const plain: Style = { dash: C.soft, door: C.hard, seat: C.cloth, panel: C.weave, band: C.alloy, roof: C.lining, dials: 'round', screen: 0.23, wheel: 'car' }, works: Style = { ...plain, dash: C.hard, band: C.hard, seat: C.cloth, panel: C.grey, screen: 0.19, wheel: 'plain' }, electric: Style = { ...plain, seat: C.cream, panel: C.cream, door: C.soft, band: C.wood, dials: 'none', screen: 0.37, wheel: 'sport' };
export const STYLES: Partial<Record<CabinKind, Style>> = {
  sedan: { ...plain, screen: 0.24 }, taxi: { ...plain, screen: 0.2, panel: C.cloth, extra: 'meter' }, hatch: { ...plain, band: C.gloss, panel: C.cloth, screen: 0.2 }, tallhatch: { ...plain, band: C.grey, screen: 0.2 }, tallhatch_clad: { ...plain, band: C.grey, screen: 0.2 }, suv: { ...plain, seat: C.beige, panel: C.beige, door: C.beige, band: C.wood, screen: 0.28 },
  police: { ...works, dash: C.soft, seat: C.black, panel: C.cloth, extra: 'laptop' }, pickup: { ...plain, seat: C.grey, panel: C.weave, door: C.grey, band: C.alloy, screen: 0.26, wheel: 'plain' }, van: works, boxtruck: { ...works, wheel: 'big' }, ambulance: { ...works, extra: 'switches' }, fireengine: { ...works, dash: C.soft, seat: C.black, panel: C.black, wheel: 'big', extra: 'switches' },
  electric, crossover: { ...electric, seat: C.black, panel: C.black, band: C.alloy, dials: 'flat', screen: 0.32 }, fastback: { ...plain, dash: C.black, door: C.black, seat: C.black, panel: C.black, band: C.alloy, roof: C.dark, dials: 'flat', screen: 0.28, wheel: 'sport' }, wagon: { ...plain, dash: C.black, door: C.black, seat: C.black, panel: C.black, band: C.carbon, screen: 0.3, dials: 'flat' },
  supercar: { ...plain, dash: C.black, door: C.black, seat: C.black, panel: C.red, band: C.carbon, roof: C.dark, dials: 'flat', screen: 0.17, wheel: 'sport' }, supergt: { ...plain, dash: C.black, door: C.tan, seat: C.tan, panel: C.tan, band: C.carbon, roof: C.dark, screen: 0.21, wheel: 'sport' }, chauffeur: { ...plain, seat: C.black, panel: C.black, door: C.soft, band: C.wood, roof: C.dark, screen: 0.34 },
};
export const COCKPITS = Object.keys(CABINS).filter((k) => k in STYLES || k === 'bus') as CabinKind[];
export const wheelOf = (kind: CabinKind): WheelKind => STYLES[kind]?.wheel ?? 'big';

export const mix = (a: number, b: number, t: number): number => a + (b - a) * t, sat = (t: number): number => Math.max(0, Math.min(1, t)), smooth = (a: number, b: number, x: number): number => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const at = (x: number, y: number, z: number, pitch = 0, yaw = 0): number[] => m4.mul(m4.translate(x, y, z), m4.mul(m4.rotY(yaw), m4.rotX(pitch)));
/** Where the hub of the steering wheel is, and how large it is. */
export function hubOf(c: Cabin): { at: V3; size: number } { return { at: [-c.hip[0], c.hip[1] + WHEEL.hub[0], c.hip[2] + WHEEL.hub[1]], size: c.hall?.[3] || 1 }; }
/** Radians by which the plane of the steering wheel, and that of the dials, is raised from lying flat. */ export const RAKE = Math.acos(WHEEL.tilt[0]), DIAL = 1.29;
/** The middles of the dials, or null: revolutions, speed. */
export function dialsOf(kind: CabinKind): V3[] | null { const c = CABINS[kind] as Cabin, s = STYLES[kind]; if (kind === 'bus') { const p = busDash(c); return [[-c.hip[0] - 0.09, p.y, p.z], [-c.hip[0] + 0.09, p.y, p.z]]; } if (s?.dials !== 'round') return null; const p = cluster(c); return [[-c.hip[0] - 0.083, p.y, p.z], [-c.hip[0] + 0.083, p.y, p.z]]; }
const cluster = (c: Cabin): { y: number; z: number } => ({ y: c.screen[2] - 0.03, z: c.screen[3] + 0.012 }), busDash = (c: Cabin): { y: number; z: number } => ({ y: c.screen[2] + 0.03, z: c.screen[3] - 0.03 });
/** Radians a needle turns from its lowest mark to its highest, and where it rests (to the left, as seen by the driver). */ export const SWEEP = 4.1, REST = 2.05;

/** A flat thing that looks at the driver, to be drawn on: `u` to the right, `v` upwards, metres from its middle. */
export function board(g: Geo, m: number[], u0: number, v0: number, u1: number, v1: number, material: number, lift = 0): void { const p = (u: number, v: number): V3 => m4.point(m, [u, v, lift]); g.use(material).quad(p(u0, v0), p(u1, v0), p(u1, v1), p(u0, v1)); }
export function strip(g: Geo, m: number[], u0: number, v0: number, u1: number, v1: number, w: number, material: number, lift: number): void { const l = Math.hypot(u1 - u0, v1 - v0) || 1, x = (-(v1 - v0) / l) * (w / 2), y = ((u1 - u0) / l) * (w / 2), p = (u: number, v: number): V3 => m4.point(m, [u, v, lift]); g.use(material).quad(p(u0 - x, v0 - y), p(u1 - x, v1 - y), p(u1 + x, v1 + y), p(u0 + x, v0 + y)); }
export const block = (g: Geo, m: number[], sx: number, sy: number, sz: number, b: number, material: number): void => { g.append(new Geo().use(material).bevelBox(0, 0, 0, sx, sy, sz, b).smooth(60), m); };

/** Marks around a dial, thicker ones at every third; the last ones red on the side of the revolutions. */
export function dial(g: Geo, c: V3, r: number, revs: boolean): void {
  const m = at(c[0], c[1], c[2], DIAL - Math.PI / 2), n = 24; g.use(C.face).append(new Geo().use(C.face).disc([0, 0, 0], [0, 0, 1], r * 1.12, 40), m); g.append(new Geo().use(C.alloy).tube(Array.from({ length: 41 }, (_, i): V3 => [Math.cos((i / 40) * 2 * Math.PI) * r * 1.13, Math.sin((i / 40) * 2 * Math.PI) * r * 1.13, 0.001]), 0.0016, 6, false), m);
  for (let i = 0; i <= n; i++) { const a = Math.PI / 2 + REST - (SWEEP * i) / n, big = i % 3 === 0, r0 = r * (big ? 0.8 : 0.89); strip(g, m, Math.cos(a) * r0, Math.sin(a) * r0, Math.cos(a) * r, Math.sin(a) * r, big ? 0.0017 : 0.0009, revs && i > n * 0.82 ? C.redline : C.mark, 0.0008); }
}
/** The map in the middle: streets, a park, the way, where one is; a bar with buttons below. */
export function screen(g: Geo, m: number[], w: number, h: number): void {
  block(g, m4.mul(m, m4.translate(0, 0, -0.009)), w + 0.016, h + 0.016, 0.016, 0.006, C.gloss); const x = w / 2, y = h / 2, low = -y + h * 0.13; board(g, m, -x, low, x, y, C.map, 0.0004); board(g, m, x * 0.1, mix(low, y, 0.55), x * 0.62, mix(low, y, 0.9), C.park, 0.0006);
  for (const t of [0.14, 0.38, 0.55, 0.92]) strip(g, m, -x, mix(low, y, t) - 0.004, x, mix(low, y, t) + 0.004, h * (t === 0.38 ? 0.035 : 0.016), C.street, 0.0008); for (const t of [-0.74, -0.4, 0.06, 0.66]) strip(g, m, x * t, low, x * t - 0.005, y, h * (t === 0.06 ? 0.035 : 0.016), C.street, 0.0008);
  strip(g, m, x * 0.057, low, x * 0.05, mix(low, y, 0.38), h * 0.036, C.route, 0.001); strip(g, m, x * 0.05, mix(low, y, 0.38), x * 0.665, mix(low, y, 0.38) + 0.003, h * 0.036, C.route, 0.001); { const u = x * 0.055, v = mix(low, y, 0.2), s = h * 0.055, p = (a: number, b: number): V3 => m4.point(m, [u + a * s, v + b * s, 0.0014]); g.use(C.lit).face3(p(-0.7, -0.8), p(0, -0.4), p(0, 1)).face3(p(0.7, -0.8), p(0, 1), p(0, -0.4)); }
  for (let i = 0; i < 6; i++) { const u = mix(-x, x, (i + 0.5) / 6), s = h * 0.026; board(g, m, u - s, -y + h * 0.065 - s, u + s, -y + h * 0.065 + s, i === 2 ? C.route : C.street, 0.0006); }
}
export function vent(g: Geo, m: number[], w: number, h: number): void { board(g, m, -w / 2, -h / 2, w / 2, h / 2, C.gap, 0.001); for (let i = 0; i < 4; i++) block(g, m4.mul(m, at(0, mix(-h / 2, h / 2, (i + 0.5) / 4), 0.005, 0.35)), w, h * 0.055, 0.012, 0.001, C.hard); for (const s of [-1, 1]) { block(g, m4.mul(m, m4.translate(0, (s * h) / 2, 0.003)), w + 0.012, 0.005, 0.012, 0.002, C.alloy); block(g, m4.mul(m, m4.translate((s * w) / 2, 0, 0.003)), 0.005, h, 0.012, 0.002, C.alloy); } }
/** A seat around the hips at `p`; the driver's own ends below the eyes, or nobody could look back over it. */
export function seat(g: Geo, p: V3, w: number, s: Style, back = 1): void {
  const lean = -0.331, m = m4.mul(m4.translate(...p), m4.rotX(-lean)), put = (y: number, z: number, sx: number, sy: number, sz: number, b: number, material: number): void => block(g, m4.mul(m, m4.translate(0, y, z)), sx, sy, sz, b, material);
  block(g, at(p[0], p[1] - 0.2, p[2] - 0.17, 0.09), w, 0.16, 0.6, 0.05, s.seat); block(g, at(p[0], p[1] - 0.122, p[2] - 0.18, 0.09), w * 0.6, 0.02, 0.5, 0.009, s.panel); const top = back < 1 ? 0.42 : 0.6; put(top / 2 - 0.02, 0.225, w * 0.95, top, 0.11, 0.045, s.seat); put(top / 2, 0.168, w * 0.56, top * 0.86, 0.02, 0.009, s.panel); if (back >= 1) { put(0.705, 0.15, 0.26, 0.17, 0.09, 0.035, s.seat); for (const x of [-0.05, 0.05]) put(0.61, 0.16, 0.012, 0.09, 0.012, 0.004, C.alloy); }
}

export function cockpit(kind: CabinKind): Geo { const c = CABINS[kind] as Cabin; return kind === 'bus' ? bus(c) : car(c, STYLES[kind] ?? plain, kind); }

/** The screen in the middle: a wide one stands on the dashboard, a small one is let into it. */
function middle(c: Cabin, s: Style): { m: number[]; w: number; h: number; high: number } { const [, , dy, dz] = c.screen, w = s.screen, h = s.dials === 'none' ? w * 0.6 : w * 0.58, high = s.dials === 'none' ? dy - 0.01 : w > 0.22 ? dy + 0.012 : dy - 0.075; return { m: at(0, high, dz + (high > dy - 0.05 ? 0.034 : 0.05) + Math.max(0, h - 0.14) * 0.45, -0.16, -0.09), w, h, high }; }
/** Where the map is, on that screen. */
export function navOf(kind: CabinKind): Nav | null { const s = STYLES[kind]; if (!s || s.screen <= 0) return null; const { m, w, h } = middle(CABINS[kind] as Cabin, s), low = h * 0.13; return { m: m4.mul(m, m4.translate(0, low / 2, 0)), w, h: h - low, span: 170 + w * 260 }; }

function car(c: Cabin, s: Style, kind: CabinKind): Geo {
  const g = new Geo(), [hx, hy, hz, rear] = c.hip, [W, nar, sill, H] = c.shell, [zs, slope, dy, dz] = c.screen, [zt, ts] = c.tail, zB = c.tail[2] > zt ? Math.min(c.hip[2] + 0.33, zt - 0.05) : c.tail[2], zC = c.tail[3] > zt ? zt - 0.2 : c.tail[3], low = c.more[0], floor = Math.max(0.12, hy - 0.34), seats = rear > 0, end = zt, eyeY = Math.min(hy + 0.665, H - 0.07), eyeZ = hz + 0.02;
  const hw = (y: number): number => W - nar * Math.max(0, y - sill), pane = (y: number): number => zs + slope * (y - dy), rearPane = (y: number): number => zt + ts * (y - sill), top = c.back ?? H, roof = (z: number): number => mix(H, Math.min(H, top), smooth(hz + 0.15, hz + rear, z)) - (rear ? 0.1 * smooth(hz + rear + 0.1, zt, z) : 0);
  const wide = Math.min(0.62, dz - zs), X = hw(dy) + 0.035;
  { // dashboard: from the knees up, over its edge and forward to the windscreen
    const cols = 40, rows: V3[][] = [], R: readonly [number, number][] = [[-0.52, -0.3], [-0.4, -0.15], [-0.27, -0.045], [-0.208, -0.022], [-0.2, -0.02], [-0.138, -0.012], [-0.13, -0.002], [-0.055, 0.012], [-0.02, 0.004], [-0.002, -0.026], [0.012, -0.03 - wide * 0.2], [0.013, -wide * 0.55], [-0.002, -wide + 0.015], [-0.045, -wide - 0.05], [-0.26, -wide - 0.38]];
    for (const [y, z] of R) rows.push(Array.from({ length: cols + 1 }, (_, i): V3 => { const x = mix(-X, X, i / cols), mid = smooth(0.2, 0.13, Math.abs(x)) * smooth(-0.6, -0.28, y) * smooth(0, -0.1, y), out = 0.05 * Math.pow(Math.abs(x) / X, 4) * smooth(-0.45, -0.1, z), door = z < -wide + 0.03 ? 0.05 * Math.pow(Math.abs(x) / X, 3) : 0; return [x, dy + y, dz + z + mid * 0.045 + out + door]; }));
    g.loft(rows, { mat: (_, j) => (j === 4 ? s.band : j > 12 ? C.gap : j < 3 ? (s.dash === C.soft ? C.hard : s.dash) : s.dash) });
  }
  { // vents, screen, switches
    const y = dy - 0.09; for (const x of [-X + 0.12, X - 0.12]) vent(g, at(x, y, dz + 0.022, -0.1), 0.12, 0.056); const { m, w, h, high } = middle(c, s);
    if (h > 0) screen(g, m, w, h); /* (a tall one stands clear of the dashboard) */ if (s.dials !== 'none') { const v = high - h / 2 - 0.035; for (const x of [-0.068, 0.068]) vent(g, at(x, v, dz + 0.047, 0.05), 0.11, 0.036); }
    for (const x of [-0.075, 0, 0.075]) { const m = at(x, dy - 0.245, dz + 0.012, 0.35); if (x) g.append(new Geo().use(C.alloy).cylinder([0, 0, -0.01], [0, 0, 0.018], 0.019, 0.017, 20), m); else for (let i = -1; i < 2; i++) block(g, m4.mul(m, m4.translate(i * 0.022, 0, 0.002)), 0.018, 0.012, 0.01, 0.003, C.gloss); }
  }
  if (s.dials !== 'none') { // the hood over the instruments
    const q = cluster(c), n = 18, arch = (z: number, r: number, k: number): V3[] => Array.from({ length: n + 1 }, (_, i): V3 => { const a = Math.PI * (1 - i / n), e = Math.sin(a); return [-hx + 0.186 * r * Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), 0.55), q.y - 0.06 + (0.135 * r + (r - 1) * 0.02) * Math.pow(e, 0.55) * k, z]; });
    g.use(s.dash).loft([arch(q.z + 0.052, 1, 1), arch(q.z - 0.02, 1.03, 1), arch(q.z - 0.15, 1.02, 0.72)]); g.loft([arch(q.z + 0.052, 0.95, 1), arch(q.z + 0.052, 1, 1)]); g.use(C.gap).loft([arch(q.z - 0.034, 0.95, 1), arch(q.z + 0.052, 0.95, 1)]); const m = at(-hx, q.y, q.z - 0.004, DIAL - Math.PI / 2), rim = arch(q.z - 0.033, 0.95, 1); g.use(C.face); for (let i = 0; i < n; i++) g.face3([-hx, q.y - 0.06, q.z - 0.033], rim[i + 1]!, rim[i]!);
    if (s.dials === 'round') { for (const x of [-0.083, 0.083]) dial(g, [-hx + x, q.y, q.z], 0.052, x < 0); board(g, m, -0.016, -0.03, 0.016, 0.028, C.map, 0.004); for (let i = 0; i < 3; i++) board(g, m, -0.011, 0.012 - i * 0.014, 0.011 - i * 0.005, 0.016 - i * 0.014, C.mark, 0.0045); }
    else { board(g, m, -0.15, -0.04, 0.15, 0.052, C.map, 0.004); for (const x of [-0.1, 0.1]) for (let i = 0; i < 15; i++) { const a = Math.PI * (1.2 - (1.4 * i) / 14); strip(g, m, x + Math.cos(a) * 0.028, 0.004 + Math.sin(a) * 0.028, x + Math.cos(a) * 0.035, 0.004 + Math.sin(a) * 0.035, 0.0022, i > 11 && x < 0 ? C.redline : i < 7 ? C.route : C.street, 0.0046); } strip(g, m, 0, -0.035, 0, 0.02, 0.018, C.street, 0.0046); strip(g, m, 0, -0.035, 0, -0.01, 0.007, C.route, 0.005); }
  }
  { // steering column with its stalks
    const h = hubOf(c), k = h.size, m = at(...h.at, RAKE - Math.PI / 2); block(g, m4.mul(m, m4.translate(0, -0.004, -0.115 * k)), 0.1, 0.095, 0.15, 0.03, C.soft); for (const x of [-1, 1]) { g.append(new Geo().use(C.soft).tube([[x * 0.04, 0.012, -0.055 * k], [x * 0.1, 0.018, -0.05 * k], [x * 0.165, 0.03, -0.045 * k]], (t) => mix(0.0065, 0.0095, t), 10), m); g.append(new Geo().use(C.mark).box(x * 0.15, 0.036, -0.035 * k, 0.012, 0.002, 0.001), m); }
  }
  for (const side of [-1, 1]) { // doors, pillars
    const z0 = pane(dy) - 0.06, z1 = seats ? zC + 0.5 : low < 5 ? hz + 0.75 : zt, n = 14, arm = Math.min(hy + 0.2, sill - 0.12), P: readonly [number, number][] = [[floor, -0.03], [arm - 0.09, -0.035], [arm - 0.05, -0.055], [arm - 0.035, -0.115], [arm + 0.005, -0.125], [arm + 0.012, -0.1], [arm + 0.02, -0.05], [sill - 0.045, -0.045], [sill - 0.012, -0.035], [sill, -0.012], [sill + 0.004, 0.06]];
    g.loft(P.map(([y, x]) => Array.from({ length: n + 1 }, (_, i): V3 => { const t = side < 0 ? 1 - i / n : i / n, z = mix(z0, z1, t), rest = x < -0.05 ? smooth(dz - 0.06, dz + 0.1, z) * (seats ? 1 - 0.75 * smooth(0.04, 0, Math.abs(z - zB - 0.05)) : 1) : 1; return [side * (hw(y) + (x < -0.05 ? mix(-0.045, x, rest) : x)), y, z]; })), { mat: (_, j) => (j === 6 ? s.band : j >= 3 && j <= 5 ? s.panel === C.weave ? C.soft : s.seat : j > 6 ? s.dash : s.door) });
    { const m = at(side * (hw(arm + 0.07) - 0.052), arm + 0.075, dz + 0.17, 0, side < 0 ? Math.PI / 2 : -Math.PI / 2); block(g, m, 0.11, 0.022, 0.012, 0.005, C.alloy); for (let i = 0; i < 2; i++) block(g, at(side * (hw(arm) - 0.095), arm + 0.012, dz + 0.24 + i * 0.05, 0.1), 0.02, 0.012, 0.032, 0.004, C.gloss); }
    const thin = kind === 'supercar' || kind === 'supergt' ? 0.026 : 0.03, foot: V3 = [side * (hw(dy) + 0.012), dy - 0.03, pane(dy - 0.03) + 0.055], up = H - 0.045, head: V3 = [side * (hw(up) - 0.012), up, pane(up) + 0.03]; if (!(kind in MODELLED)) /* (those are lined with their own pillars) */ g.use(s.roof).tube([foot, [mix(foot[0], head[0], 0.5) + side * 0.012, mix(foot[1], head[1], 0.5) + 0.006, mix(foot[2], head[2], 0.5)], head], (t) => mix(thin * 1.15, thin * 0.85, t), 14);
    const post = (z: number, w: number, y0: number, material: number): void => { const ring = (y: number, zz: number): V3[] => ([[0.02, -w / 2], [-0.03, -w * 0.42], [-0.045, -w * 0.25], [-0.045, w * 0.25], [-0.03, w * 0.42], [0.02, w / 2]] as const).map(([x, q]): V3 => [side * (hw(y) + x), y, zz + q]), rows = [y0, sill, mix(sill, roof(z), 0.5), roof(z) - 0.03].map((y) => ring(y, z + 0.06 * Math.max(0, y - sill))); g.use(material).loft(rows, { closed: true, flip: side > 0 }); };
    post(zB, 0.13, seats ? arm - 0.02 : sill, s.roof); if (seats) { post(zC + 0.03, 0.1, sill, s.roof); { const m = at(side * (hw(sill + 0.2) - 0.048), sill + 0.12, zB, 0, side < 0 ? Math.PI / 2 : -Math.PI / 2); block(g, m, 0.045, 0.34, 0.004, 0.001, C.black); block(g, m4.mul(m, m4.translate(0, 0.17, 0.004)), 0.05, 0.05, 0.02, 0.008, C.hard); } }
    if (seats || low < 5) { // from the last pillar to the rear window
      const from = seats ? zC + 0.05 : zB + 0.1, Y = [sill - 0.35, sill, mix(sill, top - 0.09, 0.5), top - 0.06], cols = [0, 0.5, 1]; g.use(s.roof).loft(Y.map((y) => { const to = Math.max(from + 0.1, rearPane(Math.max(y, sill)) + 0.02), line = cols.map((t): V3 => [side * (hw(y) - 0.02), y, mix(from, to, t)]); return side < 0 ? line.reverse() : line; }));
    }
  }
  { // headliner, visors, lamp
    const z0 = pane(H - 0.03) - 0.01, z1 = seats || low < 5 ? rearPane(top - 0.05) : zt, n = 10, across: readonly [number, number][] = [[0, -0.1], [0.012, -0.055], [0.04, -0.022], [0.09, -0.006], [0.2, 0], [0.5, 0.004], [0.8, 0.005]]; const rows: V3[][] = []; for (let j = 0; j <= n; j++) { const z = mix(z0, z1, j / n), h = roof(z) - 0.02 * smooth(0.12, 0, z - z0), w = hw(h - 0.1) + 0.012, half = across.map(([t, d]): V3 => [-w * (1 - t), h + d, z]); rows.push([...half, ...half.map(([x, y, q]): V3 => [-x, y, q]).reverse()]); }
    g.use(s.roof).loft(rows); for (const x of [-hx - 0.01, hx + 0.01]) block(g, at(x, H - 0.026, z0 + 0.105, 0.1), 0.34, 0.014, 0.15, 0.006, s.roof); block(g, at(0, H - 0.012, z0 + 0.17), 0.16, 0.022, 0.09, 0.008, s.roof === C.dark ? C.soft : C.grey);
  }
  if (low < 5) { // the mirror shows what is behind the rear window
    const y = H - 0.085, m: V3 = [0, y, pane(y) + 0.13], e = [-hx - m[0], eyeY - m[1], eyeZ - m[2]], l = Math.hypot(e[0]!, e[1]!, e[2]!), n = [e[0]! / l, e[1]! / l - 0.02, e[2]! / l + 1], yaw = Math.atan2(n[0]!, n[2]!), pitch = -Math.atan2(n[1]!, Math.hypot(n[0]!, n[2]!)), M = at(...m, pitch, yaw); block(g, m4.mul(M, m4.translate(0, 0, -0.013)), 0.245, 0.074, 0.026, 0.011, C.gloss); board(g, M, -0.113, -0.029, 0.113, 0.029, C.glass, 0.0012); g.use(C.soft).tube([[0, y + 0.02, m[2] - 0.03], [0, H - 0.01, pane(H - 0.02) + 0.05]], 0.011, 8);
  }
  seat(g, [-hx, hy, hz], 0.48, s, 0); seat(g, [hx, hy, hz], 0.48, s); const deck = low < 5 ? low - 0.05 : 0;
  if (seats) { const y = hy + c.more[1], z = hz + rear; const w = (W - 0.1) * 0.78, x0 = W - 0.07 - w / 2, mid = 2 * (x0 - w / 2) + 0.03; for (const x of [-x0, x0]) seat(g, [x, y, z], w, s); seat(g, [0, y, z + 0.015], mid, { ...s, panel: s.seat }, 0); }
  if (deck) { const z0 = seats ? hz + rear + 0.38 : hz + 0.42, z1 = rearPane(low) + 0.04, w = hw(sill); g.use(C.dark); g.quad([-w, deck, z1], [w, deck, z1], [w, deck, z0], [-w, deck, z0]); g.quad([-w, deck, z1], [-w, low, z1 - 0.02], [w, low, z1 - 0.02], [w, deck, z1]); if (!seats) g.quad([w, floor, z0], [-w, floor, z0], [-w, deck, z0], [w, deck, z0]); else g.quad([w, floor, z0 + 0.02], [-w, floor, z0 + 0.02], [-w, deck, z0 + 0.02], [w, deck, z0 + 0.02]); }
  else { const w = W + 0.02; g.use(kind === 'supercar' ? C.black : C.grey).quad([w, floor, end], [-w, floor, end], [-w, H, end], [w, H, end]); if (kind !== 'supercar') for (let i = -2; i <= 2; i++) block(g, at(i * 0.32, mix(floor, H, 0.55), end - 0.012), 0.03, H - floor - 0.3, 0.02, 0.008, C.grey); }
  g.use(C.dark).quad([-W - 0.05, floor, zt], [W + 0.05, floor, zt], [W + 0.05, floor, zs - 0.1], [-W - 0.05, floor, zs - 0.1]);
  g.use(C.gap).quad([-W - 0.05, floor, zs - 0.08], [W + 0.05, floor, zs - 0.08], [W + 0.05, dy - 0.04, zs - 0.08], [-W - 0.05, dy - 0.04, zs - 0.08]);
  { // between the seats
    const wideOne = Math.min(0.24, 2 * hx - 0.5), y = hy - 0.02, z0 = dz - 0.1, z1 = hz + (seats ? 0.3 : 0.16); block(g, at(0, (y + floor) / 2 - 0.02, (z0 + z1) / 2), wideOne, y - floor, z1 - z0, 0.02, C.hard); block(g, at(0, y + 0.03, hz + 0.08), wideOne * 0.92, 0.06, 0.32, 0.022, s.seat); board(g, m4.mul(at(0, y - 0.018, dz + 0.17), m4.rotX(-Math.PI / 2)), -wideOne * 0.4, -0.14, wideOne * 0.4, 0.14, s.band, 0.001);
    const m = at(-0.015, y, dz + 0.16, -0.12); if (s.dials !== 'none') { g.append(new Geo().use(C.soft).cylinder([0, -0.02, 0], [0, 0.055, 0], 0.028, 0.013, 14), m); block(g, m4.mul(m, m4.translate(0, 0.078, 0)), 0.042, 0.055, 0.052, 0.017, C.black); } g.use(C.gap).append(new Geo().use(C.gap).disc([0.035, 0.003, 0], [0, 1, 0], 0.036, 20), at(0, y - 0.018, dz + 0.27));
  }
  if (s.extra === 'meter') { const m = at(0.02, dy + 0.105, dz - 0.05, -0.2, -0.2); block(g, m4.mul(m, m4.translate(0, 0, -0.02)), 0.15, 0.05, 0.04, 0.008, C.gloss); seven(g, m, [1, 2, 7, 5], 0.02, C.digits); }
  if (s.extra === 'laptop') { const y = hy + 0.2, z = dz + 0.28; block(g, at(0.06, y, z, 0.12, -0.4), 0.3, 0.022, 0.22, 0.008, C.soft); const m = at(0.1, y + 0.125, z - 0.115, -0.3, -0.4); block(g, m4.mul(m, m4.translate(0, 0, -0.009)), 0.3, 0.21, 0.016, 0.006, C.soft); board(g, m, -0.135, -0.09, 0.135, 0.09, C.map, 0.0006); for (let i = 0; i < 6; i++) board(g, m, -0.12, 0.06 - i * 0.024, [0.05, 0.11, 0.02, 0.09, 0.07, -0.03][i]!, 0.069 - i * 0.024, i ? C.street : C.lit, 0.001); block(g, at(0.05, (y + hy) / 2 - 0.05, z + 0.02), 0.05, y - hy + 0.1, 0.05, 0.01, C.gap); }
  if (s.extra === 'switches') { const m = at(0, H - 0.075, pane(H - 0.075) + 0.2, 0.5); block(g, m4.mul(m, m4.translate(0, 0, -0.03)), 0.42, 0.09, 0.05, 0.012, C.soft); for (let i = 0; i < 10; i++) board(g, m, -0.185 + i * 0.038, -0.02, -0.157 + i * 0.038, 0.02, i < 2 ? C.redline : i < 5 ? C.street : C.gloss, -0.003); }
  return g;
}

/** Numbers as on a taxi meter, from the right. */
export function seven(g: Geo, m: number[], digits: number[], h: number, material: number): void { const S = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f], w = h * 0.55, t = h * 0.13; digits.forEach((d, i) => { const u = (i - (digits.length - 1) / 2) * (w + h * 0.35), b = S[d]!, a = h / 2, seg: readonly (readonly [number, number, number, number])[] = [[-w / 2, a, w / 2, a], [w / 2, a, w / 2, 0], [w / 2, 0, w / 2, -a], [-w / 2, -a, w / 2, -a], [-w / 2, 0, -w / 2, -a], [-w / 2, a, -w / 2, 0], [-w / 2, 0, w / 2, 0]]; seg.forEach(([x0, y0, x1, y1], k) => { if (b >> k & 1) strip(g, m, u + x0, y0, u + x1, y1, t, material, 0.0012); }); }); }

/** Where the driver of a bus works, and the room behind. */
function bus(c: Cabin): Geo {
  const g = new Geo(), [hx, hy, hz] = c.hip, [W, , sill, H] = c.shell, [zs, slope, dy, dz] = c.screen, floor = c.hall![2], zEnd = c.tail[0], pane = (y: number): number => zs + slope * (y - dy), s: Style = { ...works, seat: C.blue, panel: C.blue };
  block(g, at(-0.56, (dy + floor) / 2, dz - 0.3), 1.42, dy - floor, 0.56, 0.05, C.hard); { const q = busDash(c), n = 16, arch = (z: number, r: number): V3[] => Array.from({ length: n + 1 }, (_, i): V3 => { const a = Math.PI * (1 - i / n); return [-hx + 0.24 * r * Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), 0.5), q.y - 0.09 + 0.175 * r * Math.pow(Math.sin(a), 0.5), z]; }); g.use(C.soft).loft([arch(q.z + 0.05, 1), arch(q.z - 0.2, 1)]); g.loft([arch(q.z + 0.05, 0.95), arch(q.z + 0.05, 1)]); g.use(C.gap).loft([arch(q.z - 0.034, 0.95), arch(q.z + 0.05, 0.95)]); { const rim = arch(q.z - 0.033, 0.95); g.use(C.face); for (let i = 0; i < n; i++) g.face3([-hx, q.y - 0.09, q.z - 0.033], rim[i + 1]!, rim[i]!); } for (const x of [-0.09, 0.09]) dial(g, [-hx + x, q.y, q.z], 0.06, x < 0); }
  for (const [x, yaw] of [[-hx - 0.36, 0.5], [-hx + 0.38, -0.5]] as const) { const m = at(x, dy + 0.03, dz - 0.12, -0.5, yaw); block(g, m4.mul(m, m4.translate(0, 0, -0.03)), 0.24, 0.2, 0.05, 0.015, C.soft); for (let i = 0; i < 12; i++) block(g, m4.mul(m, m4.translate(-0.075 + (i % 4) * 0.05, 0.055 - Math.floor(i / 4) * 0.05, 0)), 0.03, 0.022, 0.014, 0.004, i === 1 || i === 6 ? C.redline : i % 3 ? C.gloss : C.grey); }
  { const h = hubOf(c), m = at(...h.at, RAKE - Math.PI / 2); g.append(new Geo().use(C.soft).tube([[0, 0, -0.03], [0, -0.05, -0.2], [0, -0.2, -0.45]], 0.045, 14), m); }
  block(g, at(-0.72, (floor + hy - 0.42) / 2, hz + 0.05), 0.96, hy - 0.42 - floor, 1.2, 0.03, C.gap); seat(g, [-hx, hy, hz], 0.5, s, 0); block(g, at(-hx, hy - 0.35, hz - 0.1), 0.26, 0.24, 0.3, 0.03, C.gap);
  { const m = at(-0.02, floor + 0.95, hz - 0.2); block(g, at(-0.02, floor + 0.44, hz - 0.2), 0.2, 0.88, 0.26, 0.03, C.alloy); block(g, m4.mul(m, m4.translate(0, 0.02, 0)), 0.17, 0.16, 0.2, 0.025, C.grey); board(g, m4.mul(m, at(0.03, 0.04, 0.102)), -0.05, -0.035, 0.05, 0.035, C.map); }
  for (const side of [-1, 1]) {
    const face = (y0: number, y1: number, z0: number, z1: number, x: number, material: number): void => { g.use(material); if (side < 0) g.quad([-x, y0, z1], [-x, y0, z0], [-x, y1, z0], [-x, y1, z1]); else g.quad([x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0]); }; const door = side > 0; if (door) { face(floor, H, -4.72, zEnd, W - 0.03, C.lining); } // (cut open below)
    const post = (z: number, w: number, y0 = floor): void => block(g, at(side * (W - 0.02), (y0 + H) / 2, z), 0.07, H - y0, w, 0.02, C.dark); post(zs + 0.1, 0.12); post(-4.62, 0.12); if (door) { post(-5.22, 0.07); for (const z of [-5.76, -5.28, -5.16, -4.72]) g.use(C.yellow).tube([[W - 0.12, floor + 0.7, z], [W - 0.12, floor + 1.5, z]], 0.016, 10); } else { face(floor, sill - 0.12, zs, -4.6, W - 0.02, C.grey); g.use(C.soft); block(g, at(-W + 0.03, sill - 0.11, -5.2), 0.08, 0.03, 1.2, 0.01, C.soft); face(floor, sill, -4.6, zEnd, W - 0.03, C.lining); face(2.36, H, zs, zEnd, W - 0.03, C.lining); }
  }
  // the long side windows: a wall with openings is what stays between them
  { const top = 2.36; for (const side of [-1, 1]) for (let z = -4.4; z < zEnd; z += 1.4) block(g, at(side * (W - 0.02), (sill + top) / 2, z), 0.05, top - sill, 0.1, 0.015, C.dark); }
  g.use(C.lining).quad([-W, H, zs], [W, H, zs], [W, H, zEnd], [-W, H, zEnd]); block(g, at(0, H - 0.12, pane(H - 0.12) + 0.12), 2 * W - 0.05, 0.24, 0.2, 0.03, C.grey); g.use(C.soft).quad([-W, floor, zEnd], [W, floor, zEnd], [W, floor, zs], [-W, floor, zs]); g.use(C.grey).quad([W, floor, zEnd], [-W, floor, zEnd], [-W, H, zEnd], [W, H, zEnd]);
  block(g, at(-0.72, floor + 0.62, hz + 0.62), 0.94, 1.24, 0.03, 0.01, C.grey); for (let z = -3.3; z < zEnd - 0.4; z += c.hall![0]) for (const x of [-0.79, 0.79]) { if (x > 0 && z > 0.3 && z < 2.6) continue; const y = floor + 0.44 + (z > 2.4 ? 0.28 : 0); block(g, at(x, y, z), 0.8, 0.06, 0.42, 0.02, C.blue); block(g, at(x, y + 0.34, z + 0.24, 0.14), 0.8, 0.62, 0.06, 0.025, C.blue); g.use(C.yellow).tube([[x * 0.5, y + 0.6, z + 0.27], [x * 0.5, H, z + 0.27]], 0.016, 8); }
  for (const x of [-0.42, 0.42]) g.use(C.yellow).tube([[x, H - 0.3, -4.1], [x, H - 0.3, zEnd - 0.3]], 0.016, 8); return g;
}

/** A steering wheel lying flat, its top towards -Z, on a part that turns with the front wheels of the car. */
export function steeringWheel(kind: WheelKind): Geo {
  const g = new Geo(), r = WHEEL.radius, big = kind === 'big', sport = kind === 'sport', thick = big ? 0.0125 : sport ? 0.0165 : 0.015, n = 72, path: V3[] = []; for (let i = 0; i <= n; i++) { const a = (i / n) * 2 * Math.PI, z = Math.sin(a) * r; path.push([Math.cos(a) * r, 0, sport ? Math.min(z, r * 0.8 + (z - r * 0.8) * 0.12) : z]); }
  g.beginPart({ kind: 'steer', pivot: [0, 0, 0], radius: 1e6 }); g.use(C.rim).tube(path, thick, 14, false); const b = (x: number, y: number, z: number, sx: number, sy: number, sz: number, bevel: number, material: number, yaw = 0): void => block(g, at(x, y, z, 0, yaw), sx, sy, sz, bevel, material);
  if (big) { for (const a of [0.35, Math.PI - 0.35, Math.PI * 1.25, Math.PI * 1.75]) { const x = Math.cos(a), z = Math.sin(a); g.use(C.soft).tube([[x * 0.03, -0.03, z * 0.03], [x * 0.1, -0.022, z * 0.1], [x * r, 0, z * r]], (t) => mix(0.016, 0.01, t), 10); } g.use(C.soft).cylinder([0, -0.05, 0], [0, -0.008, 0], 0.062, 0.055, 28); g.use(C.hard).cylinder([0, -0.01, 0], [0, -0.002, 0], 0.036, 0.034, 24); g.endPart(); return g; }
  b(0, -0.018, 0.004, 0.145, 0.05, 0.112, 0.024, C.soft); g.use(C.satin).tube(Array.from({ length: 25 }, (_, i): V3 => [Math.cos((i / 24) * 2 * Math.PI) * 0.014, 0.0072, -0.004 + Math.sin((i / 24) * 2 * Math.PI) * 0.014]), 0.0016, 6, false);
  for (const x of [-1, 1]) { b(x * 0.118, -0.012, -0.002, 0.115, 0.02, 0.036, 0.008, C.soft); b(x * 0.118, -0.0095, 0.02, 0.1, 0.022, 0.009, 0.004, C.satin); for (let i = 0; i < 3; i++) b(x * (0.092 + i * 0.022), 0.0005, -0.004, 0.015, 0.004, 0.012, 0.0015, C.gloss); if (sport) b(x * 0.128, -0.036, -0.03, 0.05, 0.005, 0.07, 0.002, C.carbon); }
  if (kind !== 'plain') for (const x of [-1, 1]) b(x * 0.024, -0.014, 0.104, 0.014, 0.012, 0.11, 0.004, C.satin, x * 0.08); else b(0, -0.014, 0.112, 0.05, 0.016, 0.12, 0.006, C.soft); if (sport) b(0, 0.0005 + thick * 0.55, -r, 0.016, thick, thick * 1.9, 0.004, C.red); g.endPart(); return g;
}
/** The hand of a dial, pointing to -Z, on a part that turns as told. */
export function needle(): Geo { const g = new Geo(); g.beginPart({ kind: 'steer', pivot: [0, 0, 0], radius: 1e6 }); g.use(C.needle); const y = 0.004; g.quad([-0.0016, y, 0.012], [0.0016, y, 0.012], [0.0006, y, -0.045], [-0.0006, y, -0.045]); g.use(C.soft).cylinder([0, 0, 0], [0, 0.0065, 0], 0.0085, 0.0075, 18); g.endPart(); return g; }
/** One figure of a speed in numbers, lying flat like the needle: 1 high, its middle at the origin, its top towards -Z. */
export function figure(i: number): Geo {
  const g = new Geo().use(C.mark); text(g, String(i), [0, 0, 0], [1, 0, 0], [0, 0, -1], 1, 0.13); let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; g.mat.forEach((_, k) => { const x = g.pos[k * 3]!, z = g.pos[k * 3 + 2]!; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); });
  return g.transformed(m4.translate(-(x0 + x1) / 2, 0.0015, -(z0 + z1) / 2));
}
