/**
 * Getting into the back of a taxi: adds the clip `board` to finished people. Nobody in the library gets into a car, so this one is written by
 * hand: hips and trunk follow keys, the legs are solved from the hips down to where the shoes stand, the right hand holds the door outside
 * while it opens and inside while it shuts. Everybody gets a version of their own; whoever is tall ducks further. The beginning is the
 * person's own `idle_1`, the end their own `sit`. Played backwards somebody gets out.
 *
 *   bun tools/people/board.ts [folder with people.json] [--out folder] [--only f01,m03]      without --out the files are replaced
 *
 * Needs only the finished files. After a full build (build.ts, squeeze.ts) it has to run again; meshes, pictures and all other clips stay as
 * they are. Places and times are those of src/shared/cab.ts, in the car's space until the last step.
 */
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { type PeopleManifest, type PersonRecord, packQuat, personLayout, unpackQuat, unsqueeze } from '../../src/world/people-assets.ts';
import { BOARD, DOOR, REAR_DOOR, REAR_SEAT } from '../../src/shared/cab.ts';
import { N, NODES, PARENT, type Pose, type Rig, clonePose, fromLocal, handFrame, joints, toLocal } from './rig.ts';
import { type Q4, type V3, add, clamp, cross, dot, len, lerp3, mad, mul, norm, qaxis, qinv, qmul, qrot, slerp, smooth, sub } from './math.ts';

const FPS = 20, FRAMES = Math.round(BOARD.seconds * FPS) + 1, KERB = 0.15, NAME = 'board';
type Side = 'L' | 'R';
interface Being { rig: Rig; /** points of the soles in the bind pose, and how much of each goes with the toes */ sole: Record<Side, { p: V3; toe: number }[]>; ball: Record<Side, V3>; ahead: Record<Side, number>; skin: { p: V3; j: number[]; w: number[] }[] }

// ---------------------------------------------------------------- keys

type Key = readonly [t: number, ...v: number[]];
/** A smooth way through keys that never overshoots where it rests: equal neighbours stand still. */
function along(keys: readonly Key[], t: number): number[] {
  if (t <= keys[0]![0]) return keys[0]!.slice(1); const last = keys.at(-1)!; if (t >= last[0]) return last.slice(1);
  const i = keys.findIndex((k) => k[0] > t) - 1, a = keys[i]!, b = keys[i + 1]!, h = b[0] - a[0], u = (t - a[0]) / h, u2 = u * u, u3 = u2 * u;
  const slope = (k: number, c: number): number => { const q = keys[k]!, l = keys[k - 1], r = keys[k + 1]; if (!l || !r) return 0; const d0 = (q[c]! - l[c]!) / (q[0] - l[0]), d1 = (r[c]! - q[c]!) / (r[0] - q[0]); return d0 * d1 <= 0 ? 0 : (2 * d0 * d1) / (d0 + d1); };
  return a.slice(1).map((_, k) => { const c = k + 1; return a[c]! * (2 * u3 - 3 * u2 + 1) + slope(i, c) * h * (u3 - 2 * u2 + u) + b[c]! * (3 * u2 - 2 * u3) + slope(i + 1, c) * h * (u3 - u2); });
}
/** How far the door is open at a time, and a point that turns with it. */
const wide = (t: number) => smooth((t - BOARD.open) / DOOR) - smooth((t - BOARD.shut) / DOOR);
const withDoor = (p: V3, t: number, only = false): V3 => { const a = REAR_DOOR.swing * wide(t), c = Math.cos(a), s = Math.sin(a), [hx, hz] = only ? [0, 0] : REAR_DOOR.hinge, x = p[0] - hx, z = p[2] - hz; return [c * x + s * z + hx, p[1], -s * x + c * z + hz]; };

// ---------------------------------------------------------------- limbs

function axes(x: V3, y: V3, z: V3): Q4 {
  const m = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]] as const, t = m[0] + m[4] + m[8];
  if (t > 0) { const k = Math.sqrt(t + 1) * 2; return [(m[7] - m[5]) / k, (m[2] - m[6]) / k, (m[3] - m[1]) / k, k / 4]; }
  if (m[0] > m[4] && m[0] > m[8]) { const k = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2; return [k / 4, (m[1] + m[3]) / k, (m[2] + m[6]) / k, (m[7] - m[5]) / k]; }
  if (m[4] > m[8]) { const k = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2; return [(m[1] + m[3]) / k, k / 4, (m[5] + m[7]) / k, (m[2] - m[6]) / k]; }
  const k = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2; return [(m[2] + m[6]) / k, (m[5] + m[7]) / k, k / 4, (m[3] - m[1]) / k];
}
/** Bends a limb about the hinge of its middle joint (the z axis of its bones, as everywhere in this skeleton) until its end lies on `to`. How much of it that takes, 1 = stretched. */
function bend(rig: Rig, p: Pose, upper: string, lower: string, end: string, to: V3, pole: V3): number {
  const T = N[upper]!, C = N[lower]!, H = joints(rig, p)[T]!, l1 = len(rig.offset[C]!), l2 = len(rig.offset[N[end]!]!), D = sub(to, H), d = clamp(len(D), Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.999), u = norm(D), n = norm(mad(pole, u, -dot(pole, u)));
  const x = (d * d + l1 * l1 - l2 * l2) / (2 * d), K = add(H, add(mul(u, x), mul(n, Math.sqrt(Math.max(0, l1 * l1 - x * x))))), sign = /thigh/.test(upper) ? 1 : -1, z = mul(norm(cross(u, n)), sign), a = norm(sub(K, H)), b = norm(sub(mad(H, u, d), K));
  p.rot[T] = axes(a, cross(z, a), z); p.rot[C] = axes(b, cross(z, b), z); return len(D) / (l1 + l2);
}
/** Turn of a shoe away from the bind pose. */
const shoe = (b: Being, s: Side, yaw: number, pitch: number): Q4 => qmul(qmul(qaxis([0, 1, 0], yaw), qaxis([1, 0, 0], pitch)), qaxis([0, 1, 0], -b.ahead[s]));
/** Puts a shoe with its ball over `at`, touching that height with its lowest point, tipped by `pitch` (toes up), and the leg above it. */
function tread(b: Being, p: Pose, s: Side, at: V3, yaw: number, pitch: number, pole: V3): number {
  const { rig } = b, F = N[`foot${s}`]!, T = N[`toe${s}`]!, f = shoe(b, s, yaw, pitch), t = shoe(b, s, yaw, pitch * 0.6), A = rig.bindPos[F]!, tj = qrot(f, sub(rig.bindPos[T]!, A));
  let low = 9; for (const q of b.sole[s]) { const y = qrot(f, sub(q.p, A))[1] * (1 - q.toe) + (tj[1] + qrot(t, sub(q.p, rig.bindPos[T]!))[1]) * q.toe; if (y < low) low = y; }
  const ball = qrot(f, sub(b.ball[s], A)), used = bend(rig, p, `thigh${s}`, `calf${s}`, `foot${s}`, [at[0] - ball[0], at[1] - low, at[2] - ball[2]], pole);
  p.rot[F] = qmul(f, rig.bindRot[F]!); p.rot[T] = qmul(t, rig.bindRot[T]!); return used;
}

// ---------------------------------------------------------------- the movement

const ARM = (s: Side) => NODES.map((n) => n.name).filter((n) => new RegExp(`^(upperArm|forearm|hand|thumb|thumbTip|index|indexTip|fingers|fingersTip)${s}$`).test(n) || (s === 'R' && n === 'phone'));
/** Share of a bend of the trunk: the back rounds, the head stays up a little. */
const BEND: [string[], number][] = [[['root', 'pelvis'], 0.62], [['spine'], 0.85], [['spine1'], 1.08], [['spine2', 'clavicleL', 'clavicleR'], 1.25], [['neck'], 1.1], [['head', 'jaw'], 0.85]];

interface Fit { /** how much further than the average one ducks, how much lower the hips are meanwhile, how much further one leans into the car, how much later the head follows the hips and how far the chin goes to the chest */ duck: number; drop: number; in: number; late: number; tuck: number; /** how far one stoops for the handle, and leans out for the arm rest */ stoop: number; out: number; /** how far one slides down on the seat */ low: number }
/** One moment of it, in the car's space. */
function moment(b: Being, stand: Pose, seat: Pose, t: number, fit: Fit): { p: Pose; leg: number; arm: number } {
  const { rig } = b, up = stand.root[1] + KERB - REAR_SEAT.hip[1], first = lay(stand), feet0 = { L: stance(b, first, 'L'), R: stance(b, first, 'R') };
  const hip0 = middle(rig, first), H = REAR_SEAT.hip, F = REAR_SEAT.floor;
  const y = (k: number) => H[1] + up * k, g = KERB, rest: V3 = [H[0], H[1] - 0.045 * fit.low, H[2] - 0.1 * fit.low];
  const hips = along([[0, hip0[0], y(1), hip0[2]], [0.4, hip0[0] - 0.02, y(0.92), hip0[2] - 0.05], [0.85, hip0[0] + 0.05, y(0.96), hip0[2] + 0.06], [1.1, hip0[0] + 0.01, y(0.94), hip0[2] - 0.05], [1.4, 1.28, y(0.94), 1.06], [1.8, 1.22, y(0.92), 0.88], [2.1, 1.12, y(0.72 - fit.drop * 0.7), 0.82], [2.36, 0.95, y(0.43 - fit.drop), 0.785], [2.62, 0.76, y(0.21 - fit.drop * 0.5), 0.765], [2.92, 0.53, y(0.05), 0.75], [3.28, ...rest], [5.2, ...rest]], t) as V3;
  const [yaw, bow, side, sit] = along([[0, BOARD.turn, 0, 0, 0], [0.4, BOARD.turn - 0.1, 0.36 + fit.stoop, 0, 0], [0.85, 0.75, 0.2 + fit.stoop * 0.4, 0, 0], [1.3, 0.75, 0.08, 0, 0], [1.75, 0.82, 0.12, 0, 0.05], [2.1, 0.84, 0.3, -0.04, 0.2], [2.36 + fit.late, 0.74, 0.72 + fit.duck * 0.8, 0.02 + fit.in * 0.5, 0.4], [2.56 + fit.late * 0.8, 0.56, 0.92 + fit.duck, 0.16 + fit.in, 0.6], [2.78 + fit.late * 0.4, 0.35, 0.74 + fit.duck, 0.16 + fit.in, 0.8], [3.0, 0.16, 0.34 + fit.duck * 0.4, 0.06 + fit.in * 0.3, 0.92], [3.34, 0, -0.04 - fit.low * 0.1, 0, 1], [3.82, -0.04, 0.06 + fit.out * 0.4, -0.12 - fit.out, 1], [4.2, -0.03, 0 + fit.out * 0.25, -0.08 - fit.out * 0.75, 1], [4.8, 0, -0.18 - fit.low * 0.14, 0, 1], [5.2, 0, -0.22 - fit.low * 0.14, 0, 1]], t) as [number, number, number, number];
  const mixed = toLocal(stand).map((q, i) => slerp(q, toLocal(seat)[i]!, clamp(sit, 0, 1))), p = fromLocal([0, 0, 0], mixed), turn = qaxis([0, 1, 0], yaw); p.rot = p.rot.map((q) => qmul(turn, q));
  const X = qrot(turn, [1, 0, 0]), Z = qrot(turn, [0, 0, 1]), tip = (names: string[], k: number, roll = k) => { const q = qmul(qaxis(X, -bow * k), qaxis(Z, side * roll)); for (const n of names) p.rot[N[n]!] = qmul(q, p.rot[N[n]!]!); };
  for (const [names, k] of BEND) tip(names, k, k * 0.9); const down = smooth((t - 1.75) / 0.35) * (1 - smooth((t - 2.5) / 0.4)); tip(['neck'], -0.25 * smooth(bow / 0.5) + 0.35 * fit.tuck * down, -0.55); tip(['head', 'jaw'], -0.25 * smooth(bow / 0.5) + 0.6 * fit.tuck * down, -0.55); // the eyes stay on where one is going
  for (const s of ['L', 'R'] as const) tip(ARM(s), bow > 0 ? 0.4 : 1.25, 0.6);
  p.root = add(p.root, sub(hips, middle(rig, p)));
  // the feet: a step beside the door, one in front of the opening, over the sill, down, and the other one after it
  const L = along([[0, ...feet0.L], [0.95, ...feet0.L], [1.18, 1.23, g + 0.07, 1.2, 0.9, -0.2], [1.42, 1.16, g, 1.0, 0.75, 0], [1.76, 1.16, g, 1.0, 0.75, 0], [1.95, 1.05, g + 0.17, 0.86, 0.7, -0.35], [2.12, 0.85, F + 0.19, 0.62, 0.55, -0.1], [2.38, 0.55, F, 0.27, 0.35, 0], [2.86, 0.55, F, 0.27, 0.35, 0], [3.06, 0.38, F + 0.03, 0.2, 0.2, 0], [3.26, 0.27, F, 0.19, 0.08, 0], [5.2, 0.27, F, 0.19, 0.08, 0]], t);
  const R = along([[0, ...feet0.R], [1.36, ...feet0.R], [1.58, 1.38, g + 0.07, 0.95, 0.7, -0.2], [1.8, 1.31, g, 0.77, 0.55, 0], [2.76, 1.31, g, 0.77, 0.45, -0.1], [2.98, 1.12, g + 0.2, 0.62, 0.25, -0.3], [3.18, 0.86, F + 0.17, 0.4, 0.05, 0.05], [3.44, 0.48, F, 0.19, -0.05, 0], [5.2, 0.48, F, 0.19, -0.05, 0]], t);
  let leg = 0; for (const [s, f, o] of [['L', L, -1], ['R', R, 1]] as const) { const dir = qrot(qaxis([0, 1, 0], (yaw + f[3]!) / 2), [o * (0.12 + 0.1 * sit), 0.25 * sit, -1]); leg = Math.max(leg, tread(b, p, s, [f[0]!, f[1]!, f[2]!], f[3]!, f[4]!, dir)); }
  // the right hand: on the handle until the door swings by itself, later on the arm rest until it is shut
  const hold = (at: V3, fingers: V3, palm: V3, w: number, pole: V3): number => {
    if (w <= 0) return 0; const f = norm(fingers), n = norm(mad(palm, f, -dot(palm, f))), frame = handFrame(rig.bindPos, 'R'), size = len(sub(frame.palm, rig.bindPos[N.handR!]!)), wrist = sub(at, add(mul(f, size * 0.95), mul(n, size * 0.3))), was = clonePose(p), j = joints(rig, p), from = j[N.handR!]!;
    const S = j[N.upperArmR!]!, full = len(rig.offset[N.forearmR!]!) + len(rig.offset[N.handR!]!), used = len(sub(wrist, S)) / full; bend(rig, p, 'upperArmR', 'forearmR', 'handR', lerp3(from, wrist, w), pole);
    const h = N.handR!, want = qmul(qmul(axes(cross(f, n), f, n), qinv(frame.rot)), rig.bindRot[h]!), d = qmul(slerp(was.rot[h]!, want, w), qinv(was.rot[h]!)); for (const k of ARM('R')) if (!/upperArm|forearm/.test(k)) p.rot[N[k]!] = qmul(d, was.rot[N[k]!]!); return used * w;
  };
  let arm = hold(withDoor([...REAR_DOOR.handle], t), withDoor([-0.8, 0.12, -0.6], t, true), withDoor([-0.45, 0.35, 0.7], t, true), smooth((t - 0.02) / 0.36) * (1 - smooth((t - 0.64) / 0.38)), qrot(turn, [0.9, -0.6, 0.5]));
  arm = Math.max(arm, hold(withDoor([...REAR_DOOR.rest], t), withDoor([0.35, -0.1, -0.9], t, true), [0, -1, 0], smooth((t - 3.36) / 0.44) * (1 - smooth((t - 4.76) / 0.4)), [0.5, -0.8, 0.5]));
  return { p, leg, arm };
}
/** The standing person beside the car. */
function lay(stand: Pose): Pose { const q = qaxis([0, 1, 0], BOARD.turn), r = qrot(q, stand.root); return { root: [r[0] + BOARD.at[0], r[1] + KERB, r[2] + BOARD.at[1]], rot: stand.rot.map((v) => qmul(q, v)) }; }
const middle = (rig: Rig, p: Pose): V3 => { const j = joints(rig, p); return mul(add(j[N.thighL!]!, j[N.thighR!]!), 0.5); };
/** Where a shoe stands in a pose: ball x, height of its lowest point, z, yaw, pitch. */
function stance(b: Being, p: Pose, s: Side): [number, number, number, number, number] {
  const F = N[`foot${s}`]!, d = qmul(p.rot[F]!, qinv(b.rig.bindRot[F]!)), at = add(joints(b.rig, p)[F]!, qrot(d, sub(b.ball[s], b.rig.bindPos[F]!))), v = qrot(qmul(d, qaxis([0, 1, 0], b.ahead[s])), [0, 0, -1]); return [at[0], KERB, at[2], Math.atan2(-v[0], -v[2]), 0];
}

// ---------------------------------------------------------------- does it fit

/** The opening of the rear door from the side (z, height), a little smaller than the car's own. */
const HOLE = [[0.15, 0.26], [0.16, 1.02], [0.18, 1.335], [0.395, 1.325], [0.752, 1.292], [0.93, 1.26], [0.99, 1.05], [1.23, 1.02], [1.18, 0.86], [1.0, 0.65], [0.92, 0.36], [0.86, 0.27]] as const;
const within = (x: number, y: number): boolean => { let c = false; for (let i = 0, j = HOLE.length - 1; i < HOLE.length; j = i++) { const [ax, ay] = HOLE[i]!, [bx, by] = HOLE[j]!; if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) c = !c; } return c; };
const outBy = (x: number, y: number): number => { if (within(x, y)) return 0; let m = 9; HOLE.forEach(([ax, ay], i) => { const [bx, by] = HOLE[(i + 1) % HOLE.length]!, dx = bx - ax, dy = by - ay, t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), 0, 1); m = Math.min(m, Math.hypot(x - ax - dx * t, y - ay - dy * t)); }); return m; };
/** Lower side of the roof. */
const ROOF = 1.37;
/** How deep somebody is in the frame around the opening, and in the leaf of the door, metres. `head`: only what is above the shoulders. */
function clash(b: Being, p: Pose, t: number): { frame: number; head: number; leaf: number; /** highest point of the head while it is under the roof */ top: number } {
  const { rig } = b, j = joints(rig, p), d = p.rot.map((q, i) => qmul(q, qinv(rig.bindRot[i]!))), a = REAR_DOOR.swing * wide(t), c = Math.cos(a), s = Math.sin(a); let frame = 0, head = 0, leaf = 0, top = 0;
  for (const v of b.skin) {
    const q: V3 = [0, 0, 0]; v.j.forEach((n, k) => { const r = qrot(d[n]!, sub(v.p, rig.bindPos[n]!)), w = v.w[k]!; q[0] += (r[0] + j[n]![0]) * w; q[1] += (r[1] + j[n]![1]) * w; q[2] += (r[2] + j[n]![2]) * w; });
    const skin = 0.9 - 0.48 * Math.max(0, q[1] - 0.985); if (v.j[0] === N.head && q[0] < 0.62 && q[1] > top) top = q[1]; if (a > 0.3 && q[0] < skin && q[0] > skin - 0.07 && q[2] > -0.3 && q[2] < 1.6 && q[1] > 0.2 && q[1] < 1.4) { const o = Math.min(outBy(q[2], q[1]), 0.2); frame = Math.max(frame, o); if (v.j[0] === N.head) head = Math.max(head, o); }
    const x = q[0] - REAR_DOOR.hinge[0], z = q[2] - REAR_DOOR.hinge[1], lx = c * x - s * z, lz = s * x + c * z; if (a > 0.05 && lz > 0.02 && lz < 1.05 && lx < 0.03 && lx > -0.09 && q[1] < 0.98 && q[1] > 0.27 && v.j[0] !== N.handR && !/R$/.test(NODES[v.j[0]!]!.name.replace(/^(thigh|calf|foot|toe).*/, ''))) leaf = Math.max(leaf, Math.min(0.03 - lx, lx + 0.09));
  }
  return { frame, head, leaf, top };
}

// ---------------------------------------------------------------- files

const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? undefined : process.argv[i + 1]; };
const dir = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : Bun.fileURLToPath(new URL('../../public/assets/people', import.meta.url)), out = arg('out') ?? dir, only = arg('only')?.split(',');
const m = JSON.parse(readFileSync(join(dir, 'people.json'), 'utf8')) as PeopleManifest, nodes = m.boneNames.length + 1, had = m.clips.findIndex((c) => c.name === NAME), oldFrames = m.clips.reduce((a, c) => a + c.frames, 0), clips = m.clips.filter((c) => c.name !== NAME), kept = clips.reduce((a, c) => a + c.frames, 0), frames = kept + FRAMES;
if (had >= 0 && had !== m.clips.length - 1) throw new Error(`${NAME} is not the last clip`);
const startOf = (name: string) => { let a = 0; for (const c of clips) { if (c.name === name) return a; a += c.frames; } throw new Error(`no clip ${name}`); };
mkdirSync(out, { recursive: true }); if (out !== dir) for (const f of readdirSync(dir)) if (!f.endsWith('.bin')) copyFileSync(join(dir, f), join(out, f));

function planes(src: Uint16Array, channels: number): Uint8Array { // as in squeeze.ts
  const n = channels * frames, to = new Uint8Array(n * 2); let k = 0;
  for (let c = 0; c < channels; c++) { let last = 0; for (let f = 0; f < frames; f++, k++) { const v = src[f * channels + c]!, d = ((v - last) << 16) >> 16, z = ((d << 1) ^ (d >> 31)) & 65535; last = v; to[k] = z & 255; to[n + k] = z >> 8; } }
  return to;
}
function being(p: PersonRecord, buf: ArrayBuffer): Being {
  const b = p.bind, bindPos: V3[] = [], bindRot: Q4[] = []; for (let i = 0; i < nodes; i++) { bindPos.push([b[i * 7]!, b[i * 7 + 1]!, b[i * 7 + 2]!]); bindRot.push([b[i * 7 + 3]!, b[i * 7 + 4]!, b[i * 7 + 5]!, b[i * 7 + 6]!]); }
  const rig: Rig = { bindPos, bindRot, offset: NODES.map((_, i): V3 => (PARENT[i]! < 0 ? [0, 0, 0] : qrot(qinv(bindRot[PARENT[i]!]!), sub(bindPos[i]!, bindPos[PARENT[i]!]!)))) };
  const L = personLayout(p.lods, oldFrames, nodes).meshes[1]!, l = p.lods[1]!, pos = new Uint16Array(buf, L.positions, l.vertices * 3), jo = new Uint8Array(buf, L.joints, l.vertices * 4), we = new Uint8Array(buf, L.weights, l.vertices * 4), skin: Being['skin'] = [];
  for (let v = 0; v < l.vertices; v++) { const q = [0, 1, 2].map((k) => l.min[k]! + (pos[v * 3 + k]! / 65535) * (l.max[k]! - l.min[k]!)) as V3, j: number[] = [], w: number[] = []; for (let k = 0; k < 4; k++) if (we[v * 4 + k]!) { j.push(jo[v * 4 + k]! + 1); w.push(we[v * 4 + k]! / 255); } if (!j.includes(N.phone!)) skin.push({ p: q, j, w }); }
  const sole = {} as Being['sole'], ball = {} as Being['ball'], ahead = {} as Being['ahead'];
  for (const s of ['L', 'R'] as const) {
    const F = N[`foot${s}`]!, T = N[`toe${s}`]!, own = skin.filter((v) => v.j[0] === F || v.j[0] === T), low = Math.min(...own.map((v) => v.p[1])); sole[s] = own.filter((v) => v.p[1] < low + 0.03).map((v) => ({ p: v.p, toe: v.j.reduce((a, n, k) => a + (n === T ? v.w[k]! : 0), 0) }));
    ball[s] = [bindPos[T]![0], low, bindPos[T]![2]]; const d = sub(bindPos[T]!, bindPos[F]!); ahead[s] = Math.atan2(-d[0], -d[2]);
  }
  return { rig, sole, ball, ahead, skin };
}

let before = 0, after = 0; const worst = { leg: 0, arm: 0, head: 0, frame: 0, leaf: 0 };
for (const p of m.people) {
  if (p.moves) continue; // gets in like the one whose movements they use
  const file = readFileSync(join(dir, p.bin)); before += file.length; if (file[0] !== 0x1f || file[1] !== 0x8b) throw new Error(`${p.bin} is not squeezed yet: run squeeze.ts first`);
  const body = gunzipSync(file), L = personLayout(p.lods, oldFrames, nodes), buf = unsqueeze(body.buffer.slice(body.byteOffset, body.byteOffset + body.length) as ArrayBuffer, L, oldFrames, nodes), root = new Uint16Array(buf, L.root, oldFrames * 3), rot = new Uint16Array(buf, L.rotations, oldFrames * nodes * 3);
  const b = being(p, buf), rootAt = (f: number): V3 => [0, 1, 2].map((k) => p.rootMin[k]! + (root[f * 3 + k]! / 65535) * (p.rootMax[k]! - p.rootMin[k]!)) as V3, q4 = new Float64Array(4);
  const poseAt = (f: number): Pose => fromLocal(rootAt(f), Array.from({ length: nodes }, (_, i) => { unpackQuat(rot, (f * nodes + i) * 3, q4); return [...q4] as Q4; })), stand = poseAt(startOf('idle_1')), seat = poseAt(startOf('sit'));
  const made: Pose[] = [], fit: Fit = { duck: 0, drop: 0, in: 0, late: 0, tuck: 0, stoop: 0, out: 0, low: 0 };
  const armAt = (t: number) => moment(b, stand, seat, t, fit).arm;
  if (!only || only.includes(p.id)) {
    const at = (t: number, f = fit) => clash(b, moment(b, stand, seat, t, f).p, t);
    // under the headliner first, then the way of the head past the edge of the roof: what costs least
    while (fit.low < 1.5 && Math.max(at(5.2).top, at(4.75).top) > ROOF) fit.low += 0.1;
    const cost = (f: Fit): number => { let m = 0; for (let t = 2; t <= 3.3; t += 0.05) { const c = at(t, f); m = Math.max(m, c.head, c.frame * 0.4, c.top - ROOF); } return m + 0.004 * (Math.max(0, f.duck) / 0.5 + f.drop / 0.2 + Math.abs(f.in) / 0.3 + Math.abs(f.late) / 0.15 + f.tuck); };
    const WAYS = [['duck', -0.1, 0.6], ['drop', 0, 0.36], ['in', -0.32, 0.4], ['late', -0.08, 0.2], ['tuck', 0, 1]] as const; let best = 9; const from = { ...fit };
    for (const start of [{}, { late: 0.12, drop: 0.2, duck: 0.2, tuck: 1 }, { in: -0.25, drop: 0.3, tuck: 0.7 }]) {
      let now = { ...from, ...start }, c0 = cost(now); for (let step = 0.25; step > 0.03; step *= 0.6) for (let going = true; going;) { going = false; for (const [k, lo, hi] of WAYS) for (const d of [step, -step]) { const n = { ...now, [k]: clamp(now[k] + d * (hi - lo), lo, hi) }, c = cost(n); if (c < c0 - 1e-5) { c0 = c; now = n; going = true; } } }
      if (c0 < best) { best = c0; Object.assign(fit, now); }
    }
    while (fit.stoop < 0.4 && Math.max(armAt(0.4), armAt(0.5)) > 0.985) fit.stoop += 0.04; while (fit.out < 0.5 && Math.max(armAt(3.85), armAt(4)) > 0.985) fit.out += 0.03;
  }
  let leg = 0, arm = 0, head = 0, frame = 0, leaf = 0, legT = 0, armT = 0, headT = 0, leafT = 0, frameT = 0; const back = qaxis([0, 1, 0], -BOARD.turn);
  for (let f = 0; f < FRAMES; f++) {
    const t = (f * BOARD.seconds) / (FRAMES - 1), M = moment(b, stand, seat, t, fit), c = clash(b, M.p, t); if (M.leg > leg) { leg = M.leg; legT = t; } if (M.arm > arm) { arm = M.arm; armT = t; } if (c.head > head) { head = c.head; headT = t; } if (c.frame > frame) { frame = c.frame; frameT = t; } if (c.leaf > leaf) { leaf = c.leaf; leafT = t; }
    made.push({ root: qrot(back, sub(M.p.root, [BOARD.at[0], KERB, BOARD.at[1]])), rot: M.p.rot.map((q) => qmul(back, q)) });
  }
  worst.leg = Math.max(worst.leg, leg); worst.arm = Math.max(worst.arm, arm); worst.head = Math.max(worst.head, head); worst.frame = Math.max(worst.frame, frame); worst.leaf = Math.max(worst.leaf, leaf);
  if (!only || only.includes(p.id)) console.log(`${p.id} ${p.height.toFixed(2)} m: ducks +${fit.duck.toFixed(2)} drops +${fit.drop.toFixed(2)} in +${fit.in.toFixed(2)} late +${fit.late.toFixed(2)} tuck ${fit.tuck.toFixed(2)} low ${fit.low.toFixed(1)} top ${clash(b, moment(b, stand, seat, 5.2, fit).p, 5.2).top.toFixed(3)} stoops +${fit.stoop.toFixed(2)} (${armAt(0.4).toFixed(3)} ${armAt(0.5).toFixed(3)} ${armAt(0.6).toFixed(3)}) leans out +${fit.out.toFixed(2)}; leg ${leg.toFixed(3)} at ${legT.toFixed(2)} s, arm ${arm.toFixed(3)} at ${armT.toFixed(2)}, in the frame: head ${(head * 100).toFixed(1)} cm at ${headT.toFixed(2)}, all ${(frame * 100).toFixed(1)} at ${frameT.toFixed(2)}, in the door ${(leaf * 100).toFixed(1)} at ${leafT.toFixed(2)}`);
  // the old frames with the new range of the root, then the new ones
  const all = [...Array.from({ length: kept }, (_, f) => rootAt(f)), ...made.map((q) => q.root)], lo = [0, 1, 2].map((k) => Math.min(...all.map((v) => v[k]!))), hi = [0, 1, 2].map((k) => Math.max(...all.map((v) => v[k]!)) + 1e-6), root2 = new Uint16Array(frames * 3), rot2 = new Uint16Array(frames * nodes * 3);
  all.forEach((v, f) => { for (let k = 0; k < 3; k++) root2[f * 3 + k] = Math.round(((v[k]! - lo[k]!) / (hi[k]! - lo[k]!)) * 65535); }); rot2.set(rot.subarray(0, kept * nodes * 3));
  made.forEach((q, f) => toLocal(q).forEach((r, i) => { const o = ((kept + f) * nodes + i) * 3; packQuat(r, rot2, o); for (let k = 0; k < 3; k++) { const v = rot2[o + k]!; rot2[o + k] = (v & 32768) | Math.min(32764, ((v & 32767) + 2) & ~3); } }));
  p.rootMin = lo; p.rootMax = hi; const z = gzipSync(Buffer.concat([new Uint8Array(buf, 0, L.root), planes(root2, 3), planes(rot2, nodes * 3)]), { level: 9 }); after += z.length; writeFileSync(join(out, p.bin), z);
}
m.clips = [...clips, { name: NAME, frames: FRAMES, fps: FPS, loop: false, stride: 0 }]; writeFileSync(join(out, 'people.json'), JSON.stringify(m));
console.log(`${m.people.length} people, ${FRAMES} frames: ${(before / 1e6).toFixed(2)} MB -> ${(after / 1e6).toFixed(2)} MB. Worst: leg ${worst.leg.toFixed(3)}, arm ${worst.arm.toFixed(3)}, head in the frame ${(worst.head * 100).toFixed(1)} cm, anything ${(worst.frame * 100).toFixed(1)} cm, in the door ${(worst.leaf * 100).toFixed(1)} cm`);
