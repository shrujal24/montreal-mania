/** Old Montréal and the Old Port: city hall, Bonsecours Market, the sailors' chapel, the clock tower, the observation wheel, Nelson's column and the Bank of Montréal. */
import { cornice, course, dial, figure, mark, row, storeys, box, rect, CH, Face, GREY, MT, PALE } from './kit.ts';
import { TAU, balustrade, beam, column, hip, ringCircle, skirt, slab, steps, sweep, PROFILE, text } from '../kit.ts';
import { cross, dome, gabled, oct, pierced, pinnacle, rose, slope, win, door } from '../church-kit.ts';
import type { Geo, V3 } from '../../../core/geo.ts';

/** Steep roof with a flat top and round-headed dormers: the Second Empire. */
function mansard(g: Geo, hi: boolean, r: number[], y: number, h: number, inn: number, mat: number, dormers = 0): void {
  const [x0, z0, , z1, x1] = r as [number, number, number, number, number], top = box(x0 + inn, z0 + inn, x1 - inn, z1 - inn); g.use(mat); skirt(g, r, y, top, y + h); g.cap(top, y + h); course(g, top, y + h - 0.1, 0.18, 0.4, MT.lead); if (!dormers) return;
  for (const f of Face.ring(r)) { const n = Math.max(1, Math.round(f.len / dormers)); for (let i = 0; i < n; i++) { const u = ((i + 0.5) * f.len) / n, q = f.sub(0, f.len, y, -0.25); g.use(MT.pale); slab(g, q, u - 0.95, 0.3, u + 0.95, 2.6, -inn * 0.7, 0, 'b'); g.use(MT.pane); g.quad(q.p(u - 0.6, 0.6, 0.02), q.p(u + 0.6, 0.6, 0.02), q.p(u + 0.6, 2.3, 0.02), q.p(u - 0.6, 2.3, 0.02)); g.use(mat); g.quad(q.p(u - 1.1, 2.55, 0.15), q.p(u + 1.1, 2.55, 0.15), q.p(u + 0.7, 3.2, -inn * 0.6), q.p(u - 0.7, 3.2, -inn * 0.6)); if (hi) g.face3(q.p(u - 1.1, 2.6, 0.12), q.p(u + 1.1, 2.6, 0.12), q.p(u, 3.3, 0.02)); } }
}
const HALL = box(-34, -40, 34, -2);
export const cityHall = mark({
  id: 'hotel-de-ville', name: 'Hôtel de Ville', blurb: 'City hall since 1878, rebuilt after the fire of 1922 with a steel frame inside the old walls. The copper roofs and the bell tower are lit up every night.', x: 1297.3, z: 562, face: [0.066, 0.998],
  solid: [HALL, box(-7, -3, 7, 1.5)], clear: [box(-39, -48, 40, 9)], view: [-6, 46, 0, -4],
  draw(g, hi) {
    storeys(g, hi, HALL, PALE, 0, 16.4, [[1, 3.3, 1.3, 3.6], [6, 8.8, 1.45, 3.6, 0.5], [12, 14.4, 1.35, 3.6]]); course(g, HALL, 4.7, 0.25, 0.4, MT.cream); course(g, HALL, 10.9, 0.2, 0.35, MT.cream); cornice(g, HALL, 16.1, 0.8, 1.1, MT.cream); mansard(g, hi, box(-34.2, -40.2, 34.2, -1.8), 17.2, 6.4, 2.6, MT.copper, 5.6);
    for (const [x, z] of [[-29, -7.4], [29, -7.4], [-29, -34.6], [29, -34.6]] as const) { const r = box(x - 6, z - 6, x + 6, z + 6.2); storeys(g, hi, r, PALE, 0, 18, [[1, 3.4, 1.5, 4], [6, 9, 1.6, 4, 0.5], [12, 15, 1.5, 4]]); cornice(g, r, 17.6, 0.8, 1, MT.cream); mansard(g, hi, box(x - 6.2, z - 6.2, x + 6.2, z + 6.4), 18.6, 8.2, 2.2, MT.copper, 6); if (hi) for (const a of [-1, 1]) for (const b of [-1, 1]) g.cylinder([x + a * 4, 26.6, z + b * 4], [x + a * 4, 28.8, z + b * 4], 0.09, 0.03, 5); }
    const c = box(-7.5, -16, 7.5, -0.6); storeys(g, hi, c, PALE, 0, 22.5, [[6, 9.4, 1.8, 4.4, 0.5], [12, 15.4, 1.7, 4.4, 0.5], [18.3, 20.8, 1.3, 3.4]]); cornice(g, c, 22, 0.8, 1, MT.cream); mansard(g, hi, box(-7.7, -16.2, 7.7, -0.4), 23, 7, 2.4, MT.copper, 7);
    const t = box(-3.4, -11.6, 3.4, -4.8); storeys(g, hi, t, PALE, 29, 37, [[33.6, 34.4, 0.7, 5]]); for (const f of Face.ring(t)) dial(g, hi, f, 3.4, 33.6, 1.5); cornice(g, t, 36.6, 0.5, 0.7, MT.cream); g.use(MT.copper); oct(g, 0, -8.2, [[3.4, 37.3], [2.7, 40], [2.4, 40.4]]); if (hi) for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; g.use(MT.copper); g.cylinder([Math.cos(a) * 2, 40.4, -8.2 + Math.sin(a) * 2], [Math.cos(a) * 2, 43.8, -8.2 + Math.sin(a) * 2], 0.2, 0.2, 6); } else { g.use(MT.dark); oct(g, 0, -8.2, [[1.9, 40.4], [1.9, 43.8]]); } g.use(MT.copper); oct(g, 0, -8.2, [[2.6, 43.8], [2.3, 44.4], [1.2, 46.6], [0.4, 48.4], [0.05, 52.6]]);
    // porch with a balcony, from which General de Gaulle spoke in 1967
    g.use(MT.cream); for (const x of [-5.4, -2.4, 2.4, 5.4]) column(g, x, 1.2, 1, 5.4, 0.42, { capital: 'tuscan', lo: !hi, segs: hi ? 14 : 6 }); g.use(MT.pale); g.box(0, 5.8, 0.2, 13, 0.8, 4); steps(g, Face.from(-6.5, 1.2, 6.5, 1.2), 0, 13, 0, 6, 0.165, 0.34, 0.8); g.box(0, 0.5, 0.6, 13, 1, 2.8, 'y'); g.use(MT.cream); balustrade(g, [-6.4, -0.6, -6.4, 2, 6.4, 2, 6.4, -0.6], false, 6.2, 1, 0.24, { lo: !hi, pier: 4 });
    if (hi) { g.use(MT.steel); g.cylinder([0, 52.4, -8.2], [0, 56, -8.2], 0.05, 0.03, 5); }
  },
  lights: [-26, -9, 9, 26].map((x) => ({ pos: [x, 1, 7] as V3, color: [0.86, 1, 0.9] as V3, intensity: 70, range: 32, dir: [0, 0.88, -0.47] as V3, cone: 0.75 })),
});

const MB = box(-76, -11.6, 76, 11.6), MC = box(-15, -15, 15, 13.4);
export const bonsecoursMarket = mark({
  id: 'marche-bonsecours', name: 'Marché Bonsecours', blurb: 'The silver dome of Old Montréal. William Footner\'s market of 1847 was also a concert hall, for one winter the parliament of Canada, and city hall until 1878.', x: 1419, z: 708.5, face: [-0.254, -0.967],
  solid: [MB, MC, box(-83, -13.5, -69, 13), box(69, -13.5, 83, 13)], clear: [box(-85, -18, 85, 18)], view: [-20, -78, 0, 0],
  draw(g, hi) {
    const rows = [[0.7, 3.2, 1.7, 3.9, 0.5], [5.4, 8.4, 1.5, 3.9], [10.4, 12.6, 1.4, 3.9]] as const;
    storeys(g, hi, MB, GREY, 0, 13.6, rows, [0, 2]); cornice(g, MB, 13.2, 0.7, 0.9, MT.pale); g.use(MT.tin); { const a = 11.9, y = 14, r = 18.4; g.quad([-76, y, a], [76, y, a], [76, r, 0], [-76, r, 0]); g.quad([76, y, -a], [-76, y, -a], [-76, r, 0], [76, r, 0]); }
    for (const s of [-1, 1]) { const r = box(s * 76 - 7, -13.4, s * 76 + 7, 13); storeys(g, hi, r, GREY, 0, 15.6, rows); cornice(g, r, 15.1, 0.8, 0.9, MT.pale); g.use(MT.tin); hip(g, s * 76 - 7.4, -13.8, s * 76 + 7.4, 13.4, 15.9, 4.4); for (const x of [-45, -15, 15, 45].filter((v) => v * s > 20)) { g.use(MT.grey); g.box(x, 17.4, 0, 1.4, 6, 4); } }
    storeys(g, hi, MC, GREY, 0, 18.4, [[5.4, 8.6, 1.7, 4.2], [11, 14.4, 1.7, 4.2, 0.5]]); cornice(g, MC, 17.9, 0.9, 1.1, MT.pale); g.use(MT.tin); g.cap(box(-15.6, -15.6, 15.6, 14), 19);
    // on Rue Saint-Paul a porch of six Doric columns, brought from England in cast iron
    const f = Face.from(9.6, -15, -9.6, -15); g.use(MT.pale); steps(g, f, 0.4, 18.8, 0, 9, 0.17, 0.32, 3.6); g.box(0, 0.76, -16.8, 18.4, 1.52, 3.6, 'y'); g.use(MT.cream); for (let i = 0; i < 6; i++) column(g, -8 + i * 3.2, -17.7, 1.52, 9.4, 0.62, { capital: 'tuscan', base: false, lo: !hi, segs: hi ? 16 : 6 }); g.use(MT.pale); g.box(0, 10.1, -16.9, 18.6, 1.4, 4); const pf = Face.from(9.3, -18.9, -9.3, -18.9); g.use(MT.grey); g.face3(pf.p(0, 10.8), pf.p(18.6, 10.8), pf.p(9.3, 14.2)); g.use(MT.tin); g.quad(pf.p(-0.3, 10.7, 0.3), pf.p(9.3, 14.5, 0.3), pf.p(9.3, 14.5, -4), pf.p(-0.3, 10.7, -4)); g.quad(pf.p(9.3, 14.5, 0.3), pf.p(18.9, 10.7, 0.3), pf.p(18.9, 10.7, -4), pf.p(9.3, 14.5, -4));
    // drum and dome
    g.use(MT.grey); g.extrude(ringCircle(0, 0, 9.4, 16), 18.8, 21.4, { topMat: MT.tin }); g.use(MT.white); g.cylinder([0, 21.4, 0], [0, 28, 0], 7.4, 7.4, hi ? 32 : 14, false); const n = 16; for (let i = 0; i < n; i++) { const a = ((i + 0.5) / n) * TAU, x = Math.cos(a) * 7.9, z = Math.sin(a) * 7.9; g.use(MT.cream); g.cylinder([x, 21.4, z], [x, 27.4, z], 0.34, 0.3, hi ? 8 : 4, false); const b = (i / n) * TAU, q = Face.from(Math.cos(b) * 7.46 + Math.sin(b) * 0.62, Math.sin(b) * 7.46 - Math.cos(b) * 0.62, Math.cos(b) * 7.46 - Math.sin(b) * 0.62, Math.sin(b) * 7.46 + Math.cos(b) * 0.62); g.use(MT.pane); const e = q.nx * Math.cos(b) + q.nz * Math.sin(b) > 0 ? q : q.back(); g.quad(e.p(0, 22.4, 0.05), e.p(e.len, 22.4, 0.05), e.p(e.len, 26.4, 0.05), e.p(0, 26.4, 0.05)); }
    g.use(MT.pale); sweep(g, ringCircle(0, 0, 7.5, hi ? 32 : 12), true, PROFILE.cornice(1, 1), 27.3); dome(g, hi, 0, 0, 28.2, 7.9, 9.6, MT.tin, 24); g.use(MT.white); g.cylinder([0, 37.4, 0], [0, 40.6, 0], 1.5, 1.4, 10, false); g.use(MT.tin); g.cylinder([0, 40.6, 0], [0, 42.6, 0], 1.9, 0.12, 10); g.use(MT.gold); g.cylinder([0, 42.5, 0], [0, 45.4, 0], 0.06, 0.03, 5);
  },
  lights: [-50, 0, 50].map((x) => ({ pos: [x, 0.8, 20] as V3, color: [1, 0.84, 0.62] as V3, intensity: 70, range: 34, dir: [0, 0.86, -0.5] as V3, cone: 0.8 })),
});

export const chapelBonsecours = mark({
  id: 'bon-secours', name: 'Chapelle Notre-Dame-de-Bon-Secours', blurb: 'The sailors\' church: founded by Marguerite Bourgeoys in 1655, built anew in 1771. On its roof Our Lady of the Harbour holds out her arms to the ships; Leonard Cohen put her into the song about Suzanne.', x: 1513.7, z: 665.4, face: [-0.323, -0.946],
  solid: [box(-10, -34, 10, 0)], clear: [box(-13, -44, 14, 4)], view: [5, 34, 0, -4],
  draw(g, hi) {
    const f = Face.from(-10, 0, 10, 0); pierced(g, f, hi, GREY, gabled(0, 20, 0, 11.5, 20), [door(10, 2.4, 3.6, { k: 0.5, sill: 0.4, orders: 1, door: MT.oak }), ...[4, 16].map((c) => door(c, 1.5, 2.9, { k: 0.5, sill: 0.4, orders: 0, door: MT.oak })), win(4, 1.4, 6.4, 8.8, { k: 0.5, glass: CH.blue }), win(16, 1.4, 6.4, 8.8, { k: 0.5, glass: CH.blue }), rose(10, 9.4, 1.6, { spokes: 8 })]);
    for (const s of [1, -1]) { const q = s > 0 ? Face.from(10, 0, 10, -34) : Face.from(-10, -34, -10, 0); pierced(g, q, hi, GREY, rect(0, 0, 34, 11.5), row(1, 33, 6, 1.7, 3.6, 7.8, { k: 0.5, glass: CH.blue })); slope(g, hi, q.p(0, 11.4, 0.4), q.p(34, 11.4, 0.4), [0, 20.2, -34], [0, 20.2, 0], MT.copper, { seams: hi ? 1 : 0 }); }
    const T = box(-2.6, -5.4, 2.6, -0.2); storeys(g, hi, T, GREY, 15, 24.5, [[20, 22.6, 1.1, 2.4, 0.5]]); cornice(g, T, 24, 0.45, 0.6, MT.pale); g.use(MT.copper); oct(g, 0, -2.8, [[2.5, 24.6], [2.2, 26], [1.9, 26.2], [1.9, 29.4], [2.2, 29.6], [1.6, 31.2], [0.9, 32.2], [0.8, 34.4], [1, 34.6], [0.05, 45]]); cross(g, Face.from(-1, -2.8, 1, -2.8), 1, 44.6, 0, 2, MT.gold); for (const s of [-1, 1]) pinnacle(g, hi, s * 8.8, -1.2, 0.9, 10, 15.5, 21, MT.grey, MT.copper);
    // the end towards the harbour: two turrets with angels and between them the copper Virgin, nine metres with her crown
    const b = Face.from(10, -34, -10, -34); pierced(g, b, hi, GREY, rect(0, 0, 20, 17), row(1, 19, 3, 2, 5, 11, { k: 0.5, glass: CH.blue })); g.use(MT.grey); g.box(0, 14.4, -31, 20, 5.2, 6, 'y'); for (const s of [-1, 1]) { g.use(MT.grey); oct(g, s * 8.4, -32, [[1.7, 12], [1.7, 20.4]]); g.use(MT.copper); oct(g, s * 8.4, -32, [[2, 20.4], [1.9, 20.8], [1.2, 23], [0.1, 24.4]]); figure(g, s * 8.4, 24.2, -32, 2.4, MT.bronze, 6); }
    g.use(MT.copper); oct(g, 0, -32, [[3, 17], [3, 21.4], [3.3, 21.6], [2.2, 24], [1.4, 24.6]]); const o = 24.6; figure(g, 0, o, -32, 7.6, MT.bronze, hi ? 14 : 7); g.use(MT.bronze); for (const s of [-1, 1]) g.cylinder([s * 0.7, o + 5.7, -32], [s * 2.6, o + 4.5, -34], 0.32, 0.2, 7); g.use(MT.gold); if (hi) for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; g.cylinder([Math.cos(a) * 0.95, o + 8.1, -32 + Math.sin(a) * 0.95], [Math.cos(a) * 1.1, o + 8.5, -32 + Math.sin(a) * 1.1], 0.1, 0.02, 4); }
  },
  lights: [{ pos: [0, 2, -40], color: [1, 0.85, 0.62], intensity: 80, range: 40, dir: [0, 0.95, 0.3], cone: 0.6 }],
});

export const clockTower = mark({
  id: 'tour-de-l-horloge', name: 'Tour de l\'Horloge', blurb: 'The clock tower at the end of its quay, 45 m high, remembers the seamen lost in the First World War. Its clock was made by the firm that built the works of Big Ben; 192 steps lead up.', x: 1973.2, z: 889.2, face: [0.363, 0.932],
  solid: [box(-3.6, -3.6, 3.6, 3.6), box(-1.2, -21, 1.2, -3), box(-2.4, -24.4, 2.4, -19.4)], clear: [box(-8, -28, 8, 7)], view: [-46, 4, 0, 0],
  draw(g, hi) {
    const S = PALE, W = { ...S, wall: MT.cream, trim: MT.white }, H = 3.3; g.use(MT.granite); g.extrude(box(-3.9, -3.9, 3.9, 3.9), 0, 3); const t = box(-H, -H, H, H); for (const f of Face.ring(t)) { pierced(g, f, hi, W, rect(0, 3, 2 * H, 30), [...[6, 12, 18, 24].map((v) => win(H, 0.8, v, v + 2.2, { k: 0, bars: 0, label: 0, glass: MT.pane })), ...(f.nz > 0.5 ? [door(H, 1.4, 5.4, { k: 0, sill: 3, orders: 0, door: MT.oak })] : [])]); for (const u of [0, 2 * H - 0.7]) { g.use(MT.white); slab(g, f, u, 3, u + 0.7, 30, 0, 0.18, 'tb'); } }
    cornice(g, t, 29.6, 0.7, 0.9, MT.white); const c = box(-2.9, -2.9, 2.9, 2.9); storeys(g, hi, c, W, 30.4, 37.2, []); for (const f of Face.ring(c)) dial(g, hi, f, 2.9, 33.8, 1.95); cornice(g, c, 36.8, 0.6, 0.8, MT.white);
    for (const a of [-1, 1]) for (const b of [-1, 1]) { g.use(MT.cream); g.box(a * 1.9, 39.2, b * 1.9, 0.6, 3.4, 0.6, 'yY'); } g.use(MT.white); g.box(0, 41.1, 0, 4.9, 0.5, 4.9); g.use(MT.bronze); g.cylinder([0, 38, 0], [0, 40.4, 0], 0.9, 0.5, 10); g.use(MT.copper); hip(g, -2.4, -2.4, 2.4, 2.4, 41.35, 2.4, 0.3); g.cylinder([0, 43, 0], [0, 45.4, 0], 0.12, 0.05, 6); g.use(MT.lamp); g.ellipsoid([0, 44.6, 0], [0.32, 0.32, 0.32], 8, 5);
    // curtain wall to a little sister of the tower
    g.use(MT.cream); g.box(0, 3.4, -12, 1.6, 6.8, 17.4, 'y'); g.use(MT.white); g.box(0, 6.95, -12, 2.1, 0.3, 17.4); const s = box(-2.2, -24, 2.2, -19.6); storeys(g, hi, s, W, 0, 13, [[4, 6, 0.8, 3], [8.6, 10.6, 0.8, 3]]); cornice(g, s, 12.6, 0.5, 0.7, MT.white); g.use(MT.copper); hip(g, -2.4, -24.2, 2.4, -19.4, 13.2, 1.8, 0.2);
  },
  lights: [{ pos: [7, 0.8, 7], color: [1, 0.93, 0.78], intensity: 90, range: 46, dir: [-0.16, 0.97, -0.16], cone: 0.5 }, { pos: [-7, 0.8, 7], color: [1, 0.93, 0.78], intensity: 90, range: 46, dir: [0.16, 0.97, -0.16], cone: 0.5 }],
});

/** The wheel: hub and rim, forty-two closed cabins. The plane of the wheel is x-y in its own frame. */
const HUB = 32.5, R = 27;
export const grandeRoue = mark({
  id: 'grande-roue', name: 'La Grande Roue de Montréal', blurb: 'Sixty metres high, 42 heated cabins: the observation wheel came to the Bonsecours Basin in 2017 for the city\'s 375th birthday and turns the whole year round.', x: 1497.4, z: 923.1, face: [0.571, 0.821],
  solid: [box(-14.5, -6.4, -9.5, -3.4), box(9.5, -6.4, 14.5, -3.4), box(-14.5, 3.4, -9.5, 6.4), box(9.5, 3.4, 14.5, 6.4), box(-6, -3, 6, 3)], clear: [box(-30, -8, 30, 8)], view: [-26, 66, 0, 0], aloft: true,
  draw(g, hi) {
    const N = 42, P = (a: number, r: number, z: number): V3 => [Math.cos(a) * r, HUB + Math.sin(a) * r, z]; g.use(MT.white); for (const z of [-1.5, 1.5]) for (const r of [R, R - 2.2]) g.tube(Array.from({ length: (hi ? 84 : 28) + 1 }, (_, i) => P((i / (hi ? 84 : 28)) * TAU, r, z)), r === R ? 0.16 : 0.1, hi ? 6 : 3, false);
    for (let i = 0; i < N; i++) { const a = (i / N) * TAU, b = ((i + 0.5) / N) * TAU; g.use(MT.white); if (hi || i % 2 === 0) { for (const z of [-1.5, 1.5]) beam(g, P(a, R, z), P(a, 1.2, z * 1.5), 0.05); beam(g, P(a, R, -1.5), P(a, R, 1.5), 0.1); } if (hi) for (const z of [-1.5, 1.5]) { beam(g, P(a, R, z), P(b, R - 2.2, z), 0.06); beam(g, P(b, R - 2.2, z), P(a + TAU / N, R, z), 0.06); } g.use(MT.lamp); if (hi) for (const z of [-1.62, 1.62]) { const e = P(b, R, z), k = P(b, R - 2.2, z); g.box(e[0], e[1], e[2], 0.22, 0.22, 0.06); g.box(k[0], k[1], k[2], 0.16, 0.16, 0.06); }
      const q = P(a, R + 1.2, 0); g.use(MT.white); g.box(q[0], q[1] - 0.75, 0, 1.9, 0.5, 2); g.use(MT.pane); g.box(q[0], q[1], 0, 1.8, 1.05, 1.9, 'yY'); g.use(MT.white); g.box(q[0], q[1] + 0.6, 0, 1.9, 0.18, 2); }
    g.cylinder([0, HUB, -3.4], [0, HUB, 3.4], 1.1, 1.1, 16); for (const z of [-3, 3]) for (const x of [-12, 12]) { g.use(MT.white); beam(g, [0, HUB, z], [x, 0.4, z * 1.6], 0.75, 0.75); g.use(MT.granite); g.box(x, 0.5, z * 1.6, 4, 1, 2.4, 'y'); } g.use(MT.white); g.box(0, 0.6, 0, 26, 0.5, 11); g.box(0, 3.4, 5, 8, 0.25, 3.4); g.use(MT.pane); g.box(0, 2, 5.4, 6.4, 2.6, 2, 'yY');
  },
  lights: [{ pos: [0, 5, 4], color: [0.75, 0.85, 1], intensity: 40, range: 26 }, { pos: [0, 5, -4], color: [0.75, 0.85, 1], intensity: 40, range: 26 }],
});

export const nelson = mark({
  id: 'colonne-nelson', name: 'Colonne Nelson', blurb: 'The oldest war monument of the city, put up at the head of Place Jacques-Cartier in 1809, more than thirty years before the one in London. The square below is all street artists, flowers and terraces in summer.', x: 1249.2, z: 600, face: [0.1, 0.995], solid: [box(-1.9, -1.9, 1.9, 1.9)], clear: [], view: [8, 44, 0, 0],
  draw(g, hi) { g.use(MT.grey); g.box(0, 0.4, 0, 4.4, 0.8, 4.4, 'y'); g.box(0, 2.4, 0, 3, 3.2, 3, 'y'); cornice(g, box(-1.5, -1.5, 1.5, 1.5), 3.7, 0.3, 0.4, MT.pale); g.use(MT.pale); column(g, 0, 0, 4.1, 18.4, 0.92, { capital: 'tuscan', lo: !hi, segs: hi ? 20 : 8 }); g.cylinder([0, 18.4, 0], [0, 19.2, 0], 0.7, 0.6, 10); figure(g, 0, 19.2, 0, 2.6, MT.cream, hi ? 10 : 6); },
});

export const bankOfMontreal = mark({
  id: 'banque-de-montreal', name: 'Siège de la Banque de Montréal', blurb: 'Canada\'s first bank built this temple on Place d\'Armes in 1847, after the Pantheon in Rome. Across the square, the statue of Maisonneuve, who founded the city in 1642.', x: 762.4, z: 537.2, face: [0.045, 0.999],
  solid: [box(-15.4, -27, 15.4, 0)], clear: [box(-17, -30, 17, 5)], view: [2, 34, 0, 0],
  draw(g, hi) {
    const r = box(-15.4, -27, 15.4, 0); storeys(g, hi, r, PALE, 0, 15.4, [[1.6, 4.6, 1.4, 4.2], [7.4, 11, 1.4, 4.2, 0.5]]); cornice(g, r, 14.9, 0.9, 1.1, MT.cream); g.use(MT.lead); g.cap(r, 16); const f = Face.from(-9.6, 0, 9.6, 0); g.use(MT.pale); steps(g, f, 0, 19.2, 0, 8, 0.16, 0.34, 4.6); g.box(0, 0.64, 2.3, 19.2, 1.28, 4.6, 'y'); g.use(MT.cream); for (let i = 0; i < 6; i++) column(g, -8.2 + i * 3.28, 3.6, 1.28, 12.4, 0.62, { capital: 'corinthian', lo: !hi, segs: hi ? 18 : 6 }); g.use(MT.pale); g.box(0, 13.3, 2.4, 19, 1.8, 5.2);
    const p = Face.from(-9.7, 5, 9.7, 5); g.use(MT.pale); g.face3(p.p(0, 14.2), p.p(19.4, 14.2), p.p(9.7, 18.6)); g.use(MT.lead); g.quad(p.p(-0.3, 14.1, 0.4), p.p(9.7, 18.9, 0.4), p.p(9.7, 18.9, -6), p.p(-0.3, 14.1, -6)); g.quad(p.p(9.7, 18.9, 0.4), p.p(19.7, 14.1, 0.4), p.p(19.7, 14.1, -6), p.p(9.7, 18.9, -6)); if (hi) for (const [u, h] of [[6, 1.5], [8.2, 2.3], [11.2, 2.3], [13.4, 1.5]] as const) { const q = p.p(u, 14.3, 0.16); figure(g, q[0], q[1], q[2], h, MT.cream, 6); }
    dome(g, hi, 0, -14, 16, 8.4, 7.6, MT.copper, 20); g.use(MT.copper); g.cylinder([0, 23.2, -14], [0, 25.2, -14], 1.3, 1.2, 10); g.cylinder([0, 25.2, -14], [0, 26.6, -14], 1.4, 0.1, 10); text(g.use(MT.bronze), Face.from(-9.6, 5, 9.6, 5), 'BANQUE DE MONTRÉAL', 9.6, 12.95, 0.75, { center: true, depth: 0.05, d: 0.02 });
  },
});
/** Where the founder stands on Place d'Armes. */
export const maisonneuve = mark({
  id: 'maisonneuve', name: 'Monument à Maisonneuve', blurb: 'Louis-Philippe Hébert\'s bronze of 1895 on Place d\'Armes: Paul de Chomedey de Maisonneuve plants the flag; Jeanne Mance, Charles Le Moyne, Lambert Closse and an Iroquois warrior sit below.', x: 788.6, z: 582.3, face: [0, 1], solid: [box(-3.4, -3.4, 3.4, 3.4)], clear: [], view: [9, -20, 0, 0],
  draw(g, hi) { g.use(MT.granite); g.cylinder([0, 0, 0], [0, 0.7, 0], 3.4, 3.4, hi ? 24 : 10); g.box(0, 1.6, 0, 3.4, 1.9, 3.4, 'y'); g.box(0, 4.2, 0, 1.9, 3.6, 1.9, 'y'); cornice(g, box(-0.95, -0.95, 0.95, 0.95), 5.8, 0.3, 0.4, MT.granite); figure(g, 0, 6.2, 0, 2.7, MT.bronze, hi ? 10 : 6, true); for (const [x, z] of [[-1.9, -1.9], [1.9, -1.9], [-1.9, 1.9], [1.9, 1.9]] as const) figure(g, x, 1.4, z, 1.7, MT.bronze, 6); g.use(MT.bronze); g.cylinder([0.7, 6.4, 0.2], [1, 10, 0.2], 0.05, 0.04, 5); },
});
