/**
 * bun tools/people/check.ts [dir]
 *
 * Measures the shipped files through the runtime loader, skinning on the CPU exactly as the shader does:
 *  - foot lock: how far sole vertices that touch the ground slide against it from one frame to the next at `stride`
 *  - floating / sinking: height of the lowest point of the body over every clip
 *  - loops: jump between the last and the first frame compared with ordinary frame-to-frame motion
 *  - structure: triangle limits, weights, indices, finite numbers, sizes
 */
import { readdirSync, statSync } from 'node:fs';
import { type PeopleAssets, type PersonModel, loadPeople } from '../../src/world/people-assets.ts';

const dir = process.argv[2] ?? Bun.fileURLToPath(new URL('../../public/assets/people/', import.meta.url));
globalThis.fetch = (async (u: string) => { const f = Bun.file(String(u)); return new Response((await f.exists()) ? await f.arrayBuffer() : null, { status: (await f.exists()) ? 200 : 404 }); }) as unknown as typeof fetch;
const t0 = performance.now(), A: PeopleAssets = await loadPeople(dir), ms = performance.now() - t0;

/** Skins the listed vertices of LOD 0 at fractional frame f of clip c (matrices of two frames blended, like the shader). */
function skin(p: PersonModel, c: number, f: number, verts: number[], lod = 0): Float64Array {
  const l = p.lods[lod]!, n = A.clips[c]!.frames, f0 = ((Math.floor(f) % n) + n) % n, f1 = (f0 + 1) % n, k = f - Math.floor(f), out = new Float64Array(verts.length * 3), M = p.matrices;
  verts.forEach((v, i) => {
    const x = l.positions[v * 3]!, y = l.positions[v * 3 + 1]!, z = l.positions[v * 3 + 2]!;
    for (let j = 0; j < 4; j++) {
      const w = l.weights[v * 4 + j]! / 255; if (!w) continue;
      for (const [fr, s] of [[f0, 1 - k], [f1, k]] as const) { if (!s) continue; const o = ((p.clipOffset[c]! + fr) * A.bones + l.joints[v * 4 + j]!) * 12; for (let r = 0; r < 3; r++) out[i * 3 + r]! += w * s * (M[o + r * 4]! * x + M[o + r * 4 + 1]! * y + M[o + r * 4 + 2]! * z + M[o + r * 4 + 3]!); }
    }
  });
  return out;
}
const q = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))] ?? NaN; };

console.log(`${A.people.length} people, ${A.clips.length} clips, ${A.bones} bones; load + decode ${ms.toFixed(0)} ms; matrices ${(A.people.reduce((s, p) => s + p.matrices.byteLength, 0) / 1048576).toFixed(0)} MB; files ${(readdirSync(dir).reduce((s, f) => s + statSync(`${dir}/${f}`).size, 0) / 1048576).toFixed(1)} MB`);
const problems: string[] = [], seamWorst: Record<string, number> = {};
for (const p of A.people) p.lods.forEach((l, k) => {
  const tris = l.indexCount / 3, cap = [5000, 1500, 350][k]!;
  if (tris > cap) problems.push(`${p.id} LOD${k} ${tris} triangles`);
  for (let v = 0; v < l.vertexCount; v++) { if (l.weights[v * 4]! + l.weights[v * 4 + 1]! + l.weights[v * 4 + 2]! + l.weights[v * 4 + 3]! !== 255) { problems.push(`${p.id} LOD${k} weights`); break; } }
  if (l.indices.some((i) => i >= l.vertexCount)) problems.push(`${p.id} LOD${k} index range`);
  if (l.joints.some((j) => j >= A.bones)) problems.push(`${p.id} LOD${k} joint range`);
});
if (A.people.some((p) => p.matrices.some((x) => !Number.isFinite(x)))) problems.push('matrices not finite');

console.log('\nclip              slide of planted sole, mm/frame       planted   lowest point, mm        loop seam vs normal step, mm');
console.log('                   mean   p95    max   (blended max)     share    min … max over frames    (largest vertex move)');
A.clips.forEach((c, ci) => {
  const slide: number[] = [], half: number[] = [], lows: number[] = []; let planted = 0, frames = 0, seam = 0, step = 0, worst = '';
  for (const p of A.people) {
    const l = p.lods[0]!, sole: number[] = [], every: number[] = [];
    for (let v = 0; v < l.vertexCount; v++) { if (l.positions[v * 3 + 1]! < 0.006 && l.weights[v * 4]! > 100) sole.push(v); if (v % 7 === 0) every.push(v); }
    const dz = c.stride / c.frames, at = Array.from({ length: c.frames * 2 }, (_, i) => skin(p, ci, i / 2, sole));
    for (let f = 0; f < c.frames; f++) {
      const a = at[f * 2]!, b = at[(f * 2 + 2) % at.length]!, h = at[f * 2 + 1]!; let low = Infinity, on = 0; frames++;
      for (let i = 0; i < sole.length; i++) {
        low = Math.min(low, a[i * 3 + 1]!);
        if (a[i * 3 + 1]! < 0.003 && b[i * 3 + 1]! < 0.003) { on++; const d = Math.hypot(b[i * 3]! - a[i * 3]!, b[i * 3 + 2]! - a[i * 3 + 2]! - dz) * 1000; slide.push(d); half.push(Math.hypot(h[i * 3]! - a[i * 3]!, h[i * 3 + 2]! - a[i * 3 + 2]! - dz / 2) * 1000); if (d > (seamWorst[c.name] ?? 0)) { seamWorst[c.name] = d; worst = `${p.id} frame ${f}`; } }
      }
      if (on) planted++; lows.push(low * 1000);
    }
    const seq = [c.frames - 1, 0, 1, 2, 3].map((f) => skin(p, ci, f, every)), move = (a: Float64Array, b: Float64Array) => { let m = 0; for (let i = 0; i < a.length; i += 3) m = Math.max(m, Math.hypot(a[i]! - b[i]!, a[i + 1]! - b[i + 1]!, a[i + 2]! - b[i + 2]!)); return m * 1000; };
    seam = Math.max(seam, move(seq[0]!, seq[1]!)); step = Math.max(step, move(seq[1]!, seq[2]!), move(seq[2]!, seq[3]!));
  }
  const mean = slide.reduce((s, x) => s + x, 0) / Math.max(1, slide.length);
  console.log(`${c.name.padEnd(16)} ${mean.toFixed(2).padStart(6)} ${q(slide, 0.95).toFixed(2).padStart(6)} ${Math.max(0, ...slide.length ? [q(slide, 1)] : [0]).toFixed(2).padStart(6)}   ${q(half, 1).toFixed(2).padStart(6)}         ${((planted / frames) * 100).toFixed(0).padStart(4)} %   ${Math.min(...lows).toFixed(1).padStart(6)} … ${Math.max(...lows).toFixed(1).padEnd(6)}        ${seam.toFixed(0).padStart(4)} / ${step.toFixed(0).padEnd(4)}  ${worst ? `worst ${worst}` : ''}`);
});
console.log(problems.length ? `\nPROBLEMS\n${problems.join('\n')}` : '\nstructure ok');
