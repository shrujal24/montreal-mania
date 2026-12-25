/** On Mount Royal: the lit cross and the chalet with its lookout over the city. */
import { cornice, mark, storeys, box, Face, MT, PALE, rect } from './kit.ts';
import { beam, hip, slab, steps, text } from '../kit.ts';
import { pierced, win, door } from '../church-kit.ts';
import type { V3 } from '../../../core/geo.ts';

export const mountRoyalCross = mark({
  id: 'croix-du-mont-royal', name: 'Croix du Mont-Royal', blurb: 'Maisonneuve carried a wooden cross up here in 1643 to give thanks that a flood had spared the young town. This one of steel, 31 metres high, has been lit every night since Christmas Eve 1924.', x: -139.2, z: -1671, face: [0.55, 0.835],
  solid: [box(-2.6, -2.6, 2.6, 2.6)], clear: [box(-6, -6, 6, 6)], view: [6, 34, 0, 0], aloft: true,
  draw(g, hi) {
    const H = 31.4, W = 1.5, bar = (a: V3, b: V3, t = 0.16): void => { beam(g, a, b, t, t, [0, 1, 0], false); }; g.use(MT.granite); g.box(0, 0.5, 0, 6, 1, 6, 'y'); g.use(MT.steel);
    const mast = (y0: number, y1: number, h0: number, h1: number, n: number): void => { for (const a of [-1, 1]) for (const b of [-1, 1]) bar([a * h0, y0, b * h0], [a * h1, y1, b * h1], 0.2); for (let i = 0; i < n; i++) { const y = y0 + ((y1 - y0) * i) / n, z = y0 + ((y1 - y0) * (i + 1)) / n, p = h0 + ((h1 - h0) * i) / n, q = h0 + ((h1 - h0) * (i + 1)) / n; for (const [ax, az, bx, bz] of [[-1, 1, 1, 1], [1, 1, 1, -1], [1, -1, -1, -1], [-1, -1, -1, 1]] as const) { bar([ax * p, y, az * p], [bx * p, y, bz * p], 0.1); if (hi) { bar([ax * p, y, az * p], [bx * q, z, bz * q], 0.09); bar([bx * p, y, bz * p], [ax * q, z, az * q], 0.09); } } } };
    mast(1, 20, 2, W, 8); mast(20, H, W, W, 5); for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const a = s * (W + i * 1.7), b = s * (W + (i + 1) * 1.7); for (const y of [21.4, 24.4]) for (const z of [-W, W]) bar([a, y, z], [b, y, z], 0.18); for (const z of [-W, W]) { bar([a, 21.4, z], [b, 24.4, z], 0.1); bar([b, 21.4, z], [b, 24.4, z], 0.1); } bar([b, 21.4, -W], [b, 21.4, W], 0.12); bar([b, 24.4, -W], [b, 24.4, W], 0.12); }
    // the lamps along its edges
    g.use(MT.lamp); for (const z of [W + 0.12, -W - 0.12]) { for (let y = 3; y < H; y += hi ? 1.25 : 2.5) for (const s of [-1, 1]) if (!(y > 21 && y < 25)) g.box(s * (y < 20 ? 2 - ((y - 1) / 19) * 0.5 : W), y, z * (y < 20 ? 1.3 : 1), hi ? 0.36 : 0.5, hi ? 0.36 : 0.6, 0.12); for (let x = W; x < 8.6; x += 1.15) for (const s of [-1, 1]) for (const y of [21.4, 24.4]) g.box(s * x, y, z, 0.36, 0.36, 0.12); for (const x of [-0.8, 0, 0.8]) g.box(x, H, z, 0.36, 0.36, 0.12); }
  },
  lights: [{ pos: [0, 8, 5], color: [1, 0.97, 0.92], intensity: 120, range: 42 }],
});

export const chalet = mark({
  id: 'chalet-du-mont-royal', name: 'Belvédère Kondiaronk', blurb: 'The chalet of 1932 and its terrace, named after the Huron chief who made the Great Peace of 1701 possible. The best view of the city: the towers of downtown, the river, and on clear days the hills of Vermont.', x: -584.4, z: -1333.5, face: [-0.352, 0.936],
  solid: [box(-27.6, -26, 27.6, 0)], clear: [/* the terrace too, which the City's model has as a flat roof */ box(-40, -46, 40, 76)], view: [0, 40, -10, 200],
  draw(g, hi) {
    const M = box(-18, -26, 18, 0), W = { ...PALE, wall: MT.cream }; const f = Face.from(-18, 0, 18, 0); pierced(g, f, hi, W, rect(0, 0, 36, 9.6), [5, 10.2, 15.4, 20.6, 25.8, 31].map((c, i) => (i === 2 || i === 3 ? door(c, 2.6, 5, { k: 0.5, sill: 0.6, orders: 0, door: MT.oak }) : win(c, 2.6, 1.4, 5.4, { k: 0.5, glass: MT.pane, bars: 4 })))); storeys(g, hi, M, W, 0, 9.6, [[1.4, 5.4, 2.4, 5, 0.5]], [1]); cornice(g, M, 9.2, 0.7, 0.8, MT.pale); g.use(MT.copper); hip(g, -19, -27, 19, 1, 9.9, 7);
    for (const s of [-1, 1]) { const r = box(s * 22.8 - 4.8, -23, s * 22.8 + 4.8, -2.4); storeys(g, hi, r, W, 0, 6.4, [[1.2, 4, 1.8, 4, 0.5]]); cornice(g, r, 6, 0.5, 0.6, MT.pale); g.use(MT.copper); hip(g, s * 22.8 - 5.4, -23.6, s * 22.8 + 5.4, -1.8, 6.6, 3.6); g.use(MT.pale); g.box(s * 15, 17, -13, 1.6, 4, 2.4); }
    g.use(MT.granite); steps(g, f, 10, 26, 0, 4, 0.15, 0.36, 0.2); if (hi) { slab(g, f, 0, 0, 36, 0.9, 0, 0.18, 'b'); text(g.use(MT.bronze), f, 'CHALET DU MONT-ROYAL', 18, 8, 0.5, { center: true, depth: 0.03, d: 0.02 }); }
  },
  lights: [-9, 9].map((x) => ({ pos: [x, 4.5, 4] as V3, color: [1, 0.82, 0.58] as V3, intensity: 30, range: 20 })),
});
