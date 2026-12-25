/**
 * Turns a car that somebody modelled and gave away (glTF binary) into what the city draws: bun tools/montreal/cars.ts [name…]
 * Reads data/raw/models, writes public/assets/cars/<name>.bin (read by src/models/vehicles/modelled.ts). For every car the list below says which way it looks, how large the real one is and what
 * each of its materials is here. Badges and makers' names are left out. Where a model comes from and its licence: tools/montreal/README.md and CREDITS.md.
 */
import { mkdirSync } from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';

type V = [number, number, number];
interface Job {
  file: string; /** Degrees about the vertical that turn its nose to -Z. */ yaw: number; /** Bumper to bumper, and width of the body without mirrors, metres. */ size: [length: number, width: number];
  /** What a material is here (a name in VM or FM of kit/mats.ts), or null for what is left out. */ is(mat: string, node: string): string | null;
  /** Materials that go round with a wheel; the first one is the tyre. */ rolls: string[];
  /** New normals: edges sharper than this stay sharp (degrees). */ crease?: number; /** Each edge of these becomes so many, on a curve. */ round?: { of: string[]; by: number };
  /** Pieces of a surface that are something else, at the front (-1) or the back: where `d` of the distance from the middle and the height is positive. It has to be linear in both. */ cuts?: { of: string; end: -1 | 1; d(x: number, y: number): number; to: string }[];
  /** A material whose small pieces on the middle line are the rims of badges. */ badge?: string;
  /** The tyre begins at this share of the wheel's radius, whatever the model says. */ tyre?: number;
  /** Height of the middle of the rear plate. */ plate: number; /** Dark filling between the wheels: from y to y. */ core: [number, number];
  /** Triangles of the finest, near, middle and far level. */ sizes: [number, number, number, number];
}
const RAW = 'data/raw/models/';
/** Narrow bars across a grille that is only a dark surface. */
const slats = (of: string, from: number, to: number, step: number, wide: number): NonNullable<Job['cuts']> => Array.from({ length: Math.floor((to - from) / step) }, (_, i) => from + i * step).flatMap((y, i) => [{ of, end: -1, d: (_: number, h: number) => y + wide - h, to: `bar${i}` }, { of: `bar${i}`, end: -1, d: (_: number, h: number) => y - h, to: 'done' }] as NonNullable<Job['cuts']>);
export const JOBS: Record<string, Job> = {
  concept: {
    file: 'carconcept/CarConcept.glb', yaw: 180, size: [4.6, 1.98], rolls: ['Tiretread', 'Tireside', 'Rim1', 'Rim2', 'Disc'], plate: 0.36, core: [0.16, 0.6], sizes: [110000, 18000, 4500, 1100],
    is: (m, n) => /^Interior|^Engine|License/.test(n) ? null : ({ Glass: 'glass', '': 'gap', 'Paint 1 Carmine': 'paint', 'Paint 2 Carmine': 'gloss', Brake: 'red', Disc: 'disc', Tiretread: 'rubber', Tireside: 'rubber', Rim1: 'gloss', Rim2: 'alloy', Mirror: 'mirror', Headlight: 'head', Brakelight: 'tail', Signallight: 'blink', Mechanical: 'gap' } as Record<string, string>)[m] ?? null,
  },
  m4: {
    file: 'm4/m4.glb', badge: 'black_parts', yaw: 180, size: [4.79, 1.89], rolls: ['tire', 'rims'], tyre: 0.83, plate: 0.42, core: [0.18, 0.66], sizes: [70000, 17000, 4500, 1100], crease: 38, round: { of: ['car_paint', 'windiws', 'black_faces'], by: 4 },
    is: (m) => ({ car_paint: 'paint', windiws: 'glass', black_parts: 'gloss', black_faces: 'gloss', grill_2: 'gap', taillights_glass: 'red2', chappements: 'chrome', rims: 'alloy', tire: 'rubber', led_tails_litghtd: 'tail', 'm.001': 'head', 'm.002': 'gap', 'm.003': 'blink', 'm.006': 'mirror' } as Record<string, string>)[m.replace(/^Mat.*riau/, 'm')] ?? null, // (blue, white: the badge)
  },
  rs7: {
    file: 'rs7/rs7.glb', yaw: -90, size: [5.01, 1.91], rolls: ['material_22', 'material_19', 'material_18', 'DiffuseGrey', '2232'], plate: 0.78, core: [0.2, 0.72], sizes: [60000, 16000, 4500, 1100], round: { of: ['material', 'Glass.001', 'material_6', '3.001', 'material_4'], by: 3 }, cuts: [{ of: 'tail', end: 1, d: (x) => x - 0.78, to: 'blink' }, { of: 'head', end: -1, d: (x) => x - 0.76, to: 'housing' }, { of: 'head', end: -1, d: (x) => 0.5 - x, to: 'housing' }, { of: 'head', end: -1, d: (_, y) => y - 0.695, to: 'housing' }, ...slats('gap', 0.3, 0.7, 0.045, 0.011)],
    is: (m) => ({ material: 'paint', material_19: 'gloss', material_22: 'rubber', material_4: 'trim', material_18: 'alloy', DiffuseGrey: 'alloyDark', material_6: 'gloss', material_5: 'chrome', '3.001': 'gloss', '3.002': 'gloss', '2232': 'disc', 'Glass.001': 'glass', material_9: 'gap', material_2: 'gap', material_11: 'tail', material_17: 'gap', 'Material.001': 'head', material_3: 'gloss', material_7: 'mirror' } as Record<string, string>)[m] ?? null, // (material_8, material_15, Material.002: rings and names)
  },
  gclass: {
    file: 'gclass/gclass.glb', yaw: 180, size: [4.66, 1.86], rolls: ['Material.007', 'Material.006', 'Material.008'], plate: 0.56, core: [0.42, 1.0], sizes: [50000, 15000, 4500, 1100],
    is: (m) => ({ 'Material.001': 'paint', 'Material.006': 'alloy', 'Material.007': 'rubber', 'Material.002': 'chrome', 'Material.003': 'trim', 'Material.008': 'disc', 'Material.009': 'gap', 'Material.014': 'head', 'Material.004': 'glass', 'Material.012': 'red2', 'Material.005': 'lens', 'Material.013': 'tail' } as Record<string, string>)[m] ?? null, // (Material.015: the star)
  },
};

// ---- reading
const KIND: Record<number, [number, (d: DataView, o: number) => number]> = { 5120: [1, (d, o) => d.getInt8(o)], 5121: [1, (d, o) => d.getUint8(o)], 5122: [2, (d, o) => d.getInt16(o, true)], 5123: [2, (d, o) => d.getUint16(o, true)], 5125: [4, (d, o) => d.getUint32(o, true)], 5126: [4, (d, o) => d.getFloat32(o, true)] };
const WIDE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
/** Triangles one after the other: three corners each. */
interface Soup { p: number[]; n: number[]; key: string[]; mat: string[] }
async function read(file: string, is: Job['is']): Promise<Soup> {
  const b = Buffer.from(await Bun.file(file).arrayBuffer()), long = b.readUInt32LE(12), g = JSON.parse(b.subarray(20, 20 + long).toString('utf8')), bin = b.subarray(28 + long), out: Soup = { p: [], n: [], key: [], mat: [] };
  const list = (i: number): Float64Array => {
    const a = g.accessors[i], v = g.bufferViews[a.bufferView], [size, get] = KIND[a.componentType]!, w = WIDE[a.type]!, step = v.byteStride ?? size * w, o = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), d = new DataView(bin.buffer, bin.byteOffset, bin.byteLength), r = new Float64Array(a.count * w), most = a.normalized ? ({ 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 } as Record<number, number>)[a.componentType]! : 1;
    for (let k = 0; k < a.count; k++) for (let c = 0; c < w; c++) r[k * w + c] = get(d, o + k * step + c * size) / most; return r;
  };
  const mul = (a: number[], c: number[]): number[] => { const o = new Array<number>(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[i * 4 + j]! += a[k * 4 + j]! * c[i * 4 + k]!; return o; };
  const own = (n: { matrix?: number[]; rotation?: number[]; scale?: number[]; translation?: number[] }): number[] => {
    if (n.matrix) return n.matrix; const [x, y, z, w] = (n.rotation ?? [0, 0, 0, 1]) as [number, number, number, number], [a, b2, c] = (n.scale ?? [1, 1, 1]) as V, t = n.translation ?? [0, 0, 0];
    return [(1 - 2 * (y * y + z * z)) * a, 2 * (x * y + z * w) * a, 2 * (x * z - y * w) * a, 0, 2 * (x * y - z * w) * b2, (1 - 2 * (x * x + z * z)) * b2, 2 * (y * z + x * w) * b2, 0, 2 * (x * z + y * w) * c, 2 * (y * z - x * w) * c, (1 - 2 * (x * x + y * y)) * c, 0, t[0]!, t[1]!, t[2]!, 1];
  };
  const go = (i: number, m: number[]): void => {
    const node = g.nodes[i], M = mul(m, own(node));
    if (node.mesh !== undefined) for (const q of g.meshes[node.mesh].primitives) {
      const mat = q.material === undefined ? '' : g.materials[q.material].name ?? '', key = is(mat, node.name ?? ''); if (!key) continue; const P = list(q.attributes.POSITION), N = q.attributes.NORMAL === undefined ? null : list(q.attributes.NORMAL), I = q.indices === undefined ? Float64Array.from({ length: P.length / 3 }, (_, k) => k) : list(q.indices);
      const det = M[0]! * (M[5]! * M[10]! - M[9]! * M[6]!) - M[4]! * (M[1]! * M[10]! - M[9]! * M[2]!) + M[8]! * (M[1]! * M[6]! - M[5]! * M[2]!), order = det < 0 ? [0, 2, 1] : [0, 1, 2];
      for (let t = 0; t + 2 < I.length; t += 3) { for (const c of order) { const v = I[t + c]! * 3; for (let k = 0; k < 3; k++) out.p.push(M[k]! * P[v]! + M[4 + k]! * P[v + 1]! + M[8 + k]! * P[v + 2]! + M[12 + k]!); if (N) { const e = [0, 1, 2].map((k) => M[k]! * N[v]! + M[4 + k]! * N[v + 1]! + M[8 + k]! * N[v + 2]!), l = Math.hypot(...e) || 1; out.n.push(e[0]! / l, e[1]! / l, e[2]! / l); } else out.n.push(0, 0, 0); } out.key.push(key); out.mat.push(mat); }
    }
    for (const c of node.children ?? []) go(c, M);
  };
  for (const r of g.scenes[g.scene ?? 0].nodes) go(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); return out;
}
/** Rims of badges: small round pieces on the middle line of the car that hang together with nothing else of their material. Their share of the car's length is below `most`. */
function unbadged(s: Soup, of: string, most: number): Soup {
  const low = [1e9, 1e9, 1e9], high = [-1e9, -1e9, -1e9]; s.p.forEach((v, i) => { low[i % 3] = Math.min(low[i % 3]!, v); high[i % 3] = Math.max(high[i % 3]!, v); }); const len = Math.max(...high.map((v, k) => v - low[k]!)), side = high[0]! - low[0]! < high[2]! - low[2]! ? 0 : 2, middle = (high[side]! + low[side]!) / 2;
  const T = s.key.length, id = weld(s.p, len * 1e-5), root = Int32Array.from({ length: id.length }, (_, i) => i), up = (i: number): number => { while (root[i] !== i) i = root[i] = root[root[i]!]!; return i; }; for (let t = 0; t < T; t++) if (s.mat[t] === of) { root[up(id[t * 3 + 1]!)] = up(id[t * 3]!); root[up(id[t * 3 + 2]!)] = up(id[t * 3]!); }
  const size = new Map<number, number[]>(); for (let t = 0; t < T; t++) if (s.mat[t] === of) { const r = up(id[t * 3]!); let b = size.get(r); if (!b) size.set(r, (b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9])); for (let c = 0; c < 9; c++) { const v = s.p[t * 9 + c]!, k = c % 3; b[k] = Math.min(b[k]!, v); b[3 + k] = Math.max(b[3 + k]!, v); } }
  const gone = new Set([...size].filter(([, b]) => Math.max(b[3]! - b[0]!, b[4]! - b[1]!, b[5]! - b[2]!) < most * len && Math.abs((b[side]! + b[3 + side]!) / 2 - middle) < 0.004 * len).map(([r]) => r)), out: Soup = { p: [], n: [], key: [], mat: [] }; let n = 0;
  for (let t = 0; t < T; t++) { if (s.mat[t] === of && gone.has(up(id[t * 3]!))) { n++; continue; } for (let c = 0; c < 9; c++) { out.p.push(s.p[t * 9 + c]!); out.n.push(s.n[t * 9 + c]!); } out.key.push(s.key[t]!); out.mat.push(s.mat[t]!); } console.log(`badges: ${gone.size} pieces, ${n} triangles left out`); return out;
}

// ---- shaping
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm = (a: V): V => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const at = (l: number[], i: number): V => [l[i * 3]!, l[i * 3 + 1]!, l[i * 3 + 2]!];
/** Corners at the same place have the same number. */
const weld = (p: number[], fine = 5e-4): Int32Array => { const seen = new Map<string, number>(); return Int32Array.from({ length: p.length / 3 }, (_, i) => { const k = `${Math.round(p[i * 3]! / fine)},${Math.round(p[i * 3 + 1]! / fine)},${Math.round(p[i * 3 + 2]! / fine)}`; let n = seen.get(k); if (n === undefined) seen.set(k, (n = seen.size)); return n; }); };

/** Normals that run smoothly over everything flatter than the crease. */
function smooth(s: Soup, degrees: number): void {
  const id = weld(s.p), T = s.key.length, F: V[] = [], round: number[][] = [], cos = Math.cos((degrees * Math.PI) / 180);
  for (let t = 0; t < T; t++) { const [a, b, c] = [at(s.p, t * 3), at(s.p, t * 3 + 1), at(s.p, t * 3 + 2)]; F.push(cross(sub(b, a), sub(c, a))); for (let k = 0; k < 3; k++) (round[id[t * 3 + k]!] ??= []).push(t); }
  const U = F.map(norm); for (let t = 0; t < T; t++) for (let k = 0; k < 3; k++) { let n: V = [0, 0, 0]; for (const o of round[id[t * 3 + k]!]!) if (s.mat[o] === s.mat[t] && dot(U[o]!, U[t]!) > cos) n = add(n, F[o]!); n = norm(n); s.n.splice((t * 3 + k) * 3, 3, ...n); }
}
/** Curved surfaces through the corners of a coarse mesh (PN triangles). Along an edge all faces agree on one curve, so nothing opens up. */
function curved(s: Soup, of: Set<string>, by: number): Soup {
  const id = weld(s.p), T = s.key.length, edge = new Map<string, { p: V; n: number }>(), out: Soup = { p: [], n: [], key: [], mat: [] };
  const third = (i: number, j: number): V => { const a = at(s.p, i), b = at(s.p, j), n = at(s.n, i), w = dot(sub(b, a), n); return [0, 1, 2].map((k) => (2 * a[k]! + b[k]! - w * n[k]!) / 3) as V; };
  for (let t = 0; t < T; t++) if (of.has(s.mat[t]!)) for (let k = 0; k < 3; k++) for (const [i, j] of [[t * 3 + k, t * 3 + ((k + 1) % 3)], [t * 3 + ((k + 1) % 3), t * 3 + k]] as const) { const key = `${id[i]}_${id[j]}`, p = third(i, j), e = edge.get(key); if (e) { e.p = add(e.p, p); e.n++; } else edge.set(key, { p, n: 1 }); }
  const mid = (i: number, j: number): V => { const e = edge.get(`${id[i]}_${id[j]}`)!; return [e.p[0] / e.n, e.p[1] / e.n, e.p[2] / e.n]; };
  for (let t = 0; t < T; t++) {
    if (!of.has(s.mat[t]!)) { for (let c = 0; c < 9; c++) { out.p.push(s.p[t * 9 + c]!); out.n.push(s.n[t * 9 + c]!); } out.key.push(s.key[t]!); out.mat.push(s.mat[t]!); continue; }
    const [a, b, c] = [t * 3, t * 3 + 1, t * 3 + 2], A = at(s.p, a), B = at(s.p, b), C = at(s.p, c), ab = mid(a, b), ba = mid(b, a), bc = mid(b, c), cb = mid(c, b), ca = mid(c, a), ac = mid(a, c), E = [0, 1, 2].map((k) => (ab[k]! + ba[k]! + bc[k]! + cb[k]! + ca[k]! + ac[k]!) / 6) as V, M = [0, 1, 2].map((k) => E[k]! + (E[k]! - (A[k]! + B[k]! + C[k]!) / 3) / 2) as V, Na = at(s.n, a), Nb = at(s.n, b), Nc = at(s.n, c);
    const point = (i: number, j: number): [V, V] => { const v = i / by, w = j / by, u = 1 - v - w; return [[0, 1, 2].map((k) => A[k]! * u ** 3 + B[k]! * v ** 3 + C[k]! * w ** 3 + 3 * (ab[k]! * u * u * v + ba[k]! * u * v * v + bc[k]! * v * v * w + cb[k]! * v * w * w + ca[k]! * w * w * u + ac[k]! * w * u * u) + 6 * M[k]! * u * v * w) as V, norm([0, 1, 2].map((k) => Na[k]! * u + Nb[k]! * v + Nc[k]! * w) as V)]; };
    const put = (...l: [V, V][]): void => { for (const [p, n] of l) { out.p.push(...p); out.n.push(...n); } out.key.push(s.key[t]!); out.mat.push(s.mat[t]!); };
    for (let i = 0; i < by; i++) for (let j = 0; i + j < by; j++) { put(point(i, j), point(i + 1, j), point(i, j + 1)); if (i + j + 1 < by) put(point(i + 1, j), point(i + 1, j + 1), point(i, j + 1)); }
  }
  return out;
}
/** Cuts what belongs to `of` along a plane across the car and gives the outer piece another name. */
function cut(s: Soup, c: NonNullable<Job['cuts']>[number]): Soup {
  const out: Soup = { p: [], n: [], key: [], mat: [] };
  for (let t = 0; t < s.key.length; t++) {
    const q = [0, 1, 2].map((k) => [at(s.p, t * 3 + k), at(s.n, t * 3 + k)] as [V, V]), z = q.reduce((r, [p]) => r + p[2], 0), put = (l: [V, V][], key: string): void => { for (let i = 1; i + 1 < l.length; i++) { for (const [p, n] of [l[0]!, l[i]!, l[i + 1]!]) { out.p.push(...p); out.n.push(...n); } out.key.push(key); out.mat.push(s.mat[t]!); } };
    if (s.key[t] !== c.of || z * c.end < 0) { put(q, s.key[t]!); continue; }
    for (const side of [1, -1]) { const l: [V, V][] = [], d = (p: V): number => c.d(Math.abs(p[0]), p[1]) * side; q.forEach((a, i) => { const b = q[(i + 1) % 3]!, u = d(a[0]), v = d(b[0]); if (u >= 0) l.push(a); if (u >= 0 !== v >= 0) { const k = u / (u - v); l.push([add(a[0], sub(b[0], a[0]), k), norm(add(a[1], sub(b[1], a[1]), k))]); } }); if (l.length > 2) put(l, side > 0 ? c.to : c.of); }
  }
  return out;
}

interface Part { pivot: V; radius: number; steer: boolean }
interface Mesh { P: Float32Array; N: Float32Array; m: Uint8Array; w: Uint8Array; idx: Uint32Array }

async function make(name: string, job: Job): Promise<void> {
  let s = await read(RAW + job.file, job.is); if (job.badge) s = unbadged(s, job.badge, 0.03); const a = (job.yaw * Math.PI) / 180, co = Math.cos(a), si = Math.sin(a), rolls = new Set(job.rolls), T0 = s.key.length;
  for (const l of [s.p, s.n]) for (let i = 0; i < l.length; i += 3) { const x = l[i]!, z = l[i + 2]!; l[i] = co * x + si * z; l[i + 2] = -si * x + co * z; }
  // its real size: length by the paint, everything else follows
  const box = (want: (t: number) => boolean, p = s.p): [V, V] => { const lo: V = [1e9, 1e9, 1e9], hi: V = [-1e9, -1e9, -1e9]; for (let t = 0; t < p.length / 9; t++) if (want(t)) for (let c = 0; c < 9; c++) { const v = p[t * 9 + c]!, k = c % 3; if (v < lo[k]!) lo[k] = v; if (v > hi[k]!) hi[k] = v; } return [lo, hi]; };
  const [lo, hi] = box(() => true), tyre = (t: number): boolean => s.mat[t] === job.rolls[0], foot = box(tyre)[0][1], body = box((t) => !rolls.has(s.mat[t]!)), k = job.size[0] / (body[1][2] - body[0][2]), mx = (body[0][0] + body[1][0]) / 2, mz = (body[0][2] + body[1][2]) / 2;
  for (let i = 0; i < s.p.length; i += 3) { s.p[i] = (s.p[i]! - mx) * k; s.p[i + 1] = (s.p[i + 1]! - foot) * k; s.p[i + 2] = (s.p[i + 2]! - mz) * k; }
  // the flank without mirrors: what is lower than the sill of the windows
  const low = box((t) => !rolls.has(s.mat[t]!) && Math.max(s.p[t * 9 + 1]!, s.p[t * 9 + 4]!, s.p[t * 9 + 7]!) < 0.65), wide = (job.size[1] / 2) / low[1][0]; for (let i = 0; i < s.p.length; i += 3) s.p[i]! *= wide;
  if (job.crease) smooth(s, job.crease); if (job.round) s = curved(s, new Set(job.round.of), job.round.by); for (const c of job.cuts ?? []) s = cut(s, c); s.key = s.key.map((k) => (k === 'done' ? 'gap' : /^bar\d/.test(k) ? 'alloyDark' : k));
  // wheels: which of the four a triangle belongs to, where its axle is, and how far it was turned when the model was saved
  const wheel = new Uint8Array(s.key.length), parts: Part[] = [];
  for (const [i, [sx, sz]] of ([[1, -1], [-1, -1], [1, 1], [-1, 1]] as const).entries()) {
    const mine: number[] = []; for (let t = 0; t < s.key.length; t++) if (rolls.has(s.mat[t]!) && Math.sign(s.p[t * 9]! + s.p[t * 9 + 3]! + s.p[t * 9 + 6]!) === sx && Math.sign(s.p[t * 9 + 2]! + s.p[t * 9 + 5]! + s.p[t * 9 + 8]!) === sz) mine.push(t);
    const own = new Set(mine.filter((t) => tyre(t))), [b0, b1] = box((t) => own.has(t)), c: V = [(b0[0] + b1[0]) / 2, (b0[1] + b1[1]) / 2, (b0[2] + b1[2]) / 2], r = (b1[1] - b0[1]) / 2; let xx = 0, xz = 0, zz = 0;
    for (const t of own) for (let v = 0; v < 3; v++) { const x = s.p[t * 9 + v * 3]! - c[0], z = s.p[t * 9 + v * 3 + 2]! - c[2]; xx += x * x; xz += x * z; zz += z * z; }
    const turn = 0.5 * Math.atan2(2 * xz, xx - zz), axle = zz > xx ? turn + Math.PI / 2 * (turn > 0 ? -1 : 1) : turn, q = Math.abs(axle) > 0.03 ? axle : 0, cq = Math.cos(q), sq = Math.sin(q);
    for (const t of mine) { wheel[t] = i + 1; if (q) for (let v = 0; v < 3; v++) { const o = t * 9 + v * 3, x = s.p[o]! - c[0], z = s.p[o + 2]! - c[2], nx = s.n[o]!, nz = s.n[o + 2]!; s.p[o] = c[0] + cq * x + sq * z; s.p[o + 2] = c[2] - sq * x + cq * z; s.n[o] = cq * nx + sq * nz; s.n[o + 2] = -sq * nx + cq * nz; } }
    if (job.tyre) for (const t of mine) if ([0, 1, 2].every((v) => Math.hypot(s.p[t * 9 + v * 3 + 1]! - c[1], s.p[t * 9 + v * 3 + 2]! - c[2]) > r * job.tyre!)) s.key[t] = 'rubber';
    parts.push({ pivot: c, radius: r, steer: sz < 0 }); console.log(`  wheel ${i + 1}: at ${c.map((v) => v.toFixed(2)).join(' ')}, radius ${r.toFixed(3)}, turned ${((axle * 180) / Math.PI).toFixed(1)}°, ${mine.length} triangles`);
  }
  // lamps for turning know their side
  for (let t = 0; t < s.key.length; t++) if (s.key[t] === 'blink') s.key[t] = s.p[t * 9]! + s.p[t * 9 + 3]! + s.p[t * 9 + 6]! < 0 ? 'blinkL' : 'blinkR';
  // something dark between the wheels, or one looks through the car from wheel arch to wheel arch
  { const [f, , r] = parts as [Part, Part, Part], half = Math.abs(f.pivot[0]) - 0.16, [y0, y1] = job.core, z0 = f.pivot[2] - 0.42, z1 = r.pivot[2] + 0.42, q = (p: V, u: V, v: V): void => { const n = norm(cross(u, v)), c = [p, add(p, u), add(add(p, u), v), add(p, v)]; for (const t of [[0, 1, 2], [0, 2, 3]]) { for (const i of t) { s.p.push(...c[i]!); s.n.push(...n); } s.key.push('gap'); s.mat.push(''); } };
    q([-half, y0, z0], [0, 0, z1 - z0], [0, y1 - y0, 0]); q([half, y0, z1], [0, 0, z0 - z1], [0, y1 - y0, 0]); q([-half, y0, z0], [2 * half, 0, 0], [0, 0, z1 - z0]); q([half, y0, z0], [-2 * half, 0, 0], [0, y1 - y0, 0]); q([-half, y0, z1], [2 * half, 0, 0], [0, y1 - y0, 0]); }
  // corners that are the same in everything are one
  const names = [...new Set(s.key)], seen = new Map<string, number>(), P: number[] = [], N: number[] = [], m: number[] = [], w: number[] = [], I: number[] = [];
  for (let t = 0; t < s.key.length; t++) for (let c = 0; c < 3; c++) { const i = t * 3 + c, p = at(s.p, i), n = at(s.n, i), mi = names.indexOf(s.key[t]!), wi = wheel[t] ?? 0, key = [...p.map((v) => Math.round(v * 5000)), ...n.map((v) => Math.round(v * 60)), mi, wi].join(); let v = seen.get(key); if (v === undefined) { seen.set(key, (v = m.length)); P.push(...p); N.push(...n); m.push(mi); w.push(wi); } I.push(v); }
  const all: Mesh = { P: Float32Array.from(P), N: Float32Array.from(N), m: Uint8Array.from(m), w: Uint8Array.from(w), idx: Uint32Array.from(I) }; await MeshoptSimplifier.ready;
  const levels = job.sizes.map((most, l): Mesh => { let idx = all.idx, err = 0; if (idx.length > most * 3) { [idx, err] = MeshoptSimplifier.simplifyWithAttributes(all.idx, all.P, 3, all.N, 3, [0.35, 0.35, 0.35].map((v) => v / (l + 1)), null, most * 3, [0.002, 0.006, 0.02, 0.06][l]!, l > 1 ? ['Permissive', 'Prune'] : ['Prune']); if (idx.length > most * 3.6 && l > 1) [idx, err] = MeshoptSimplifier.simplifyWithAttributes(all.idx, all.P, 3, all.N, 3, [0.05, 0.05, 0.05], null, most * 3, 0.12, ['Permissive', 'Prune']); } console.log(`  level ${l}: ${idx.length / 3} triangles, off by ${(err * job.size[0] * 1000).toFixed(1)} mm`); return compact(all, idx); });
  // the plate stands on what is there at its height
  let back = -9; for (let i = 0; i < all.m.length; i++) if (Math.abs(all.P[i * 3]!) < 0.2 && Math.abs(all.P[i * 3 + 1]! - job.plate) < 0.1) back = Math.max(back, all.P[i * 3 + 2]!);
  const [f0, f1] = box(() => true), head = { names, parts, plate: [0, job.plate, back + 0.006], size: [f1[2] - f0[2], job.size[1], f1[1]], levels: levels.map((q) => [q.m.length, q.idx.length]) }, text = new TextEncoder().encode(JSON.stringify(head)), pad = (4 - (text.length % 4)) % 4, chunks: Uint8Array[] = [new Uint8Array(Uint32Array.of(text.length + pad).buffer), text, new Uint8Array(pad).fill(32)];
  for (const q of levels) { const n = q.m.length, pos = new Int16Array(n * 3 + ((n * 3) & 1)), nrm = new Int8Array(n * 4), idx = q.idx; for (let i = 0; i < n * 3; i++) pos[i] = Math.round(q.P[i]! * 8192); for (let i = 0; i < n; i++) { for (let c = 0; c < 3; c++) nrm[i * 4 + c] = Math.round(q.N[i * 3 + c]! * 127); nrm[i * 4 + 3] = q.m[i]! | (q.w[i]! << 5); } chunks.push(new Uint8Array(pos.buffer), new Uint8Array(nrm.buffer), new Uint8Array(idx.buffer, idx.byteOffset, idx.byteLength)); }
  const raw = Buffer.concat(chunks), zip = Bun.gzipSync(raw, { level: 9 }); mkdirSync('public/assets/cars', { recursive: true }); await Bun.write(`public/assets/cars/${name}.bin`, zip);
  console.log(`${name}: ${T0} triangles read; ${(f1[2] - f0[2]).toFixed(2)} long, ${(f1[0] - f0[0]).toFixed(2)} wide with mirrors, ${f1[1].toFixed(2)} high; wheels ${(parts[2]!.pivot[2] - parts[0]!.pivot[2]).toFixed(3)} apart, nose ${(parts[0]!.pivot[2] - f0[2]).toFixed(2)} before the axle; ${names.join(' ')}; ${(zip.length / 1024).toFixed(0)} kB\n`); void lo; void hi;
}
function compact(a: Mesh, idx: Uint32Array): Mesh {
  const to = new Int32Array(a.m.length).fill(-1), from: number[] = [], own = idx.map((i) => { if (to[i]! < 0) { to[i] = from.length; from.push(i); } return to[i]!; }), P = new Float32Array(from.length * 3), N = new Float32Array(from.length * 3);
  from.forEach((i, k) => { for (let c = 0; c < 3; c++) { P[k * 3 + c] = a.P[i * 3 + c]!; N[k * 3 + c] = a.N[i * 3 + c]!; } }); return { P, N, m: Uint8Array.from(from, (i) => a.m[i]!), w: Uint8Array.from(from, (i) => a.w[i]!), idx: own };
}

const want = process.argv.slice(2); for (const [name, job] of Object.entries(JOBS)) if (!want.length || want.includes(name)) { console.log(name); await make(name, job); }
