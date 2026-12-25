/**
 * bun tools/people/build.ts [--out dir] [--only f01,m03] [--jobs 5] [--from earlier-build] [--credits docs/credits/people.md]
 *
 * Rocketbox avatars + mocap → public/assets/people: people.json, <id>.bin (3 LODs + motion), <id>.webp (1024² colour + cut-out).
 * Sources come from data/raw/people. Nothing is loaded from the internet unless `--fetch` is given.
 * Each person is built by a child process, so a run uses several cores and one failure names its person.
 * A full build can also write the credits page, from the recordings that it really used.
 * After it: squeeze.ts, board.ts, later.ts, beneath.ts, wear.ts, and last grips.ts (phones, books and maps in the hands; then squeeze.ts once more).
 */
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import sharp from 'sharp';
import { type AtlasPlan, type PartKind, bakeAtlas, planAtlas } from './atlas.ts';
import { solesOf } from './body.ts';
import { type Baked, FILED, FPS, SLOTS, bakeClips, sources } from './clips.ts';
import { type RawAvatar, type RawClip, loadAvatar, loadClip } from './fbx.ts';
import { RAW, fetchSources } from './fetch.ts';
import { buildFar } from './far.ts';
import { type Shaped, reshape } from './figure.ts';
import { type Manifest, type MeshData, encodePerson, meshesOf } from './format.ts';
import { gradeAtlas } from './grade.ts';
import { graft, pinned, shed } from './graft.ts';
import { credits } from './credits.ts';
import { cover, even, soften } from './heal.ts';
import { type Verdict, likeness } from './likeness.ts';
import { type LodInput, type LodOptions, buildLod, join, keepVisible, visibility, without } from './lod.ts';
import { PHONE_PATCH, grips, helmetGrip, paintPhone, phoneMesh } from './props.ts';
import { N, NODES, PARENT, type Pose, type Rig, clonePose, coincident, foldWeights, handFrame, makeRig, palette, toLocal } from './rig.ts';
import { MORE, type Person, ROSTER } from './roster.ts';
import { restsOn } from './shape.ts';
import { type Mesh, skinMatrices, skinPoints } from './skin.ts';
import { type Image, readTga } from './tga.ts';
import { keepShown, poking, tuck, visibleShare } from './tuck.ts';
import { type V3, add, mul, qaxis, qmul } from './math.ts';
import type { PersonRecord } from '../../src/world/people-assets.ts';

const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? undefined : process.argv[i + 1]; };
const OUT = arg('out') ?? Bun.fileURLToPath(new URL('../../public/assets/people/', import.meta.url)), SIZE = 1024, SEAT = 0.45;
const FAR = { w: 208, h: 188 }, ALL = [...ROSTER, ...MORE];
/** The movements in which `model` looks at somebody. */ const POSED = ['jog', 'sit', 'phone_call', 'walk_brisk'];
/** Joints may differ so much between somebody and the one whose movements they use, metres. */ const ALIKE = 0.0015;
/** `--from <dir>`: meshes and pictures of an earlier build stay, only the motion is made again. */
const KEEP = arg('from');

interface Report { id: string; record: PersonRecord; stats: Record<string, unknown> }
/** What somebody looks like: three meshes, their picture (nothing if they share somebody else's) and numbers for the log. */
interface Look { lods: MeshData[]; height: number; webp?: Uint8Array; stats: Record<string, unknown> }

/** Colour sheet of a material. `f015_glasses` is f015_glasses_opacity_color.tga, `f110_A_head` is f110_head_color_a.tga. */
const sheetOf = (material: string): string => { const m = material.toLowerCase().replace('_glasses', '_glasses_opacity'), v = /^([a-z]+\d+)_([a-z])_(\w+)$/.exec(m); return `${RAW}tex/${v ? `${v[1]}_${v[3]}_color_${v[2]}` : `${m}_color`}.tga`; };

/** The skeleton of somebody in the list. */
const rigOf = async (p: Person): Promise<Rig> => { const r = makeRig(await loadAvatar(`${RAW}fbx/${p.avatar}.fbx`), p.scale); return p.figure ? reshape(r, p.figure).rig : r; };
/** Makes sure that somebody really fits the movements of the one they are said to move like: `times` so large, with their joints in the same places. */
async function fits(who: Person, rig: Rig): Promise<number> {
  const d = ROSTER.find((p) => p.id === who.moves)!, to = await rigOf(d), k = d.scale / who.scale; let far = 0; to.bindPos.forEach((p, i) => { if (NODES[i]!.name !== 'phone') far = Math.max(far, Math.hypot(...p.map((v, a) => v - rig.bindPos[i]![a]! * k))); });
  if (far > ALIKE) throw new Error(`${who.id} does not fit ${d.id}: ${(far * 1000).toFixed(1)} mm`); return k;
}
/** Another figure with somebody else's movements: nothing but a line in the list, see `like` in people-assets.ts. */
async function lightTwin(who: Person): Promise<Report> {
  const whose = ROSTER.find((p) => p.id === who.like)!; if (whose.scale !== who.scale) throw new Error(`${who.id} is ${who.scale} times the avatar and ${whose.id}, whose body it has, ${whose.scale}`); // (or `times` would be wrong, and hands and phone apart)
  const { record } = await finished(who.like!), times = await fits(who, await rigOf(who)), g = record.grips.helmet, { spread: _, back: __, ...figure } = who.figure ?? {};
  return { id: who.id, record: { id: who.id, height: +(record.height * times).toFixed(5), tags: who.tags, like: who.like!, moves: who.moves!, times: +times.toFixed(6), figure, grips: g ? { helmet: g.map((v, i) => (i < 3 ? +(v * times).toFixed(5) : v)) } : {} } as unknown as PersonRecord, stats: { avatar: who.avatar, height: record.height * times, lods: record.lods.map((l) => l.indices / 3), bin: 0, webp: 0, clips: {}, seconds: 0 } };
}

async function buildPerson(index: number): Promise<Report> {
  const who = ALL[index]!; if (who.like && who.moves) return lightTwin(who); const t0 = performance.now(), sex = who.tags.includes('female') ? 'f' : 'm';
  const bare0 = await loadAvatar(`${RAW}fbx/${who.avatar}.fbx`), own0 = who.shed ? shed(bare0, who.shed) : bare0, top0 = who.head ? await loadAvatar(`${RAW}fbx/${who.head}.fbx`) : null, a = top0 ? graft(own0, who.pinned ? pinned(top0, who.pinned) : top0) : own0, plain = makeRig(a, who.scale), fold = foldWeights(a), as = who.figure && reshape(plain, who.figure), rig = as?.rig ?? plain, bent = (p: V3): V3 => as?.point(p) ?? p;
  const soles = solesOf(a, who.scale); for (const s of [soles.L, soles.R]) { s.heel = bent(s.heel); s.ball = bent(s.ball); s.tip = bent(s.tip); for (const q of s.pts) q.p = bent(q.p); }
  const body = { rig, soles }, own: Mesh = { positions: a.positions.map((v) => v * who.scale), normals: a.normals, uvs: new Float32Array(0), joints: fold.joints, weights: fold.weights, indices: a.indices }, mesh = as?.mesh(own) ?? own;

  // motion first: its poses steer visibility and simplification
  const cache = new Map<string, Promise<RawClip>>(), take = (n: string) => { let c = cache.get(n); if (!c) cache.set(n, (c = loadClip(`${RAW}anim/${n}.fbx`))); return c; };
  const hipsBone = palette(N.pelvis!), thighs = [palette(N.thighL!), palette(N.thighR!)];
  const lower = new Set([hipsBone, ...thighs, palette(N.spine!)]), under = a.indices.filter((_, i) => [0, 1, 2].every((k) => lower.has(mesh.joints[a.indices[i - (i % 3) + k]! * 4]!)));
  const seat = (p: Pose, radius = 0.2): number => restsOn(skinPoints(skinMatrices(rig, p), mesh), under, p.root, radius);
  const hem = (p: Pose): number => {
    const q = skinPoints(skinMatrices(rig, p), mesh), ys: number[] = [];
    for (let v = 0; v < q.length / 3; v++) if ([hipsBone, ...thighs].includes(mesh.joints[v * 4]!) && Math.abs(q[v * 3 + 2]! - p.root[2]) < 0.14) ys.push(q[v * 3 + 1]!);
    ys.sort((x, y) => x - y); return ys[Math.floor(ys.length * 0.04)]! + 0.012; // cloth and flesh give a little
  };
  const lip = (b: string) => mul(a.bindPos[a.bones.indexOf(b)]!, who.scale), sides = mul(add(lip('LMouthCorner'), lip('RMouthCorner')), 0.5), mouth = bent([sides[0], sides[1], lip('MBottomLip')[2]]);
  const { clips, handle } = await bakeClips(body, sex, index + 1, take, seat, hem, SEAT, { mesh, mouth }, who.figure && { spread: who.figure.spread ?? 0, back: who.figure.back ?? 0 }, who.moves ? POSED : undefined);

  // somebody's twin with another figure, the same as in an earlier build, or from scratch
  const look = who.like ? await twin(who, as!) : KEEP ? await kept(who) : await model(who, index, a, rig, mesh, clips), { lods, height, webp, stats } = look;
  const poses = who.moves ? [] : FILED.flatMap((s) => clips[s.name]!.poses), helmet = ['child', 'staff', 'worker'].some((t) => who.tags.includes(t)) ? undefined : helmetGrip(mesh.positions, bent([0, lip('LEye')[1], plain.bindPos[N.head!]![2]])[1], rig.bindPos[N.head!]!);
  if (who.moves && (await fits(who, rig)) !== 1) throw new Error(`${who.id} must have the scale of ${who.moves}, or hands and phone stand apart`);
  const { record, data: whole } = encodePerson({ id: who.id, name: who.avatar, height, tags: who.tags, image: `${who.like ?? who.id}.webp`, lods, bindPos: rig.bindPos, bindRot: rig.bindRot, root: poses.map((p) => p.root), local: poses.map(toLocal), grips: { ...(!who.moves && grips(rig, height, handle)), ...(helmet && { helmet }) } }), data = who.moves ? gzipSync(whole, { level: 9 }) : whole;
  if (who.moves) { const r = record as Partial<PersonRecord>; r.moves = who.moves; delete r.bind; delete r.rootMin; delete r.rootMax; }
  await Bun.write(`${OUT}/${who.id}.bin`, data); if (webp) await Bun.write(`${OUT}/${who.id}.webp`, webp);
  return { id: who.id, record, stats: { avatar: who.avatar, height: +height.toFixed(3), lods: lods.map((l) => l.indices.length / 3), ...stats, bin: data.length, webp: webp?.length ?? 0, clips: who.moves ? {} : Object.fromEntries(Object.entries(clips).map(([k, c]) => [k, `${c.source}  ${c.note}`])), seconds: +((performance.now() - t0) / 1000).toFixed(1) } };
}

/** Somebody who is finished: in the earlier build, in this one, or in the folder that a single person is added to. */
async function finished(id: string): Promise<{ record: PersonRecord; lods: MeshData[] }> {
  const dir = KEEP ?? OUT, report = `${OUT}/.reports/${id}.json`, record = !KEEP && existsSync(report) ? ((await Bun.file(report).json()) as Report).record : ((await Bun.file(`${dir}/people.json`).json()) as Manifest).people.find((p) => p.id === id);
  if (!record) throw new Error(`${dir} has no ${id}`); const file = await Bun.file(`${dir}/${record.bin}`).bytes(), raw = file[0] === 0x1f && file[1] === 0x8b ? gunzipSync(file) : file; // squeeze.ts leaves the meshes as they are
  return { record, lods: meshesOf(record, Uint8Array.from(raw).buffer) };
}
/** The look of an earlier build, for when only the motion is new. */
async function kept(who: Person): Promise<Look> { const { record, lods } = await finished(who.id); return { lods, height: record.height, webp: new Uint8Array(await Bun.file(`${KEEP}/${record.image}`).arrayBuffer()), stats: {} }; }
/** The finished meshes of the original, bent. */
async function twin(who: Person, as: Shaped): Promise<Look> { const { record, lods } = await finished(who.like!); return { lods: lods.map((l) => as.mesh({ ...l, box: undefined })), height: as.point([0, record.height, 0])[1], stats: {} }; }

/** Three levels of detail and one picture from the library's mesh and its sheets. */
async function model(who: Person, index: number, a: RawAvatar, rig: Rig, mesh: Mesh, clips: Record<string, Baked>): Promise<Look> {
  const images: (Image | null)[] = [];
  for (const m of a.materials) {
    const f = sheetOf(m), im = existsSync(f) ? await readTga(f) : null;
    if (im) for (const [sheet, x, y, w, h, dx, dy] of who.patch ?? []) if (sheet === m.toLowerCase()) cover(im, x, y, w, h, dx, dy);
    if (im && who.wash?.[0] === m.toLowerCase()) even(im, ...who.wash[1]);
    images.push(im);
  }

  const at = (c: string, f: number) => skinMatrices(rig, clips[c]!.poses[f]!), bind = clonePose({ root: rig.bindPos[0]!, rot: rig.bindRot });
  const open = clonePose(bind); open.rot[N.jaw!] = qmul(qaxis([1, 0, 0], 0.16), open.rot[N.jaw!]!);
  const real = [at('jog', 0), at('jog', 11), at('sit', 0), at('phone_call', 40), at('walk_brisk', 8)];
  const soft = a.materials.map((m) => /opacity|glasses/i.test(m));
  const clear = (t: number, b0: number, b1: number): boolean => {
    const m = a.material[t]!, im = images[m]; if (!soft[m] || !im) return true;
    const c = 1 - b0 - b1, i = a.indices, u = a.uvs[i[t * 3]! * 2]! * b0 + a.uvs[i[t * 3 + 1]! * 2]! * b1 + a.uvs[i[t * 3 + 2]! * 2]! * c, v = a.uvs[i[t * 3]! * 2 + 1]! * b0 + a.uvs[i[t * 3 + 1]! * 2 + 1]! * b1 + a.uvs[i[t * 3 + 2]! * 2 + 1]! * c;
    return im.data[(Math.min(im.height - 1, Math.max(0, ((1 - v) * im.height) | 0)) * im.width + Math.min(im.width - 1, Math.max(0, (u * im.width) | 0))) * 4 + 3]! > 100;
  };
  const M0 = skinMatrices(rig, bind), M1 = skinMatrices(rig, open), headC: V3 = [0, rig.bindPos[N.head!]![1] + 0.06, rig.bindPos[N.head!]![2] - 0.02];
  const seen = visibility(mesh, [M0, ...real.slice(1, 4)], 60, 330, clear), share = Array.from(seen, (n, t) => visibleShare(mesh, t, n, 330, 240)), near = visibility(mesh, [M0, M1], 90, 1300, clear, [{ at: headC, size: 0.36 }, { at: headC, size: 0.36 }]);
  for (let t = 0; t < seen.length; t++) seen[t]! += near[t]!;
  const inBox = (t: number) => (who.drop ?? []).some((b) => [0, 1, 2].every((k) => { const v = a.indices[t * 3 + k]! * 3; return [0, 1, 2].every((i) => a.positions[v + i]! > b[i]! && a.positions[v + i]! < b[i + 3]!); }));
  const tris = keepVisible(mesh, seen, 3).filter((t) => !inBox(t));

  // colour atlas; the far pictures and the phone skin have fixed corners
  const far = { x: SIZE - FAR.w, y: SIZE - FAR.h, ...FAR }, phone = { x: SIZE - FAR.w - PHONE_PATCH.w, y: SIZE - PHONE_PATCH.h }, dark = { x: phone.x - 8, y: SIZE - 8 };
  const plan: AtlasPlan = planAtlas(a, images, tris, SIZE, [[far.x, far.y, far.w, far.h], [phone.x, phone.y, PHONE_PATCH.w, PHONE_PATCH.h], [dark.x, dark.y, 8, 8]]);
  const px = bakeAtlas(a, plan, images); gradeAtlas(px, plan, who.grade ?? {}); mesh.uvs = plan.uvs;
  const kinds: PartKind[] = new Array(a.indices.length / 3).fill('body'); for (const is of plan.islands) for (const t of is.tris) kinds[t] = is.kind;

  hairNormals(mesh, tris.filter((t) => kinds[t] === 'hair'), tris.filter((t) => kinds[t] === 'head' || kinds[t] === 'scalp'), rig.bindPos[N.head!]!, who.scale);
  const nose = noseTip(mesh, tris.filter((t) => kinds[t] === 'head'), rig.bindPos[N.head!]!), corner = (t: number, k: number) => a.indices[t * 3 + k]! * 3;
  soften(px, SIZE, mesh.uvs, a.indices, tris.filter((t) => kinds[t] === 'head' && [0, 1, 2].every((k) => { const v = corner(t, k), y = mesh.positions[v + 1]! - nose[1]; return Math.hypot(mesh.positions[v]!, y, mesh.positions[v + 2]! - nose[2]) < 0.03 * who.scale && y < 0.004; }) && [0, 1, 2].reduce((s, k) => s + mesh.normals[corner(t, k) + 1]!, 0) < -0.5));
  const neck = rig.bindPos[N.neck!]!, inp = { mesh, tris, kinds, seen, poses: real, headAt: neck, faceAt: nose, handAt: { L: rig.bindPos[N.handL!]!, R: rig.bindPos[N.handR!]! }, onIsland: (v: number, x: number, y: number) => plan.owner[Math.min(SIZE - 1, Math.max(0, (y * SIZE) | 0)) * SIZE + Math.min(SIZE - 1, Math.max(0, (x * SIZE) | 0))] === plan.island[v] };
  const slab = phoneMesh(rig, phone, SIZE, who.scale), slabTris = slab.indices.length / 3, gap = palate(a, mesh, tris.filter((t) => kinds[t] === 'head'), who.scale, [(dark.x + 4) / SIZE, (dark.y + 4) / SIZE]);
  // clothing: sink what lies under another layer and leave out what is hardly ever seen, more so for the coarser mesh
  const opaque = tris.filter((t) => !['hair', 'glasses'].includes(kinds[t]!));
  const cloth = (t: number) => ['body', 'hand', 'shoe', 'sole'].includes(kinds[t]!), solid = tris.filter((t) => !['hair', 'glasses', 'eye', 'mouth'].includes(kinds[t]!)), movable = new Uint8Array(a.vertexCount); for (const t of solid) if (cloth(t)) for (let k = 0; k < 3; k++) movable[a.indices[t * 3 + k]!] = 1;
  const layered = (gap: number, least: number): LodInput[] => [0, 0.012].map((lining) => ({ ...inp, mesh: { ...mesh, positions: tuck(mesh, solid, (v) => movable[v] === 1, gap * who.scale, lining) }, tris: keepShown(mesh, tris, (t) => !cloth(t) || share[t]! >= least) }));
  const texel = (m: Mesh, t: number) => { const u = [0, 1].map((c) => (m.uvs[m.indices[t * 3]! * 2 + c]! + m.uvs[m.indices[t * 3 + 1]! * 2 + c]! + m.uvs[m.indices[t * 3 + 2]! * 2 + c]!) / 3); return plan.owner[Math.min(SIZE - 1, (u[1]! * SIZE) | 0) * SIZE + Math.min(SIZE - 1, (u[0]! * SIZE) | 0)]!; };
  const card = (id: number) => id >= 0 && ['hair', 'glasses'].includes(plan.islands[id]!.kind), twins = new Map<number, number[]>(); for (const g of coincident(mesh.positions)) for (const v of g) twins.set(v, g);
  /** Simplifies, compares with the source, holds on to vertices that should have covered something or lie under a wrong spot, tries again, removes what still pokes through. Of all attempts the one with the least `cost` is taken. */
  const settle = (tries: [LodInput, LodOptions][], pxPerMetre: number, slack: number, most: number, judge: (l: { mesh: Mesh; wrong: number }) => Verdict) => {
    const look = (m: Mesh) => poking({ mesh, tris: opaque, part: (t) => plan.island[a.indices[t * 3]!]! }, m, (t) => texel(m, t), [M0, real[0]!, real[2]!, real[4]!], 26, pxPerMetre, slack, (t) => card(texel(m, t))), wrong = (h: Map<number, number>) => Math.round([...h.values()].reduce((s, n) => s + n, 0) / 3);
    const tried = tries.flatMap(([input, o]) => {
      const hold = new Set<number>(), all: (ReturnType<typeof buildLod> & { tag: string; cut: number; held: number; wrong: number; first: number; cost: number })[] = [];
      for (let round = 0; round < 4; round++) {
        const l = buildLod(input, { ...o, hold }), raw = look(l.mesh); let seen = raw, cut = 0;
        for (let k = 0; seen.gone.size && k < 2; k++) { cut += seen.gone.size; l.mesh = without(l.mesh, seen.gone); seen = look(l.mesh); }
        const { cost, spots } = judge({ mesh: l.mesh, wrong: wrong(seen.hold) });
        all.push({ ...l, tag: `hair ${o.hair}`, cut, held: hold.size, wrong: wrong(seen.hold), first: all[0]?.first ?? wrong(raw.hold), cost });
        const had = hold.size, add = (from: Map<number, number>, up: number) => { for (const [v, n] of [...from].sort((x, y) => y[1] - x[1])) if (n > 4 && hold.size < up) for (const w of twins.get(v)!) hold.add(w); }; add(raw.hold, most); add(spots, hold.size + 12); // too many at once cost more than they give
        if (hold.size === had) break;
      }
      return all;
    });
    if (process.env.VERBOSE) console.log(who.id, 'attempts', tried.map((l) => `${l.tag} held ${l.held} cut ${l.cut} wrong ${l.wrong} cost ${l.cost.toFixed(4)}`).join(' | '));
    return tried.sort((x, y) => x.cost - y.cost)[0]!;
  };
  const unlike = likeness({ ...mesh, indices: Uint32Array.from(tris.flatMap((t) => [a.indices[t * 3]!, a.indices[t * 3 + 1]!, a.indices[t * 3 + 2]!])) }, [M0, ...real], px, SIZE, 110);
  const l0 = settle(layered(0.005, 0.01).map((i) => [i, { budget: 5000 - (who.spare?.[0] ?? 0) - slabTris - gap.indices.length / 3, head: 2.7, hand: 1.2, hair: 0.2, hairError: 0.012, eye: 50, mouth: 60, face: 2, normal: 0.05, uv: 0.8, prune: false }]), 240, 0.006, 160, (l) => ({ cost: l.wrong, spots: new Map() }));
  // from ten metres on the whole figure counts more than single spots; how many triangles the strips of hair are worth differs from head to head
  const l1 = settle((tris.some((t) => kinds[t] === 'hair' || kinds[t] === 'glasses') ? [0.05, 0.1, 0.16, 0.23] : [0]).flatMap((hair) => [...layered(0.026, 0.05), ...layered(0.014, 0.05)].map((i): [LodInput, LodOptions] => [i, { budget: 1500 - (who.spare?.[1] ?? 0) - slabTris, head: 1.5, hand: 1.5, hair, hairError: 0.03, eye: 12, eyeOut: 0.002 * who.scale, mouth: 0, face: 1, normal: 0.05, uv: 0.8, prune: true, skip: ['mouth'], shut: true }])), 160, 0.012, 70, (l) => unlike(l.mesh));
  const isSoft = new Set<number>(); // cut-out triangles of LOD 0, for the far pictures
  const alphaTri = (m: Mesh, t: number) => { const u = m.uvs, i = m.indices; for (let k = 0; k < 3; k++) { const v = i[t * 3 + k]!; const x = Math.min(SIZE - 1, (u[v * 2]! * SIZE) | 0), y = Math.min(SIZE - 1, (u[v * 2 + 1]! * SIZE) | 0); if (hairMask[y * SIZE + x]) return true; } return false; };
  const hairMask = new Uint8Array(SIZE * SIZE); for (const is of plan.islands) if (is.kind === 'hair' || is.kind === 'glasses') for (const t of is.tris) { const p = [0, 1, 2].map((k) => a.indices[t * 3 + k]!); for (const v of p) hairMask[Math.min(SIZE - 1, (plan.uvs[v * 2 + 1]! * SIZE) | 0) * SIZE + Math.min(SIZE - 1, (plan.uvs[v * 2]! * SIZE) | 0)] = 1; }
  for (let t = 0; t < l0.mesh.indices.length / 3; t++) if (alphaTri(l0.mesh, t)) isSoft.add(t);
  const l2 = buildFar(rig, l0.mesh, (t) => isSoft.has(t), px, SIZE, far, 345 - (who.spare?.[2] ?? 0), real);
  paintPhone(px, SIZE, phone.x, phone.y, ([[58, 62, 70], [196, 198, 202], [34, 36, 40], [120, 134, 158]] as [number, number, number][])[index % 4]!);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) px.set([44, 17, 15, 255], ((dark.y + y) * SIZE + dark.x + x) * 4);
  const lods = [join(l0.mesh, gap, slab), join(l1.mesh, slab), l2.mesh];

  let height = 0; { const g = skinPoints(M0, mesh); for (const t of tris) for (let k = 0; k < 3; k++) height = Math.max(height, g[a.indices[t * 3 + k]! * 3 + 1]!); }
  const webp = await sharp(Buffer.from(px.buffer), { raw: { width: SIZE, height: SIZE, channels: 4 } }).webp({ quality: who.moves ? 86 : 92, alphaQuality: 94, exact: true, smartSubsample: true, effort: 6 }).toBuffer();
  return {
    lods, height, webp,
    stats: {
      source: a.indices.length / 3, visible: tris.length, vertices: lods.map((l) => l.positions.length / 3), errorMm: [l0.error, l1.error, l2.error].map((e) => +(e * 1000).toFixed(1)),
      cards: [l0.parts.cards, l1.parts.cards], teeth: l0.parts.teeth, strips: [l0.parts.strips, l0.parts.kept, l1.parts.kept], hairMm: [l0.parts.hairMm, l1.parts.hairMm], texels: +plan.scale.toFixed(3), layers: [l0, l1].map((l) => `cut ${l.cut} held ${l.held} wrong px ${l.first}→${l.wrong}`),
    },
  };
}

/** Foremost point of the face at the height of the nose. */
function noseTip(m: Mesh, tris: number[], head: V3): V3 {
  let best: V3 = [0, head[1], 0];
  for (const t of tris) for (let k = 0; k < 3; k++) { const v = m.indices[t * 3 + k]! * 3, y = m.positions[v + 1]! - head[1]; if (y > -0.03 && y < 0.07 && Math.abs(m.positions[v]!) < 0.02 && m.positions[v + 2]! < best[2]) best = [0, m.positions[v + 1]!, m.positions[v + 2]!]; }
  return best;
}

/** Dark sheet behind the lips, upper edge on the head and lower edge on the jaw, so that a talking mouth is never a hole. */
function palate(a: RawAvatar, m: Mesh, face: number[], scale: number, uv: [number, number]): Mesh {
  const at = (b: string) => a.bindPos[a.bones.indexOf(b)]!.map((v) => v * scale) as V3, L = at('LMouthCorner'), R = at('RMouthCorner'), lip = at('MBottomLip');
  const P: number[] = [], J: number[] = [], I: number[] = [], C = 6, y = (L[1] + R[1]) / 2, zc = (L[2] + R[2]) / 2;
  for (let i = 0; i <= C; i++) for (const s of [1, -1]) {
    const u = (i / C) * 2 - 1; P.push(((L[0] - R[0]) / 2) * u * 0.92 + (L[0] + R[0]) / 2, y + s * 0.013 * scale, lip[2] + (zc - lip[2]) * u * u + 0.013 * scale);
    J.push(palette(N[s > 0 ? 'head' : 'jaw']!), 0, 0, 0); // columns run from one corner of the mouth to the other
  }
  // never in front of the skin: lips and chin curve differently on everybody
  for (let v = 0; v < P.length / 3; v++) {
    let back = -Infinity;
    for (const t of face) for (let k = 0; k < 3; k++) { const c = m.indices[t * 3 + k]! * 3, d = Math.hypot(m.positions[c]! - P[v * 3]!, m.positions[c + 1]! - P[v * 3 + 1]!); if (d < 0.008 * scale && m.normals[c + 2]! < -0.2 && m.positions[c + 2]! < P[v * 3 + 2]! + 0.02) back = Math.max(back, m.positions[c + 2]!); }
    P[v * 3 + 2] = Math.max(P[v * 3 + 2]!, back + 0.006 * scale);
  }
  for (let i = 0; i < C; i++) { const q = i * 2, flip = P[3]! > P[0]!; for (const t of [[q, q + 1, q + 2], [q + 2, q + 1, q + 3]]) I.push(t[0]!, t[flip ? 2 : 1]!, t[flip ? 1 : 2]!); }
  const n = P.length / 3;
  return { positions: Float32Array.from(P), normals: Float32Array.from({ length: n * 3 }, (_, i) => (i % 3 === 2 ? -1 : 0)), uvs: Float32Array.from({ length: n * 2 }, (_, i) => uv[i & 1]!), joints: Uint8Array.from(J), weights: Uint8Array.from({ length: n * 4 }, (_, i) => (i % 4 ? 0 : 255)), indices: Uint32Array.from(I) };
}

/**
 * Cards are lit like the mass of hair they belong to instead of like crossed paper: near the painted hair shell of the head they
 * take over its normal (so fins standing on it do not show as bright lines), and free hanging hair points out of the head.
 */
function hairNormals(m: Mesh, tris: number[], shell: number[], head: V3, scale: number): void {
  const lash = head[2] - 0.055 * scale, P = m.positions, NR = m.normals, corners = (ts: number[]) => [...new Set(ts.flatMap((t) => [0, 1, 2].map((k) => m.indices[t * 3 + k]!)))];
  const base = corners(shell), from = NR.slice();
  for (const v of corners(tris)) {
    const x = P[v * 3]!, y = P[v * 3 + 1]!, z = P[v * 3 + 2]!;
    if (z < lash && y < head[1] + 0.1 * scale) continue; // lashes and brows at the front of the face keep theirs
    const cy = Math.min(head[1] + 0.09 * scale, Math.max(head[1] - 0.25 * scale, y - 0.02 * scale)), r: V3 = [x, y - cy, z - (head[2] - 0.01 * scale)], l = Math.hypot(...r) || 1;
    const s = NR[v * 3]! * r[0] + NR[v * 3 + 1]! * r[1] + NR[v * 3 + 2]! * r[2] < 0 ? -1 : 1, out = r.map((c, i) => c / l + from[v * 3 + i]! * s * 0.12), lo = Math.hypot(...out) || 1;
    // mean normal of the shell around the nearest points
    let near = Infinity; for (const q of base) near = Math.min(near, (P[q * 3]! - x) ** 2 + (P[q * 3 + 1]! - y) ** 2 + (P[q * 3 + 2]! - z) ** 2);
    const R2 = (Math.sqrt(near) + 0.02 * scale) ** 2, on = [0, 0, 0];
    for (const q of base) { const d = (P[q * 3]! - x) ** 2 + (P[q * 3 + 1]! - y) ** 2 + (P[q * 3 + 2]! - z) ** 2; if (d < R2) { const w = (1 - d / R2) ** 2; for (let i = 0; i < 3; i++) on[i]! += from[q * 3 + i]! * w; } }
    const ls = Math.hypot(...on) || 1, t = Math.max(0, Math.min(1, (Math.sqrt(near) / scale - 0.035) / 0.05)), k = t * t * (3 - 2 * t);
    const n = [0, 1, 2].map((i) => (on[i]! / ls) * (1 - k) + (out[i]! / lo) * k), ln = Math.hypot(...n) || 1; for (let i = 0; i < 3; i++) NR[v * 3 + i] = n[i]! / ln;
  }
}

if (arg('person')) {
  const i = ALL.findIndex((p) => p.id === arg('person'));
  await Bun.write(arg('report')!, JSON.stringify(await buildPerson(i)));
} else {
  const t0 = performance.now(), only = arg('only')?.split(','), list = only ? ALL.filter((p) => only.includes(p.id)) : ROSTER, tmp = `${OUT}/.reports`;
  await fetchSources(list.flatMap((p) => [p.avatar, ...(p.head ? [p.head] : [])]), sources(), process.argv.includes('--fetch'));
  mkdirSync(tmp, { recursive: true });
  const queue: Person[] = [], done = new Map<string, Report>();
  const crew = () => Promise.all(Array.from({ length: Number(arg('jobs') ?? 5) }, async () => {
    for (let p = queue.shift(); p; p = queue.shift()) {
      const report = `${tmp}/${p.id}.json`, c = Bun.spawn(['bun', import.meta.path, '--person', p.id, '--report', report, '--out', OUT, ...(KEEP ? ['--from', KEEP] : [])], { stdout: 'inherit', stderr: 'pipe' });
      const err = await new Response(c.stderr).text();
      if ((await c.exited) !== 0) throw new Error(`${p.id} failed\n${err}`);
      const r = (await Bun.file(report).json()) as Report, s = r.stats as Record<string, any>; done.set(p.id, r);
      console.log(!s.source ? `${p.id} ${String(p.like ?? s.avatar).padEnd(19)} ${s.height.toFixed(2)} m  ${s.lods.join('/')} tris  ${(s.bin / 1024).toFixed(0)} KB  ${s.seconds} s` : `${p.id} ${String(s.avatar).padEnd(19)} ${s.height.toFixed(2)} m  ${s.source}→${s.visible}→${s.lods.join('/')} tris (cards ${s.cards.join('/')} teeth ${s.teeth} strips ${s.strips.join('/')} err ${s.hairMm.join('/')}, err ${s.errorMm.join('/')} mm)  ${s.layers.join(' / ')}  tex ×${s.texels}  ${(s.bin / 1024).toFixed(0)}+${(s.webp / 1024).toFixed(0)} KB  ${s.seconds} s`);
      if (process.env.VERBOSE) for (const [k, v] of Object.entries(s.clips)) console.log(`    ${k.padEnd(15)} ${v}`);
    }
  }));
  for (const twins of [false, true]) { queue.push(...list.filter((p) => !!p.like === twins)); await crew(); } // whoever is made from somebody else comes after them
  const there = only && existsSync(`${OUT}/people.json`) ? ((await Bun.file(`${OUT}/people.json`).json()) as Manifest) : undefined, before = there?.people ?? []; // some more for the folder: the others stay
  const people = ALL.flatMap((p) => { const r = done.get(p.id)?.record ?? before.find((q) => q.id === p.id); return r ? [r] : []; }); people.splice(Math.max(0, people.length - 1), 0, ...before.filter((q) => !ALL.some((p) => p.id === q.id))); // (those of bare.ts and cab.ts are in no list here)
  const man: Manifest = {
    version: 1, boneNames: NODES.slice(1).map((n) => n.name), parents: PARENT, clips: FILED.map((s) => ({ name: s.name, frames: s.frames, fps: s.fps ?? FPS, loop: true, stride: s.stride, ...(s.phone ? { phone: true } : {}) })),
    phoneBone: palette(N.phone!), sockets: { rightHand: palette(N.handR!), leftHand: palette(N.handL!), head: palette(N.head!), helmet: palette(N.head!), glass: palette(N.handR!) }, textureSize: SIZE, people,
  };
  await Bun.write(`${OUT}/people.json`, JSON.stringify(there ? { ...there, people } : man)); // the clips of a finished folder stay as they are: board.ts has added one
  if (arg('credits') && !only) { const used = new Set([...done.values()].flatMap((r) => Object.values((r.stats as { clips: Record<string, string> }).clips).flatMap((s) => s.match(/\b[fm]_[a-z][\w-]*/g) ?? []))); await Bun.write(arg('credits')!, credits(ROSTER, sources().filter((s) => used.has(s)))); }
  rmSync(tmp, { recursive: true, force: true });
  const total = readdirSync(OUT).reduce((s, f) => s + Bun.file(`${OUT}/${f}`).size, 0);
  console.log(`${people.length} people, ${SLOTS.length} clips, ${SLOTS.reduce((s, c) => s + c.frames, 0)} frames, ${(total / 1048576).toFixed(1)} MB in ${((performance.now() - t0) / 1000).toFixed(0)} s`);
}
export { handFrame };
