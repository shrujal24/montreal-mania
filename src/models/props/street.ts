/** Poles along the road: lamps, traffic signals, street-name and transit-stop posts. */
import { m4, type V2, type V3 } from '../../core/geo.ts';
import { FRENCH } from '../../shared/french.ts';
import { bothSides, Kit, ngon, type PropSpec } from './kit.ts';
import { P } from './mats.ts';

const TAU = Math.PI * 2;

/** Base plate with four anchor bolts. */
function flange(k: Kit, w: number, mat: number, y = 0): void {
  k.mat(mat).slab(0, y, y + 0.022, 0, w, w, 0.005, 'y');
  if (k.near) for (const x of [-1, 1]) for (const z of [-1, 1]) { const p = w * 0.38; k.mat(P.galv).cyl([x * p, y + 0.02, z * p], [x * p, y + 0.045, z * p], 0.016, 0.016, 6, 'top').cyl([x * p, y + 0.04, z * p], [x * p, y + 0.075, z * p], 0.008, 0.008, 6, 'top'); }
}

/** Steel band clamp around a round pole. */
const band = (k: Kit, y: number, r: number, h = 0.05, mat = P.galv): Kit => k.mat(mat).cyl([0, y - h / 2, 0], [0, y + h / 2, 0], r, r, 14);

// ---- lamps ----------------------------------------------------------------------------------------------------------

/** LED cobra head, spigot at the origin, body towards -Z. */
export function cobraHead(k: Kit): void {
  const half: V2[] = [[0.04, 0.03], [0.05, -0.1], [0.125, -0.2], [0.16, -0.32], [0.16, -0.54], [0.135, -0.66], [0.07, -0.72]];
  const o = (s: number, dz: number): V2[] => [...half, ...[...half].reverse().map(([x, z]): V2 => [-x, z])].map(([x, z]) => [x * s, (z + 0.44) * s - 0.44 + dz]);
  k.mat(P.greyLight).prism('y', o(1, 0), -0.03, 0.045, { bevel: 0.018 });
  if (k.mid) k.mat(P.grey).prism('y', o(0.9, 0), -0.05, -0.03, {});
  k.mat(P.led).box(0, -0.052, -0.45, 0.22, 0.012, 0.36, 0, 'Y');
  if (!k.near) return;
  k.mat(P.greyLight); for (let i = -3; i <= 3; i++) k.box(i * 0.033, 0.058, -0.42, 0.006, 0.03, 0.34, 0, 'y');
  k.mat(P.charcoal).cyl([0, 0.04, -0.16], [0, 0.1, -0.16], 0.036, 0.032, 12, 'top');
  k.mat(P.glass).dome([0, 0.1, -0.16], [0, 1, 0], 0.03, 0.012, 10, 1);
}

export const lamp_cobra: PropSpec = {
  lodDist: [24, 80], maxDist: 900, solid: 0.2,
  lights: [{ pos: [0, 8.74, -2.72], color: [1, 0.91, 0.79], intensity: 30, range: 28, dir: [0, -1, 0], cone: 1.25, wide: true }],
  build(k) {
    const R = (y: number) => 0.158 - 0.0078 * y;
    k.mat(P.concretePole).turn(0, 0, [[R(0), 0], [R(4.5), 4.5], [R(8.75), 8.75], [0.075, 8.83], [0, 8.85]], 18);
    const arm = k.path(12, (t): V3 => [0, 8.02 + 0.82 * (1 - (1 - t) ** 2.1), -0.08 - 2.16 * t]);
    k.mat(P.pole).tube(arm, (t) => 0.036 - 0.007 * t, 10);
    if (k.mid) k.tube([[0, 7.62, -0.08], [0, 8.03, -0.44], [0, 8.42, -0.72]], 0.017, 6);
    k.at(m4.mul(m4.translate(0, 8.845, -2.24), m4.rotX(0.05)), cobraHead);
    if (!k.near) return;
    for (const y of [7.62, 8.05, 8.3]) band(k, y, R(y) + 0.006);
    k.mat(P.galv).box(0, 8.12, -0.115, 0.1, 0.42, 0.05, 0.01).box(0, 7.62, -0.11, 0.07, 0.12, 0.04, 0.008);
    // hand-hole cover, conduit, number plate and what is left of old notices
    k.mat(P.pole).box(R(0.55) - 0.004, 0.55, 0, 0.018, 0.2, 0.1, 0.006);
    k.mat(P.grey).tube([[-0.02, 0, 0.165], [-0.02, 2.6, 0.15], [-0.02, 2.72, 0.12]], 0.014, 6, false);
    for (const y of [0.5, 1.6, 2.5]) k.mat(P.galv).box(-0.02, y, R(y) + 0.013, 0.06, 0.018, 0.034, 0.004);
    k.front(0, 2.35, -R(2.35) - 0.004, (q) => { q.mat(P.greyLight).box(0, 0, 0, 0.09, 0.15, 0.004, 0); q.mat(P.ink); for (let i = 0; i < 4; i++) q.rect(-0.022, 0.045 - i * 0.032, 0.044, 0.02, 0.0062); });
    paperWrap(k, R(1.55) + 0.004, 1.42, 1.7, 2.1, 3.0, P.paper); paperWrap(k, R(1.4) + 0.006, 1.3, 1.52, 3.35, 3.95, P.cream); paperWrap(k, R(1.75) + 0.005, 1.72, 1.86, 2.75, 3.3, P.white);
  },
};
/** Sheet pasted around a pole between two heights and angles. */
function paperWrap(k: Kit, r: number, y0: number, y1: number, a0: number, a1: number, mat: number): void { k.mat(mat); k.g.lathe(0, 0, [[r, y0], [r - 0.002, y1]], 5, [a0, a1]); }

export const lamp_globe: PropSpec = {
  lodDist: [16, 55], maxDist: 600, solid: 0.18,
  lights: [{ pos: [0, 3.78, 0], color: [1, 0.86, 0.68], intensity: 6.5, range: 15 }],
  build(k) {
    k.mat(P.black);
    k.prism('y', k.pick(ngon(0.21, 8, TAU / 16), ngon(0.21, 8, TAU / 16), ngon(0.2, 4, TAU / 8)), 0, 0.09, { bevel: 0.012, crease: 20 });
    k.turn(0, 0, [[0.185, 0.09], [0.188, 0.13], [0.165, 0.15], [0.16, 0.2], [0.145, 0.34], [0.115, 0.5], [0.098, 0.64], [0.098, 0.68], [0.114, 0.7], [0.114, 0.74], [0.084, 0.76], [0.078, 0.84], [0.068, 0.9]], 14);
    // fluted shaft
    const n = 12, flute: V2[] = k.mid ? Array.from({ length: n * k.pick(3, 1, 1) }, (_, i) => { const m = k.pick(3, 1, 1), a = (i / (n * m)) * TAU, r = i % m ? 0.0525 : 0.061; return [Math.cos(a) * r, Math.sin(a) * r]; }) : ngon(0.056, 5);
    k.prism('y', flute, 0.88, 3.12, { scale: 0.74, caps: false, crease: 60 });
    k.turn(0, 0, [[0.05, 3.1], [0.062, 3.12], [0.062, 3.15], [0.048, 3.17], [0.046, 3.3], [0.058, 3.36], [0.085, 3.42], [0.14, 3.47], [0.15, 3.485], [0.15, 3.51], [0.12, 3.52], [0, 3.52]], 14);
    // acorn globe
    k.mat(P.globe).turn(0, 0, [[0.118, 3.515], [0.16, 3.57], [0.19, 3.65], [0.196, 3.74], [0.18, 3.86], [0.14, 3.97], [0.09, 4.04]], 22);
    k.mat(P.black).turn(0, 0, [[0.104, 4.018], [0.108, 4.035], [0.09, 4.06], [0.05, 4.09], [0.022, 4.11], [0.02, 4.13], [0.03, 4.155], [0.022, 4.185], [0, 4.2]], 10);
    if (!k.near) return;
    k.cyl([-0.36, 2.94, 0], [0.36, 2.94, 0], 0.011, 0.011, 8, false); for (const x of [-0.36, 0.36]) k.ball([x, 2.94, 0], 0.021, 10, 6);
    k.box(0, 0.33, -0.148, 0.085, 0.16, 0.02, 0.006);
  },
};

export const park_lamp: PropSpec = {
  lodDist: [18, 60], maxDist: 600, solid: 0.15,
  lights: [{ pos: [0, 4.2, 0], color: [1, 0.9, 0.77], intensity: 11, range: 18, dir: [0, -1, 0], cone: 1.35 }],
  build(k) {
    if (k.mid) flange(k, 0.26, P.charcoal);
    k.mat(P.charcoal).cyl([0, 0, 0], [0, 4.3, 0], 0.062, 0.048, 14, 'top');
    if (k.near) k.cyl([0, 0.02, 0], [0, 0.16, 0], 0.075, 0.066, 14, 'top').box(0.058, 0.62, 0, 0.012, 0.18, 0.07, 0.004);
    k.turn(0, 0, [[0.05, 4.24], [0.34, 4.262], [0.352, 4.275], [0.352, 4.3], [0.31, 4.325], [0.1, 4.36], [0, 4.365]], 28);
    k.mat(P.led); k.g.lathe(0, 0, [[0.31, 4.256], [0.16, 4.244]].map(([r, y]): V2 => [r!, y!]).reverse(), k.seg(28));
  },
};

// ---- traffic signals ------------------------------------------------------------------------------------------------

/** Cut-away tunnel visor on a lens facing -Z: yellow outside, black inside, longest at the top. */
function visor(k: Kit, y: number, z: number, r: number, L: number): void {
  const n = k.seg(14), len = (a: number) => L * (0.22 + 0.78 * Math.min(1, Math.max(0, (Math.sin(a) + 0.72) / 1.1)) ** 0.8), g = k.g;
  for (const [mat, q, inside] of [[P.yellow, r, false], [P.plastic, r - 0.005, true]] as const) {
    k.mat(mat); const b = g.vertexCount;
    for (let i = 0; i <= n; i++) { const a = (i / n) * TAU, c = Math.cos(a), s = Math.sin(a), m: V3 = inside ? [-c, -s, 0] : [c, s, 0]; g.v([c * q, y + s * q, z], m, a * r, 0); g.v([c * q, y + s * q, z - len(a)], m, a * r, len(a)); }
    for (let i = 0; i < n; i++) { const a = b + i * 2; if (inside) { g.tri(a, a + 2, a + 3); g.tri(a, a + 3, a + 1); } else { g.tri(a, a + 3, a + 2); g.tri(a, a + 1, a + 3); } }
  }
  if (!k.near) return;
  k.mat(P.yellow); const b = g.vertexCount; // rim
  for (let i = 0; i <= n; i++) { const a = (i / n) * TAU, c = Math.cos(a), s = Math.sin(a); for (const q of [r - 0.005, r]) g.v([c * q, y + s * q, z - len(a)], [0, 0, -1], 0, 0); }
  for (let i = 0; i < n; i++) { const a = b + i * 2; g.tri(a, a + 3, a + 1); g.tri(a, a + 2, a + 3); }
}

/** Ontario "highway" head: 300 mm red over 200 mm amber and green on a yellow backboard. Origin: middle of its back. */
export function signalHead(k: Kit): void {
  const S = [[0.27, 0.36, 0.15, P.sigRed, 0.27], [-0.045, 0.27, 0.102, P.sigAmber, 0.19], [-0.315, 0.27, 0.102, P.sigGreen, 0.19]] as const;
  k.mat(P.yellow).prism('z', k.rr(0.62, 1.2, 0.06, 3), -0.118, -0.106, {});
  for (const [y, s, r, mat, L] of S) {
    k.mat(P.yellow).box(0, y, -0.1, s, s - 0.004, 0.2, 0.022, 'Z');
    if (k.near) k.mat(P.plastic).cyl([0, y, -0.2], [0, y, -0.208], r + 0.003, r + 0.003, 16, 'top');
    k.mat(mat).dome([0, y, k.pick(-0.209, -0.204, -0.205)], [0, 0, -1], r * k.pick(1, 1, 1.12), k.mid ? 0.022 : 0.004, 16, 2);
    if (k.mid) visor(k, y, -0.2, r + 0.012, L);
    if (k.near) k.mat(P.yellow).box(s / 2 + 0.006, y + s * 0.28, -0.13, 0.014, 0.035, 0.05, 0).box(s / 2 + 0.006, y - s * 0.28, -0.13, 0.014, 0.035, 0.05, 0);
  }
}

/** Half the width of the head that lies on its side. */ const LYING = 0.66;
/** Québec: four lamps side by side on a black board, a red square at either end, an amber diamond and a green disc between them, so that nobody needs to see colours. */
export function lyingHead(k: Kit): void {
  k.mat(P.plastic).prism('z', k.rr(LYING * 2, 0.5, 0.05, 3), -0.118, -0.106, {}); const S = 0.29, y = 0, z = k.pick(-0.209, -0.204, -0.205);
  for (const [x, mat, shape] of [[-0.465, P.sigRed, 0], [-0.155, P.sigAmber, 1], [0.155, P.sigGreen, 2], [0.465, P.sigRed, 0]] as const) {
    k.mat(P.yellow).box(x, y, -0.1, S, S, 0.2, 0.022, 'Z'); if (k.near) k.mat(P.plastic).box(x, y, -0.2035, S - 0.03, S - 0.03, 0.008, 0);
    if (shape === 2) k.mat(mat).dome([x, y, z], [0, 0, -1], 0.112, k.mid ? 0.02 : 0.004, 16, 2); else k.at(m4.mul(m4.translate(x, y, z - 0.004), m4.rotZ(shape ? Math.PI / 4 : 0)), (q) => q.mat(mat).box(0, 0, 0, shape ? 0.175 : 0.205, shape ? 0.175 : 0.205, 0.014, 0.003));
    if (k.mid) k.mat(P.yellow).box(x, y + S / 2 - 0.012, -0.3, S - 0.03, 0.007, 0.2, 0).box(x - S / 2 + 0.018, y + 0.03, -0.28, 0.007, S - 0.09, 0.16, 0).box(x + S / 2 - 0.018, y + 0.03, -0.28, 0.007, S - 0.09, 0.16, 0);
  }
}
const HEAD = FRENCH ? lyingHead : signalHead;
function signalPole(k: Kit, H: number): void {
  if (k.mid) flange(k, 0.38, P.pole);
  k.mat(P.pole).cyl([0, 0, 0], [0, H, 0], 0.108, 0.078, 16, 'top');
  if (!k.near) return;
  k.cyl([0, 0.02, 0], [0, 0.1, 0], 0.14, 0.112, 16, 'top').dome([0, H, 0], [0, 1, 0], 0.082, 0.03, 14);
  k.box(0.104, 0.6, 0, 0.018, 0.22, 0.11, 0.006); // hand hole
  k.mat(P.greyLight).box(0.09, 1.72, -0.055, 0.004, 0.13, 0.075, 0);
  paperWrap(k, 0.1055, 1.34, 1.58, 3.6, 4.4, P.paper); paperWrap(k, 0.1075, 1.2, 1.4, 4.2, 4.9, P.cream);
}
/** Head clamped to the road side of the pole at height y. */
function poleHead(k: Kit, y: number): void {
  k.move(0, y, -0.2, HEAD); const arms = FRENCH ? [0.12, -0.12] : [0.42, -0.42];
  for (const q of k.mid ? arms : [0]) k.mat(P.pole).box(0, y + q, -0.14, 0.06, 0.06, 0.2, 0.008);
  if (k.near) for (const q of arms) band(k, y + q, 0.098, 0.07, P.pole);
}

/** Pole at the driver's far right; the mast arm reaches `L` metres over the road towards +X. */
const mast = (L: number): PropSpec => ({
  lodDist: [26, 80], maxDist: 520, solid: 0.2,
  build(k) {
    signalPole(k, 6.35); poleHead(k, 3.72);
    const arm = k.path(9, (t): V3 => [0.06 + L * t, 5.62 + 0.42 * Math.sin((t * Math.PI) / 2), 0]);
    k.mat(P.pole).tube(arm, (t) => 0.064 - 0.024 * t, 10, true);
    if (FRENCH) k.move(L - 0.66, 5.96, -0.075, HEAD).mat(P.pole).box(L - 0.66, 5.98, -0.06, 0.5, 0.09, 0.1, 0.01); else { k.move(L - 0.3, 5.74, -0.075, HEAD); k.mat(P.pole).box(L - 0.3, 5.98, -0.05, 0.1, 0.2, 0.12, 0.01); }
    if (k.near) { k.box(0.105, 5.64, 0, 0.05, 0.34, 0.2, 0.01); for (const y of [5.5, 5.78]) band(k, y, 0.092, 0.06, P.pole); }
  },
});
export const signal_mast = mast(4.5);
/** Where a streetcar's pantograph passes under the end of the long arm. */
export const signal_short = mast(2.6);
/** The same signal without the arm: for a pole at the driver's far left, or right beside the streetcars. */
export const signal_pole: PropSpec = { ...signal_mast, build(k) { signalPole(k, 4.7); poleHead(k, 3.95); } };

const HAND: V2[] = [[-0.052, -0.1], [0.05, -0.1], [0.068, -0.03], [0.104, 0.028], [0.088, 0.046], [0.056, 0.018], [0.054, 0.09], [0.034, 0.092], [0.03, 0.03], [0.022, 0.112], [0, 0.114], [-0.002, 0.03], [-0.012, 0.106], [-0.034, 0.102], [-0.03, 0.022], [-0.046, 0.076], [-0.066, 0.068], [-0.066, -0.03]];
/** Walking figure, about 0.24 tall. */
export function walker(k: Kit, x: number, y: number, s: number, z = 0): void {
  const w = 0.026 * s, q = (p: V2[], t = w) => k.stroke(p.map(([a, b]): V2 => [x + a * s, y + b * s]), t, z);
  k.dot(x + 0.008 * s, y + 0.1 * s, 0.021 * s, z, 12);
  q([[0, 0.072], [-0.004, -0.012]], w * 1.5); q([[-0.002, -0.004], [0.03, -0.05], [0.036, -0.112]]); q([[-0.004, -0.004], [-0.022, -0.056], [-0.062, -0.1]]);
  if (k.mid) { q([[0.002, 0.064], [0.04, 0.03], [0.064, 0.036]], w * 0.72); q([[-0.002, 0.064], [-0.036, 0.026], [-0.046, -0.014]], w * 0.72); }
}

export const signal_ped: PropSpec = {
  lodDist: [16, 50], maxDist: 220, solid: 0.12,
  build(k) {
    if (k.mid) flange(k, 0.24, P.pole);
    k.mat(P.pole).cyl([0, 0, 0], [0, 3.05, 0], 0.057, 0.052, 14, 'top');
    k.mat(P.yellow).box(0, 2.62, -0.17, 0.35, 0.66, 0.17, 0.02);
    if (k.mid) { // hoods over both sections
      for (const y of [2.93, 2.605]) k.mat(P.plastic).box(0, y, -0.32, 0.31, 0.008, 0.14, 0).box(-0.155, y - 0.07, -0.3, 0.008, 0.14, 0.1, 0).box(0.155, y - 0.07, -0.3, 0.008, 0.14, 0.1, 0);
      k.mat(P.pole).box(0, 2.84, -0.07, 0.05, 0.05, 0.1, 0.006).box(0, 2.4, -0.07, 0.05, 0.05, 0.1, 0.006);
    }
    k.front(0, 2.785, -0.257, (q) => { q.mat(P.plastic).rect(-0.15, -0.15, 0.3, 0.3); q.mat(P.sigHand).poly(q.mid ? HAND : [[-0.06, -0.1], [0.06, -0.1], [0.06, 0.1], [-0.06, 0.1]], 0.005); });
    k.front(0, 2.455, -0.257, (q) => { q.mat(P.plastic).rect(-0.15, -0.15, 0.3, 0.3); q.mat(P.sigWalk); walker(q, 0, 0, 1.02, 0.005); });
    if (!k.mid) return;
    // push button and its plate
    k.mat(P.yellow).box(0, 1.08, -0.085, 0.1, 0.16, 0.07, 0.014);
    if (!k.near) return;
    k.mat(P.stainless).dome([0, 1.075, -0.12], [0, 0, -1], 0.029, 0.012, 14); k.mat(P.plastic).cyl([0, 1.075, -0.118], [0, 1.075, -0.123], 0.035, 0.035, 14);
    k.front(0, 1.32, -0.066, (q) => { q.mat(P.white).box(0, 0, 0, 0.13, 0.2, 0.006, 0); q.mat(P.ink); walker(q, 0, 0.035, 0.5, 0.0075); q.poly([[-0.045, -0.05], [-0.02, -0.03], [-0.02, -0.043], [0.045, -0.043], [0.045, -0.057], [-0.02, -0.057], [-0.02, -0.07]], 0.0075); });
    for (const y of [2.4, 2.84, 1.05]) band(k, y, 0.06, 0.04);
    k.mat(P.pole).dome([0, 3.05, 0], [0, 1, 0], 0.056, 0.02, 12);
  },
};

// ---- signs ------------------------------------------------------------------------------------------------------------

/** Post for the names of the streets where no signal or lamp stands at the corner. The signs on it come from src/world/roadsigns.ts. */
export const street_sign_pole: PropSpec = {
  lodDist: [16, 50], maxDist: 220, solid: 0.1,
  build(k) {
    k.mat(P.galv).cyl([0, 0, 0], [0, 3.3, 0], 0.03, 0.03, 12, 'top');
    if (k.near) k.dome([0, 3.3, 0], [0, 1, 0], 0.032, 0.012, 10, 1).mat(P.pole).cyl([0, 0, 0], [0, 0.2, 0], 0.042, 0.042, 12, 'top');
  },
};
/** Square steel tube with a hole every few centimetres, for the signs of the traffic: a stop sign or a speed limit where no other pole stands. */
export const traffic_post: PropSpec = {
  lodDist: [11, 45], maxDist: 220, solid: 0.09,
  build(k) {
    const H = 3.6, S = 0.0225; k.mat(P.galv).box(0, H / 2, 0, S * 2, H, S * 2, 0, k.mid ? 'y' : 'yY'); if (!k.mid) return;
    k.mat(P.steel).box(0, 0.21, 0, S * 2 + 0.012, 0.42, S * 2 + 0.012, 0, 'y'); if (!k.near) return; // the piece of wider tube that stands in the ground
    k.mat(P.charcoal); for (const [x, z, yaw] of [[0, -S - 0.0006, Math.PI], [0, S + 0.0006, 0], [S + 0.0006, 0, Math.PI / 2], [-S - 0.0006, 0, -Math.PI / 2]] as const) k.move(x, 0, z, (q) => { for (let y = 0.47; y < H - 0.02; y += 0.05) q.rect(-0.0055, y, 0.011, 0.011, 0); }, yaw);
    k.mat(P.steel); for (const y of [0.16, 0.32]) k.bolt([0, y, -S - 0.006], [0, 0, -1], 0.009, 0.008);
  },
};
/** Streetcar seen from the side, about 1 wide. */
export function tramIcon(k: Kit, x: number, y: number, s: number, body: number, glass: number, z = 0): void {
  k.mat(body).poly(([[-0.5, -0.16], [0.5, -0.16], [0.5, 0.06], [0.44, 0.17], [-0.44, 0.17], [-0.5, 0.06]] as V2[]).map(([a, b]) => [x + a * s, y + b * s]), z);
  k.stroke([[x - 0.12 * s, y + 0.17 * s], [x + 0.02 * s, y + 0.28 * s], [x + 0.14 * s, y + 0.28 * s]], 0.022 * s, z); for (const q of [-0.32, -0.2, 0.2, 0.32]) k.dot(x + q * s, y - 0.18 * s, 0.045 * s, z, 10);
  if (k.mid) { k.mat(glass); for (const q of [-0.42, -0.22, -0.02, 0.24]) k.rect(x + q * s, y - 0.02 * s, 0.16 * s, 0.12 * s, z + 0.004); }
}

export const stop_pole: PropSpec = {
  lodDist: [16, 50], maxDist: 220, solid: 0.1,
  build(k) {
    // a bare steel tube; the strip with the numbers of the lines comes from public/data/roadsigns.json, it hangs round the pole from 1.85 to 3 m
    k.mat(P.galv).cyl([0, 0, 0], [0, 3.08, 0], 0.03, 0.03, 14, 'top'); if (k.mid) k.cyl([0, 0, 0], [0, 0.03, 0], 0.07, 0.06, 12, 'top');
    if (!k.near) return;
    k.dome([0, 3.08, 0], [0, 1, 0], 0.031, 0.012, 12, 1);
    // timetable case for people on the pavement side
    k.move(0, 1.46, 0, (q) => { q.mat(P.charcoal).box(0, 0, 0.056, 0.26, 0.5, 0.03, 0.006); q.move(0, 0, 0.0755, (s) => { s.mat(P.paper).rect(-0.112, -0.232, 0.224, 0.464); s.mat(P.red).rect(-0.112, 0.18, 0.224, 0.052, 0.004); s.mat(P.ink).print(-0.1, 0.165, 0.2, 0.36, 14, 8, 0.004, 0.2); }); });
    band(k, 1.32, 0.034, 0.03); band(k, 1.6, 0.034, 0.03);
  },
};
