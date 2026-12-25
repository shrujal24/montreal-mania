/**
 * A two-door coupé of the Bavarian kind: long wheelbase, a bonnet with a dome, two tall upright openings in the nose, a short boot lid with a lip and four pipes.
 * Drawn here by eye and by published dimensions, with no badge.
 */
import { Geo, type V2 } from '../../core/geo.ts';
import { type Body, buildBody, type Look, type Side } from './kit/body.ts';
import type { CarDef } from './kit/carshell.ts';
import { lamp, skirt, trimmings, wheels } from './kit/features.ts';
import { VM } from './kit/mats.ts';
import { hump, mix, ramp, vault } from './kit/math.ts';
import { stopLamp, type WheelStyle } from './kit/parts.ts';
import type { Patch } from './kit/patch.ts';
import { behind, calipers } from './supergt.ts';

const DEF: CarDef = {
  len: 4.79, zF: -1.52, zR: 1.337, tyreR: 0.345, tyreW: 0.275, track: 0.805, archR: 0.374, archUp: 0.006,
  half: [[-2.395, 0.86], [-2.0, 0.915], [-1.52, 0.944], [-0.8, 0.9], [0.2, 0.896], [0.8, 0.915], [1.337, 0.95], [1.9, 0.925], [2.395, 0.86]],
  crease: [[-2.395, 0.7], [-2.0, 0.76], [-1.52, 0.8], [-0.6, 0.815], [0.4, 0.84], [1.337, 0.89], [2.395, 0.92]],
  belt: [[-2.395, 0.9], [-1.5, 0.945], [-0.9, 0.95], [0, 0.965], [0.8, 0.99], [1.4, 1.02], [2.395, 1.03]],
  sill: 0.165, tuck: 0.05, ledge: [[-1.4, 0], [-0.9, 0.018], [-0.2, 0.03], [0.6, 0.05], [1.0, 0.09], [1.5, 0.15], [2.0, 0.14], [2.395, 0.1]],
  ledgeSoft: [[-0.9, 0.03], [0.5, 0.032], [1.0, 0.06], [1.6, 0.11], [2.395, 0.12]],
  glass: [0.4, 0.42], flare: [0.026, 0.19], creaseSoft: 0.018, barrel: 0.1, hollow: 0.02, lean: 0.34,
  lower: [[-2.395, 0.72], [-2.25, 0.79], [-2.0, 0.86], [-1.6, 0.93], [-1.2, 0.975], [-0.9, 1.0], [0, 1.03], [1.4, 1.065], [1.8, 1.075], [2.15, 1.082], [2.32, 1.1], [2.395, 1.105]],
  crown: [[-2.395, 0.12], [-1.8, 0.09], [-1.2, 0.08], [-0.6, 0.08], [1.4, 0.05], [2.395, 0.04]],
  screen: { a: [-1.05, 0.965], b: [-0.18, 1.348], sag: 0.02, bow: 0.34 },
  roof: vault([0.2, 1.393], [[-0.5, 9], [-0.1, 4], [0.2, 0], [0.5, -3], [0.8, -8.5], [1.1, -15], [1.35, -19.5], [1.6, -21.5], [2.2, -22]]), roofCrown: 0.075,
  back: { bow: 0.24, over: [0.75, 1.2] },
  nose: [[0.12, -2.2], [0.2, -2.3], [0.32, -2.365], [0.45, -2.392], [0.6, -2.394], [0.7, -2.372], [0.78, -2.31], [0.86, -2.19], [0.95, -2.0], [1.05, -1.75]],
  tail: [[0.15, 2.18], [0.24, 2.27], [0.36, 2.335], [0.5, 2.37], [0.64, 2.378], [0.76, 2.366], [0.86, 2.352], [0.96, 2.364], [1.06, 2.39], [1.12, 2.395], [1.22, 2.33]],
  noseBow: [0.17, 0.34], tailBow: [0.13, 0.28], cornerF: [0.42, 0.55], cornerR: [0.36, 0.48],
  edgeIn: [[-2.395, 0.2], [-1.7, 0.15], [-1.1, 0.1], [-0.6, 0.07], [0.3, 0.12], [1.2, 0.11], [1.9, 0.1], [2.395, 0.1]],
  edgeDown: [[-2.395, 0.11], [-1.7, 0.1], [-1.1, 0.08], [-0.6, 0.065], [0.3, 0.09], [1.2, 0.085], [1.9, 0.075], [2.395, 0.06]],
  fan: { x: 0.45, zf: -1.93, zr: 1.88, rf: 0.5, rr: 0.48 },
  // two folds along the bonnet that run into the openings
  relief: { top: (x, z) => 0.02 * hump((x - 0.3 - 0.07 * (z + 2)) / 0.13) * ramp(-2.3, -1.9, z) * ramp(-1.0, -1.3, z) },
};
function front(b: Body, p: Patch, side: Side): void {
  const near = !b.lod, s = b.s, F = (l: V2[]) => b.front(l), cy = (u: number) => b.crestU(u);
  const tall: V2[] = [[0.034, 0.4], [0.06, 0.335], [0.12, 0.315], [0.215, 0.325], [0.258, 0.375], [0.275, 0.55], [0.268, 0.69], [0.235, 0.742], [0.16, 0.752], [0.07, 0.742], [0.036, 0.69]];
  if (b.lod === 2) { p.region({ poly: F([[0.03, 0.33], [0.26, 0.33], [0.27, 0.74], [0.03, 0.74]]), mat: VM.gap }); p.region({ poly: F([[-0.1, 0.17], [0.8, 0.19], [0.8, 0.3], [-0.1, 0.27]]), mat: VM.gap }); }
  else {
    skirt(b, p, -0.05, s.uz(-1.95, 0.22), (u) => 0.165 + 0.012 * ramp(0.6, 1.1, u), VM.gloss);
    if (near) p.region({ poly: F(tall.map(([x, y]) => [0.152 + (x - 0.152) * 1.09, 0.535 + (y - 0.535) * 1.04])), mat: VM.gloss });
    p.region({ poly: F(near ? tall : [[0.034, 0.34], [0.24, 0.325], [0.27, 0.7], [0.06, 0.745]]), mat: VM.gap, inset: near ? 0.045 : 0, wall: VM.gloss });
    if (near) for (let i = 0; i < 8; i++) { const y = 0.36 + i * 0.05; p.region({ poly: F([[0.045, y], [0.26, y], [0.262, y + 0.013], [0.045, y + 0.013]]), mat: VM.gloss, inset: 0.012, wall: VM.gap }); }
    // lower mouth and the slots that lead the air round the wheels
    p.region({ poly: F(near ? [[-0.08, 0.18], [0.5, 0.185], [0.56, 0.21], [0.53, 0.265], [0.46, 0.283], [-0.08, 0.283]] : [[-0.08, 0.18], [0.55, 0.19], [0.5, 0.283], [-0.08, 0.283]]), mat: VM.gap, inset: near ? 0.04 : 0, wall: VM.trim });
    p.region({ poly: F(near ? [[0.6, 0.235], [0.74, 0.225], [0.82, 0.26], [0.83, 0.44], [0.8, 0.5], [0.755, 0.49], [0.69, 0.4], [0.61, 0.33]] : [[0.6, 0.23], [0.82, 0.25], [0.8, 0.5], [0.61, 0.33]]), mat: VM.gap, inset: near ? 0.04 : 0, wall: VM.gloss });
  }
  const u0 = s.ux(0.4, 0.68), u1 = s.uz(-1.86, 0.78); lamp(b, p, side, {
    u0, u1, base: VM.housing, top: (u, t) => Math.min(cy(u) - 0.03, 0.762 + 0.05 * t), h: (t) => mix(0.085, 0.105, ramp(0, 0.35, t)) * (1 - ramp(0.55, 1.04, t)) + 0.008,
    glow: [{ t: [0.05, 0.36], f: [0.12, 0.26], mat: VM.head, n: 3 }, { t: [0.05, 0.1], f: [0.26, 0.78], mat: VM.head, n: 1 }, { t: [0.42, 0.74], f: [0.12, 0.26], mat: VM.head, n: 3 }, { t: [0.42, 0.47], f: [0.26, 0.78], mat: VM.head, n: 1 }, { t: [0.7, 0.86], f: [0.4, 0.8], mat: 'blink', n: 2 }],
    eyes: [[0.22, 0.58, 0.026], [0.56, 0.56, 0.026]], block: { t: [0.05, 0.6], f: [0.12, 0.85], mat: VM.head },
  });
}
function rear(b: Body, p: Patch, side: Side): void {
  const near = !b.lod, s = b.s, R = (l: V2[]) => b.rear(l);
  if (b.lod === 2) p.region({ poly: R([[0.8, 0.1], [0.78, 0.38], [-0.1, 0.4], [-0.1, 0.1]]), mat: VM.gloss });
  else {
    p.region({ poly: R(near ? [[0.86, 0.05], [0.84, 0.3], [0.76, 0.42], [0.64, 0.44], [0.5, 0.385], [-0.08, 0.385], [-0.08, 0.05]] : [[0.84, 0.05], [0.78, 0.42], [0.5, 0.385], [-0.1, 0.385], [-0.1, 0.05]]), mat: VM.gloss });
    if (near) { p.region({ poly: R([[0.79, 0.46], [0.815, 0.45], [0.82, 0.62], [0.795, 0.64]]), mat: VM.gap, inset: 0.02, wall: VM.gloss }); for (const x of [0.1, 0.2]) p.region({ poly: R([[x, 0.13], [x + 0.014, 0.13], [x + 0.014, 0.33], [x, 0.33]]), mat: VM.trim }); }
  }
  // lamps like an L laid on its side: a bar inwards, a leg down the corner
  const u0 = s.uz(1.96, 0.88), u1 = s.ux(0.3, 0.88, true); lamp(b, p, side, {
    u0, u1, base: near ? VM.housing : VM.tail, top: (_, t) => mix(0.965, 0.945, t), h: (t) => mix(0.05, 0.13, ramp(0, 0.3, t)) - 0.055 * ramp(0.55, 0.75, t), n: 14,
    glow: [{ t: [0.06, 0.96], f: [0.66, 0.9], mat: VM.tail, n: 9 }, { t: [0.06, 0.52], f: [0.14, 0.4], mat: VM.tail, n: 5 }, { t: [0.62, 0.86], f: [0.14, 0.5], mat: 'blink', n: 2 }, { t: [0.87, 0.95], f: [0.14, 0.5], mat: VM.back, n: 1 }], block: { t: [0.06, 0.96], f: [0.2, 0.95], mat: VM.tail },
  });
  if (near) p.region({ poly: R([[-0.08, 0.66], [0.27, 0.66], [0.285, 0.68], [0.285, 0.8], [0.27, 0.815], [-0.08, 0.815]]), mat: b.lid, inset: 0.02, wall: b.lid });
}
function flank(b: Body, p: Patch): void {
  const near = !b.lod, S = (l: V2[]) => b.side(l); p.region({ poly: S(b.lod === 2 ? [[-1.1, 0.05], [0.94, 0.05], [0.94, 0.22], [-1.1, 0.22]] : [[-1.13, 0.05], [0.96, 0.05], [0.95, 0.21], [-1.12, 0.21]]), mat: VM.gloss }); if (b.lod === 2) return;
  p.region({ poly: S(near ? [[-1.07, 0.5], [-1.0, 0.49], [-0.985, 0.61], [-0.93, 0.7], [-0.96, 0.725], [-1.05, 0.7]] : [[-1.07, 0.5], [-1.0, 0.5], [-0.94, 0.72], [-1.05, 0.7]]), mat: VM.gap, inset: near ? 0.025 : 0, wall: VM.gloss });
}
const LOOK: Look = {
  def: DEF, ends: 0.055, low: { chin: 0.145, tail: 0.19 }, paint: { body: VM.paint }, pitch: 0.14, pitchTop: 0.16, upper: 0.042,
  window: { frame: 0.032, rear: [[1.2, 0.05], [1.18, 0.3], [0.86, 1]], pillars: [[0.6, 0.045, -0.24]], trim: VM.gloss },
  doors: [[[-0.8, 0.952], [-0.845, 0.86], [-0.86, 0.66], [-0.84, 0.42], [-0.78, 0.27], [-0.6, 0.238], [0, 0.235], [0.5, 0.24], [0.62, 0.28], [0.655, 0.44], [0.685, 0.64], [0.71, 0.82], [0.7, 0.985]]],
  hood: { face: [[0, 0.79], [0.2, 0.79], [0.36, 0.785], [0.46, 0.79]], top: [[0.56, -2.05], [0.64, -1.7], [0.69, -1.3], [0.7, -1.05], [0.68, -0.94]] },
  trunk: { face: [[0, 0.62], [0.3, 0.62], [0.36, 0.64], [0.38, 0.9]], top: [[0.62, 2.2], [0.63, 1.85], [0.6, 1.62]] },
  screen: { pillar: 0.046, z0: -0.98, z1: -0.17, cowl: 0.06 }, backlight: { pillar: 0.07, z0: 0.92, z1: 1.55 },
  belt(b, p, side) { flank(b, p); front(b, p, side); rear(b, p, side); },
  over(b, p) {
    if (b.lod === 2) return; const near = !b.lod;
    p.region({ poly: [[-0.08, 2.29], [0.5, 2.27], [0.66, 2.2], [0.68, 2.23], [0.52, 2.33], [-0.08, 2.36]], mat: VM.gloss }); // the lip on the boot lid
    if (near) p.region({ poly: [[0.34, -1.62], [0.47, -1.56], [0.475, -1.5], [0.35, -1.56]], mat: VM.gap, inset: 0.016, wall: VM.gloss });
  },
};
const FRONT: WheelStyle = { r: 0.342, w: 0.265, rim: 0.266, kind: 'twin' }, BACK: WheelStyle = { r: 0.35, w: 0.285, rim: 0.272, kind: 'twin' };
export function kidney(lod: number): Geo {
  const g = new Geo(), b = buildBody(LOOK, lod, g); wheels(b, g, FRONT, BACK, 0.805, VM.blue);
  trimmings(b, g, { body: VM.paint, reg: 'R84 BVD', mirror: { z: -0.62, y: 1.01, size: [0.19, 0.12, 0.12] }, handles: { z: [0.47], up: 0.02, len: 0.21 }, plateF: 0.44, plateR: 0.735, sink: -0.003, wipers: { z0: -0.98, bow: 0.34, x: [[-0.5, 0.27], [0, 0.65]], blade: [0.6, 0.48] } });
  behind(g, b, { pipes: [[0.46, 0.29], [0.565, 0.295]], r: 0.046, fins: [0.32], y: [0.14, 0.33] }); calipers(g, b, FRONT, BACK, 0.805, VM.blue);
  const foot = b.s.over(0, 1.52); stopLamp(g, foot.p, foot.n, 0.3, lod); return g;
}
