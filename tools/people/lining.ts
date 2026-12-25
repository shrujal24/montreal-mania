/**
 * Linings that come out through the cloth above them are taken away: bun tools/people/lining.ts [folder] [--only id,…] [--check]   (after grips.ts and squeeze.ts)
 *
 * The end of a sleeve, a collar and the hem of a coat were made with an inside of their own, a few millimetres beneath the outside, for a page that leaves out whatever is seen from
 * behind. This one draws both sides, so the cloth has an inside anyway, and where a wrist turns the lining only shows as dark spots in the middle of a white cuff. Every
 * body is looked at from twelve sides in the movements that bend it most, together with all who share it (`like`). A triangle goes if it is seen more often from behind, right in
 * front of cloth that looks at us, than from its own side, or hardly ever shows its own side; but only if something always lies close behind it, or further away the inside of the
 * same sleeve. Corners of the others, which one sees when looking into a sleeve, sink away from the cloth by as much as they stood out; corners of the outside stay where they are.
 * Hair keeps everything. No corner gets another number, so `tuck` in people.json still fits.
 */
import { gunzipSync, gzipSync } from 'node:zlib';
import { loadPeople, type PeopleManifest, type PersonModel, personLayout } from '../../src/world/people-assets.ts';

const arg = process.argv.slice(2), dir = `${arg[0] && !arg[0].startsWith('--') ? arg[0] : Bun.fileURLToPath(new URL('../../public/assets/people', import.meta.url))}/`, only = arg.includes('--only') ? new Set(arg[arg.indexOf('--only') + 1]!.split(',')) : null, check = arg.includes('--check');
const odd = arg.find((a) => a.startsWith('--') && !['--only', '--check'].includes(a)); if (odd) throw new Error(`lining.ts does not know ${odd}`); // (it writes into the finished files)
globalThis.fetch = (async (u: string) => new Response(await Bun.file(String(u)).arrayBuffer())) as unknown as typeof fetch;
const manifest = (await Bun.file(`${dir}people.json`).json()) as PeopleManifest, A = await loadPeople(dir), HEAD = manifest.boneNames.map((q) => /^(head|jaw|phone)$/.test(q));
/** Movements and how far into them. */ const LOOK: readonly (readonly [clip: string, at: readonly number[]])[] = [['idle_1', [0]], ['walk_brisk', [0, 0.4]], ['photo', [0.3]], ['phone_text', [0.5]], ['phone_call', [0.4]], ['talk_1', [0.2, 0.7]], ['sit_read', [0.3]], ['ride', [0.2]]];
const SCALE = 480, W = Math.ceil(1.7 * SCALE), H = Math.ceil(2.15 * SCALE), /** so near is the cloth above or below a lining, metres */ NEAR = 0.015, /** and so near is what one sees in its place, or there would be a hole */ BEHIND = 0.05, /** fewer pixels in all pictures together do not matter */ LEAST = 3, /** share of its pixels where something would be missing */ HOLE = 0.04, /** a lining shows less than this share of itself */ INNER = 0.2, /** so far does a corner sink at most, metres */ MOST = 0.009;
const z = new Float32Array(W * H), front = new Float32Array(W * H), id = new Int32Array(W * H);

/** All triangles but `gone`, from one side: nearest surface, whose it is, and the nearest that looks at us. */
function draw(Q: Float32Array, I: ArrayLike<number>, T: number, turn: number, up: number, mx: number, mz: number, gone: Uint8Array | null, behind: Uint8Array): void {
  const c = Math.cos(turn), s = Math.sin(turn), cu = Math.cos(up), su = Math.sin(up); z.fill(9); front.fill(9); id.fill(-1);
  for (let t = 0; t < T; t++) {
    if (gone?.[t]) continue; const a = I[t * 3]! * 3, b = I[t * 3 + 1]! * 3, d = I[t * 3 + 2]! * 3, px = (v: number): number => ((Q[v]! - mx) * c + (Q[v + 2]! - mz) * s + 0.85) * SCALE, deep = (v: number): number => -(Q[v]! - mx) * s + (Q[v + 2]! - mz) * c;
    const ax = px(a), bx = px(b), dx = px(d), da = deep(a), db = deep(b), dd = deep(d), ay = ((Q[a + 1]! - 0.95) * cu + da * su + 1.05) * SCALE, by = ((Q[b + 1]! - 0.95) * cu + db * su + 1.05) * SCALE, dy = ((Q[d + 1]! - 0.95) * cu + dd * su + 1.05) * SCALE, az = da * cu - (Q[a + 1]! - 0.95) * su, bz = db * cu - (Q[b + 1]! - 0.95) * su, dz = dd * cu - (Q[d + 1]! - 0.95) * su;
    const area = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax); if (Math.abs(area) < 1e-6) continue; const facing = area < 0; behind[t] = facing ? 0 : 1;
    for (let y = Math.max(0, Math.ceil(Math.min(ay, by, dy))), y1 = Math.min(H - 1, Math.max(ay, by, dy)); y <= y1; y++) for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, dx))), x1 = Math.min(W - 1, Math.max(ax, bx, dx)); x <= x1; x++) {
      const u = ((bx - x) * (dy - y) - (by - y) * (dx - x)) / area, v = ((dx - x) * (ay - y) - (dy - y) * (ax - x)) / area, w = 1 - u - v; if (u < 0 || v < 0 || w < 0) continue; const q = az * u + bz * v + dz * w, i = y * W + x; if (q < z[i]!) { z[i] = q; id[i] = t; } if (facing && q < front[i]!) front[i] = q;
    }
  }
}
/** Calls `see` for every picture, after `draw`. */
function pictures(who: readonly PersonModel[], k: number, gone: Uint8Array | null, /** how far each corner is moved */ by: Float32Array | null, see: (behind: Uint8Array, Q: Float32Array, again: (g: Uint8Array) => void) => void): void {
  for (const p of who) { const l = p.lods[k]!, n = l.vertexCount, T = l.indexCount / 3, Q = new Float32Array(n * 3), M = p.matrices, P = by ? l.positions.map((q, i) => q + by[i]!) : l.positions, behind = new Uint8Array(T);
    for (const [name, at] of LOOK) { const c = A.clips.findIndex((q) => q.name === name); for (const t of at) { const o = (p.clipOffset[c]! + Math.floor(t * A.clips[c]!.frames)) * A.bones * 12; Q.fill(0);
      for (let v = 0; v < n; v++) for (let j = 0; j < 4; j++) { const w = l.weights[v * 4 + j]! / 255; if (!w) continue; const m = o + l.joints[v * 4 + j]! * 12; for (let r = 0; r < 3; r++) Q[v * 3 + r]! += w * (M[m + r * 4]! * P[v * 3]! + M[m + r * 4 + 1]! * P[v * 3 + 1]! + M[m + r * 4 + 2]! * P[v * 3 + 2]! + M[m + r * 4 + 3]!); }
      let mx = 0, mz = 0; for (let v = 0; v < n; v++) { mx += Q[v * 3]! / n; mz += Q[v * 3 + 2]! / n; }
      for (let s = 0; s < 12; s++) { const turn = ((s + 0.25) / 12) * 2 * Math.PI, up = [-0.1, 0.35, 0, -0.45][s % 4]!; draw(Q, l.indices, T, turn, up, mx, mz, gone, behind); see(behind, Q, (g) => draw(Q, l.indices, T, turn, up, mx, mz, g, behind)); } } } }
}

for (const r of manifest.people) {
  if ((r.like && r.moves) || (only && !only.has(r.id))) continue; const who = A.people.filter((p) => p.id === r.id || manifest.people.find((q) => q.id === p.id)!.like === r.id), said: string[] = [], sinks: (Float32Array | null)[] = [null, null, null], keep: (number[] | null)[] = [];
  for (const k of [0, 1, 2]) {
    const l = who[0]!.lods[k]!, T = l.indexCount / 3, hair = Uint8Array.from({ length: T }, (_, t) => { let s = 0; for (let c = 0; c < 3; c++) { const v = l.indices[t * 3 + c]!; for (let j = 0; j < 4; j++) if (HEAD[l.joints[v * 4 + j]!]) s += l.weights[v * 4 + j]!; } return s > 380 ? 1 : 0; }), out = new Float64Array(T), good = new Float64Array(T); let before = 0, all = 0, shots = 0;
    pictures(who, k, null, null, (behind) => { shots++; for (let i = 0; i < W * H; i++) { const t = id[i]!; if (t < 0) continue; all++; if (!behind[t]) good[t]!++; else if (!hair[t] && front[i]! - z[i]! < NEAR) { out[t]!++; before++; } } });
    const P = l.positions, /** how much of itself a triangle shows, against what it would show if nothing were in front of it: from all sides together a quarter of its area */ share = (t: number): number => { const [a, b, c] = [0, 1, 2].map((q) => l.indices[t * 3 + q]! * 3) as [number, number, number], u = [0, 1, 2].map((q) => P[b + q]! - P[a + q]!), v = [0, 1, 2].map((q) => P[c + q]! - P[a + q]!); return good[t]! / (Math.hypot(u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!) * SCALE * SCALE * 0.125 * shots + 1e-9); };
    const gone = Uint8Array.from(out, (q, t) => (q >= LEAST && (q > good[t]! || (q > good[t]! * 0.2 && share(t) < INNER / 3)) ? 1 : 0)); let after = 0, missing = 0, count = 0;
    for (let round = 0; round < 3; round++) { // without all of them: where nothing is close behind, they were needed
      const fine = new Float64Array(T), hole = new Float64Array(T); let any = false; pictures(who, k, null, null, (behind, __, again) => { const z0 = z.slice(), id0 = id.slice(); again(gone); for (let i = 0; i < W * H; i++) { const t = id0[i]!; if (t < 0 || !gone[t]) continue; if (z[i]! - z0[i]! > BEHIND && !(id[i]! >= 0 && behind[id[i]!])) hole[t]!++; else fine[t]!++; } });
      for (let t = 0; t < T; t++) if (gone[t] && hole[t]! > 2 + HOLE * (fine[t]! + hole[t]!)) { gone[t] = 0; any = true; } missing = 0; for (let t = 0; t < T; t++) if (gone[t]) missing += hole[t]!; if (!any) break;
    }
    count = gone.reduce((s, q) => s + q, 0); if (count) pictures(who, k, gone, null, (behind) => { for (let i = 0; i < W * H; i++) { const t = id[i]!; if (t >= 0 && behind[t] && !hair[t] && front[i]! - z[i]! < NEAR) after++; } }); else after = before;
    // what is left sinks
    const n = l.vertexCount, deep = new Float32Array(n * 3), key = Array.from({ length: n }, (_, v) => [0, 1, 2].map((c) => Math.round(P[v * 3 + c]! * 4000)).join()), normal = (t: number): number[] => { const [a, b, c] = [0, 1, 2].map((q) => l.indices[t * 3 + q]! * 3) as [number, number, number], u = [0, 1, 2].map((q) => P[b + q]! - P[a + q]!), v = [0, 1, 2].map((q) => P[c + q]! - P[a + q]!), m = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!], h = Math.hypot(...m) || 1; return m.map((q) => q / h); };
    let bent = 0; if (k < 2 && after > 1.2e-4 * all) { const sunk = new Map<string, number[]>(), firm = new Set<string>();
      // the outside stays where it is, up to its last corner
      const inner = Uint8Array.from({ length: T }, (_, t) => (share(t) < INNER || out[t]! > 0.3 * good[t]! ? 1 : 0)); for (let t = 0; t < T; t++) if (!inner[t]) for (let c = 0; c < 3; c++) firm.add(key[l.indices[t * 3 + c]!]!);
      const look = (): { out: Float32Array; pixels: number } => { const most = new Float32Array(T), hits = new Uint32Array(T); let pixels = 0; pictures(who, k, gone, deep, (behind) => { for (let i = 0; i < W * H; i++) { const t = id[i]!; if (t >= 0 && behind[t] && !hair[t] && front[i]! - z[i]! < NEAR) { pixels++; hits[t]!++; most[t] = Math.max(most[t]!, front[i]! - z[i]!); } } }); return { out: most.map((q, t) => (hits[t]! >= LEAST ? q : 0)), pixels }; };
      let now = look(), best = now.pixels, kept = deep.slice(); for (let turn = 0; turn < 5 && now.pixels > 0.3 * after; turn++) {
        const go = new Map<string, number[]>(); for (let t = 0; t < T; t++) if (now.out[t] && inner[t]) { const m = normal(t); for (let c = 0; c < 3; c++) { const q = key[l.indices[t * 3 + c]!]!; if (firm.has(q)) continue; const g = go.get(q) ?? [0, 0, 0, 0]; for (let e = 0; e < 3; e++) g[e]! += m[e]!; g[3] = Math.max(g[3]!, Math.min(0.004, now.out[t]! + 0.0006)); go.set(q, g); } }
        if (!go.size) break; for (const [q, g] of go) { const h = Math.hypot(g[0]!, g[1]!, g[2]!) || 1, d = sunk.get(q) ?? [0, 0, 0]; for (let e = 0; e < 3; e++) d[e]! += (g[e]! / h) * g[3]!; const far = Math.hypot(...d); if (far > MOST) for (let e = 0; e < 3; e++) d[e]! *= MOST / far; sunk.set(q, d); } for (let v = 0; v < n; v++) { const d = sunk.get(key[v]!); if (d) for (let e = 0; e < 3; e++) deep[v * 3 + e] = d[e]!; }
        now = look(); if (now.pixels < best) { best = now.pixels; kept = deep.slice(); } }
      if (best < after) { after = best; for (let v = 0; v < n; v++) if (kept[v * 3] || kept[v * 3 + 1] || kept[v * 3 + 2]) bent++; if (bent) sinks[k] = kept; } }
    keep.push(count ? Array.from({ length: T }, (_, t) => t).filter((t) => !gone[t]) : null); said.push(`LOD ${k}: ${((1e4 * before) / all).toFixed(1)} → ${((1e4 * after) / all).toFixed(1)} of 10000 pixels, ${count} triangles gone, ${bent} corners sunk, ${missing} pixels open`);
  }
  if (!check && (keep.some((q) => q) || sinks.some((q) => q))) { // the same file with shorter lists of triangles
    const raw = await Bun.file(dir + r.bin).bytes(), zipped = raw[0] === 0x1f, d = zipped ? Uint8Array.from(gunzipSync(raw)) : raw, was = personLayout(r.lods, 0, manifest.boneNames.length + 1); r.lods.forEach((s, k) => { if (keep[k]) s.indices = keep[k]!.length * 3; }); const now = personLayout(r.lods, 0, manifest.boneNames.length + 1), rest = d.length - was.size, to = new Uint8Array(now.size + rest);
    r.lods.forEach((s, k) => { const a = was.meshes[k]!, b = now.meshes[k]!; to.set(d.subarray(a.positions, a.indices), b.positions); if (sinks[k]) { const q = new Uint16Array(to.buffer, b.positions, s.vertices * 3); for (let i = 0; i < q.length; i++) if (sinks[k]![i]) { const e = i % 3; q[i] = Math.max(0, Math.min(65535, Math.round(q[i]! + (sinks[k]![i]! / (s.max[e]! - s.min[e]! || 1)) * 65535))); } } const I = new Uint16Array(d.buffer, d.byteOffset + a.indices, who[0]!.lods[k]!.indexCount), J = new Uint16Array(to.buffer, b.indices, s.indices); if (!keep[k]) J.set(I); else keep[k]!.forEach((t, i) => J.set(I.subarray(t * 3, t * 3 + 3), i * 3)); });
    to.set(d.subarray(was.size), now.size); await Bun.write(dir + r.bin, zipped ? gzipSync(to, { level: 9 }) : to);
  }
  console.log(r.id, said.join('; '));
}
if (!check) await Bun.write(`${dir}people.json`, JSON.stringify(manifest));
