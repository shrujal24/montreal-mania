/** A parking ticket: the yellow slip that somebody finds under the wiper, folded once or in its clear sleeve. */
import { Geo, type V3 } from '../../core/geo.ts';
import { defineMaterial } from '../../core/materials.ts';
import { GLYPH } from './kit/glyphs.ts';
import type { VehicleId } from './index.ts';

const paper = defineMaterial('ticket.paper', { color: [0.86, 0.6, 0.07], rough: 0.85, noSnow: true }), ink = defineMaterial('ticket.ink', { color: [0.03, 0.03, 0.035], rough: 0.7, noSnow: true }), sleeve = defineMaterial('ticket.sleeve', { color: [0.62, 0.64, 0.62], rough: 0.12, coat: 0.6, noSnow: true });

/** Where the glass is under the middle of the driver's blade, and how steep it is there (radians). Measured on the near models; the blades are in the `trimmings` of each car. */
export const BLADE: Partial<Record<VehicleId, readonly [x: number, y: number, z: number, slope: number]>> = {
  sedan: [-0.24, 1.024, -1.105, 0.471], hatch: [-0.23, 1.013, -1.018, 0.503], suv: [-0.24, 1.165, -1.118, 0.564], pickup: [-0.27, 1.412, -1.014, 0.603], van: [-0.32, 1.475, -1.882, 0.78],
  electric: [-0.24, 0.975, -1.216, 0.503], crossover: [-0.24, 1.105, -1.217, 0.555], supergt: [-0.24, 1.05, -0.8, 0.54], fastback: [-0.24, 1.09, -0.92, 0.49],
  tallhatch: [-0.23, 1.068, -1.079, 0.534],
};

/** Half its width; how far it reaches below the blade and above it, metres. */
const HALF = 0.051, LOW = -0.036, HIGH = 0.104;
/** Lies on the glass: the blade crosses it at the origin, +Z runs up the screen, +Y away from it. `clear` = in a sleeve; `skew` = turned a little, as it was tucked in. */
export function ticketModel(clear: boolean, skew: number): Geo[] {
  const sn = Math.sin(skew), cs = Math.cos(skew), roll = 0.085;
  return [0, 1].map((lod) => {
    const g = new Geo();
    /** Read from in front of the car: a to the right, b up the glass, `up` above the sheet. The free end stands off a little. */
    const P = (a: number, b: number, up: number): V3 => { const x = -a * cs - b * sn, z = b * cs - a * sn, t = Math.max(0, b - 0.012) / (HIGH - 0.012); return [x, 0.007 + x * roll + 0.016 * t * t + up, z]; };
    const sheet = (m: number, a0: number, a1: number, b0: number, b1: number, up: number, n = 1) => { g.use(m); for (let i = 0; i < n; i++) { const c = b0 + ((b1 - b0) * i) / n, d = b0 + ((b1 - b0) * (i + 1)) / n; g.quad(P(a0, c, up), P(a1, c, up), P(a1, d, up), P(a0, d, up)); } };
    const under = (m: number, up: number) => { g.use(m).quad(P(HALF, LOW, up), P(-HALF, LOW, up), P(-HALF, HIGH, up), P(HALF, HIGH, up)); };
    if (lod) { sheet(paper, -HALF, HALF, LOW, HIGH, 0); under(paper, -0.0006); return g; }
    const e = clear ? 0.007 : 0; if (clear) { sheet(sleeve, -HALF - 0.004, HALF + 0.004, LOW - 0.004, HIGH + 0.005, 0, 4); under(sleeve, -0.0006); } else { sheet(paper, -HALF + 0.003, HALF, LOW, HIGH - 0.006, -0.0025, 4); under(paper, -0.0034); }
    const top = clear ? 0.0008 : 0.0006; sheet(paper, -HALF + e * 0.5, HALF - e * 0.5, LOW + e * 0.5, HIGH - e * 0.5, top, 4);
    // what is printed on it: a heading, a frame with lines in it, a bar code
    const on = top + 0.0006, bar = (a0: number, a1: number, b0: number, b1: number) => sheet(ink, a0, a1, b0, b1, on);
    const words = (s: string, b: number, h: number, step: number) => { g.use(ink); [...s].forEach((c, i) => { const a = (i - s.length / 2) * step + step * 0.12; for (const [x0, y0, x1, y1] of GLYPH[c] ?? []) { const k = step * 1.25, ax = a + x0! * k, ay = b + y0! * h, bx = a + x1! * k, by = b + y1! * h, l = Math.hypot(bx - ax, by - ay) || 1, w = h * 0.075, nx = (-(by - ay) / l) * w, ny = ((bx - ax) / l) * w; g.quad(P(ax + nx, ay + ny, on), P(ax - nx, ay - ny, on), P(bx - nx, by - ny, on), P(bx + nx, by + ny, on)); } }); };
    words('PARKING VIOLATION', 0.083, 0.0082, 0.0052); bar(-0.043, 0.043, 0.0785, 0.0795);
    for (const [b, w] of [[0.07, 0.03], [0.062, 0.05], [0.054, 0.024], [0.046, 0.06], [0.038, 0.042]] as const) { bar(-0.042, -0.042 + w, b, b + 0.0022); if (w < 0.045) bar(0.016, 0.04, b, b + 0.0022); }
    for (let i = 0; i < 16; i++) bar(-0.03 + i * 0.0038, -0.03 + i * 0.0038 + (i % 3 ? 0.0011 : 0.0022), -0.03, -0.014);
    return g;
  });
}
