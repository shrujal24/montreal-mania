/** Notre-Dame Basilica, 1824-29 by James O'Donnell, its towers finished in 1843: two square towers of grey limestone, 69 m high, and three tall pointed arches between them. */
import { battlement, buttress, corbels, cross, gabled, oct, slope } from '../church-kit.ts';
import { CH, Face, GREY, MT, box, course, figure, mark, rect, row } from './kit.ts';
import { pierced, win } from '../church-kit.ts';
import type { Geo } from '../../../core/geo.ts';

const TX = 14.7, H = 5.7, TOP = 61, NAVE = 19.4, BACK = -88;
function tower(g: Geo, hi: boolean, x: number): void {
  const z = -H, r = box(x - H, z - H, x + H, z + H); for (const f of Face.ring(r)) {
    const front = f.nz > 0.5; pierced(g, f, hi, GREY, rect(0, f.nz < -0.5 || f.nx * x < 0 ? 24 : 0, 2 * H, TOP), [
      ...(front ? [win(H, 3.1, 0.4, 7.4, { depth: 1.1, glass: MT.oak, bars: 0, sill: false, label: 0.3 })] : f.nz < -0.5 || f.nx * x < 0 ? [] : [win(H, 2.4, 5, 10, { lights: 2, label: 0.25 })]),
      ...(f.nz < -0.5 || f.nx * x < 0 ? [] : [win(H, 2.6, 15.5, 21, { lights: 2, label: 0.25 })]), win(H, 2.8, 28, 35.5, { lights: 2, label: 0.3, fill: 'louvres', depth: 0.45 }), ...[-1.75, 1.75].map((o) => win(H + o, 2.1, 43, 54, { fill: 'louvres', label: 0.28, depth: 0.6 }))]);
    if (hi) for (const v of [13.2, 25.2, 40, 57.6]) corbels(g, f, 0.6, 2 * H - 0.6, v, 0.95, MT.pale, { arched: v > 50 });
  }
  for (const [y, h] of [[12.9, 0.4], [24.9, 0.5], [39.7, 0.5], [57.4, 0.6]] as const) course(g, r, y, 0.32, h, MT.pale);
  for (const a of [-1, 1]) for (const b of [-1, 1]) { g.use(MT.grey); const px = x + a * (H - 0.25), pz = z + b * (H - 0.25); oct(g, px, pz, [[1.25, 0], [1.25, 40], [1.08, 40.4], [1.08, 65.4]]); g.use(MT.pale); oct(g, px, pz, [[1.08, 65], [1.35, 65.3], [1.35, 65.9], [0.95, 66]]); g.use(MT.grey); oct(g, px, pz, [[0.92, 66], [0.05, 69.2]]); }
  battlement(g, r, TOP, { ...GREY, trim: MT.pale }, { low: 1.4, h: 1.5, w: 1.1, t: 0.5, hi }); g.use(MT.lead); g.cap(r, TOP + 0.05);
}
export const notreDame = mark({
  id: 'notre-dame', name: 'Basilique Notre-Dame', blurb: 'The parish church of old Montréal, begun in 1824 by James O\'Donnell. The towers of 69 metres are called Persévérance and Tempérance; the great bell in the western one, le Gros Bourdon, weighs about eleven tonnes.',
  x: 802.95, z: 634.15, face: [-0.11, -0.994], solid: [box(-20.5, -13, 20.5, 0.4), box(-NAVE - 0.6, BACK, NAVE + 0.6, -12), box(-14, -108, 14, BACK)], clear: [box(-24, -114, 26, 2)], view: [4, 62, 0, 0],
  draw(g, hi) {
    for (const s of [-1, 1]) tower(g, hi, s * TX);
    // three arches of a deep porch, saints in the niches above them, a gallery of windows, battlements
    const W = TX - H, f = Face.from(-W, -1.2, W, -1.2), c = W, ARCH = 5.35; pierced(g, f, hi, GREY, rect(0, 0, 2 * W, 37.5), [...[-1, 0, 1].map((i) => win(c + i * 5.75, ARCH - 0.7, 0.35, 10.2, { depth: 3.4, glass: MT.dark, bars: 0, sill: false, label: 0.45 })), ...[-1, 0, 1].map((i) => win(c + i * 5.75, 2.3, 18.4, 22.4, { fill: 'blind', depth: 1.2, label: 0.3 })), ...row(0.8, 2 * W - 0.8, 7, 1.35, 28, 32.2, { k: 1, label: 0.16, bars: 1 })]);
    g.use(MT.oak); for (const i of [-1, 0, 1]) { const q = f.sub(0, f.len, 0, -3.3); g.quad(q.p(c + i * 5.75 - 1.5, 0.35), q.p(c + i * 5.75 + 1.5, 0.35), q.p(c + i * 5.75 + 1.5, 5), q.p(c + i * 5.75 - 1.5, 5)); }
    for (const v of [16.4, 26, 34.6]) { g.use(MT.pale); const q = box(-W, -8, W, -1.2); course(g, q, v, 0.3, 0.45, MT.pale); } if (hi) { corbels(g, f, 0.2, 2 * W - 0.2, 35.6, 0.9, MT.pale, { arched: true }); for (const i of [-1, 0, 1]) { const p = f.p(c + i * 5.75, 18.5, -0.55); figure(g, p[0], p[1], p[2], 3.3, MT.cream); } }
    battlement(g, box(-W, -8, W, -1.2), 37.5, GREY, { low: 1.2, h: 1.3, w: 1, t: 0.45, hi }); g.use(MT.lead); g.cap(box(-W, -9, W, -1.2), 37.6);
    // the nave under its long roof, buttresses between lancets
    const L = -BACK - 11, side = (s: number): Face => (s > 0 ? Face.from(NAVE, -11, NAVE, BACK) : Face.from(-NAVE, BACK, -NAVE, -11)); for (const s of [1, -1]) { const q = side(s), n = 9; pierced(g, q, hi, GREY, rect(0, 0, L, 20.5), row(0, L, n, 2.5, 5, 14, { k: 1, lights: 2, label: 0.24, bars: 3, glass: CH.blue })); for (let i = 0; i <= n; i++) { const u = Math.min(L - 1.1, Math.max(0, (L * i) / n - 0.55)); buttress(g, q, u, u + 1.1, 0, [{ y: 9, p: 1.4, slope: 0.8 }, { y: 18, p: 0.8, slope: 1 }], GREY, hi); }
      const a = q.p(0, 20.3, 0.4), b = q.p(L, 20.3, 0.4); slope(g, hi, a, b, [0, 32.5, b[2]], [0, 32.5, a[2]], MT.copper, { seams: hi ? 1.2 : 0 }); }
    const back = Face.from(NAVE, BACK, -NAVE, BACK); pierced(g, back, hi, GREY, gabled(0, 2 * NAVE, 0, 20.5, 32.4)); const fr = Face.from(-NAVE, -11.2, NAVE, -11.2); g.use(MT.grey); pierced(g, fr, false, GREY, gabled(0, 2 * NAVE, 20, 20.5, 32.4));
    // chapel of the Sacred Heart behind it
    const ch = box(-14, -108, 14, BACK); for (const q of Face.ring(ch)) if (q.nz < 0.5) pierced(g, q, hi, GREY, rect(0, 0, q.len, 15), row(0, q.len, q.len > 25 ? 5 : 4, 1.8, 4, 9.5, { k: 1, label: 0.2 })); g.use(MT.copper); g.cap(ch, 15); course(g, ch, 14.4, 0.35, 0.6, MT.pale); cross(g, Face.from(-1, BACK + 0.2, 1, BACK + 0.2), 1, 32.6, 0, 3, MT.gold);
  },
  lights: [-14.7, 0, 14.7].map((x) => ({ pos: [x, 3.5, 6] as [number, number, number], color: [1, 0.86, 0.66] as [number, number, number], intensity: 60, range: 34, dir: [0, 0.9, -0.42] as [number, number, number], cone: 0.7 })),
});
