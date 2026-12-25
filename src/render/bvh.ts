/** Binned-SAH BVH builder. Primitives are parallelograms or triangles, 12 floats each (see Prim in rt.wgsl). */
export interface Bvh { nodes: ArrayBuffer; prims: ArrayBuffer; nodeCount: number; primCount: number; depth: number }

export const PRIM_QUAD = 1;
export const PrimKind = { Wall: 0, Roof: 1, Mesh: 2, /** LED board, `mat` = what it shows */ Screen: 3 } as const;
export const primFlags = (quad: boolean, kind: number, mat = 0) => (quad ? 1 : 0) | (kind << 1) | (mat << 4);

export class PrimList {
  f = new Float32Array(12 * 4096);
  u = new Uint32Array(this.f.buffer);
  n = 0;
  push(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, flags: number, id: number, aux = 0): void {
    if ((this.n + 1) * 12 > this.f.length) {
      const g = new Float32Array(this.f.length * 2);
      g.set(this.f); this.f = g; this.u = new Uint32Array(g.buffer);
    }
    const o = this.n++ * 12, f = this.f;
    f[o] = ax; f[o + 1] = ay; f[o + 2] = az; this.u[o + 3] = flags;
    f[o + 4] = bx; f[o + 5] = by; f[o + 6] = bz; this.u[o + 7] = id;
    f[o + 8] = cx; f[o + 9] = cy; f[o + 10] = cz; this.u[o + 11] = aux;
  }
}

/** A list again, out of its used part; `ids`: other numbers for the materials in it. Works on `f` itself. */
export function primsOf(f: Float32Array<ArrayBuffer>, ids: Uint16Array): PrimList {
  const list = new PrimList(), u = (list.u = new Uint32Array(f.buffer)); list.f = f; list.n = f.length / 12;
  renamed(u, ids); return list;
}
/** Gives what models are made of the numbers it has here. */
export function renamed(u: Uint32Array, ids: Uint16Array): void { for (let i = 3; i < u.length; i += 12) if (((u[i]! >> 1) & 7) === PrimKind.Mesh) u[i] = primFlags((u[i]! & 1) === 1, PrimKind.Mesh, ids[u[i]! >>> 4]!); }

const BINS = 16, LEAF = 4;

export function buildBvh(list: PrimList): Bvh {
  const n = list.n, F = list.f, U = list.u;
  const bmin = new Float32Array(n * 3), bmax = new Float32Array(n * 3), ctr = new Float32Array(n * 3);
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    order[i] = i;
    const o = i * 12, quad = (U[o + 3]! & 1) === 1;
    for (let k = 0; k < 3; k++) {
      const a = F[o + k]!, b = a + F[o + 4 + k]!, c = a + F[o + 8 + k]!, d = quad ? b + F[o + 8 + k]! : a;
      const lo = Math.min(a, b, c, d) - 1e-3, hi = Math.max(a, b, c, d) + 1e-3;
      bmin[i * 3 + k] = lo; bmax[i * 3 + k] = hi; ctr[i * 3 + k] = (lo + hi) / 2;
    }
  }
  let cap = Math.max(64, n);
  let nf = new Float32Array(cap * 16), nu = new Uint32Array(nf.buffer);
  let nodes = 0, maxDepth = 0;
  const bb = (lo: number, hi: number, out: Float32Array) => {
    out[0] = out[1] = out[2] = Infinity; out[3] = out[4] = out[5] = -Infinity;
    for (let i = lo; i < hi; i++) {
      const p = order[i]! * 3;
      for (let k = 0; k < 3; k++) {
        if (bmin[p + k]! < out[k]!) out[k] = bmin[p + k]!;
        if (bmax[p + k]! > out[3 + k]!) out[3 + k] = bmax[p + k]!;
      }
    }
  };
  const cnt = new Int32Array(BINS), bl = new Float32Array(BINS * 6), ra = new Float32Array(BINS), acc = new Float32Array(6);
  const area = (b: Float32Array, o = 0) => { const x = b[o + 3]! - b[o]!, y = b[o + 4]! - b[o + 1]!, z = b[o + 5]! - b[o + 2]!; return x < 0 ? 0 : x * y + y * z + z * x; };
  const split = (lo: number, hi: number): number => {
    let best = Infinity, bAxis = -1, bPos = 0, bMin = 0, bScale = 0;
    for (let k = 0; k < 3; k++) {
      let cmin = Infinity, cmax = -Infinity;
      for (let i = lo; i < hi; i++) { const c = ctr[order[i]! * 3 + k]!; if (c < cmin) cmin = c; if (c > cmax) cmax = c; }
      if (cmax - cmin < 1e-5) continue;
      const scale = BINS / (cmax - cmin);
      cnt.fill(0);
      for (let b = 0; b < BINS; b++) { bl.fill(Infinity, b * 6, b * 6 + 3); bl.fill(-Infinity, b * 6 + 3, b * 6 + 6); }
      for (let i = lo; i < hi; i++) {
        const p = order[i]! * 3, b = Math.min(BINS - 1, ((ctr[p + k]! - cmin) * scale) | 0), o = b * 6;
        cnt[b]!++;
        for (let q = 0; q < 3; q++) { if (bmin[p + q]! < bl[o + q]!) bl[o + q] = bmin[p + q]!; if (bmax[p + q]! > bl[o + 3 + q]!) bl[o + 3 + q] = bmax[p + q]!; }
      }
      const grow = (b: number) => { for (let q = 0; q < 3; q++) { acc[q] = Math.min(acc[q]!, bl[b * 6 + q]!); acc[3 + q] = Math.max(acc[3 + q]!, bl[b * 6 + 3 + q]!); } };
      acc.fill(Infinity, 0, 3); acc.fill(-Infinity, 3, 6);
      let c = 0;
      for (let b = BINS - 1; b > 0; b--) { if (cnt[b]) grow(b); c += cnt[b]!; ra[b] = c ? area(acc) * c : Infinity; }
      acc.fill(Infinity, 0, 3); acc.fill(-Infinity, 3, 6); c = 0;
      for (let b = 0; b < BINS - 1; b++) {
        if (cnt[b]) grow(b);
        c += cnt[b]!;
        if (!c || c === hi - lo) continue;
        const cost = area(acc) * c + ra[b + 1]!;
        if (cost < best) { best = cost; bAxis = k; bPos = b; bMin = cmin; bScale = scale; }
      }
    }
    if (bAxis < 0) return (lo + hi) >> 1;
    let i = lo, j = hi - 1;
    while (i <= j) {
      const b = Math.min(BINS - 1, ((ctr[order[i]! * 3 + bAxis]! - bMin) * bScale) | 0);
      if (b <= bPos) i++; else { const t = order[i]!; order[i] = order[j]!; order[j] = t; j--; }
    }
    return i === lo || i === hi ? (lo + hi) >> 1 : i;
  };
  const tmp = new Float32Array(6);
  // returns a child reference
  const build = (lo: number, hi: number, depth: number): number => {
    if (depth > maxDepth) maxDepth = depth;
    if (hi - lo <= LEAF) return (0x80000000 | ((hi - lo) << 24) | lo) >>> 0;
    if (nodes === cap) { cap *= 2; const g = new Float32Array(cap * 16); g.set(nf); nf = g; nu = new Uint32Array(g.buffer); }
    const id = nodes++, mid = split(lo, hi), o = id * 16;
    bb(lo, mid, tmp); nf[o] = tmp[0]!; nf[o + 1] = tmp[1]!; nf[o + 2] = tmp[2]!; nf[o + 4] = tmp[3]!; nf[o + 5] = tmp[4]!; nf[o + 6] = tmp[5]!;
    bb(mid, hi, tmp); nf[o + 8] = tmp[0]!; nf[o + 9] = tmp[1]!; nf[o + 10] = tmp[2]!; nf[o + 12] = tmp[3]!; nf[o + 13] = tmp[4]!; nf[o + 14] = tmp[5]!;
    const l = build(lo, mid, depth + 1), r = build(mid, hi, depth + 1);
    nu[id * 16 + 3] = l; nu[id * 16 + 7] = r;
    return id;
  };
  if (n <= LEAF) { // degenerate scene: one node whose right child is empty
    nodes = 1; bb(0, n, tmp);
    nf.set([tmp[0]!, tmp[1]!, tmp[2]!], 0); nf.set([tmp[3]!, tmp[4]!, tmp[5]!], 4); nf.fill(1e9, 8, 11); nf.fill(-1e9, 12, 15);
    nu[3] = (0x80000000 | (n << 24)) >>> 0; nu[7] = 0x80000000;
  } else build(0, n, 0);
  const out = new Uint32Array(n * 12);
  for (let i = 0; i < n; i++) out.set(U.subarray(order[i]! * 12, order[i]! * 12 + 12), i * 12);
  return { nodes: nf.buffer.slice(0, nodes * 64) as ArrayBuffer, prims: out.buffer as ArrayBuffer, nodeCount: nodes, primCount: n, depth: maxDepth };
}
