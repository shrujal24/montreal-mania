/**
 * The rear-engined coupé everybody knows by its outline: round lamps on wings that stand higher than the lid between them, one unbroken line from the screen to the
 * tail, wide haunches, a single band of light across the back. Drawn here by eye and by published dimensions, with no badge and nothing of the maker's.
 */
import { Geo, type V2 } from '../../core/geo.ts';
import { type Body, buildBody, type Look, shut, type Side } from './kit/body.ts';
import type { CarDef } from './kit/carshell.ts';
import { circle, lamp, skirt, trimmings, wheels } from './kit/features.ts';
import { VM } from './kit/mats.ts';
import { hump, mix, ramp, vault } from './kit/math.ts';
import { stopLamp, type WheelStyle } from './kit/parts.ts';
import type { Patch } from './kit/patch.ts';
import { behind, calipers } from './supergt.ts';

const DEF: CarDef = {
  len: 4.52, zF: -1.27, zR: 1.18, tyreR: 0.348, tyreW: 0.28, track: 0.79, archR: 0.374, archUp: 0.004,
  half: [[-2.26, 0.8], [-1.95, 0.875], [-1.27, 0.915], [-0.6, 0.868], [0.1, 0.868], [0.65, 0.9], [1.18, 0.942], [1.7, 0.905], [2.26, 0.78]],
  crease: [[-2.26, 0.6], [-1.9, 0.7], [-1.27, 0.76], [-0.6, 0.735], [0.2, 0.745], [0.7, 0.785], [1.18, 0.82], [1.7, 0.8], [2.26, 0.76]],
  belt: [[-2.26, 0.8], [-1.7, 0.865], [-1.27, 0.89], [-0.7, 0.885], [0, 0.892], [0.6, 0.92], [1.1, 0.945], [1.6, 0.92], [2.26, 0.86]],
  sill: 0.15, tuck: 0.05, ledge: [[-1.0, 0], [-0.5, 0.015], [0.1, 0.03], [0.6, 0.075], [1.0, 0.135], [1.4, 0.18], [2.26, 0.14]],
  ledgeSoft: [[-0.5, 0.03], [0.1, 0.035], [0.6, 0.06], [1.0, 0.1], [2.26, 0.12]],
  glass: [0.44, 0.5], flare: [0.026, 0.22], creaseSoft: 0.07, barrel: 0.13, hollow: 0.012, lean: 0.3,
  lower: [[-2.26, 0.55], [-2.12, 0.62], [-1.9, 0.688], [-1.6, 0.752], [-1.27, 0.805], [-0.95, 0.85], [-0.6, 0.89], [0, 0.92], [1.2, 0.93], [1.75, 0.885], [2.0, 0.85], [2.26, 0.8]],
  crown: [[-2.26, 0.05], [-1.95, -0.06], [-1.6, -0.1], [-1.1, -0.06], [-0.7, 0.02], [0, 0.05], [1.4, 0.05], [2.26, 0.08]],
  screen: { a: [-0.78, 0.89], b: [-0.02, 1.262], sag: 0.028, bow: 0.34 },
  roof: vault([0.24, 1.3], [[-0.3, 10], [0, 4], [0.24, 0], [0.5, -4], [0.8, -10], [1.1, -15.5], [1.4, -20], [1.7, -23], [2.0, -24], [2.4, -24]]), roofCrown: 0.09,
  nose: [[0.12, -2.08], [0.2, -2.18], [0.32, -2.245], [0.42, -2.26], [0.5, -2.245], [0.58, -2.2], [0.66, -2.125], [0.74, -2.03], [0.82, -1.92], [0.92, -1.76], [1.05, -1.5]],
  tail: [[0.14, 2.0], [0.24, 2.12], [0.36, 2.215], [0.48, 2.258], [0.58, 2.256], [0.68, 2.225], [0.76, 2.185], [0.84, 2.13], [0.92, 2.05], [1.05, 1.9]],
  noseBow: [0.24, 0.42], tailBow: [0.2, 0.42], cornerF: [0.42, 0.55], cornerR: [0.4, 0.55],
  edgeIn: [[-2.26, 0.2], [-1.8, 0.2], [-1.27, 0.17], [-0.7, 0.1], [0.3, 0.1], [0.9, 0.12], [1.5, 0.15], [2.26, 0.16]],
  edgeDown: [[-2.26, 0.12], [-1.8, 0.13], [-1.27, 0.12], [-0.7, 0.08], [0.3, 0.075], [0.9, 0.08], [1.5, 0.1], [2.26, 0.1]],
  fan: { x: 0.4, zf: -1.8, zr: 1.72, rf: 0.5, rr: 0.5 }, cowl: 0.05, header: 0.1,
  // the wings carry the lamps and stay visible from the driver's seat, the lid lies between them
  relief: { top: (x, z) => 0.05 * hump((x - 0.63) / 0.24) * ramp(-2.12, -1.8, z) * ramp(-0.72, -1.15, z) },
};
function front(b: Body, p: Patch): void {
  const near = !b.lod, s = b.s, F = (l: V2[]) => b.front(l);
  if (b.lod < 2) {
    skirt(b, p, -0.05, s.uz(-1.72, 0.2), (u) => 0.185 + 0.012 * ramp(0.6, 1.1, u), VM.trim);
    p.region({ poly: F(near ? [[-0.08, 0.215], [0.36, 0.215], [0.4, 0.235], [0.385, 0.31], [0.35, 0.33], [-0.08, 0.335]] : [[-0.08, 0.215], [0.4, 0.22], [0.37, 0.33], [-0.08, 0.335]]), mat: VM.gap, inset: near ? 0.04 : 0, wall: VM.trim });
    p.region({ poly: F(near ? [[0.455, 0.225], [0.72, 0.235], [0.79, 0.275], [0.8, 0.34], [0.75, 0.375], [0.5, 0.36], [0.45, 0.33]] : [[0.455, 0.225], [0.78, 0.25], [0.78, 0.37], [0.46, 0.35]]), mat: VM.gap, inset: near ? 0.045 : 0, wall: VM.trim });
    if (near) { for (const y of [0.262, 0.298]) { p.region({ poly: F([[-0.08, y], [0.372, y], [0.37, y + 0.01], [-0.08, y + 0.01]]), mat: VM.gloss, inset: 0.012, wall: VM.gap }); p.region({ poly: F([[0.47, y + 0.006], [0.78, y + 0.02], [0.78, y + 0.031], [0.47, y + 0.017]]), mat: VM.gloss, inset: 0.012, wall: VM.gap }); } }
    // a slim lamp for the day over the outer opening
    p.region({ poly: F([[0.5, 0.392], [0.74, 0.412], [0.745, 0.428], [0.5, 0.408]]), mat: VM.head, inset: near ? 0.004 : 0, wall: VM.gap });
  } else p.region({ poly: F([[-0.1, 0.21], [0.78, 0.23], [0.78, 0.35], [-0.1, 0.34]]), mat: VM.gap });
  // round lamps with four small ones in each
  const c: V2 = [0.655, 0.665], r = 0.112, up = 0.118, ring = (k: number, n = near ? 28 : 12) => F(circle(c[0], c[1], r * k, n, up * k));
  if (b.lod === 2) { p.region({ poly: ring(0.8, 8), mat: VM.head }); return; }
  p.region({ poly: ring(1), mat: VM.gap, inset: near ? 0.003 : 0, wall: VM.gap }); if (!near) { p.region({ poly: ring(0.8), mat: VM.head }); return; }
  p.region({ poly: ring(0.95), mat: VM.housing, inset: 0.004, wall: VM.gap }); p.region({ poly: ring(0.84), mat: VM.lens, inset: 0.012, wall: VM.chrome }); p.region({ poly: ring(0.7), mat: VM.housing, inset: 0.016, wall: VM.gloss });
  for (const [x, y] of [[-0.04, 0.04], [0.04, 0.04], [-0.04, -0.04], [0.04, -0.04]] as const) p.region({ poly: F(circle(c[0] + x, c[1] + y * 1.12, 0.021, 12, 0.023)), mat: VM.head, inset: 0.004, wall: VM.chrome });
  p.region({ poly: F(circle(c[0], c[1], 0.02, 14, 0.022)), mat: VM.head, inset: 0.002, wall: VM.gap });
}
function rear(b: Body, p: Patch, side: Side): void {
  const near = !b.lod, s = b.s, R = (l: V2[]) => b.rear(l), cy = (u: number) => b.crestU(u);
  if (b.lod < 2) p.region({ poly: R(near ? [[0.8, 0.05], [0.8, 0.3], [0.7, 0.36], [0.42, 0.375], [-0.08, 0.375], [-0.08, 0.05]] : [[0.8, 0.05], [0.78, 0.33], [-0.1, 0.375], [-0.1, 0.05]]), mat: VM.trim });
  else p.region({ poly: R([[0.78, 0.1], [0.76, 0.33], [-0.1, 0.36], [-0.1, 0.1]]), mat: VM.trim });
  // one lamp from wing to wing
  const u0 = s.uz(1.74, 0.78), u1 = s.ux(0, 0.76, true), y = (u: number, t: number) => mix(Math.min(cy(u) - 0.05, 0.825), 0.782, ramp(0.05, 0.5, t));
  lamp(b, p, side, {
    u0, u1, base: near ? VM.housing : VM.tail, top: y, h: (t) => 0.012 + 0.05 * ramp(-0.05, 0.22, t) - 0.034 * ramp(0.36, 0.6, t), n: 12,
    glow: [{ t: [0.06, 1], f: [0.52, 0.88], mat: VM.tail, n: 12 }, { t: [0.2, 0.36], f: [0.1, 0.4], mat: 'blink', n: 2 }], block: { t: [0.04, 1], f: [0.25, 0.95], mat: VM.tail },
  });
  if (!near) return;
  shut(p, R([[-0.08, 0.715], [0.4, 0.715], [0.62, 0.705], [0.74, 0.67]])); // where the bumper meets the lid
  p.region({ poly: R([[0.5, 0.42], [0.68, 0.41], [0.7, 0.432], [0.5, 0.442]]), mat: VM.red2, inset: 0.006, wall: VM.gap });
  for (const x of [0.62, 0.66, 0.7]) p.region({ poly: R([[x, 0.5], [x + 0.022, 0.5], [x + 0.03, 0.6], [x + 0.01, 0.6]]), mat: VM.gap, inset: 0.02, wall: VM.gloss });
}
/** The engine breathes through slats under the rear window; the edge behind them comes up at speed. */
function lid(b: Body, p: Patch): void {
  const near = !b.lod; if (b.lod === 2) return;
  p.region({ poly: [[-0.08, 1.62], [0.4, 1.6], [0.47, 1.64], [0.5, 1.82], [0.46, 1.85], [-0.08, 1.87]], mat: VM.gloss, inset: near ? 0.008 : 0, wall: VM.gap });
  if (near) { for (let i = 0; i < 9; i++) { const x = 0.02 + i * 0.052; p.region({ poly: [[x, 1.65], [x + 0.032, 1.65], [x + 0.034, 1.83], [x + 0.002, 1.83]], mat: VM.gap, inset: 0.02, wall: VM.trim }); } shut(p, [[-0.08, 1.9], [0.5, 1.88], [0.62, 1.84], [0.62, 1.58]]); }
}
const LOOK: Look = {
  def: DEF, ends: 0.055, low: { chin: 0.14, tail: 0.18 }, paint: { body: VM.paint }, pitch: 0.14, pitchTop: 0.15, upper: 0.045,
  window: { frame: 0.03, rear: [[0.98, 0.03], [0.9, 0.3], [0.58, 1]], pillars: [[0.56, 0.03, -0.2]], trim: VM.gloss },
  doors: [[[-0.6, 0.888], [-0.635, 0.8], [-0.645, 0.62], [-0.62, 0.42], [-0.56, 0.26], [-0.4, 0.225], [0.1, 0.222], [0.5, 0.228], [0.62, 0.27], [0.665, 0.42], [0.69, 0.6], [0.7, 0.76], [0.68, 0.93]]],
  hood: { face: [[0, 0.61], [0.2, 0.612], [0.36, 0.62], [0.42, 0.65]], top: [[0.46, -1.9], [0.5, -1.6], [0.56, -1.2], [0.6, -0.9], [0.62, -0.74]] },
  screen: { pillar: 0.044, z0: -0.72, z1: -0.02, cowl: 0.05 }, backlight: { pillar: 0.07, z0: 0.62, z1: 1.52 },
  belt(b, p, side) { front(b, p); if (b.lod < 2) p.region({ poly: b.side([[-0.88, 0.05], [0.8, 0.05], [0.8, 0.19], [-0.88, 0.19]]), mat: VM.gloss }); rear(b, p, side); }, over(b, p) { lid(b, p); },
};
const FRONT: WheelStyle = { r: 0.34, w: 0.245, rim: 0.262, kind: 'twin', dark: true }, BACK: WheelStyle = { r: 0.354, w: 0.305, rim: 0.274, kind: 'twin', dark: true };
export function ninety(lod: number): Geo {
  const g = new Geo(), b = buildBody(LOOK, lod, g); wheels(b, g, FRONT, BACK, 0.785, VM.red);
  trimmings(b, g, { body: VM.paint, reg: 'R63 KMT', mirror: { z: -0.42, y: 0.955, size: [0.19, 0.115, 0.12] }, handles: { z: [0.5], up: 0.03, len: 0.2 }, plateF: 0.395, plateR: 0.53, sink: -0.003, wipers: { z0: -0.72, bow: 0.34, x: [[-0.46, 0.28], [0.02, 0.62]], blade: [0.56, 0.48] } });
  behind(g, b, { pipes: [[0.44, 0.27], [0.545, 0.27]], r: 0.044, fins: [], y: [0.13, 0.25] }); calipers(g, b, FRONT, BACK, 0.785, VM.red);
  const foot = b.s.over(0, 1.9); stopLamp(g, foot.p, foot.n, 0.36, lod); return g;
}
