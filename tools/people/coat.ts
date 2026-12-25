/**
 * People in quilted winter jackets, some with a scarf: a head of one figure of the library on the body of another who has a jacket on (graft.ts). The jacket becomes thicker all round and is painted
 * anew, in rows of down with their seams, a zip, pockets, knitted cuffs and hem; the scarf is laid on as geometry. No photograph and no other source.
 *
 *   bun tools/people/build.ts --only b11,b12,b13 --out <base>     (raw material, see MORE in roster.ts)
 *   bun tools/people/coat.ts [folder] --base <base> [--show picture]     (after police.ts, before wear.ts; writes bodies, pictures and the lines COATS into people.json)
 */
import { gunzipSync, gzipSync } from 'node:zlib';
import sharp from 'sharp';
import type { PeopleManifest, PersonRecord } from '../../src/world/people-assets.ts';
import { toLinear, toSrgb } from './atlas.ts';
import { encodePerson, meshesOf, type MeshData, placed } from './format.ts';
import type { V3 } from './math.ts';
import { rasterise } from './raster.ts';
import { again, bump, type C3, FAR, free, lum, noise, type Patch, ray, RIM, rnd, share, Sheet, spotOf, step } from './sew.ts';

interface Coat { id: string; base: string; name: string; tags: string[]; /** colours of coat and scarf as they are in the picture; the city dyes the coat */ coat: C3; scarf?: C3; /** lower edge of the coat, metres in front of somebody of this height */ hem: number; /** height of a row, metres */ row: number; /** how much thicker the cloth gets on the trunk and on the arms */ thick: [number, number]; /** a hood on the back: from this height on it keeps its folds and has no rows */ hood?: number; /** the skin at the open neck becomes a jumper */ jumper?: true }
const COATS: Coat[] = [
  { id: 'k1', base: 'b11', name: 'Coat_Male_01', tags: ['male', 'adult', 'casual', 'jacket', 'winter', 'young'], coat: [0.07, 0.073, 0.08], scarf: [0.2, 0.195, 0.185], hem: 0.875, row: 0.078, thick: [0.017, 0.012] },
  { id: 'k2', base: 'b12', name: 'Coat_Male_02', tags: ['male', 'adult', 'casual', 'jacket', 'winter', 'beanie'], coat: [0.075, 0.075, 0.07], hem: 0.86, row: 0.07, thick: [0.015, 0.011], hood: 1.47 },
  { id: 'k3', base: 'b13', name: 'Coat_Female_01', tags: ['female', 'adult', 'casual', 'jacket', 'winter', 'young'], coat: [0.085, 0.08, 0.075], scarf: [0.3, 0.27, 0.23], hem: 0.835, row: 0.062, thick: [0.013, 0.009], hood: 1.335, jumper: true },
];

const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? undefined : process.argv[i + 1]; }, slash = (s: string) => s.replace(/\/?$/, '/'), first = process.argv[2];
const dir = slash(first && !first.startsWith('--') ? first : Bun.fileURLToPath(new URL('../../public/assets/people/', import.meta.url))), base = slash(arg('base') ?? dir), only = arg('only')?.split(','), S = 1024, N = S * S;
const m = (await Bun.file(`${dir}people.json`).json()) as PeopleManifest, raw = (await Bun.file(`${base}people.json`).json()) as PeopleManifest, bones = (r: RegExp) => new Set(m.boneNames.flatMap((n, i) => (r.test(n) ? [i] : [])));
const SKULL = bones(/^(head|jaw)/), ARM = bones(/^(upperArm|forearm)/), HAND = bones(/^(hand|thumb|index|fingers|phone)/), KNIT: C3 = [0.035, 0.035, 0.037], ZIP: C3 = [0.02, 0.02, 0.022];

async function make(who: Coat): Promise<PersonRecord> {
  const rec = raw.people.find((p) => p.id === who.base)!, file = await Bun.file(base + rec.bin).bytes(), lods = meshesOf(rec, Uint8Array.from(file[0] === 0x1f ? gunzipSync(file) : file).buffer), H = rec.height, donor = m.people.find((p) => p.id === rec.moves)!;
  const J = (name: string): V3 => { const i = (m.boneNames.indexOf(name) + 1) * 7; return [donor.bind[i]!, donor.bind[i + 1]!, donor.bind[i + 2]!]; }, png = await sharp(`${base}${rec.image}`).ensureAlpha().raw().toBuffer(), C = Float32Array.from({ length: N * 3 }, (_, i) => toLinear(png[Math.floor(i / 3) * 4 + (i % 3)]!)), out = Float32Array.from(C), alpha = Uint8Array.from({ length: N }, (_, o) => png[o * 4 + 3]!);
  /** 1: corners that belong to the head of the other one, pieces of the mesh most of which hang on the skull; 2: low shoes. */
  const topOf = (l: MeshData): Uint8Array => { const n = l.positions.length / 3, root = Int32Array.from({ length: n }, (_, i) => i), find = (i: number): number => { while (root[i] !== i) i = root[i] = root[root[i]!]!; return i; }; for (let t = 0; t < l.indices.length; t += 3) for (const k of [0, 2]) root[find(l.indices[t + k]!)] = find(l.indices[t + 1]!); const sum = new Map<number, [number, number, number]>(); for (let i = 0; i < n; i++) { const e = sum.get(find(i)) ?? [0, 0, 0]; e[0] += share(l, i, SKULL); e[1]++; e[2] = Math.max(e[2], l.positions[i * 3 + 1]!); sum.set(find(i), e); } return Uint8Array.from({ length: n }, (_, i) => { const [a, b, y] = sum.get(find(i))!; return a > 0.3 * b ? 1 : y < 0.1 * H ? 2 : 0; }); };

  // ---- where on the body every spot of the picture lies, from the two finer bodies
  const at = new Float32Array(N * 3).fill(NaN), top = new Uint8Array(N), arm = new Float32Array(N), hand = new Float32Array(N);
  for (const [k, l] of lods.slice(0, 2).entries()) { const tops = topOf(l), flat = new Float32Array(l.positions.length); for (let i = 0; i < flat.length / 3; i++) { flat[i * 3] = l.uvs[i * 2]! - 0.5; flat[i * 3 + 1] = 0.5 - l.uvs[i * 2 + 1]!; } const R = rasterise(flat, l.indices, [1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0], S, S, S); for (let o = 0; o < N; o++) { const t = R.tri[o]!; if (t < 0 || (k && at[o * 3] === at[o * 3])) continue; const v = [0, 1, 2].map((c) => l.indices[t * 3 + c]!), b = [R.b0[o]!, R.b1[o]!, 1 - R.b0[o]! - R.b1[o]!], mix = (f: (i: number) => number) => b.reduce((s, w, q) => s + w * f(v[q]!), 0); for (let c = 0; c < 3; c++) at[o * 3 + c] = mix((i) => l.positions[i * 3 + c]!); top[o] = tops[v[0]!]!; arm[o] = mix((i) => share(l, i, ARM)); hand[o] = mix((i) => share(l, i, HAND)); } }
  { let edge: number[] = []; for (let o = 0; o < N; o++) if (at[o * 3] === at[o * 3]) edge.push(o); for (let round = 0; round < 8; round++) { const next: number[] = []; for (const o of edge) for (const d of [1, -1, S, -S]) { const q = o + d; if (q < 0 || q >= N || (Math.abs(d) === 1 && Math.floor(q / S) !== Math.floor(o / S)) || at[q * 3] === at[q * 3]) continue; for (let c = 0; c < 3; c++) at[q * 3 + c] = at[o * 3 + c]!; top[q] = top[o]!; arm[q] = arm[o]!; hand[q] = hand[o]!; next.push(q); } edge = next; } }

  // ---- the ways along the body: down the trunk, and along each arm from the shoulder to the wrist
  const limbs = ['L', 'R'].map((q) => { const A = J(`upperArm${q}`), F = J(`forearm${q}`), W = J(`hand${q}`), a = Math.hypot(...A.map((v, k) => v - F[k]!)), b = Math.hypot(...F.map((v, k) => v - W[k]!)); return { A, F, W, a, long: a + b }; }), mid = (J('spine1')[2] + J('spine2')[2]) / 2 - 0.02;
  /** Metres from the shoulder along the arm, the foot of the perpendicular, and the angle around it. */
  const along = (x: number, y: number, z: number): { s: number; foot: V3; turn: number } => { const l = limbs[x < 0 ? 0 : 1]!, on = (P: V3, Q: V3): { t: number; foot: V3; d: number } => { const d = [0, 1, 2].map((k) => Q[k]! - P[k]!), L = d.reduce((s, v) => s + v * v, 0), t = ((x - P[0]) * d[0]! + (y - P[1]) * d[1]! + (z - P[2]) * d[2]!) / L, foot = [0, 1, 2].map((k) => P[k]! + d[k]! * t) as V3; return { t, foot, d: Math.hypot(x - foot[0], y - foot[1], z - foot[2]) }; }, u = on(l.A, l.F), f = on(l.F, l.W), use = u.t < 1 ? u : f; return { s: u.t < 1 ? u.t * l.a : l.a + Math.max(0, f.t) * (l.long - l.a), foot: use.foot, turn: Math.atan2(z - use.foot[2], (y - use.foot[1]) * 0.8 + Math.abs(x - use.foot[0]) * 0.6) }; };
  const flesh = (o: number): boolean => { const [r, g, b] = [C[o * 3]!, C[o * 3 + 1]!, C[o * 3 + 2]!], L = lum(r, g, b); return r > b * 1.35 && r > g * 1.12 && r < g * 3 && L > 0.07; }, wrist = limbs[0]!.long - 0.012;
  /** Skin, trousers and shoes, or coat? 0 = as it is, 1 = coat, 2 = below it, 3 = the open neck. */ const kind = (o: number): number => { const y = at[o * 3 + 1]!; if (y !== y) return 0; if (top[o] === 1) return who.jumper && y < J('neck')[1] + 0.012 ? 3 : 0; if (hand[o]! > 0.35 && flesh(o)) return 0; if (arm[o]! + hand[o]! < 0.3 && y < who.hem) return 2; return 1; };
  const kinds = Uint8Array.from({ length: N }, (_, o) => kind(o)), means = (k: number, ok: (o: number) => boolean = () => true): number => { let s = 0, n = 0; for (let o = 0; o < N; o++) if (kinds[o] === k && ok(o)) { s += lum(C[o * 3]!, C[o * 3 + 1]!, C[o * 3 + 2]!); n++; } return s / Math.max(1, n); };
  const cloth0 = means(1), legs0 = means(2, (o) => at[o * 3 + 1]! > 0.12 * H), shoes0 = means(2, (o) => top[o] === 2), put = (o: number, c: C3, g: number): void => { out.set([c[0] * g, c[1] * g, c[2] * g], o * 3); };

  // hands of the one get the tone of the other's face
  const tone = (ok: (o: number) => boolean): C3 => { const c: C3 = [0, 0, 0]; let n = 0; for (let o = 0; o < N; o++) if (at[o * 3] === at[o * 3] && ok(o) && flesh(o)) { for (let k = 0; k < 3; k++) c[k]! += C[o * 3 + k]!; n++; } return c.map((v) => v / Math.max(1, n)) as C3; }, eyes = J('head')[1] + 0.06;
  const cheek = tone((o) => top[o] === 1 && Math.abs(at[o * 3 + 1]! - eyes + 0.045) < 0.02 && Math.abs(at[o * 3]!) > 0.025 && Math.abs(at[o * 3]!) < 0.055 && at[o * 3 + 2]! < J('head')[2]), palm = tone((o) => !top[o] && hand[o]! > 0.9), paler = cheek.map((v, k) => 1 + (v / palm[k]! - 1) * 0.85) as C3; if (process.env.VERBOSE) console.log(who.id, 'face', cheek.map((v) => v.toFixed(3)).join(), 'hand', palm.map((v) => v.toFixed(3)).join());
  for (let o = 0; o < N; o++) if (!top[o] && !kinds[o] && hand[o]! > 0.35 && flesh(o)) out.set([C[o * 3]! * paler[0], C[o * 3 + 1]! * paler[1], C[o * 3 + 2]! * paler[2]], o * 3);

  // ---- the picture
  for (let o = 0; o < N; o++) {
    const k = kinds[o]!; if (!k) continue; const x = at[o * 3]!, y = at[o * 3 + 1]!, z = at[o * 3 + 2]!, L = lum(C[o * 3]!, C[o * 3 + 1]!, C[o * 3 + 2]!), grain = 0.97 + 0.06 * rnd(o % S, (o / S) | 0);
    if (k === 2) { // white stripes and white shoes are not for the snow
      if (top[o] === 2) { if (shoes0 > 0.06) put(o, [0.03, 0.026, 0.022], 0.7 + 1.1 * Math.min(1, L)); continue; } if (L > legs0 * 3.2) put(o, [legs0, legs0, legs0 * 1.03], grain); continue; }
    if (k === 3) { put(o, KNIT, 0.8 + 0.35 * Math.abs(Math.sin(Math.atan2(x, mid - z) * 60)) * grain); continue; }
    const on = along(x, y, z), sleeve = arm[o]! + hand[o]! > 0.5, soft = (L / cloth0) ** 0.4, hood = who.hood !== undefined && !sleeve && y > who.hood - (z > mid + 0.05 ? 0.09 : 0);
    if (hood || (!sleeve && y > J('neck')[1] - 0.005)) { put(o, who.coat, Math.max(0.5, Math.min(1.35, soft)) * grain); continue; } // hood and collar keep their folds
    const s = sleeve ? wrist - on.s : y - who.hem; if (s < (sleeve ? 0.035 : 0.03)) { put(o, who.coat, (0.52 + 0.16 * Math.abs(Math.sin((sleeve ? on.turn * 0.045 : x) * 900))) * grain); continue; } // knitted cuffs and hem
    // rows of down: round between two seams, bright above and dark below, with short puckers that start at the seams
    const h = who.row, q = (s - 0.03) / h, row = Math.floor(q), f = q - row, u = sleeve ? on.turn * 0.055 : Math.atan2(x, mid - z) * 0.15, near = Math.min(f, 1 - f) * h, pucker = noise(u * 105, row * 7.3 + (f < 0.5 ? 0 : 0.5), 2) * Math.exp(-near / 0.011) * 0.4 + noise(u * 38, row * 3.1 + f * 1.4, 5) * 0.2;
    let g = 0.56 + 0.56 * Math.sin(Math.PI * f) ** 0.55 + 0.2 * (f - 0.5) + pucker * 0.55; g *= 1 - 0.5 * Math.exp(-((near / 0.0024) ** 2)); if (!sleeve) {
      const front = z < mid, ax = Math.abs(x); g *= 1 - 0.3 * bump(arm[o]! - 0.42, 0.05); // where the sleeve is set in
      if (front && y < J('neck')[1]) { if (ax < 0.0055) { put(o, ZIP, 0.8 + 0.9 * Math.abs(Math.sin(y * 900)) * grain); continue; } g *= 1 - 0.35 * bump(ax - 0.021, 0.003); const pocket = who.hem + 0.075 + (0.155 - ax) * -0.9, line = Math.abs(ax - (0.115 + (y - who.hem - 0.07) * -0.28)); if (y > who.hem + 0.07 && y < who.hem + 0.21 && line < 0.004 && pocket > 0) g *= 0.35; } }
    put(o, who.coat, Math.max(0.2, g) * grain);
  }

  // ---- the shape: the coat goes outwards, away from the middle of trunk and arm; corners at the same place go together
  const texel = (l: MeshData, i: number): number => Math.min(S - 1, Math.floor(l.uvs[i * 2 + 1]! * S)) * S + Math.min(S - 1, Math.floor(l.uvs[i * 2]! * S));
  const padded = (l: MeshData): MeshData => { const P = Float32Array.from(l.positions), tops = topOf(l), n = P.length / 3, key = (i: number) => [0, 1, 2].map((c) => Math.round(l.positions[i * 3 + c]! * 4000)).join(), sum = new Map<string, [number, number, number, number]>();
    for (let i = 0; i < n; i++) { const [x, y, z] = [P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!] as V3, a = Math.min(1, share(l, i, ARM) + share(l, i, HAND)), is = tops[i] !== 1 && kinds[texel(l, i)] === 1; const d: V3 = [0, 0, 0]; if (is) { const w = along(x, y, z), out1 = [x - w.foot[0], y - w.foot[1], z - w.foot[2]], r1 = Math.hypot(...out1) || 1, r0 = Math.hypot(x, z - mid) || 1, N3 = [l.normals[i * 3]!, l.normals[i * 3 + 1]!, l.normals[i * 3 + 2]!], up = Math.max(0, N3[1]!) * step(J('neck')[1] - 0.12, J('neck')[1] - 0.05, y);
        const body = who.thick[0] * (0.35 + 0.65 * step(0, 0.05, y - who.hem)) * (1 - 0.75 * step(J('neck')[1] - 0.05, J('neck')[1] + 0.01, y)), limb = who.thick[1] * step(0, 0.05, wrist - w.s); d[0] = (x / r0) * body * (1 - a) + (out1[0]! / r1) * limb * a; d[1] = up * body * (1 - a) + (out1[1]! / r1) * limb * a; d[2] = ((z - mid) / r0) * body * (1 - a) + (out1[2]! / r1) * limb * a; }
      const e = sum.get(key(i)) ?? [0, 0, 0, 0]; for (let c = 0; c < 3; c++) e[c]! += d[c]!; e[3]++; sum.set(key(i), e); }
    for (let i = 0; i < n; i++) { const e = sum.get(key(i))!; for (let c = 0; c < 3; c++) P[i * 3 + c]! += e[c]! / e[3]; } return { ...l, positions: P, box: undefined }; };
  const thick = lods.map(padded), l0 = thick[0]!, P0 = l0.positions;

  // ---- the scarf: wound once around the neck, lower and fuller in front
  const used = new Uint8Array(N); for (const l of thick.slice(0, 2)) { const flat = new Float32Array(l.positions.length); for (let i = 0; i < flat.length / 3; i++) { flat[i * 3] = l.uvs[i * 2]! - 0.5; flat[i * 3 + 1] = 0.5 - l.uvs[i * 2 + 1]!; } const R = rasterise(flat, l.indices, [1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0], S, S, S); for (let o = 0; o < N; o++) if (R.tri[o]! >= 0) { const X = o % S, Yo = (o - X) / S; for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) if (X + a >= 0 && X + a < S && Yo + b >= 0 && Yo + b < S) used[(Yo + b) * S + X + a] = 1; } }
  for (let y = FAR.y - 4; y < S; y++) used.fill(1, y * S + FAR.x - 4, y * S + S); for (let y = S - 92; y < S; y++) used.fill(1, y * S + 720, y * S + S);
  const wool = who.scarf ? free(used, [[230, 90], [200, 80], [170, 70], [140, 60], [110, 50]]) : null;
  if (wool) { const p: Patch = wool, w = p.turned ? p.h : p.w, h = p.turned ? p.w : p.h; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const o = p.turned ? (p.y + i) * S + p.x + j : (p.y + j) * S + p.x + i, u = Math.max(0, Math.min(1, (i + 0.5 - RIM) / (w - 2 * RIM))), v = Math.max(0, Math.min(1, (j + 0.5 - RIM) / (h - 2 * RIM))), fold = 0.72 + 0.3 * noise(u * 5, v * 7 + u * 2.4, 1) + 0.42 * Math.abs(Math.sin((v * 2.6 + 0.35 * Math.sin(u * 9)) * Math.PI)), knit = 0.88 + 0.24 * ((i + (j >> 1)) % 3 === 0 ? 0 : 1) * (0.6 + 0.4 * rnd(i, j)); put(o, who.scarf!, fold * knit * (1 - 0.35 * step(0.85, 1, v))); alpha[o] = 255; } }
  const neck = J('neck'), head = J('head'), NECKS = [m.boneNames.indexOf('neck'), m.boneNames.indexOf('spine2')] as const, throat: number[] = [], collar: number[] = []; for (let t = 0; t < l0.indices.length; t += 3) { const v = [l0.indices[t]!, l0.indices[t + 1]!, l0.indices[t + 2]!]; if (v.every((i) => share(l0, i, ARM) < 0.1 && P0[i * 3 + 1]! < head[1] + 0.02 && P0[i * 3 + 1]! > neck[1] - 0.16 && (kinds[texel(l0, i)] !== 1 || P0[i * 3 + 1]! < neck[1] - 0.05))) throat.push(...v); if (v.every((i) => kinds[texel(l0, i)] === 1 && P0[i * 3 + 1]! > neck[1] - 0.045 && share(l0, i, ARM) < 0.1)) collar.push(...v); }
  const bodies = thick.slice(0, 2).map((l, k) => {
    if (!wool) return { ...l, box: undefined }; const s = new Sheet(l, l0, NECKS[0]), n = k ? 8 : 14, rows: [up: number, out: number][] = k ? [[-0.045, 0.004], [-0.022, 0.026], [0.014, 0.026], [0.032, 0.004]] : [[-0.048, 0], [-0.042, 0.018], [-0.018, 0.028], [0.008, 0.025], [0.028, 0.016], [0.034, 0]];
    s.add(n, rows.length - 1, (i, j) => { const a = (i / n) * 2 * Math.PI, [up, thick1] = rows[j]!, front = Math.max(0, Math.cos(a)) ** 1.5, low = up < 0 ? 1 : 0.35, y = neck[1] + 0.022 + up - 0.03 * front * low + 0.006 * Math.sin(a * 2 + 1), O: V3 = [0, y, neck[2] + (head[2] - neck[2]) * Math.max(0, Math.min(1.2, (y - neck[1]) / (head[1] - neck[1]))) - 0.004], d: V3 = [Math.sin(a), 0, -Math.cos(a)], within = ray(P0, collar, O, d).t || 9, r = Math.min(within - (k ? 0.016 : 0.009), Math.min(0.088, Math.max(0.045, ...[-0.012, 0, 0.012].map((e) => ray(P0, throat, [O[0], y + e, O[2]], d).t))) + thick1 * (1 + 0.35 * front) * (1 + 0.12 * Math.sin(a * 3 + 0.7))), p: V3 = [O[0] + d[0] * r, y, O[2] + d[2] * r]; const w = Math.round(255 * Math.max(0.25, Math.min(0.9, 0.55 + up * 9))); return { p, uv: spotOf(wool, i / n, 1 - j / (rows.length - 1)), hangs: { j: [NECKS[0], NECKS[1], 0, 0], w: [w, 255 - w, 0, 0] } }; }, (p) => [0, neck[1] + 0.015, p[2] * 0 + neck[2]], true);
    return s.done(l.indices);
  });
  const off = again(thick[2]!, bodies[0]!, m.boneNames, [J('thighL'), J('thighR')], out, alpha); if (off > 1.5) throw new Error(`${who.id}: the far picture does not lie where far.ts puts it, ${off.toFixed(1)} pixels off`);

  // ---- files
  const px = Buffer.from(png); for (let o = 0; o < N; o++) { for (let c = 0; c < 3; c++) if (out[o * 3 + c] !== C[o * 3 + c]) px[o * 4 + c] = toSrgb(out[o * 3 + c]!); px[o * 4 + 3] = alpha[o]!; }
  const im = sharp(px, { raw: { width: S, height: S, channels: 4 } }), webp = await im.clone().webp({ quality: 86, alphaQuality: 94, exact: true, smartSubsample: true, effort: 6 }).toBuffer(); await Bun.write(`${dir}${who.id}.webp`, webp); if (arg('show')) await im.flatten({ background: '#f0f' }).jpeg({ quality: 90 }).toFile(`${arg('show')}-${who.id}.jpg`);
  const { record, data } = encodePerson({ id: who.id, name: who.name, height: H, tags: who.tags, image: `${who.id}.webp`, lods: [...bodies, thick[2]!], bindPos: [], bindRot: [], root: [], local: [], grips: {} }), z = gzipSync(data, { level: 9 }), r = record as Partial<PersonRecord>; await Bun.write(`${dir}${who.id}.bin`, z);
  delete r.bind; delete r.rootMin; delete r.rootMax; r.moves = rec.moves!; r.grips = rec.grips; if (wool) r.cloth = [wool.x, wool.y, wool.x + wool.w, wool.y + wool.h]; console.log(who.id, who.name, `${H.toFixed(2)} m body ${(z.length / 1024).toFixed(0)} KB, picture ${(webp.length / 1024).toFixed(0)} KB, ${bodies.map((l) => l.indices.length / 3).join(' and ')} triangles, far picture ${off.toFixed(2)} pixels off`); return r as PersonRecord;
}

const made = new Map<string, PersonRecord>(); for (const who of COATS) if (!only || only.includes(who.id)) made.set(who.id, await make(who));
placed(m.people, [...made.values()]); await Bun.write(`${dir}people.json`, JSON.stringify(m)); process.exit(0);
