/** Twelve-metre low-floor city bus: white with a red band, black window band, folded bike rack on the nose. */
import { Geo, type V2 } from '../../core/geo.ts';
import { SHEET } from '../../shared/sheets.ts';
import { type Body, buildBody, flap, type Look, pair, shut, type Side } from './kit/body.ts';
import { blink, circle, faceSign, sign, wheels } from './kit/features.ts';
import { VM } from './kit/mats.ts';
import { rounded } from './kit/math.ts';
import { plate, type WheelStyle } from './kit/parts.ts';
import type { Patch } from './kit/patch.ts';
import { slab } from './kit/slab.ts';
import { box, clear, door, joint, signAfar } from './kit/transit.ts';
import { WIPERS } from './kit/wiper-list.ts';
import { wipers } from './kit/wipers.ts';

/** The band all round: blue for the invented lines of Montréal. */ const BAND = SHEET.id === 'montreal' ? VM.blue : VM.red;
const L = 12.2, H = L / 2;
/** Livery lines: skirt, band, window band, roof. */
const LOW = 0.34, NOSE = 0.8, B0 = 0.95, B1 = 1.27, HEAD = 2.62, ROOF = 3.02;
const ZF = -3.3, ZR = 2.9;

export const BUS = slab({
  zf: -5.45, zr: 5.5, fx: 0.6, fr: 0.72, sill: LOW, waist: 1.2, lean: 0.025, tuck: 0.03, half: [[-6.2, 1.262], [-5.4, 1.28], [5.4, 1.28], [6.2, 1.262]],
  top: [[-6.2, 2.99], [-5.2, ROOF], [5.4, ROOF], [6.2, 2.985]], crown: 0.03,
  nose: [[0.2, -5.99], [0.36, -6.04], [0.5, -6.055], [0.7, -6.055], [0.86, -6.04], [1.0, -6.025], [1.6, -5.965], [2.3, -5.89], [2.8, -5.84], [3.1, -5.8]],
  tail: [[0.3, 6.0], [0.5, 6.055], [0.9, 6.07], [1.6, 6.05], [2.4, 6.0], [3.1, 5.93]],
  noseBow: [0.075, 0.05], tailBow: [0.02, 0.02], cornerF: [0.34, 0.36], cornerR: [0.2, 0.2], edgeIn: 0.22, edgeDown: 0.17,
  wheel: { zF: ZF, zR: ZR, r: 0.478, w: 0.28, track: 1.075, arch: 0.575 },
});

function mask(b: Body, p: Patch, side: Side): void {
  const near = b.lod === 0, far = b.lod === 2, E = -0.1, F = (l: V2[]) => b.front(l), S = (l: V2[]) => b.side(l), n = near ? 6 : 3;
  const cols = (y: number, u: number): V2[] => Array.from({ length: far ? 0 : n }, (_, i) => [((i + 0.5) * b.s.u2) / n, y] as V2).filter((c) => c[0] < u - 0.05);
  const strip = (y0: number, y1: number, z0: number, z1: number): V2[] => { const [a, c] = S([[z0, y0], [z1, y1]]) as [V2, V2]; return [[E, y0], ...cols(y0, a[0]), a, c, ...cols(y1, c[0]).reverse(), [E, y1]]; };
  // black mask: windscreen and destination box in one piece, wrapping into the corner
  const top = far ? [] : [[-5.62, 2.86], [-5.7, 2.9]] as V2[];
  const [w0, w1] = S([[-5.66, 1.06], [-5.6, 2.8]]) as [V2, V2], m: V2[] = [[E, 1.06], ...cols(1.06, w0[0]), w0, w1, ...S(top), ...cols(2.92, (top.length ? S(top)[1]! : w1)[0]).reverse(), [E, 2.92]];
  p.region({ poly: m, mat: far ? VM.glass : VM.gloss });
  const glass = strip(1.12, 2.46, -5.72, -5.68);
  if (far) {
    signAfar(b, side, [1.12, 2.5, 2.9], [0.7, 2.62, 2.74]);
    p.region({ poly: F([[0.72, 0.68], [1.08, 0.68], [1.08, 0.88], [0.72, 0.88]]), mat: VM.head });
    return;
  }
  p.region({ poly: near ? rounded(glass, glass.map((q) => (q[0] > w0[0] - 0.12 ? 0.06 : 0)), 0.04) : glass, mat: VM.glass });
  // bumper: dark cap below, panel line above
  p.region({ poly: strip(0.1, 0.5, -5.62, -5.56), mat: VM.trim, inset: near ? -0.03 : 0, wall: VM.trim });
  p.region({ poly: F([[E, 2.54], [0.94, 2.54], [0.94, 2.84], [E, 2.86]]), mat: VM.gap });
  if (!near) {
    p.region({ poly: F([[E, 2.62], [0.7, 2.62], [0.7, 2.74], [E, 2.74]]), mat: VM.amber });
    p.region({ poly: F([[0.72, 0.68], [1.04, 0.7], [1.04, 0.86], [0.72, 0.84]]), mat: VM.head });
    return;
  }
  faceSign(b, p, side, '97', 2.7, 0.19, VM.amber, { stroke: 0.17, sx: 0.9, c: -0.62 });
  faceSign(b, p, side, 'YONGE', 2.7, 0.19, VM.amber, { stroke: 0.17, sx: 0.98, c: 0.2 });
  // lamps in one dark housing; turn signal at the corner; marker lights along the roof edge
  const lamp = rounded([[0.66, 0.66], [1.0, 0.67], [1.13, 0.72], [1.12, 0.9], [1.0, 0.92], [0.7, 0.88]], 0.05, 0.03);
  p.region({ poly: F(lamp), mat: VM.housing, inset: 0.012, wall: VM.gap });
  for (const x of [0.76, 0.93]) {
    const u = b.s.ux(x, 0.77);
    p.region({ poly: circle(u, 0.77, 0.07, 12), mat: VM.chrome, inset: 0.012 }).region({ poly: circle(u, 0.77, 0.052, 10), mat: VM.head, inset: 0.012 });
  }
  p.region({ poly: F([[1.03, 0.72], [1.1, 0.75], [1.1, 0.87], [1.03, 0.88]]), mat: blink(side), inset: 0.012 });
  p.region({ poly: F([[0.72, 0.868], [0.99, 0.885], [0.99, 0.9], [0.72, 0.88]]), mat: VM.head, inset: 0.012 });
  for (const x of [1.02, 0.16]) p.region({ poly: F([[x - 0.045, 2.955], [x + 0.045, 2.955], [x + 0.045, 2.975], [x - 0.045, 2.975]]), mat: VM.amber });
  p.region({ poly: F([[E, 2.955], [0.045, 2.955], [0.045, 2.975], [E, 2.975]]), mat: VM.amber });
  faceSign(b, p, side, '8412', 0.93, 0.12, VM.white, { stroke: 0.2, sx: 0.9 });
  shut(p, F([[E, 0.63], [0.6, 0.63], [0.66, 0.66]]));
}

function back(b: Body, p: Patch, side: Side): void {
  const near = b.lod === 0, far = b.lod === 2, R = (l: V2[]) => b.rear(l), E = -0.1;
  p.region({ poly: R([[E, 1.72], [1.02, 1.72], [1.02, 2.62], [E, 2.64]]), mat: VM.gloss });
  if (far) { p.region({ poly: R([[1.02, 1.34], [1.18, 1.34], [1.18, 1.72], [1.02, 1.72]]), mat: VM.tail }); return; }
  p.region({ poly: [...R([[E, 0.1]]), ...b.side([[5.72, 0.1], [5.7, 0.54]]), ...R([[E, 0.56]])], mat: VM.trim, inset: near ? -0.035 : 0, wall: VM.trim });
  if (!near) { p.region({ poly: R([[1.06, 1.0], [1.19, 1.0], [1.19, 1.55], [1.06, 1.55]]), mat: VM.tail }); p.region({ poly: R([[E, 0.7], [0.9, 0.7], [0.9, 0.93], [E, 0.93]]), mat: VM.trim }); return; }
  // engine door with louvres, route display above
  shut(p, R([[E, 1.66], [0.97, 1.66], [0.99, 1.62], [0.99, 0.64], [E, 0.64]]), 0.01);
  for (let i = 0; i < 4; i++) p.region({ poly: R(box(E, 0.82, 0.71 + i * 0.052, 0.735 + i * 0.052)), mat: VM.gap });
  p.region({ poly: R(rounded([[0.36, 1.33], [0.62, 1.33], [0.62, 1.56], [0.36, 1.56]], 0.02, 0.05)), mat: VM.trim, inset: 0.01, wall: VM.gap });
  p.region({ poly: R([[E, 2.3], [0.42, 2.3], [0.42, 2.56], [E, 2.56]]), mat: VM.gap });
  faceSign(b, p, side, '97', 2.43, 0.17, VM.amber, { rear: true, stroke: 0.17 });
  // round lamps up the corner post
  for (const [y, m] of [[0.98, VM.back], [1.14, -1], [1.3, VM.tail], [1.46, VM.tail]] as const) {
    const u = b.s.ux(1.115, y, true);
    p.region({ poly: circle(u, y, 0.062, 10), mat: m < 0 ? blink(side) : m, inset: -0.012, wall: VM.trim });
  }
  p.region({ poly: R([[0.32, 2.79], [0.5, 2.79], [0.5, 2.825], [0.32, 2.825]]), mat: VM.tail });
  p.region({ poly: R([[E, 2.79], [0.1, 2.79], [0.1, 2.825], [E, 2.825]]), mat: VM.stop });
}

function flanks(b: Body, p: Patch, side: Side): void {
  const near = b.lod === 0, far = b.lod === 2, S = (l: V2[]) => b.side(l), e = b.uB + 0.1;
  // red band all round; on the nose it dips to the bumper line
  const n = near ? 6 : 3, cols = (y: number): V2[] => Array.from({ length: far ? 0 : n }, (_, i) => [((n - i - 0.5) * b.s.u2) / n, y] as V2);
  if (far) p.region({ poly: box(-0.1, e, B0, 1.34), mat: BAND });
  else p.region({ poly: [[-0.1, NOSE], ...cols(NOSE).reverse(), ...S([[-5.62, NOSE + 0.01], [-5.35, B0]]), [e, B0], [e, B1], ...S([[-5.5, B1]]), ...cols(B1), [-0.1, B1]], mat: BAND });
  p.region({ poly: S([[-5.55, 1.34], [5.0, 1.34], [5.0, HEAD], [-5.6, HEAD]]), mat: far ? VM.glass : VM.gloss });
  const P = (z0: number, z1: number) => clear(b, p, z0, z1, 1.38, HEAD - 0.05, 2.28);
  if (far) {
    if (side > 0) for (const z of [-4.95, 1.55]) p.region({ poly: S(box(z - 0.56, z + 0.56, LOW - 0.1, 1.34)), mat: VM.gloss });
    return;
  }
  const doors = { leaves: 2, up: [0.98, HEAD - 0.17] as V2, low: [0.5, 0.92] as V2, depth: 0.03 };
  if (side > 0) {
    door(b, p, -5.53, -4.36, LOW + 0.02, HEAD - 0.06, doors); door(b, p, 0.93, 2.2, LOW + 0.02, HEAD - 0.06, doors);
    P(-4.28, -2.9); P(-2.82, -1.44); P(-1.36, 0.02); P(0.1, 0.86); P(2.28, 3.5); P(3.58, 4.92);
  } else {
    // driver's window, quarter light first
    p.region({ poly: S(softened([[-5.5, 1.38], [-4.52, 1.38], [-4.52, HEAD - 0.05], [-5.54, HEAD - 0.05]], near)), mat: VM.glass });
    if (near) {
      shut(p, S([[-5.02, 1.38], [-5.02, HEAD - 0.05]]), 0.022);
    }
    for (let i = 0; i < 7; i++) P(-4.44 + i * 1.34, -3.18 + i * 1.34);
  }
  if (!near) return;
  for (const z of side > 0 ? [-0.8, 3.62] : [-4.5, -0.8, 1.2, 3.62]) joint(b, p, z, LOW, B0);
  for (const z of [-1.4, 1.6]) joint(b, p, z, HEAD, 2.86);
  joint(b, p, 5.02, B1, 2.86);
  // black rub rail, grilles over the engine, fuel flap, side markers
  for (const [z0, z1] of side > 0 ? [[-2.68, 0.88], [3.52, 5.4]] : [[-5.4, -3.92], [-2.68, 2.28], [3.52, 5.4]]) p.region({ poly: S(box(z0!, z1!, 0.6, 0.63)), mat: VM.trim, inset: -0.012, wall: VM.trim });
  for (let i = 0; i < 7; i++) p.region({ poly: S(box(5.16, 5.62, 1.46 + i * 0.13, 1.525 + i * 0.13)), mat: VM.gap });
  if (side > 0) flap(b, p, 4.1, 0.78, 0.3, 0.24, VM.white);
  for (const [z, m] of [[-4.05, VM.amber], [0.3, VM.amber], [5.35, VM.red2]] as const) p.region({ poly: S(box(z - 0.05, z + 0.05, 0.86, 0.89)), mat: m, inset: -0.004, wall: VM.gap });
  if (side > 0) {
    sign(b, p, side, '8412', -3.95, 2.74, 0.1, VM.gap, 0.2, 0.9);
    p.region({ poly: S(box(-4.2, -3.62, 2.36, 2.54)), mat: VM.gap }); sign(b, p, side, '97', -3.91, 2.45, 0.12, VM.amber, 0.18, 0.9); }
}
const softened = (l: V2[], near: boolean) => (near ? rounded(l, 0.05, 0.035) : l);

const LOOK: Look = {
  def: BUS, low: { chin: LOW, tail: 0.36 }, paint: { body: VM.white }, plain: true, rows: [0.5], pitch: 1.1, upper: 0.8, pitchTop: 1.3, span: 2, ends: 0.3, rim: { in: [0.1], down: [0.07] }, posts: { at: ['R'], z: [0.17], x: [0.13] },
  belt(b, p, side) {
    flanks(b, p, side); mask(b, p, side); back(b, p, side);
  },
};
const FRONT: WheelStyle = { r: 0.478, w: 0.28, rim: 0.292, kind: 'hub' }, REAR: WheelStyle = { r: 0.478, w: 0.56, rim: 0.292, kind: 'dually' };

/** Folded two-bike rack. */
function rack(g: Geo, z: number): void {
  g.use(VM.steel);
  const r = 0.013;
  for (const s of [1, -1]) {
    g.tube([[s * 0.52, 0.5, z + 0.05], [s * 0.52, 0.56, z - 0.06], [s * 0.52, 1.16, z - 0.075]], r, 4);
    g.tube([[s * 0.17, 0.56, z - 0.06], [s * 0.17, 1.13, z - 0.075]], r, 5, false);
    // wheel trays
    g.tube([[s * 0.86, 0.76, z - 0.075], [s * 0.78, 0.66, z - 0.1], [s * 0.3, 0.66, z - 0.1], [s * 0.22, 0.76, z - 0.075]], r, 4);
    g.tube([[s * 0.86, 1.08, z - 0.08], [s * 0.78, 0.98, z - 0.11], [s * 0.3, 0.98, z - 0.11], [s * 0.22, 1.08, z - 0.08]], r, 4);
  }
  g.tube([[-0.6, 0.57, z - 0.06], [0.6, 0.57, z - 0.06]], 0.017, 5).tube([[-0.52, 1.16, z - 0.075], [0.52, 1.16, z - 0.075]], r, 5);
  g.use(VM.trim).box(0, 0.86, z - 0.09, 0.2, 0.07, 0.03);
}

export function bus(lod: number): Geo {
  const g = new Geo(), b = buildBody(LOOK, lod, g), near = lod === 0;
  wheels(b, g, FRONT, REAR, 0.985);
  // roof: hybrid battery pack in front, climate unit behind, hatches
  const y = ROOF - 0.05;
  g.use(VM.white);
  if (near) g.bevelBox(0, y + 0.17, -2.0, 1.76, 0.34, 3.3, 0.09).bevelBox(0, y + 0.13, 3.7, 1.8, 0.26, 2.3, 0.08);
  else g.box(0, y + 0.17, -2.0, 1.7, 0.34, 3.25, lod === 2 ? 'yZ' : 'y').box(0, y + 0.13, 3.7, 1.72, 0.26, 2.25, lod === 2 ? 'yz' : 'y');
  if (lod === 2) {
    // black bumper cap: one straight face just ahead of the nose
    const z = b.s.face(0, 0.42).p[2] - 0.03; g.use(VM.trim).quad([0.88, LOW, z], [-0.88, LOW, z], [-0.88, 0.5, z], [0.88, 0.5, z]);
    return g;
  }
  const f = b.s.face(0, 1.1).p[2];
  if (near) {
    g.use(VM.trim);
    for (const z of [3.1, 3.7, 4.3]) g.disc([0, y + 0.264, z], [0, 1, 0], 0.22, 10);
    for (const s of [1, -1]) for (const z of [-3.1, -2.0, -0.9]) g.box(s * 0.882, y + 0.17, z, 0.008, 0.14, 0.7, s > 0 ? 'x' : 'X');
    g.use(VM.white); for (const z of [0.7, 1.7]) g.box(0, y + 0.06, z, 0.7, 0.1, 0.6, 'y');
    rack(g, b.s.face(0, 0.6).p[2] - 0.03);
    wipers(g, b, WIPERS.bus);
  }
  // mirrors on arms ahead of the corners
  pair(g, (q, side) => {
    const x = 1.36, z = f + 0.02, top = side > 0 ? 2.42 : 2.36;
    q.use(VM.trim);
    if (near) q.tube([[1.05, 2.72, b.s.face(1.05, 2.72).p[2] + 0.02], [1.22, 2.76, z - 0.02], [x, 2.7, z - 0.06], [x, top - 0.1, z - 0.06]], 0.022, 6);
    else q.box(1.24, 2.7, z, 0.36, 0.05, 0.05).box(x, 2.52, z - 0.03, 0.05, 0.34, 0.05, 'yY');
    if (near) { q.bevelBox(x, top - 0.26, z - 0.04, 0.21, 0.44, 0.12, 0.035); q.use(VM.mirror).quad([x - 0.085, top - 0.45, z + 0.024], [x + 0.085, top - 0.45, z + 0.024], [x + 0.085, top - 0.07, z + 0.024], [x - 0.085, top - 0.07, z + 0.024]); }
    else q.box(x, top - 0.26, z - 0.04, 0.2, 0.42, 0.12);
  });
  const r = b.s.face(0, 1.0, true);
  plate(g, [0, 0.6, r.p[2] + 0.03], [0, 0, 1], 'BUS 841', lod);
  return g;
}
export const busLods = () => [0, 1, 2].map(bus);

