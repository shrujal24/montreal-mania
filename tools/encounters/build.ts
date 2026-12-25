/**
 * bun tools/encounters/build.ts [--out public/assets/encounters]     the rare figures that have a body of their own; takes half a minute
 *
 * Writes <id>.json (manifest in the form of people.json), <id>.bin (three levels of detail and the movements, squeezed) and <id>.webp (1024² colours).
 * The library's files belong in data/raw/people (tools/people/fetch.ts), besides those of the crowd Sports_Male_01 with its two colour pictures m021_*.
 */
import { mkdirSync, renameSync, rmSync } from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { encodePerson, type Manifest } from '../people/format.ts';
import { reorder } from '../people/lod.ts';
import { grips } from '../people/props.ts';
import { N } from '../people/rig.ts';
import type { Mesh } from '../people/skin.ts';
import type { V3 } from '../people/math.ts';
import { BONE_NAMES, PARENTS, strongMan } from './body.ts';
import { locals, moves } from './moves.ts';
import { skinOf } from './skin.ts';

const RAW = Bun.fileURLToPath(new URL('../../data/raw/people/', import.meta.url)), out = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1]! : Bun.fileURLToPath(new URL('../../public/assets/encounters', import.meta.url));
await MeshoptSimplifier.ready;
/** Fewer triangles, corners stay where they are. */
function coarser(m: Mesh, tris: number, error: number): Mesh {
  const n = m.positions.length / 3, a = new Float32Array(n * 5); for (let v = 0; v < n; v++) { a.set(m.normals.subarray(v * 3, v * 3 + 3), v * 5); a.set(m.uvs.subarray(v * 2, v * 2 + 2), v * 5 + 3); }
  const [idx] = MeshoptSimplifier.simplifyWithAttributes(m.indices.slice(), m.positions, 3, a, 5, [0.35, 0.35, 0.35, 1.2, 1.2], null, tris * 3, error, ['Prune']); return reorder({ ...m, indices: idx });
}
const f = await strongMan(RAW), clips = await moves(f, RAW), none: [number, number, number, number] = [0, 0, 0, 1], bindPos: V3[] = [...f.body.rig.bindPos, f.hat.mid, f.hat.end], lods = [reorder(f.mesh), coarser(f.mesh, 3000, 0.02), coarser(f.mesh, 1000, 0.08)];
const { record, data } = encodePerson({ id: 'strong', name: 'strong', height: f.height, tags: ['male', 'adult'], image: 'strong.webp', lods, bindPos, bindRot: [...f.body.rig.bindRot, none, none], root: clips.flatMap((c) => c.poses.map((p) => p.root)), local: clips.flatMap(locals), grips: grips(f.body.rig, f.height, [0, 1, 0]) });
const m: Manifest = { version: 1, boneNames: BONE_NAMES, parents: PARENTS, clips: clips.map((c) => ({ name: c.name, frames: c.poses.length, fps: c.fps, loop: c.loop, stride: c.stride })), phoneBone: N.phone! - 1, sockets: { rightHand: N.handR! - 1, leftHand: N.handL! - 1, head: N.head! - 1 }, textureSize: 1024, people: [record] };
const tmp = `${out}/.tmp`; mkdirSync(tmp, { recursive: true }); await Bun.write(`${tmp}/people.json`, JSON.stringify({ ...m, skin: skinOf(f.picture) })); await Bun.write(`${tmp}/strong.bin`, data);
if (await Bun.spawn(['bun', Bun.fileURLToPath(new URL('../people/squeeze.ts', import.meta.url)), tmp], { stdout: 'inherit', stderr: 'inherit' }).exited) throw new Error('squeeze failed');
renameSync(`${tmp}/people.json`, `${out}/strong.json`); renameSync(`${tmp}/strong.bin`, `${out}/strong.bin`); rmSync(tmp, { recursive: true });
await sharp(Buffer.from(f.picture.buffer), { raw: { width: 1024, height: 1024, channels: 4 } }).webp({ quality: 90, alphaQuality: 90, exact: true, smartSubsample: true, effort: 6 }).toFile(`${out}/strong.webp`);
console.log('triangles', lods.map((l) => l.indices.length / 3).join(' / '), 'height', f.height.toFixed(3), ['json', 'bin', 'webp'].map((e) => `${e} ${Math.round(Bun.file(`${out}/strong.${e}`).size / 1024)} KB`).join(', '));
