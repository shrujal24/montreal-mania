/** Grand tourer: long bonnet, two seats far back, short tail. Nobody's: proportions of its kind, details of our own. Lower and wider than what else drives in town, large wheels with the brakes showing. */
import { Geo, type V2, type V3 } from '../../core/geo.ts';
import { type Body, buildBody, type Look, pair, type Side } from './kit/body.ts';
import type { CarDef } from './kit/carshell.ts';
import { grille, lamp, skirt, trimmings, wheels } from './kit/features.ts';
import { FINE } from './kit/fine.ts';
import { pipe } from './kit/fine-parts.ts';
import { VM } from './kit/mats.ts';
import { hump, mix, ramp, vault } from './kit/math.ts';
import { stopLamp, type WheelStyle } from './kit/parts.ts';
import type { Patch } from './kit/patch.ts';

const GT: CarDef = {
  len: 4.64, zF: -1.4, zR: 1.34, tyreR: 0.348, tyreW: 0.265, track: 0.815, archR: 0.38, archUp: 0.006,
  half: [[-2.32, 0.86], [-1.9, 0.915], [-1.4, 0.94], [-0.6, 0.905], [0.2, 0.9], [0.8, 0.93], [1.34, 0.965], [1.85, 0.93], [2.32, 0.85]],
  crease: [[-2.32, 0.58], [-1.9, 0.68], [-1.4, 0.74], [-0.6, 0.735], [0.2, 0.745], [0.8, 0.8], [1.34, 0.84], [2.32, 0.86]],
  belt: [[-2.32, 0.8], [-1.4, 0.87], [-0.6, 0.885], [0, 0.89], [0.6, 0.915], [1.1, 0.955], [1.7, 0.97], [2.32, 0.95]],
  sill: 0.15, ledge: [[-1.0, 0], [-0.5, 0.02], [0.1, 0.045], [0.6, 0.09], [1.0, 0.16], [1.5, 0.21], [2.32, 0.18]],
  ledgeSoft: [[-0.5, 0.03], [0.1, 0.03], [0.6, 0.05], [1.0, 0.085], [2.32, 0.11]],
  glass: [0.5, 0.5], flare: [0.024, 0.21], creaseSoft: 0.03, barrel: 0.11, hollow: 0.016, lean: 0.36, tuck: 0.05,
  lower: [[-2.32, 0.6], [-2.15, 0.685], [-1.9, 0.755], [-1.5, 0.825], [-1.0, 0.88], [-0.5, 0.92], [0, 0.95], [1.5, 0.96], [2.0, 0.965], [2.2, 0.98], [2.32, 0.985]],
  crown: [[-2.32, 0.12], [-1.8, 0.06], [-1.2, 0.03], [-0.5, 0.05], [1, 0.05], [2.32, 0.05]],
  screen: { a: [-0.62, 0.905], b: [0.16, 1.232], sag: 0.026, bow: 0.36 },
  roof: vault([0.45, 1.27], [[-0.2, 11], [0.1, 6], [0.3, 2.2], [0.45, 0], [0.7, -3], [1, -7.5], [1.3, -12.5], [1.6, -16.5], [1.9, -17.8], [2.4, -18]]), roofCrown: 0.08,
  nose: [[0.12, -2.14], [0.2, -2.23], [0.3, -2.29], [0.42, -2.32], [0.52, -2.318], [0.6, -2.285], [0.68, -2.23], [0.78, -2.13], [0.9, -2.0], [1.05, -1.8]],
  tail: [[0.14, 2.02], [0.24, 2.12], [0.36, 2.21], [0.5, 2.275], [0.64, 2.3], [0.76, 2.292], [0.88, 2.282], [0.96, 2.305], [1.0, 2.32], [1.12, 2.26]],
  noseBow: [0.24, 0.36], tailBow: [0.16, 0.34], cornerF: [0.44, 0.56], cornerR: [0.36, 0.48],
  edgeIn: [[-2.32, 0.2], [-1.7, 0.19], [-1.0, 0.14], [-0.4, 0.07], [0.4, 0.11], [1.0, 0.1], [1.7, 0.09], [2.32, 0.09]],
  edgeDown: [[-2.32, 0.11], [-1.7, 0.12], [-1.0, 0.09], [-0.4, 0.065], [0.4, 0.08], [1.0, 0.07], [1.7, 0.065], [2.32, 0.055]],
  fan: { x: 0.43, zf: -1.86, zr: 1.82, rf: 0.5, rr: 0.45 }, cowl: 0.06, header: 0.09,
  relief: { top: (x, z) => 0.022 * ramp(-2.15, -1.6, z) * ramp(-0.45, -0.75, z) * hump(x / 0.34) }, // a power dome down the middle of the bonnet
};

function gtNose(b: Body, p: Patch, side: Side): void {
  const near = !b.lod, s = b.s, cy = (u: number) => b.crestU(u), F = (l: V2[]) => b.front(l);
  if (b.lod < 2) {
    skirt(b, p, -0.05, s.uz(-1.82, 0.22), (u) => 0.2 + 0.012 * ramp(0.6, 1.1, u), VM.gloss);
    // a wide mouth that smiles, fine bars across it
    grille(b, p, near ? [[0, 0.265], [0.3, 0.265], [0.47, 0.285], [0.56, 0.33], [0.55, 0.4], [0.46, 0.455], [0.3, 0.478], [0, 0.482]] : [[0, 0.265], [0.52, 0.29], [0.52, 0.44], [0, 0.482]], [0.3, 0.335, 0.37, 0.405, 0.44].map((y, i) => ({ y, h: 0.009, x: [0.47, 0.52, 0.53, 0.52, 0.47][i]!, rise: 0.003, mat: VM.alloy, in: 0.012 })), { depth: 0.05, wall: VM.gloss });
    p.region({ poly: F([[0.68, 0.27], [0.77, 0.3], [0.8, 0.41], [0.755, 0.425], [0.69, 0.36]]), mat: VM.gap, inset: near ? 0.03 : 0, wall: VM.gloss });
  } else p.region({ poly: F([[-0.1, 0.26], [0.52, 0.29], [0.5, 0.45], [-0.1, 0.48]]), mat: VM.gap });
  const u0 = s.ux(0.5, 0.62), u1 = s.uz(-1.68, 0.76); lamp(b, p, side, {
    u0, u1, base: VM.housing, top: (u, t) => cy(u) - mix(0.045, 0.02, t), h: (t) => mix(0.06, 0.12, ramp(0, 0.3, t)) * (1 - ramp(0.4, 1.04, t)) + 0.01 * (1 - t),
    glow: [{ t: [0.06, 0.62], f: [0.8, 0.94], f1: [0.74, 0.94], mat: VM.head, n: 6 }, { t: [0.64, 0.86], f: [0.3, 0.85], mat: 'blink', n: 2 }], eyes: [[0.2, 0.42, 0.027], [0.38, 0.46, 0.027]], block: { t: [0.06, 0.55], f: [0.15, 0.92], mat: VM.head },
  });
}
function gtTail(b: Body, p: Patch, side: Side): void {
  const near = !b.lod, s = b.s, R = (l: V2[]) => b.rear(l), cy = (u: number) => b.crestU(u);
  if (b.lod < 2) p.region({ poly: R(near ? [[0.84, 0.05], [0.83, 0.33], [0.72, 0.37], [0.58, 0.41], [0.45, 0.45], [-0.08, 0.452], [-0.08, 0.05]] : [[0.83, 0.05], [0.8, 0.33], [0.45, 0.45], [-0.1, 0.45], [-0.1, 0.05]]), mat: VM.trim });
  else p.region({ poly: R([[0.8, 0.1], [0.8, 0.35], [-0.1, 0.43], [-0.1, 0.1]]), mat: VM.trim });
  const u0 = s.uz(1.98, 0.85), u1 = s.ux(0.3, 0.86, true); lamp(b, p, side, {
    u0, u1, base: near ? VM.housing : VM.tail, top: (u, t) => cy(u) - mix(0.075, 0.105, ramp(0, 0.7, t)), h: (t) => 0.014 + 0.062 * ramp(-0.05, 0.35, t) - 0.036 * ramp(0.55, 1, t),
    glow: [{ t: [0.1, 0.97], f: [0.62, 0.9], mat: VM.tail, n: 8 }, { t: [0.22, 0.42], f: [0.14, 0.5], mat: 'blink', n: 2 }, { t: [0.45, 0.58], f: [0.14, 0.5], mat: VM.back, n: 1 }], block: { t: [0.08, 0.97], f: [0.3, 0.95], mat: VM.tail },
  });
  if (!near) return; p.region({ poly: R([[-0.08, 0.6], [0.18, 0.6], [0.215, 0.62], [0.23, 0.725], [0.19, 0.742], [-0.08, 0.742]]), mat: b.lid, inset: 0.025, wall: b.lid });
}
/** Hot air from the engine leaves behind the front wheel. */
function gill(b: Body, p: Patch): void {
  const near = !b.lod, S = (l: V2[]) => b.side(l); if (b.lod === 2) { p.region({ poly: S([[-1.0, 0.05], [1.0, 0.05], [1.0, 0.21], [-1.0, 0.21]]), mat: VM.trim }); return; }
  p.region({ poly: S(near ? [[-0.93, 0.44], [-0.87, 0.42], [-0.76, 0.6], [-0.7, 0.695], [-0.73, 0.705], [-0.89, 0.66], [-0.92, 0.56]] : [[-0.92, 0.43], [-0.86, 0.43], [-0.7, 0.7], [-0.89, 0.66]]), mat: VM.gap, inset: near ? 0.03 : 0.01, wall: VM.gloss });
  p.region({ poly: S([[-0.99, 0.0], [0.93, 0.0], [0.93, 0.2], [-0.99, 0.2]]), mat: VM.gloss });
}
const GT_LOOK: Look = {
  def: GT, ends: 0.055, low: { chin: 0.14, tail: 0.18 }, paint: { body: VM.paint }, pitch: 0.14, pitchTop: 0.16, upper: 0.042,
  window: { frame: 0.032, rear: [[1.16, 0.02], [1.08, 0.36], [0.74, 1]], pillars: [[0.8, 0.03, -0.24]], trim: VM.chrome },
  doors: [[[-0.32, 0.895], [-0.37, 0.8], [-0.385, 0.65], [-0.37, 0.45], [-0.33, 0.27], [-0.1, 0.245], [0.3, 0.24], [0.72, 0.245], [0.84, 0.28], [0.875, 0.4], [0.9, 0.55], [0.945, 0.7], [0.935, 0.82], [0.9, 0.94]]],
  hood: { face: [[0, 0.56], [0.25, 0.562], [0.44, 0.572], [0.52, 0.59]], top: [[0.6, -1.95], [0.65, -1.6], [0.68, -1.2], [0.67, -0.8], [0.64, -0.52]] },
  trunk: { face: [[0, 0.78], [0.25, 0.78], [0.4, 0.785], [0.5, 0.82], [0.54, 0.9]], top: [[0.58, 2.05], [0.58, 1.8], [0.55, 1.62]] },
  screen: { pillar: 0.045, z0: -0.55, z1: 0.17, cowl: 0.06 }, backlight: { pillar: 0.07, z0: 0.86, z1: 1.72 },
  belt(b, p, side) { gill(b, p); gtNose(b, p, side); gtTail(b, p, side); },
  over(b, p) { if (b.lod) return; for (const z of [-1.28, -1.14]) p.region({ poly: [[0.3, z], [0.5, z + 0.05], [0.505, z + 0.1], [0.3, z + 0.05]], mat: VM.gap, inset: 0.02, wall: VM.gloss }); },
};
/**
 * Brake calipers, seen between the spokes. They stand still while the wheel turns round them. At the front they sit on top of the disc, where steering hardly
 * moves the wheel sideways: further back the spokes would sweep through them.
 */
export function calipers(g: Geo, b: Body, f: WheelStyle, r: WheelStyle, trackR: number, mat: number): void {
  if (b.lod || FINE.on) return; const { d } = b;
  pair(g, (q) => {
    for (const [z, x, w, mid] of [[d.zF, d.track, f, Math.PI / 2 - 0.25], [d.zR, trackR, r, Math.PI - 0.35]] as const) {
      const x0 = x + w.w * 0.02, x1 = x + w.w * 0.19, P = (a: number, k: number, u: number): V3 => [u, w.r + Math.sin(a) * w.rim * k, z + Math.cos(a) * w.rim * k], n = 4; q.use(mat);
      for (let i = 0; i < n; i++) { const a = mid - 0.42 + (i * 0.84) / n, e = a + 0.84 / n; q.quad2(P(a, 0.46, x1), P(e, 0.46, x1), P(e, 0.8, x1), P(a, 0.8, x1)); q.quad2(P(a, 0.8, x0), P(e, 0.8, x0), P(e, 0.8, x1), P(a, 0.8, x1)); }
      for (const a of [mid - 0.42, mid + 0.42]) q.quad2(P(a, 0.46, x0), P(a, 0.8, x0), P(a, 0.8, x1), P(a, 0.46, x1));
    }
  });
}
/** What sticks out at the back: pipes, and the fins under the bumper that hold the air to the road. */
export function behind(g: Geo, b: Body, o: { pipes: [x: number, y: number][]; r: number; fins: number[]; y: V2 }): void {
  if (b.lod === 2) return; const near = !b.lod, at = (x: number, y: number) => b.s.face(x, y, true).p[2];
  pair(g, (q) => {
    for (const [x, y] of o.pipes) if (FINE.on) pipe(q, [x, y, at(x, y) + 0.03], [o.r, o.r], { slant: -0.006 }); else { const z = at(x, y), n = near ? 14 : 6; q.use(VM.chrome).cylinder([x, y, z - 0.1], [x, y, z + 0.025], o.r, o.r, n, false); if (near) q.use(VM.chrome).cylinder([x, y, z + 0.025], [x, y, z + 0.024], o.r, o.r * 0.84, n, false); q.use(VM.gap).disc([x, y, z + (near ? 0.02 : 0.026)], [0, 0, 1], o.r * (near ? 0.86 : 0.8), n); }
    if (near) for (const x of o.fins) { const a = at(x, o.y[0]), c = at(x, o.y[1]); q.use(VM.gloss).quad2([x, o.y[0], a - 0.02], [x, o.y[0] + 0.012, c - 0.02], [x, o.y[1], c + 0.012], [x, o.y[1], c - 0.02]); }
  });
}
const FRONT_GT: WheelStyle = { r: 0.345, w: 0.255, rim: 0.274, kind: 'multi' }, REAR_GT: WheelStyle = { r: 0.352, w: 0.295, rim: 0.28, kind: 'multi' };
export function supergt(lod: number): Geo {
  const g = new Geo(), b = buildBody(GT_LOOK, lod, g); wheels(b, g, FRONT_GT, REAR_GT, 0.81, VM.red);
  trimmings(b, g, { body: VM.paint, reg: 'DBWT 916', mirror: { z: -0.24, y: 0.945, size: [0.19, 0.11, 0.115] }, handles: { z: [], up: 0 }, plateF: 0.37, plateR: 0.672, sink: -0.003, wipers: { z0: -0.55, bow: 0.36, x: [[-0.49, 0.26], [0, 0.64]], blade: [0.58, 0.48] } });
  behind(g, b, { pipes: [[0.5, 0.315], [0.61, 0.315]], r: 0.042, fins: [0.1, 0.24, 0.38], y: [0.125, 0.3] }); calipers(g, b, FRONT_GT, REAR_GT, 0.81, VM.red);
  const foot = b.s.over(0, 1.83); stopLamp(g, foot.p, foot.n, 0.3, lod); return g;
}
