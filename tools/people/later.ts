/**
 * Time to spare: appends the clips of LATER (clips.ts; poses in pastimes.ts) to finished people, behind everything that is there. Meshes,
 * pictures and all other clips stay as they are, and so do their numbers. Run again it replaces its own clips.
 *
 *   bun tools/people/later.ts [folder with people.json] [--out folder] [--only f01,m03] [--jobs 5]      without --out the files are replaced
 *
 * Order after a full build: build.ts, squeeze.ts, board.ts, later.ts, then beneath.ts and wear.ts. Needs the avatars and recordings in data/raw/people, nothing that a build
 * does not use already. Whoever moves like somebody else (`moves`) has nothing to add. --only makes a folder with just these people, who must have
 * movements of their own, to look at.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { type PeopleManifest, packQuat, personLayout, unsqueeze } from '../../src/world/people-assets.ts';
import { solesOf } from './body.ts';
import { FPS, LATER, bakeClips } from './clips.ts';
import { type RawClip, loadAvatar, loadClip } from './fbx.ts';
import { RAW } from './fetch.ts';
import { reshape } from './figure.ts';
import { type V3, add, mul } from './math.ts';
import { N, type Pose, foldWeights, makeRig, palette, toLocal } from './rig.ts';
import { ROSTER } from './roster.ts';
import { restsOn } from './shape.ts';
import { type Mesh, skinMatrices, skinPoints } from './skin.ts';

const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? undefined : process.argv[i + 1]; };
const dir = resolve(process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : Bun.fileURLToPath(new URL('../../public/assets/people', import.meta.url))), out = resolve(arg('out') ?? dir), only = arg('only')?.split(',');
const m = JSON.parse(readFileSync(join(dir, 'people.json'), 'utf8')) as PeopleManifest, nodes = m.boneNames.length + 1, mine = new Set(LATER.map((s) => s.name)), first = m.clips.findIndex((c) => mine.has(c.name)), clips = first < 0 ? m.clips : m.clips.slice(0, first);
if (first >= 0 && m.clips.slice(first).some((c) => !mine.has(c.name))) throw new Error('clips of others stand behind those of this step: build again, then board.ts, then this');
const count = (list: { frames: number }[]) => list.reduce((a, c) => a + c.frames, 0), old = count(m.clips), kept = count(clips), frames = kept + count(LATER);
interface Report { id: string; rootMin: number[]; rootMax: number[]; before: number; after: number; seconds: number; notes: string[] }

/** The body as in buildPerson() of build.ts, then only the clips of this step and the two that they stand on. */
async function made(id: string): Promise<{ poses: Pose[]; notes: string[] }> {
  const index = ROSTER.findIndex((p) => p.id === id), who = ROSTER[index]; if (!who) throw new Error(`nobody in the roster is called ${id}`);
  const a = await loadAvatar(`${RAW}fbx/${who.avatar}.fbx`), plain = makeRig(a, who.scale), fold = foldWeights(a), as = who.figure && reshape(plain, who.figure), rig = as?.rig ?? plain, bent = (p: V3): V3 => as?.point(p) ?? p;
  const soles = solesOf(a, who.scale); for (const s of [soles.L, soles.R]) { s.heel = bent(s.heel); s.ball = bent(s.ball); s.tip = bent(s.tip); for (const q of s.pts) q.p = bent(q.p); }
  const own: Mesh = { positions: a.positions.map((v) => v * who.scale), normals: a.normals, uvs: new Float32Array(0), joints: fold.joints, weights: fold.weights, indices: a.indices }, mesh = as?.mesh(own) ?? own;
  const cache = new Map<string, Promise<RawClip>>(), take = (n: string) => { let c = cache.get(n); if (!c) cache.set(n, (c = loadClip(`${RAW}anim/${n}.fbx`))); return c; };
  const hips = [N.pelvis!, N.thighL!, N.thighR!].map(palette), lower = new Set([...hips, palette(N.spine!)]), under = a.indices.filter((_, i) => [0, 1, 2].every((k) => lower.has(mesh.joints[a.indices[i - (i % 3) + k]! * 4]!)));
  const seat = (p: Pose, radius = 0.2): number => restsOn(skinPoints(skinMatrices(rig, p), mesh), under, p.root, radius);
  const hem = (p: Pose): number => { const q = skinPoints(skinMatrices(rig, p), mesh), ys: number[] = []; for (let v = 0; v < q.length / 3; v++) if (hips.includes(mesh.joints[v * 4]!) && Math.abs(q[v * 3 + 2]! - p.root[2]) < 0.14) ys.push(q[v * 3 + 1]!); ys.sort((x, y) => x - y); return ys[Math.floor(ys.length * 0.04)]! + 0.012; };
  const lip = (b: string) => mul(a.bindPos[a.bones.indexOf(b)]!, who.scale), sides = mul(add(lip('LMouthCorner'), lip('RMouthCorner')), 0.5), mouth = bent([sides[0], sides[1], lip('MBottomLip')[2]]);
  const { clips: c } = await bakeClips({ rig, soles }, who.tags.includes('female') ? 'f' : 'm', index + 1, take, seat, hem, 0.45, { mesh, mouth }, who.figure && { spread: who.figure.spread ?? 0, back: who.figure.back ?? 0 }, ['sit', 'walk_relaxed', ...mine]);
  return { poses: LATER.flatMap((s) => { const p = c[s.name]!.poses; if (p.length !== s.frames) throw new Error(`${id} ${s.name}: ${p.length} frames instead of ${s.frames}`); return p; }), notes: LATER.map((s) => `${s.name.padEnd(11)} ${c[s.name]!.source}  ${c[s.name]!.note}`) };
}

function planes(src: Uint16Array, channels: number): Uint8Array { // as in squeeze.ts
  const n = channels * frames, to = new Uint8Array(n * 2); let k = 0;
  for (let c = 0; c < channels; c++) { let last = 0; for (let f = 0; f < frames; f++, k++) { const v = src[f * channels + c]!, d = ((v - last) << 16) >> 16, z = ((d << 1) ^ (d >> 31)) & 65535; last = v; to[k] = z & 255; to[n + k] = z >> 8; } }
  return to;
}

async function person(id: string): Promise<Report> {
  const t0 = performance.now(), p = m.people.find((q) => q.id === id)!, file = readFileSync(join(dir, p.bin)); if (file[0] !== 0x1f || file[1] !== 0x8b) throw new Error(`${p.bin} is not squeezed yet: run squeeze.ts first`);
  const body = gunzipSync(file), L = personLayout(p.lods, old, nodes), buf = unsqueeze(body.buffer.slice(body.byteOffset, body.byteOffset + body.length) as ArrayBuffer, L, old, nodes), root = new Uint16Array(buf, L.root, old * 3), rot = new Uint16Array(buf, L.rotations, old * nodes * 3), { poses, notes } = await made(id);
  // the old frames with the new range of the root, then the new ones
  const all = [...Array.from({ length: kept }, (_, f) => [0, 1, 2].map((k) => p.rootMin[k]! + (root[f * 3 + k]! / 65535) * (p.rootMax[k]! - p.rootMin[k]!))), ...poses.map((q) => q.root as number[])], lo = [0, 1, 2].map((k) => Math.min(...all.map((v) => v[k]!))), hi = [0, 1, 2].map((k) => Math.max(...all.map((v) => v[k]!)) + 1e-6), root2 = new Uint16Array(frames * 3), rot2 = new Uint16Array(frames * nodes * 3);
  all.forEach((v, f) => { for (let k = 0; k < 3; k++) root2[f * 3 + k] = Math.round(((v[k]! - lo[k]!) / (hi[k]! - lo[k]!)) * 65535); }); rot2.set(rot.subarray(0, kept * nodes * 3));
  poses.forEach((q, f) => toLocal(q).forEach((r, i) => { const o = ((kept + f) * nodes + i) * 3; if (r.some((v) => !Number.isFinite(v))) throw new Error(`${id}: frame ${f} has no pose`); packQuat(r, rot2, o); for (let k = 0; k < 3; k++) { const v = rot2[o + k]!; rot2[o + k] = (v & 32768) | Math.min(32764, ((v & 32767) + 2) & ~3); } }));
  const z = gzipSync(Buffer.concat([new Uint8Array(buf, 0, L.root), planes(root2, 3), planes(rot2, nodes * 3)]), { level: 9 }); writeFileSync(join(out, `${p.bin}.new`), z);
  return { id, rootMin: lo, rootMax: hi, before: file.length, after: z.length, seconds: (performance.now() - t0) / 1000, notes };
}

if (arg('person')) writeFileSync(arg('report')!, JSON.stringify(await person(arg('person')!)));
else {
  if (only && out === dir) throw new Error('--only needs --out: everybody in a folder has the same clips');
  mkdirSync(out, { recursive: true }); const t0 = performance.now(), list = m.people.filter((p) => !only || only.includes(p.id)), queue = list.filter((p) => !p.moves), done = new Map<string, Report>();
  await Promise.all(Array.from({ length: Number(arg('jobs') ?? 5) }, async () => {
    for (let p = queue.shift(); p; p = queue.shift()) {
      const report = join(out, `.${p.id}.report`), c = Bun.spawn(['bun', import.meta.path, dir, '--out', out, '--person', p.id, '--report', report], { stdout: 'inherit', stderr: 'pipe' }), err = await new Response(c.stderr).text(); if ((await c.exited) !== 0) throw new Error(`${p.id} failed\n${err}`);
      const r = JSON.parse(readFileSync(report, 'utf8')) as Report; rmSync(report); done.set(p.id, r); console.log(`${p.id} ${p.name.padEnd(19)} ${(r.before / 1024).toFixed(0)} -> ${(r.after / 1024).toFixed(0)} KB  ${r.seconds.toFixed(1)} s`); if (process.env.VERBOSE) for (const n of r.notes) console.log(`    ${n}`);
    }
  }));
  // only when everybody is finished: a folder in which half of the people have other clips cannot be loaded
  for (const p of list) {
    const r = done.get(p.id); if (r) { renameSync(join(out, `${p.bin}.new`), join(out, p.bin)); p.rootMin = r.rootMin as typeof p.rootMin; p.rootMax = r.rootMax as typeof p.rootMax; }
    if (out !== dir) for (const f of [p.image, r ? '' : p.bin]) if (f && existsSync(join(dir, f))) copyFileSync(join(dir, f), join(out, f));
  }
  if (out !== dir) for (const f of ['wear.webp', 'wear.json']) if (existsSync(join(dir, f))) copyFileSync(join(dir, f), join(out, f));
  writeFileSync(join(out, 'people.json'), JSON.stringify({ ...m, people: list, clips: [...clips, ...LATER.map((s) => ({ name: s.name, frames: s.frames, fps: s.fps ?? FPS, loop: true, stride: s.stride, ...(s.phone ? { phone: true } : {}) }))] })); const sum = (k: 'before' | 'after') => [...done.values()].reduce((a, r) => a + r[k], 0) / 1e6;
  console.log(`${done.size} of ${list.length} people have movements of their own, ${LATER.length} clips and ${frames - kept} frames more: ${sum('before').toFixed(2)} MB -> ${sum('after').toFixed(2)} MB in ${((performance.now() - t0) / 1000).toFixed(0)} s`);
}
