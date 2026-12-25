/**
 * What a fuller figure pushes through the clothes above it goes back beneath them: bun tools/people/beneath.ts [folder]   (after build and squeeze; writes `tuck` into people.json)
 *
 * Bending moves layers of cloth together, but a layer is made of flat triangles: where a large one spans a curve that has become rounder, the skirt beneath the tunic
 * comes out in the middle of it. Every figure is therefore looked at from twelve sides, straight and bent (without the figure a finished body is found by undoing the
 * bend). A triangle that nobody saw before and that shows now is moved towards the middle of trunk or leg (not against its normal: the lining of a jacket
 * looks inwards), two millimetres at a time, until it is hidden again. Whatever does not help is taken back; head and arms stay as they are.
 */
import { bend, type Joints } from '../../src/world/figures.ts';
import { loadPeople, outwards, type PeopleManifest, type PersonRecord } from '../../src/world/people-assets.ts';
import { ROSTER } from './roster.ts';

const dir = `${process.argv[2] ?? Bun.fileURLToPath(new URL('../../public/assets/people', import.meta.url))}/`;
globalThis.fetch = (async (u: string) => new Response(await Bun.file(String(u)).arrayBuffer())) as unknown as typeof fetch;
const file = Bun.file(`${dir}people.json`), manifest = (await file.json()) as PeopleManifest; for (const p of manifest.people) delete p.tuck; await Bun.write(`${dir}people.json`, JSON.stringify(manifest));
const A = await loadPeople(dir), model = new Map(A.people.map((p) => [p.id, p])), RES = 400, SIDES = 12, W = Math.ceil(1.6 * RES), H = Math.ceil(2.1 * RES), z = new Float32Array(W * H), id = new Int32Array(W * H);

/** Pixels of every triangle that can be seen, all sides together, and those of them that show its inside: a lining that has come out. */
function seen(indices: ArrayLike<number>, count: number, pos: Float32Array, normals: Float32Array): [Float64Array, Float64Array] {
  const vis = new Float64Array(count / 3), inside = new Float64Array(count / 3), away = new Uint8Array(count / 3), X = new Float64Array(3), Y = new Float64Array(3), Z = new Float64Array(3);
  for (let a = 0; a < SIDES; a++) {
    const c = Math.cos((a / SIDES) * 2 * Math.PI), s = Math.sin((a / SIDES) * 2 * Math.PI); z.fill(9); id.fill(-1);
    for (let t = 0; t < count / 3; t++) {
      let turn = 0; for (let k = 0; k < 3; k++) { const v = indices[t * 3 + k]! * 3; turn += -normals[v]! * s + normals[v + 2]! * c; } away[t] = turn > 0.6 ? 1 : 0;
      for (let k = 0; k < 3; k++) { const v = indices[t * 3 + k]! * 3, x = pos[v]!, d = pos[v + 2]!; X[k] = (x * c + d * s + 0.8) * RES; Y[k] = (pos[v + 1]! + 0.05) * RES; Z[k] = -x * s + d * c; }
      const area = (X[1]! - X[0]!) * (Y[2]! - Y[0]!) - (Y[1]! - Y[0]!) * (X[2]! - X[0]!); if (Math.abs(area) < 1e-6) continue;
      for (let y = Math.max(0, Math.ceil(Math.min(Y[0]!, Y[1]!, Y[2]!))); y <= Math.min(H - 1, Math.max(Y[0]!, Y[1]!, Y[2]!)); y++) for (let x = Math.max(0, Math.ceil(Math.min(X[0]!, X[1]!, X[2]!))); x <= Math.min(W - 1, Math.max(X[0]!, X[1]!, X[2]!)); x++) {
        const u = ((X[1]! - x) * (Y[2]! - y) - (Y[1]! - y) * (X[2]! - x)) / area, v = ((X[2]! - x) * (Y[0]! - y) - (Y[2]! - y) * (X[0]! - x)) / area, w = 1 - u - v; if (u < 0 || v < 0 || w < 0) continue;
        const d = Z[0]! * u + Z[1]! * v + Z[2]! * w, o = y * W + x; if (d < z[o]!) { z[o] = d; id[o] = t; }
      }
    }
    for (let o = 0; o < W * H; o++) if (id[o]! >= 0) { vis[id[o]!]!++; if (away[id[o]!]) inside[id[o]!]!++; }
  }
  return [vis, inside];
}

/** The same body without its figure: the bend undone, point by point. */
function straight(r: PersonRecord, k: number): Float32Array {
  const p = model.get(r.id)!, l = p.lods[k]!; if (r.like && r.moves) return model.get(r.like)!.lods[k]!.positions;
  const who = ROSTER.find((q) => q.id === r.id)!, sex = who.tags.includes('female') ? 'female' : 'male', plain = ROSTER.find((q) => q.tags.includes(sex) && !q.figure && !q.moves && !q.like && !q.tags.includes('child'))!, bind = manifest.people.find((q) => q.id === plain.id)!.bind, J: Joints = {};
  ['root', ...manifest.boneNames].forEach((n, i) => { J[n] = [0, 1, 2].map((a) => (bind[i * 7 + a]! * who.scale) / plain.scale) as [number, number, number]; });
  const b = bend(J, manifest.boneNames, who.figure!), out = new Float32Array(l.positions.length);
  for (let v = 0; v < l.vertexCount; v++) { const to = [0, 1, 2].map((a) => l.positions[v * 3 + a]!), at: [number, number, number] = [to[0]!, to[1]!, to[2]!]; for (let i = 0; i < 24; i++) { const q = b.point(at, l.joints, l.weights, v); for (let a = 0; a < 3; a++) at[a]! += (to[a]! - q[a]!) * 0.8; } out.set(at, v * 3); }
  return out;
}

let total = 0;
for (const r of manifest.people) {
  if (!ROSTER.find((q) => q.id === r.id)?.figure) continue; const lists: number[][] = [], said: string[] = [];
  for (const k of [0, 1]) {
    const l = model.get(r.id)!.lods[k]!, [before] = seen(l.indices, l.indexCount, straight(r, k), l.normals), pos = l.positions.slice(), T = l.indexCount / 3, place = new Map<string, number>(), spot = new Int32Array(l.vertexCount);
    for (let v = 0; v < l.vertexCount; v++) { const key = [0, 1, 2].map((a) => Math.round(l.positions[v * 3 + a]! * 2e4)).join(); if (!place.has(key)) place.set(key, place.size); spot[v] = place.get(key)!; } // corners that lie on each other go together
    const out = new Float32Array(place.size * 2), limit = new Uint8Array(place.size).fill(20), deep = new Float32Array(place.size), shown = new Uint8Array(place.size);
    for (let t = 0; t < T; t++) if (before[t]! > 25) for (let c = 0; c < 3; c++) shown[spot[l.indices[t * 3 + c]!]!] = 1;
    for (let v = 0; v < l.vertexCount; v++) { out.set(outwards(l.positions, v, r.height), spot[v]! * 2); let arm = 0; for (let j = 0; j < 4; j++) if (/Arm|forearm|hand|thumb|index|fingers|phone|head|neck|jaw/.test(manifest.boneNames[l.joints[v * 4 + j]!]!)) arm += l.weights[v * 4 + j]!; if (arm > 90 || l.positions[v * 3 + 1]! > r.height * 0.86) limit[spot[v]!] = 0; }
    const apply = (d: Float32Array): void => { for (let v = 0; v < l.vertexCount; v++) { const s = spot[v]!, q = d[s]! * 1e-3; pos[v * 3] = l.positions[v * 3]! - out[s * 2]! * q; pos[v * 3 + 2] = l.positions[v * 3 + 2]! - out[s * 2 + 1]! * q; } };
    const wrong = (now: Float64Array, inside: Float64Array): Float64Array => now.map((q, t) => { const c = [0, 1, 2].map((i) => limit[spot[l.indices[t * 3 + i]!]!]!); return Math.max(...c) ? Math.max(inside[t]!, before[t]! > 25 ? Math.max(0, q - before[t]! * 1.25 - 15) : Math.max(0, q - before[t]! * 1.5)) : 0; });
    let first = 0, best = Infinity, kept = deep.slice(), had: Float64Array | undefined;
    for (let round = 0; round < 30; round++) {
      const w = wrong(...seen(l.indices, l.indexCount, pos, l.normals)), left = w.reduce((s, x) => s + x, 0); if (!round) { first = left; for (let t = 0; t < T; t++) if (before[t]! > 25 && !w[t]!) for (let c = 0; c < 3; c++) { const s = spot[l.indices[t * 3 + c]!]!; limit[s] = 0; } for (let s = 0; s < limit.length; s++) if (shown[s]) limit[s] = Math.min(limit[s]!, 8); } // what is in view and looks right keeps its shape
      if (left < best) { best = left; kept = deep.slice(); had = w; } else { for (let t = 0; t < T; t++) if (w[t]! > had![t]! + 4) for (let c = 0; c < 3; c++) { const s = spot[l.indices[t * 3 + c]!]!; limit[s] = Math.min(limit[s]!, kept[s]!); } deep.set(kept); } // whoever made it worse stays where it was
      const go = new Set<number>(); for (let t = 0; t < T; t++) if (had![t]! >= 8) for (let c = 0; c < 3; c++) { const s = spot[l.indices[t * 3 + c]!]!; if (deep[s]! < limit[s]!) go.add(s); }
      if (!go.size) break; for (const s of go) deep[s]! += 2; apply(deep);
    }
    const list: number[] = [], rest: string[] = []; for (let v = 0; v < l.vertexCount; v++) if (kept[spot[v]!]) list.push(v, kept[spot[v]!]!); lists.push(list);
    if (process.env.VERBOSE) had!.forEach((q, t) => { if (q >= 40) rest.push(`${Math.round(q)} at ${[0, 1, 2].map((a) => l.positions[l.indices[t * 3]! * 3 + a]!.toFixed(2)).join(' ')}`); });
    said.push(`LOD ${k} ${Math.round(first)} → ${Math.round(best)} pixels, ${list.length / 2} corners${rest.length ? ` (${rest.join('; ')})` : ''}`);
  }
  if (lists.some((q) => q.length)) r.tuck = lists; total += lists.reduce((s, q) => s + q.length / 2, 0); console.log(r.id, said.join('; '));
}
await Bun.write(`${dir}people.json`, JSON.stringify(manifest)); console.log(`${total} corners moved`);
