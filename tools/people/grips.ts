/**
 * Hands that hold something flat: bun tools/people/grips.ts [folder] [--only id,…] [--check]   (after build.ts, then squeeze.ts)
 *
 * The recordings know nothing of the phone, the book or the map, so these used to pass through palm and fingers. Here the thing is laid into the hand first: the phone
 * slantwise across the fingers, a sheet between thumb and fingers at its edge. The joints of the fingers close until they touch it, measured on the skin of this very body.
 * Then the arm brings the hand to where the thing has to be: the screen before the eyes or along the cheek, the book above the lap; the elbow goes where the wrist bends
 * least. Only turns of joints change, so this works on the finished files; everything else in them stays as it is. `--check` measures all bodies and writes nothing.
 */
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { loadPeople, packQuat, personLayout, unpackQuat, unsqueeze, type PeopleManifest, type PersonModel, type PersonRecord } from '../../src/world/people-assets.ts';
import { BOOK, SHEET_MAP, type SheetSize } from '../../src/shared/held.ts';
import { N, NODES, PARENT, type Pose, type Rig, clonePose, fromLocal, handFrame, joints, toLocal } from './rig.ts';
import { type Q4, type V3, add, clamp, cross, dot, len, lerp3, mad, mul, norm, qaxis, qinv, qmul, qrot, smooth, sub } from './math.ts';
import { averagePose, fromAxes } from './shape.ts';
import { delta, reach, setHand, shape } from './venue.ts';

type Side = 'L' | 'R'; type Shape = Record<string, [number, number?, number?]>; const SIDES: readonly Side[] = ['L', 'R'], sideOf = (s: Side) => (s === 'L' ? -1 : 1);
const FINGERS = ['index', 'indexTip', 'fingers', 'fingersTip', 'thumb', 'thumbTip'];
/** A box: middle, turn, half its sizes. */ interface Slab { c: V3; q: Q4; h: V3 }
/** Skin by corner: up to four bones each. */ interface Skin { at: V3; n: number[]; w: number[]; main: number }

/** How far a point is from a box, less than zero inside. */
const gap = (b: Slab, p: V3): number => { const l = qrot(qinv(b.q), sub(p, b.c)), x = Math.abs(l[0]) - b.h[0], y = Math.abs(l[1]) - b.h[1], z = Math.abs(l[2]) - b.h[2], m = Math.max(x, y, z); return m < 0 ? m : Math.hypot(Math.max(x, 0), Math.max(y, 0), Math.max(z, 0)); };
const within = (b: Slab, l: V3): V3 => add(b.c, qrot(b.q, l));

export class Holder {
  readonly rig: Rig; private readonly skin: Skin[] = []; /** corners of the hands with points between them */ readonly hand: Record<Side, Skin[]>; readonly phone: Slab; readonly k: number; /** ways to hold a sheet, worked out once */ readonly sheets = new Map<SheetSize, Record<Side, Grip[]>>(); /** heads of the others who move like this one, from the joint of the head */ also: V3[] = [];
  constructor(readonly rec: PersonRecord, readonly model: PersonModel, bind: number[]) {
    const nodes = NODES.length, P: V3[] = [], Q: Q4[] = []; for (let i = 0; i < nodes; i++) { P.push([bind[i * 7]!, bind[i * 7 + 1]!, bind[i * 7 + 2]!]); Q.push([bind[i * 7 + 3]!, bind[i * 7 + 4]!, bind[i * 7 + 5]!, bind[i * 7 + 6]!]); }
    this.rig = { bindPos: P, bindRot: Q, offset: NODES.map((_, i): V3 => (PARENT[i]! < 0 ? [0, 0, 0] : qrot(qinv(Q[PARENT[i]!]!), sub(P[i]!, P[PARENT[i]!]!)))) }; this.k = P[N.head!]![1] / 1.55;
    const l = model.lods[0]!; for (let v = 0; v < l.vertexCount; v++) { const n: number[] = [], w: number[] = []; for (let k = 0; k < 4; k++) { const x = l.weights[v * 4 + k]!; if (x) { n.push(l.joints[v * 4 + k]! + 1); w.push(x / 255); } } this.skin.push({ at: [l.positions[v * 3]!, l.positions[v * 3 + 1]!, l.positions[v * 3 + 2]!], n, w, main: n[w.indexOf(Math.max(...w))]! }); }
    const of = (s: Side): Skin[] => { const own = new Set(['hand', ...FINGERS].map((n) => N[n + s]!)), out: Skin[] = [], seen = new Set<string>(); const mix = (l: Skin[]): void => { const n: number[] = [], w: number[] = []; for (const q of l) q.n.forEach((b, i) => { const j = n.indexOf(b); if (j < 0) { n.push(b); w.push(q.w[i]! / l.length); } else w[j]! += q.w[i]! / l.length; }); const at = mul(l.reduce((a, q) => add(a, q.at), [0, 0, 0] as V3), 1 / l.length), key = at.map((x) => Math.round(x * 2500)).join(); if (!seen.has(key)) { seen.add(key); out.push({ at, n, w, main: n[w.indexOf(Math.max(...w))]! }); } };
      const tri = this.model.lods[0]!.indices; for (let t = 0; t < tri.length; t += 3) { const c = [0, 1, 2].map((k) => this.skin[tri[t + k]!]!); if (!c.every((q) => own.has(q.main))) continue; for (const q of c) mix([q]); mix(c); for (const [a, b] of [[0, 1], [1, 2], [2, 0]] as const) if (len(sub(c[a]!.at, c[b]!.at)) > 0.007) mix([c[a]!, c[b]!]); } return out; };
    this.hand = { L: of('L'), R: of('R') };
    const H = Q[N.phone!]!, o = P[N.phone!]!, lo = [9, 9, 9], hi = [-9, -9, -9]; for (const q of this.skin) if (q.main === N.phone) qrot(qinv(H), sub(q.at, o)).forEach((x, i) => { lo[i] = Math.min(lo[i]!, x); hi[i] = Math.max(hi[i]!, x); });
    this.phone = { c: lo.map((x, i) => (x + hi[i]!) / 2) as V3, q: [0, 0, 0, 1], h: lo.map((x, i) => (hi[i]! - x) / 2) as V3 };
  }
  /** Points of the skin in a pose. */
  points(p: Pose, of: Skin[]): V3[] { const j = joints(this.rig, p), D = p.rot.map((q, i) => qmul(q, qinv(this.rig.bindRot[i]!))); return of.map((s) => { let o: V3 = [0, 0, 0]; s.n.forEach((n, i) => { o = mad(o, add(j[n]!, qrot(D[n]!, sub(s.at, this.rig.bindPos[n]!))), s.w[i]!); }); return o; }); }
  of(names: RegExp): Skin[] { return this.skin.filter((s) => names.test(NODES[s.main]!.name)); }
  get open(): Pose { return { root: [...this.rig.bindPos[0]!], rot: this.rig.bindRot.map((q) => [...q] as Q4) }; }
  /** The phone as this pose holds it. */
  held(p: Pose): Slab { const q = p.rot[N.phone!]!, at = joints(this.rig, p)[N.phone!]!; return { c: add(at, qrot(q, this.phone.c)), q, h: this.phone.h }; }
}

/** How a thing lies in the open hand of the bind pose, and the fingers round it: `a` and `b` are two places of the thumb. */ interface Grip { slab: Slab; a: Shape; b: Shape; deep: number; cost: number; told: string }

/** Closes the fingers round a box that lies in the open hand. The thumb goes to `thumb` (in the box). */
function close(m: Holder, s: Side, slab: Slab, thumb: [V3, V3], fine: boolean, bound = Infinity): Grip | null {
  const pose = m.open, all = m.hand[s], part = (n: string): Skin[] => all.filter((q) => q.main === N[n + s]), over = (q: Skin[]): number => { let d = 0; for (const p of m.points(pose, q)) d = Math.max(d, -gap(slab, p)); return d * 1000; };
  const palm = part('hand'), out: Shape = {}; let cost = 0; const palmDeep = over(palm); cost += palmDeep ** 2 * 4; let deep = palmDeep, other = 0.3; if (cost > bound) return null; const bads: number[] = [];
  for (const g of ['index', 'fingers']) {
    const base = part(g), tip = part(`${g}Tip`); let best = Infinity, at: [number, number] = [0.3, 0.8], bad = 0; const step = fine ? 0.08 : 0.2;
    for (let a = -0.48; a <= 1.15; a += step) { shape(m.rig, pose, s, { [g]: [a], [`${g}Tip`]: [a + 0.2] }); let d0 = 99; for (const p of m.points(pose, base)) d0 = Math.min(d0, gap(slab, p) * 1000); const c0 = Math.min(d0, 0) ** 2 * 4 + Math.max(0, d0 - 0.5) ** 2 * 0.06; if (c0 > best) continue;
      for (let t = 0; t <= 1.7; t += step) { shape(m.rig, pose, s, { [`${g}Tip`]: [a + t] }); let d1 = 99; for (const p of m.points(pose, tip)) d1 = Math.min(d1, gap(slab, p) * 1000); const c = c0 + Math.min(d1, 0) ** 2 * 4 + Math.max(0, d1 - 0.5) ** 2 * 0.12 + 5 * ((a - 0.25) / 0.4) ** 2 + 4 * ((t - 0.4) / 0.6) ** 2 + (g === 'fingers' ? 8 * (a - other) ** 2 : 0); if (c < best) { best = c; at = [a, a + t]; bad = Math.max(-Math.min(d0, 0), -Math.min(d1, 0)); } } }
    out[g] = [at[0]]; out[`${g}Tip`] = [at[1]]; shape(m.rig, pose, s, { [g]: [at[0]], [`${g}Tip`]: [at[1]] }); cost += best; other = at[0]; if (cost > bound) return null; deep = Math.max(deep, bad); bads.push(bad);
  }
  const root = part('thumb'), end = part('thumbTip'), J = m.rig.bindPos[N[`thumbTip${s}`]!]!, far = Math.max(...end.map((q) => len(sub(q.at, J)))), pad = end.filter((q) => len(sub(q.at, J)) > far * 0.72);
  const place = (goal: V3, from?: Shape): [Shape, number, number] => { let best = Infinity, sh: Shape = {}, bad = 0; const w = within(slab, goal), st = fine ? 0.2 : 0.4;
    for (let a = -0.5; a <= 0.9; a += st) for (let b = -0.6; b <= 1.0; b += st) for (let e = -0.7; e <= 0.9; e += st) { shape(m.rig, pose, s, { thumb: [a, b, e], thumbTip: [a, b, e] }); const d0 = over(root), c0 = d0 ** 2 * 4 + 1.2 * (a * a + b * b + e * e); if (c0 > best) continue;
      for (const f of fine ? [-0.2, 0.1, 0.4, 0.7] : [0, 0.4]) { shape(m.rig, pose, s, { thumbTip: [a + f * 0.35, b + f * 0.5, e + f * 0.6] }); const P = m.points(pose, end); let d1 = 0; for (const p of P) d1 = Math.max(d1, -gap(slab, p) * 1000); if (from) for (const u of [0.35, 0.7]) { const now: Shape = { thumb: [a, b, e], thumbTip: [a + f * 0.35, b + f * 0.5, e + f * 0.6] }, half: Shape = {}; for (const n of ['thumb', 'thumbTip']) half[n] = [0, 1, 2].map((k) => from[n]![k]! + (now[n]![k]! - from[n]![k]!) * u) as [number, number, number]; shape(m.rig, pose, s, half); d1 = Math.max(d1, over(end), over(root)); shape(m.rig, pose, s, now); } const mid = m.points(pose, pad).reduce((x, p) => add(x, p), [0, 0, 0] as V3), c = c0 + d1 * d1 * 4 + (len(sub(mul(mid, 1 / pad.length), w)) * 1000) ** 2 * 0.035 + 0.8 * f * f; if (c < best) { best = c; sh = { thumb: [a, b, e], thumbTip: [a + f * 0.35, b + f * 0.5, e + f * 0.6] }; bad = Math.max(d0, d1); } } }
    return [sh, best, bad]; };
  const [a, ca, da] = place(thumb[0]), [b, cb, db] = thumb[1] === thumb[0] ? [a, 0, 0] : place(thumb[1], a); return { slab, a: { ...out, ...a }, b: { ...out, ...b }, deep: Math.max(deep, da, db), cost: cost + ca + cb * 0.3, told: `palm ${palmDeep.toFixed(1)} thumb ${da.toFixed(1)} ${db.toFixed(1)} fingers ${bads.map((x) => x.toFixed(1)).join(' ')} at ${JSON.stringify(out)}` };
}

/** The phone lies slantwise across the fingers, its place in the palm is given (props.ts). Thumb over the screen, or along the edge. */
function phoneGrip(m: Holder, how: 'text' | 'hold' | 'call'): Grip {
  const F = handFrame(m.rig.bindPos, 'R'), x = cross(F.y, F.z), t = Math.sign(dot(sub(m.rig.bindPos[N.thumbTipR!]!, F.palm), x)) || 1, h = m.phone.h, base = m.rig.bindRot[N.phone!]!, o = m.rig.bindPos[N.phone!]!;
  const thumb: [V3, V3] = how === 'text' ? [[t * 0.012, -0.002, h[2] + 0.007], [t * 0.004, 0.022, h[2] + 0.017]] : how === 'hold' ? [[t * (h[0] - 0.004), 0.004, h[2] + 0.008], [0, 0, 0]] : [[t * (h[0] + 0.009), 0.012, 0], [0, 0, 0]]; if (how !== 'text') thumb[1] = thumb[0];
  const at = (slant: number, tilt: number, roll: number): Slab => { const q = qmul(base, qmul(qmul(qaxis([0, 0, 1], -t * slant), qaxis([1, 0, 0], tilt)), qaxis([0, 1, 0], roll))); return { c: add(o, qrot(q, m.phone.c)), q, h }; };
  const all: [number, number, number, number][] = [], bare = m.hand.R.filter((q) => q.main === N.handR), pose = m.open, P = m.points(pose, bare);
  for (const slant of [0.35, 0.5, 0.65]) for (let tilt = -0.36; tilt <= 0.37; tilt += 0.12) for (let roll = -0.36; roll <= 0.37; roll += 0.12) { const b = at(slant, tilt, roll); let d = 0; for (const p of P) d = Math.max(d, -gap(b, p) * 1000); all.push([d * d * 4 + (tilt / 0.2) ** 2 + (roll / 0.2) ** 2 + ((slant - 0.5) / 0.3) ** 2, slant, tilt, roll]); }
  all.sort((a, b) => a[0] - b[0]); let best = Infinity, own = all[0]!; for (const q of all) { if (q[0] > best) break; const g = close(m, 'R', at(q[1], q[2], q[3]), thumb, false, best - q[0]); if (g && g.cost + q[0] < best) { best = g.cost + q[0]; own = q; } }
  return close(m, 'R', at(own[1], own[2], own[3]), thumb, true)!;
}
/** A sheet by its outer edge, fingers flat behind it, the thumb on the margin; its middle lies `low` above and `lift` before the line from palm to palm. */
function sheetGrip(m: Holder, s: Side, z: SheetSize, ways: readonly (readonly [out: number, turn: number])[]): Grip[] {
  const F = handFrame(m.rig.bindPos, s), o = sideOf(s), H: Q4 = fromAxes(cross(F.y, F.z), F.y, F.z), h: V3 = [z.wide / 2, z.high / 2, z.thick / 2], goal: V3 = [o * (h[0] - 0.014), -z.low + 0.018, h[2] + 0.007];
  const at = (out: number, turn: number, tip: number, roll: number): Slab => { // the hand as the sheet sees it, then the other way round
    const y0 = norm([-o * Math.sin(turn), Math.cos(turn), 0]), hand = qmul(qmul(fromAxes(cross(y0, [0, 0, 1]), y0, [0, 0, 1]), qaxis([1, 0, 0], tip)), qaxis([0, 1, 0], roll)), palm: V3 = [o * (h[0] + out), -z.low, -z.lift], q = qmul(H, qinv(hand)); return { c: add(F.palm, qrot(q, mul(sub(palm, [0, 0, z.up]), -1))), q, h }; };
  const P = m.points(m.open, m.hand[s].filter((q) => q.main === N[`hand${s}`])), won: Grip[] = []; for (const [out, turn] of ways) { const all: number[][] = []; for (const tip of [-0.2, 0, 0.2]) for (const roll of [-0.3, 0, 0.3]) { const b = at(out, turn, tip, roll); let d = 0; for (const p of P) d = Math.max(d, -gap(b, p) * 1000); all.push([d * d * 4 + (tip / 0.2) ** 2 + (roll / 0.25) ** 2 + ((out - 0.004) / 0.02) ** 2 + ((turn - 0.7) / 0.4) ** 2, out, turn, tip, roll]); }
  all.sort((a, b) => a[0]! - b[0]!); let best = Infinity, own = all[0]!; for (const q of all) { if (q[0]! > best) break; const g = close(m, s, at(q[1]!, q[2]!, q[3]!, q[4]!), [goal, goal], false, best - q[0]!); if (g && g.cost + q[0]! < best) { best = g.cost + q[0]!; own = q; } } const g = close(m, s, at(own[1]!, own[2]!, own[3]!, own[4]!), [goal, goal], true)!; g.cost += own[0]!; won.push(g); } return won;
}

/** Brings a thing to its place: hand, arm and fingers. Gives back how hard that is for the wrist. */
function hold(m: Holder, p: Pose, s: Side, g: Grip, to: { c: V3; q: Q4 }, pole: V3, thumb = 0): number {
  const D = qmul(to.q, qinv(g.slab.q)), H = N[`hand${s}`]!, f = N[`forearm${s}`]!, wrist = sub(to.c, qrot(D, sub(g.slab.c, m.rig.bindPos[H]!))); reach(m.rig, p, s, wrist, pole); setHand(p, s, qmul(D, m.rig.bindRot[H]!));
  const sh: Shape = {}; for (const n of FINGERS) { const a = g.a[n]!, b = g.b[n]!; sh[n] = [0, 1, 2].map((k) => (a[k] ?? 0) + ((b[k] ?? 0) - (a[k] ?? 0)) * thumb) as [number, number, number]; } shape(m.rig, p, s, sh);
  const j = joints(m.rig, p), b = norm(sub(j[H]!, j[f]!)), F = handFrame(m.rig.bindPos, s), y = qrot(D, F.y), z = qrot(D, F.z), flex = Math.asin(clamp(dot(b, z), -1, 1)), side = Math.asin(clamp(dot(b, cross(y, z)), -1, 1)), miss = len(sub(j[H]!, wrist)) * 1000;
  // half of what the hand turns about the forearm is given to the forearm, or the sleeve would be wrung
  const E = delta(m.rig, p, `forearm${s}`), rest = qmul(qinv(E), D), ax = norm(sub(m.rig.bindPos[H]!, m.rig.bindPos[f]!)), tw = 2 * Math.atan2(rest[0] * ax[0] + rest[1] * ax[1] + rest[2] * ax[2], rest[3]), wring = tw > Math.PI ? tw - 2 * Math.PI : tw < -Math.PI ? tw + 2 * Math.PI : tw;
  p.rot[f] = qmul(qaxis(b, wring * 0.5), p.rot[f]!); return (flex / 0.6) ** 2 + (side / 0.32) ** 2 + (dot(b, y) < 0.5 ? ((0.5 - dot(b, y)) / 0.12) ** 2 : 0) + (wring / 1.3) ** 2 + miss * miss * 0.05;
}

const eyes = (m: Holder, p: Pose, j: V3[]): V3 => add(j[N.head!]!, qrot(delta(m.rig, p, 'head'), mul([0, 0.075, -0.09], m.k)));
/** Turned about the line of sight. */ const facing = (z: V3, up: V3, turn: number): Q4 => { const n = norm(z), y = norm(mad(up, n, -dot(up, n))), q = fromAxes(cross(y, n), y, n); return qmul(q, qaxis([0, 0, 1], turn)); };
/** Front of the trunk, by height and side: nothing may come nearer. */
function front(m: Holder, p: Pose): (at: V3) => number { const P = m.points(p, m.of(/^(pelvis|spine|spine1|spine2|clavicle[LR]|neck)$/)); return ([x, y, z]) => { let f = 9; for (const q of P) if (Math.abs(q[0] - x) < 0.035 && Math.abs(q[1] - y) < 0.035) f = Math.min(f, q[2]); return f === 9 ? 0 : Math.max(0, z - f + 0.012); }; }

const TEXT_POLES: V3[] = [[0.25, -1, 0.15], [0.5, -1, 0.15], [0.8, -1, 0.15], [0.5, -1, 0.5], [0.9, -0.7, 0.4], [0.15, -1, 0.6]], CALL_POLES: V3[] = [[0.3, -1, -0.5], [0.6, -1, -0.4], [0.9, -1, -0.2], [0.5, -1, 0], [1, -0.6, -0.4], [0.7, -1, 0.3]];

/** A phone in all frames of a clip. */
export function phoneClip(m: Holder, poses: Pose[], name: string, wait: Pose): { cost: number; grip: Grip } {
  const call = /call/.test(name), photo = name === 'photo' || name === 'selfie', g = phoneGrip(m, call ? 'call' : photo ? 'hold' : 'text'), rig = m.rig, k = m.k, mean = averagePose(poses), seconds = poses.length > 40 ? poses.length / 30 : poses.length / 5;
  let ear: Slab | null = null;
  if (call) { // against the cheek: the top at the ear, the foot towards the mouth, as near as the head allows
    const H = rig.bindPos[N.head!]!, head = [0, 0.33, 0.66].flatMap((u) => { const p = poses[Math.floor(u * poses.length)]!, j = joints(rig, p)[N.head!]!, d = qinv(delta(rig, p, 'head')); return m.points(p, m.of(/^(head|jaw|neck|clavicleR|spine2)$/)).map((q) => add(H, qrot(d, sub(q, j)))); }).concat(m.also.map((q) => add(H, q))), side = m.of(/^head$/).map((q) => sub(q.at, H)), cheek = (y: number, z: number): number => side.reduce((x, q) => (Math.abs(q[1] - y * k) < 0.012 && Math.abs(q[2] - z * k) < 0.012 ? Math.max(x, q[0]) : x), 0.02);
    // from the corner of the mouth to the ear, where the skin is; hair may stand further out
    const high: V3 = [Math.min(cheek(0.07, 0.002), 0.088 * k), 0.07 * k, 0.002 * k], low: V3 = [Math.max(high[0] - 0.03 * k, Math.min(cheek(-0.02, -0.07), 0.06 * k)), -0.02 * k, -0.07 * k], y = norm(sub(high, low)), z = norm(mad([-1, 0, -0.1] as V3, y, -dot([-1, 0, -0.1] as V3, y))), q = fromAxes(cross(y, z), y, z), hole = add(H, high), c0 = sub(hole, mul(y, m.phone.h[1] - 0.022));
    let out = -0.02; for (const p of head) { const l = qrot(qinv(q), sub(p, c0)); if (Math.abs(l[0]) < m.phone.h[0] && Math.abs(l[1]) < m.phone.h[1] && l[2] > -0.06) out = Math.max(out, m.phone.h[2] - l[2] - 0.0015); } ear = { c: mad(c0, z, -Math.min(out, 0.045)), q, h: m.phone.h };
  }
  const A = joints(rig, mean), eA = eyes(m, mean, A); let at0: V3 = name === 'photo' ? add(eA, mul([0.03, -0.045, -0.36], k)) : add(eA, mul([0.17, 0.07, -0.47], k));
  const target = (p: Pose, turn: number, lay: number, off: V3): { c: V3; q: Q4 } => { const j = joints(rig, p); if (ear) { const d = delta(rig, p, 'head'); return { c: add(j[N.head!]!, qrot(d, sub(ear.c, rig.bindPos[N.head!]!))), q: qmul(qmul(d, ear.q), qaxis([0, 0, 1], turn)) }; } if (photo) return { c: at0, q: facing(sub(eA, at0), [0, 1, 0], turn) };
    const e = eyes(m, p, j), c = add(j[N.phone!]!, off), z = norm(sub(e, c)); return { c, q: facing(norm(add(z, mul([0, 1, 0], lay))), [0, 1, -0.4], turn) }; };
  if (photo) for (let i = 0; i < 6; i++) { const p = clonePose(mean), t = target(mean, 0, 0, [0, 0, 0]); hold(m, p, 'R', g, t, [0.5, -1, 0.15]); const j = joints(rig, p), S = j[N.upperArmR!]!, W = sub(t.c, qrot(qmul(t.q, qinv(g.slab.q)), sub(g.slab.c, rig.bindPos[N.handR!]!))), most = 0.95 * (len(rig.offset[N.forearmR!]!) + len(rig.offset[N.handR!]!)), over = len(sub(W, S)) - most; if (over < 0.001) break; at0 = mad(at0, norm(sub(W, S)), -over); }
  const heel = m.hand.R.filter((q) => q.main === N.handR && q.n.includes(N.forearmR!)), near = front(m, mean), was = poses.map((p) => clonePose(p)); let best = Infinity, own: [number, number, V3, V3] = [0, 0, [0, 0, 0], [0.5, -1, 0.2]];
  const offs: V3[] = call || photo ? [[0, 0, 0]] : [[0, 0, 0], [0, 0.04, 0], [0, 0, -0.05], [0, 0.04, -0.05], [-0.04, 0.02, -0.04], [0.03, 0.02, -0.03], [0, 0.08, -0.08], [-0.05, 0.06, -0.09], [0, -0.04, -0.05]];
  for (const turn of photo ? [-0.2, -0.1, 0, 0.1, 0.2] : call ? [-0.2, -0.1, 0, 0.1, 0.2] : [-0.5, -0.33, -0.16, 0, 0.16, 0.33, 0.5]) for (const lay of call || photo ? [0] : [0, 0.2, 0.4]) for (const off of offs) for (const pole of call ? CALL_POLES : TEXT_POLES) {
    const p = clonePose(mean), t = target(mean, turn, lay, off); let c = hold(m, p, 'R', g, t, pole) + (turn / 0.35) ** 2 + (lay / 0.3) ** 2 + (len(off) / 0.07) ** 2; if (c > best) continue; const j = joints(rig, p), E = j[N.forearmR!]!, W = j[N.handR!]!;
    if (!call) for (const q of [W, lerp3(E, W, 0.6), within({ ...t, h: m.phone.h }, [0, -m.phone.h[1], 0]), within({ ...t, h: m.phone.h }, [-m.phone.h[0], 0, 0])]) c += (near(add(q, [0, 0, 0.035])) * 100) ** 2; if (E[0] < j[N.upperArmR!]![0] - 0.02) c += ((j[N.upperArmR!]![0] - E[0]) * 40) ** 2; if (c < best) { const b = { c: t.c, q: t.q, h: m.phone.h }; for (const q of m.points(p, heel)) c += Math.max(0, -gap(b, q) * 1000) ** 2 * 0.6; } if (c < best) { best = c; own = [turn, lay, off, pole]; }
  }
  const tap = (f: number): number => { if (call || photo) return 0; const t = (f / poses.length) * seconds, beat = Math.round(seconds * 1.6), u = ((f / poses.length) * beat) % 1, rest = Math.sin((t / seconds) * Math.PI * 2) > 0.55; return rest ? 0.5 : 0.5 - 0.5 * Math.cos(u * Math.PI * 2); }, idle = toLocal(wait);
  poses.forEach((p, f) => {
    const t = target(was[f]!, own[0], own[1], own[2]); hold(m, p, 'R', g, t, own[3], tap(f)); p.rot[N.phone!] = t.q;
    if (name === 'photo') for (const n of ['clavicle', 'upperArm', 'forearm', 'hand', 'thumb', 'thumbTip', 'index', 'indexTip', 'fingers', 'fingersTip']) { const i = N[`${n}L`]!; p.rot[i] = qmul(p.rot[PARENT[i]!]!, idle[i]!); } // one hand is enough, two would be in each other's way
  });
  if (process.env.TELL && ear) console.log(`   ${name}: ear at ${sub(ear.c, rig.bindPos[N.head!]!).map((x) => x.toFixed(3)).join()} way up ${qrot(ear.q, [0, 1, 0]).map((x) => x.toFixed(2)).join()} cost ${best.toFixed(1)} elbow ${own[3].join()} turned ${own[0]}`);
  return { cost: best, grip: g };
}

/** Book or map in both hands, in all frames. */
export function sheetClip(m: Holder, poses: Pose[], z: SheetSize): { cost: number; grips: Record<Side, Grip> } {
  const rig = m.rig, ways = [-0.005, 0.01, 0.025].flatMap((o) => [0.2, 0.4, 0.6, 0.8].map((t) => [o, t] as const)), all = m.sheets.get(z) ?? { L: sheetGrip(m, 'L', z, ways), R: sheetGrip(m, 'R', z, ways) }; m.sheets.set(z, all); const g = { L: all.L[0]!, R: all.R[0]! }, palm = (p: Pose, s: Side): V3 => { const j = joints(rig, p)[N[`hand${s}`]!]!; return add(j, qrot(delta(rig, p, `hand${s}`), sub(handFrame(rig.bindPos, s).palm, rig.bindPos[N[`hand${s}`]!]!))); };
  const up: V3 = [0, Math.sin(z.steep), -Math.cos(z.steep)], face: V3 = [0, Math.cos(z.steep), Math.sin(z.steep)], was = poses.map((p) => mul(add(palm(p, 'L'), palm(p, 'R')), 0.5)), q = fromAxes([1, 0, 0], up, face), mid = (f: number, by: number): { c: V3; q: Q4 } => ({ c: add(add(was[f]!, [0, by, 0]), add(mul(up, z.rise + z.low), mul(face, 0.012 + z.lift + z.up))), q });
  const mean = averagePose(poses), thigh = m.points(mean, m.of(/^(pelvis|thigh[LR]|calf[LR]|spine)$/)); let by = 0, cost = Infinity; const own: Record<Side, V3> = { L: [0, -1, 0], R: [0, -1, 0] };
  const clear = (s: Side, h: Grip, pole: V3, up: number): number => { const p = clonePose(mean); hold(m, p, s, h, mid(0, up), pole); let low = 0; for (const h of m.points(p, m.hand[s])) for (const t of thigh) if (Math.abs(t[0] - h[0]) < 0.012 && Math.abs(t[2] - h[2]) < 0.012 && t[1] > h[1] - 0.004 && t[1] < h[1] + 0.12) low = Math.max(low, t[1] - h[1] + 0.004); return low; };
  for (const up of [0, 0.03, 0.06, 0.09]) for (let w = 0; w < ways.length; w++) { let c = (up / 0.05) ** 2; const poles = {} as Record<Side, V3>;
    for (const s of SIDES) { const o = sideOf(s), h = all[s][w]!; let best = Infinity; for (const pole of [[0.45, -1, 0.35], [0.8, -1, 0.35], [0.2, -1, 0.5], [1, -0.7, 0.3], [0.7, -1, 0.8]] as V3[]) { const v: V3 = [o * pole[0], pole[1], pole[2]], k = hold(m, clonePose(mean), s, h, mid(0, up), v); if (k < best) { best = k; poles[s] = v; } } c += best * 2 + h.cost + 6 * h.deep ** 2; }
    if (c >= cost) continue; for (const s of SIDES) c += (clear(s, all[s][w]!, poles[s], up) * 200) ** 2; if (c < cost) { cost = c; by = up; for (const s of SIDES) { g[s] = all[s][w]!; own[s] = poles[s]; } } }
  by += Math.max(...SIDES.map((s) => clear(s, g[s], own[s], by)));
  poses.forEach((p, f) => { for (const s of SIDES) hold(m, p, s, g[s], mid(f, by), own[s]); }); return { cost, grips: g };
}

const PHONES = ['phone_text', 'phone_call', 'phone_walk', 'call_walk', 'sit_phone', 'photo', 'selfie'], SHEETS: [string, SheetSize][] = [['sit_read', BOOK], ['grass_read', BOOK], ['read_map', SHEET_MAP]];

if (import.meta.main) {
  const odd = process.argv.slice(2).find((a) => a.startsWith('--') && !['--only', '--check', '--part'].includes(a)); if (odd) throw new Error(`grips.ts does not know ${odd}`); // (it writes into the finished files)
  const arg = process.argv.slice(2), dir = `${arg[0] && !arg[0].startsWith('--') ? arg[0] : Bun.fileURLToPath(new URL('../../public/assets/people', import.meta.url))}/`, only = arg.includes('--only') ? new Set(arg[arg.indexOf('--only') + 1]!.split(',')) : null, check = arg.includes('--check'), part = arg.includes('--part') ? arg[arg.indexOf('--part') + 1]!.split('/').map(Number) : [0, 1];
  globalThis.fetch = (async (u: string) => new Response(await Bun.file(String(u)).arrayBuffer())) as unknown as typeof fetch;
  const M = (await Bun.file(`${dir}people.json`).json()) as PeopleManifest, A = await loadPeople(dir), model = new Map(A.people.map((p) => [p.id, p])), record = new Map(M.people.map((p) => [p.id, p])), nodes = M.boneNames.length + 1, first: number[] = []; let frames = 0; for (const c of M.clips) { first.push(frames); frames += c.frames; }
  const open = async (p: PersonRecord) => { let b = Buffer.from(await Bun.file(join(dir, p.bin)).arrayBuffer()); const L = personLayout(p.lods, frames, nodes), packed = b[0] === 0x1f && b[1] === 0x8b; if (packed) b = gunzipSync(b); const buf = packed ? unsqueeze(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer, L, frames, nodes) : (b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer); return { buf, root: new Uint16Array(buf, L.root, frames * 3), rot: new Uint16Array(buf, L.rotations, frames * nodes * 3) }; };
  type File = Awaited<ReturnType<typeof open>>; const cache = new Map<string, File>(), fileOf = async (id: string): Promise<File> => { let f = cache.get(id); if (!f) { f = await open(record.get(id)!); cache.set(id, f); } return f; };
  const clip = (d: File, r: PersonRecord, name: string): Pose[] => { const c = M.clips.findIndex((q) => q.name === name), q = new Float64Array(4); return Array.from({ length: M.clips[c]!.frames }, (_, i) => { const f = first[c]! + i, local = Array.from({ length: nodes }, (_, n): Q4 => { unpackQuat(d.rot, (f * nodes + n) * 3, q); return [q[0]!, q[1]!, q[2]!, q[3]!]; }); return fromLocal([0, 1, 2].map((k) => r.rootMin[k]! + ((r.rootMax[k]! - r.rootMin[k]!) * d.root[f * 3 + k]!) / 65535) as V3, local); }); };
  const write = (d: File, name: string, poses: Pose[]): void => { const c = M.clips.findIndex((q) => q.name === name); poses.forEach((p, i) => toLocal(p).forEach((q, n) => { if (n) packQuat(q, d.rot, ((first[c]! + i) * nodes + n) * 3); })); };
  /** Millimetres that things go into the body: the hands, the head, the trunk. */
  const measure = (m: Holder, poses: Pose[], name: string): [number, number, number] => { const o: [number, number, number] = [0, 0, 0], sheet = SHEETS.find((q) => q[0] === name)?.[1], face = m.of(/^(head|jaw)$/), trunk = m.of(/^(pelvis|spine|spine1|spine2|neck|thigh[LR])$/), n = Math.min(5, poses.length);
    for (let i = 0; i < n; i++) { const p = poses[Math.floor((i / n) * poses.length)]!; let b: Slab; if (sheet) { const pm = SIDES.map((s) => add(joints(m.rig, p)[N[`hand${s}`]!]!, qrot(delta(m.rig, p, `hand${s}`), sub(handFrame(m.rig.bindPos, s).palm, m.rig.bindPos[N[`hand${s}`]!]!)))) as [V3, V3], X = norm([pm[1][0] - pm[0][0], 0, pm[1][2] - pm[0][2]] as V3), Z0: V3 = cross(X, [0, 1, 0]), up = add(mul([0, 1, 0], Math.sin(sheet.steep)), mul(Z0, -Math.cos(sheet.steep))), z = cross(X, up); b = { c: add(mul(add(pm[0], pm[1]), 0.5), add(mul(up, sheet.low), mul(z, sheet.lift + sheet.up))), q: fromAxes(X, up, z), h: [sheet.wide / 2, sheet.high / 2, sheet.thick / 2] }; } else b = m.held(p);
      for (const s of SIDES) { let d = 0; for (const q of m.points(p, m.hand[s])) d = Math.max(d, -gap(b, q) * 1000); o[0] = Math.max(o[0], d); if (process.env.TELL && d > 0.8) far.set(`${name} ${s} ${i}`, d); } for (const q of m.points(p, face)) o[1] = Math.max(o[1], -gap(b, q) * 1000); for (const q of m.points(p, trunk)) o[2] = Math.max(o[2], -gap(b, q) * 1000); } return o; };
  const far = new Map<string, number>(), some = arg.includes('--clips') ? arg[arg.indexOf('--clips') + 1]!.split(',') : null, names = [...PHONES, ...SHEETS.map((q) => q[0])].filter((n) => !some || some.includes(n)); let k = -1; const worst: [number, string][] = [];
  for (const p of M.people) {
    if ((only && !only.has(p.id)) || (!check && p.moves)) continue; if (++k % part[1]! !== part[0]) continue; const mover = record.get(p.moves ?? p.id)!, d = await fileOf(mover.id), m = new Holder(p, model.get(p.id)!, p.moves && (p as { times?: number }).times ? p.bind ?? mover.bind : mover.bind), row: string[] = []; const t0 = performance.now(), wait = check ? null : averagePose(clip(d, mover, 'wait')); if (!check) for (const o of M.people) if (o.moves === p.id) { const h = new Holder(o, model.get(o.id)!, (o as { times?: number }).times ? o.bind ?? p.bind : p.bind), H = h.rig.bindPos[N.head!]!; m.also.push(...h.of(/^head$/).map((q) => sub(q.at, H))); }
    for (const name of names) { const poses = clip(d, mover, name); if (check) { const o = measure(m, poses, name); row.push(`${name} ${o.map((x) => x.toFixed(0)).join('/')}`); worst.push([o[0], `${p.id} ${name}`]); continue; } const a = measure(m, poses, name), z = SHEETS.find((q) => q[0] === name)?.[1], r = z ? sheetClip(m, poses, z) : phoneClip(m, poses, name, wait!), b = measure(m, poses, name); write(d, name, poses); row.push(`${name} ${a.map((x) => x.toFixed(0)).join('/')}→${b.map((x) => x.toFixed(0)).join('/')} (${r.cost.toFixed(1)})`); if (process.env.TELL) for (const g of 'grip' in r ? [r.grip] : Object.values(r.grips)) row.push(`\n   ${name}: ${g.told}`); }
    if (far.size) { row.push(`\n   ${[...far].map(([a, b]) => `${a} ${b.toFixed(1)}`).join(', ')}`); far.clear(); } if (!check) await Bun.write(join(dir, p.bin), d.buf); console.log(`${p.id}: ${row.join('  ')}${check ? '' : `  ${((performance.now() - t0) / 1000).toFixed(1)} s`}`);
  }
  if (check) { worst.sort((a, b) => b[0] - a[0]); console.log(`deepest in a hand, mm: ${worst.slice(0, 8).map(([d, n]) => `${n} ${d.toFixed(1)}`).join(', ')}; middle ${worst[Math.floor(worst.length / 2)]![0].toFixed(1)}`); }
}
