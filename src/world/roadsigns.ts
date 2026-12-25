/**
 * The signs of the streets as geometry: names at every corner and on the arms of the signals. They are added to the tiles of the shop signs, so
 * they cost no draw call of their own. Where they hang comes from tools/data/roadsigns.ts, what they show from tools/signs/road-art.ts.
 */
import { Geo, type V2, type V3 } from '../core/geo.ts';
import { defineMaterial } from '../core/materials.ts';
import { FRENCH } from '../shared/french.ts';
import type { Cutter } from './cuts.ts';
import { ACORN, ARM_SIGN, armY, BOARD, NameForm, PANEL, plateSize, SQUARE, TransitForm, type NameSign, type Plate as TrafficSign, type RoadSignsFile, type TransitSign } from './roadsigns-types.ts';
import { inColumns, SIGN_FACE, type AtlasRect, type Columns, type SignTile, type SignsFile } from './signs.ts';

const M = {
  /** extruded aluminium, enamelled like its lettering */ blue: defineMaterial('road.blue', { color: [0.118, 0.29, 0.561], rough: 0.42 }),
  /** flat sheet */ sheet: defineMaterial('road.sheet', { color: [0.87, 0.875, 0.87], rough: 0.5 }), black: defineMaterial('road.black', { color: [0.085, 0.09, 0.095], rough: 0.5 }),
  /** clamps and straps */ steel: defineMaterial('road.steel', { color: [0.62, 0.64, 0.65], rough: 0.34, metal: 0.9 }), back: defineMaterial('road.back', { color: [0.66, 0.67, 0.68], rough: 0.45, metal: 0.75 }),
};

/** Drawing on a plate: u away from the pole, v up, t towards the reader on the first side. */
class Plate {
  private readonly ux: number; private readonly uz: number; private readonly nx: number; private readonly nz: number;
  private readonly c: number; private readonly k: number;
  /** `roll` tilts the whole sheet a little. */
  constructor(readonly g: Geo, private readonly s: SignsFile, private readonly x: number, private readonly y: number, private readonly z: number, yaw: number, roll = 0) { this.ux = -Math.sin(yaw); this.uz = -Math.cos(yaw); this.nx = -this.uz; this.nz = this.ux; this.c = Math.cos(roll); this.k = Math.sin(roll); }
  p(a: number, b: number, t: number): V3 { const u = a * this.c - b * this.k, v = a * this.k + b * this.c; return [this.x + this.ux * u + this.nx * t, this.y + v, this.z + this.uz * u + this.nz * t]; }
  /** Picture on one side: `t` > 0 on the first, < 0 on the second, where it reads the right way round too. */
  pic(r: AtlasRect, u0: number, u1: number, v0: number, v1: number, t: number, first = t > 0): void {
    const S = this.s.pageSize, a = r.page + r.x / S, b = r.page + (r.x + r.w) / S, c = r.y / S, d = (r.y + r.h) / S, uv: [V2, V2, V2, V2] = [[a, d], [b, d], [b, c], [a, c]], [l, q] = first ? [u0, u1] : [u1, u0];
    this.g.quad(this.p(l, v0, t), this.p(q, v0, t), this.p(q, v1, t), this.p(l, v1, t), uv);
  }
  /** An upright slice of a picture between two depths, a to b of its width; the back of it is bare. */
  bow(r: AtlasRect, u0: number, u1: number, v0: number, v1: number, t0: number, t1: number, a: number, b: number): void {
    const S = this.s.pageSize, first = t0 > 0, [A, B] = first ? [a, b] : [1 - b, 1 - a], l = r.page + (r.x + r.w * A) / S, e = r.page + (r.x + r.w * B) / S, c = r.y / S, d = (r.y + r.h) / S, uv: [V2, V2, V2, V2] = [[l, d], [e, d], [e, c], [l, c]], [p, q, tp, tq] = first ? [u0, u1, t0, t1] : [u1, u0, t1, t0];
    this.g.quad(this.p(p, v0, tp), this.p(q, v0, tq), this.p(q, v1, tq), this.p(p, v1, tp), uv);
  }
  both(r: AtlasRect, u0: number, u1: number, v0: number, v1: number, t: number): void { this.pic(r, u0, u1, v0, v1, t); this.pic(r, u0, u1, v0, v1, -t); }
  face(u0: number, u1: number, v0: number, v1: number, t: number): void { const [l, q] = t > 0 ? [u0, u1] : [u1, u0]; this.g.quad(this.p(l, v0, t), this.p(q, v0, t), this.p(q, v1, t), this.p(l, v1, t)); }
  /** Box, `skip` names sides that nobody sees: f, k first and second side, t, b top and bottom, l, r near and far end. */
  box(u0: number, u1: number, v0: number, v1: number, t0: number, t1: number, skip = ''): void {
    const q = (k: string, a: V3, b: V3, c: V3, d: V3) => { if (!skip.includes(k)) this.g.quad(a, b, c, d); }, P = (u: number, v: number, t: number) => this.p(u, v, t);
    q('f', P(u0, v0, t1), P(u1, v0, t1), P(u1, v1, t1), P(u0, v1, t1)); q('k', P(u1, v0, t0), P(u0, v0, t0), P(u0, v1, t0), P(u1, v1, t0)); q('t', P(u0, v1, t1), P(u1, v1, t1), P(u1, v1, t0), P(u0, v1, t0)); q('b', P(u0, v0, t0), P(u1, v0, t0), P(u1, v0, t1), P(u0, v0, t1)); q('l', P(u0, v0, t0), P(u0, v0, t1), P(u0, v1, t1), P(u0, v1, t0)); q('r', P(u1, v0, t1), P(u1, v0, t0), P(u1, v1, t0), P(u1, v1, t1));
  }
  /** A strap round the pole. */
  strap(v: number, r: number, h: number, sides: number): void { for (let i = 0; i < sides; i++) { const a = (i / sides) * Math.PI * 2, b = ((i + 1) / sides) * Math.PI * 2, A = [Math.cos(a) * r, Math.sin(a) * r] as const, B = [Math.cos(b) * r, Math.sin(b) * r] as const; this.g.quad(this.p(B[0], v, B[1]), this.p(A[0], v, A[1]), this.p(A[0], v + h, A[1]), this.p(B[0], v + h, B[1])); } }
}

type Art = (i: number | string) => (AtlasRect & { mw: number; mh: number }) | undefined;
/** The house number, set out of ten small pictures around u. */
function figures(q: Plate, art: Art, num: string, u: number, v0: number, h: number, t: number): void {
  const d = [...num].map((c) => art(`digit|${c}`)); if (!d.length || d.some((r) => !r)) return; const w = (d[0]!.mw / d[0]!.mh) * h * 0.94, x0 = u - (w * d.length) / 2;
  d.forEach((r, i) => { q.pic(r!, x0 + w * i, x0 + w * (i + 1), v0, v0 + h, t); q.pic(r!, x0 + w * (d.length - 1 - i), x0 + w * (d.length - i), v0, v0 + h, -t); });
}

/** City of Toronto since 2007: a thick blue blade between two thin sheets, strapped to the pole. In Montréal one white plate and nothing else. */
const BLADE = FRENCH ? M.sheet : M.blue;
function modern(q: Plate, [, , , , , r, w, , a, top, num]: NameSign, art: Art, lod: number): void {
  const g = q.g, u0 = r + 0.034, u1 = u0 + w, b0 = PANEL.low, b1 = b0 + PANEL.name, s = PANEL.short / 2, name = art(a), panel = art(top), T = 0.013;
  if (lod === 2) { g.use(BLADE); q.face(u0, u1, b0, b1, 0.002); q.face(u0, u1, b0, b1, -0.002); return; }
  if (lod === 0) {
    g.use(BLADE); q.box(u0, u1, b0, b1, -T, T, 'fk'); q.box(u0 - 0.004, u1 + 0.004, b0 - 0.006, b0 + 0.012, -T - 0.005, T + 0.005); q.box(u0 - 0.004, u1 + 0.004, b1 - 0.01, b1 + 0.006, -T - 0.003, T + 0.003); // blade with its lips
    q.box(r - 0.012, u0 + 0.018, b0 + 0.004, b1 - 0.004, -0.021, 0.021, 'l'); g.use(M.steel); for (const v of [b0 + 0.03, b1 - 0.046]) { q.strap(v, r + 0.0035, 0.016, 10); q.box(-0.014, 0.014, v - 0.004, v + 0.02, -r - 0.012, -r, 'f'); }
    if (!FRENCH) { g.use(M.sheet); q.box(u0 + s, u1 - s, 0, b0 - 0.004, -0.0025, 0.0025, 't'); }
  } else if (!FRENCH) { g.use(M.sheet); q.face(u0 + s, u1 - s, 0, b0, 0.0025); q.face(u0 + s, u1 - s, 0, b0, -0.0025); }
  g.use(SIGN_FACE.paint); if (name) q.both(name, u0, u1, b0, b1, T + 0.0006); if (panel) q.both(panel, u0 + s, u1 - s, b1, b1 + PANEL.top, 0.0025);
  if (num && lod === 0) figures(q, art, num, (u0 + u1) / 2, 0.018, 0.058, 0.0065);
}

/** The older one: a cast frame with an acorn, on a flat iron at the pole. */
function acorn(q: Plate, [, , , , , r, w, , a, top, num]: NameSign, art: Art, lod: number): void {
  const g = q.g, u0 = r + 0.026, u1 = u0 + w, h = w * ACORN.aspect, name = art(a), cast = art(top); if (!cast) return;
  if (lod === 2) { g.use(M.sheet); q.face(u0, u1, h * 0.2, h * 0.64, 0.002); q.face(u0, u1, h * 0.2, h * 0.64, -0.002); return; }
  if (lod === 0) { g.use(SIGN_FACE.retdark); for (const t of [0.003, 0.0085]) q.both(cast, u0, u1, 0, h, t); g.use(M.black); q.box(r - 0.006, u0 + 0.03, h * 0.2, h * 0.64, -0.009, 0.009, 'l'); g.use(M.steel); for (const v of [h * 0.26, h * 0.54]) q.strap(v, r + 0.0035, 0.018, 10); }
  g.use(SIGN_FACE.paint); q.both(cast, u0, u1, 0, h, 0.014); if (name) { const c = (u0 + u1) / 2, n = name.mw / 2, v = top >= 0 && h * 0.325; q.both(name, c - n, c + n, (v || 0) - name.mh / 2, (v || 0) + name.mh / 2, 0.0185); }
  if (num && lod === 0) figures(q, art, num, (u0 + u1) / 2, h * 0.055, 0.058, 0.0185);
}

/** On the arm of a signal, for the drivers: one side, held by two clamps. `yaw` is where it looks. */
function onArm(q: Plate, [, , , , , , w, h, a]: NameSign, art: Art, lod: number): void {
  const g = q.g, name = art(a), T = 0.012;
  if (lod === 2) { g.use(M.blue); q.face(-w / 2, w / 2, -h / 2, h / 2, T); g.use(M.back); q.face(-w / 2, w / 2, -h / 2, h / 2, -0.001); return; }
  g.use(M.back); q.box(-w / 2 + 0.01, w / 2 - 0.01, -h / 2 + 0.01, h / 2 - 0.01, -T, T - 0.004, 'f');
  if (lod === 0) for (const u of [-w * 0.32, w * 0.32]) { const top = armY(ARM_SIGN.u - u) - ARM_SIGN.y; q.box(u - 0.02, u + 0.02, -h / 2 + 0.03, top - 0.04, -T - 0.018, -T); g.use(M.steel); q.box(u - 0.028, u + 0.028, top - 0.066, top + 0.066, -0.075, 0.066); g.use(M.back); } // straight irons up to a clamp round the arm
  g.use(SIGN_FACE.paint); if (name) q.pic(name, -w / 2, w / 2, -h / 2, h / 2, T);
}

/** Outline of a sheet that is no rectangle, from the lower left corner on, as parts of its width and height. */
const OUTLINE: Record<string, readonly V2[]> = { stop: Array.from({ length: 8 }, (_, i) => [0.5 + 0.538 * Math.cos(-Math.PI * 5 / 8 + (i * Math.PI) / 4), 0.5 + 0.538 * Math.sin(-Math.PI * 5 / 8 + (i * Math.PI) / 4)] as V2), work: [[0.5, 0.01], [0.99, 0.5], [0.5, 0.99], [0.01, 0.5]], hump: [[0.5, 0.01], [0.99, 0.5], [0.5, 0.99], [0.01, 0.5]], school: [[0, 0], [1, 0], [1, 0.58], [0.5, 1], [0, 0.58]] };
/** Sign for the traffic: a flat sheet with a bare back on two rails, strapped to a round pole, bolted to a square one, or under the arm of a signal. */
function traffic(q: Plate, [, , , , r, a, off = 0, , sticker = -1]: TrafficSign, order: string, art: Art, lod: number): void {
  const g = q.g, pic = art(a), [w, h] = plateSize(order), u0 = off - w / 2, u1 = off + w / 2, v0 = -h / 2, v1 = h / 2, board = r === BOARD, arm = r < 0 && !board, T = board ? 0.2 : arm ? 0.02 : r + 0.024, kind = order.slice(0, order.indexOf('|') < 0 ? undefined : order.indexOf('|')), shape = OUTLINE[kind]; if (!pic || (lod === 2 && h < 0.25)) return;
  g.use(M.back); if (shape) { const p = shape.map(([x, y]) => q.p(u0 + x * w, v0 + y * h, T - 0.003)); for (let i = 1; i < p.length - 1; i++) g.face3(p[0]!, p[i + 1]!, p[i]!); } else { const [A, B, C, D] = [q.p(u1 - 0.004, v0 + 0.004, T - 0.003), q.p(u0 + 0.004, v0 + 0.004, T - 0.003), q.p(u0 + 0.004, v1 - 0.004, T - 0.003), q.p(u1 - 0.004, v1 - 0.004, T - 0.003)]; g.quad(A, B, C, D); }
  if (lod === 0 && !board) {
    const rails = h > 0.32 ? [v0 + h * 0.2, v1 - h * 0.2] : [0]; if (arm) { for (const u of [-w * 0.3, w * 0.3]) { q.box(u - 0.016, u + 0.016, v0 + 0.05, 0.46, T - 0.028, T - 0.004, 'f'); g.use(M.steel); q.box(u - 0.024, u + 0.024, 0.4, 0.52, -0.075, 0.066); g.use(M.back); } }
    else if (r > SQUARE + 0.001) { const l = Math.min(0, u0 + 0.04), e = Math.max(0, u1 - 0.04), k = w > 1 || off ? [l, e] : [-Math.min(0.16, w * 0.36), Math.min(0.16, w * 0.36)]; for (const v of rails) q.box(k[0]!, k[1]!, v - 0.018, v + 0.018, r + 0.002, T - 0.004, 'f'); g.use(M.steel); for (const v of rails) q.strap(v - 0.009, r + 0.0035, 0.018, 10); }
    const s = sticker >= 0 ? art(sticker) : undefined; if (s) { g.use(SIGN_FACE.paint); q.pic(s, off - 0.24, off + 0.24, -0.24, 0.24, T - 0.0045, false); }
  }
  g.use(SIGN_FACE.paint); q.pic(pic, u0, u1, v0, v1, T);
}

/** Where the middle of the picture lies on the thing that carries it: right, up, back, and how far the picture stands off. The models are in src/models/props (street.ts, transit.ts). */
const SEAT: Record<number, [x: number, y: number, z: number, t: number, both: boolean]> = { [TransitForm.Lintel]: [0, 2.32, 0.11, 0.004, false], [TransitForm.Pylon]: [-0.86, 3.1, -2.46, 0.089, true], [TransitForm.Pole]: [0, 3.1, 0, 0.089, true], [TransitForm.Band]: [-1.02, 2.405, -0.8625, 0.003, false], [TransitForm.Wall]: [0, 0, 0, 0.1, false] };
/** Stops, stations, railways. */
function transit(g: Geo, s: SignsFile, t: SignTile, [form, x, y, z, yaw, a]: TransitSign, art: Art, lod: number): void {
  const pic = art(a); if (!pic) return; const w = pic.mw / 2, h = pic.mh / 2;
  if (form === TransitForm.Flag && w < 0.15) { // the strip of the TTC: bent a little round the pole, the same on both sides
    const q = new Plate(g, s, x - t.x, y + 2.43, z - t.z, yaw), n = lod ? 1 : 4, T = 0.058, dip = (u: number): number => T - 0.018 * (u / w) ** 2; if (lod === 0) { g.use(M.steel); for (const v of [-h * 0.72, h * 0.72]) q.box(-0.012, 0.012, v - 0.012, v + 0.012, -T + 0.002, T - 0.002, 'fk'); }
    g.use(SIGN_FACE.paint); for (const a of [1, -1]) for (let i = 0; i < n; i++) { const u0 = -w + (2 * w * i) / n, u1 = u0 + (2 * w) / n; q.bow(pic, u0, u1, -h, h, a * (lod ? T : dip(u0)), a * (lod ? T : dip(u1)), (u0 + w) / (2 * w), (u1 + w) / (2 * w)); }
    return;
  }
  if (form === TransitForm.Flag) { const q = new Plate(g, s, x - t.x, y + 2.44, z - t.z, yaw), u0 = 0.07, u1 = 0.07 + w * 2; if (lod === 0) { g.use(M.sheet); q.box(u0 + 0.006, u1 - 0.006, -h + 0.006, h - 0.006, -0.0075, 0.0075, 'fk'); } g.use(SIGN_FACE.paint); q.both(pic, u0, u1, -h, h, 0.008); return; }
  const [ox, oy, oz, T, both] = SEAT[form]!, c = Math.cos(yaw), k = Math.sin(yaw), q = new Plate(g, s, x + ox * c + oz * k - t.x, y + oy, z - ox * k + oz * c - t.z, yaw + Math.PI / 2);
  if (form === TransitForm.Wall && lod < 2) { g.use(M.black); q.box(-w - 0.025, w + 0.025, -h - 0.025, h + 0.025, 0, T - 0.004, 'k'); }
  g.use(form === TransitForm.Band ? SIGN_FACE.paint : SIGN_FACE.acrylic); if (both) q.both(pic, -w, w, -h, h, T); else if (form !== TransitForm.Band || lod < 2) q.pic(pic, -w, w, -h, h, T);
}

/** Adds the signs of the streets to the tiles of the shop signs, vertices relative to the middle of each tile. */
export function addRoadSigns(tiles: SignTile[], f: RoadSignsFile, s: SignsFile, size = 120, columns: Columns = [0, 1], /** writes down what hangs on a post, which can be knocked over */ cuts: Cutter<SignTile> | null = null): void {
  const hang = (t: SignTile, post: boolean, x: number, z: number, yaw: number, build: () => void): void => { if (cuts && post) cuts.add(t, x - t.x, z - t.z, yaw, build); else build(); };
  const mine = (x: number): boolean => inColumns(Math.floor(x / size), columns);
  const at = new Map(tiles.map((t) => [`${Math.floor(t.x / size)},${Math.floor(t.z / size)}`, t])), road = s.road ?? {}, art: Art = (i) => (typeof i === 'string' ? road[i] : i < 0 ? undefined : road[f.art[i]!]);
  const tile = (x: number, z: number): SignTile => { const i = Math.floor(x / size), j = Math.floor(z / size), k = `${i},${j}`; let t = at.get(k); if (!t) { t = { x: (i + 0.5) * size, z: (j + 0.5) * size, lods: [new Geo(), new Geo(), new Geo()] }; at.set(k, t); tiles.push(t); } return t; };
  for (const n of f.names) if (mine(n[1])) {
    const [form, x, y, z, yaw] = n, t = tile(x, z); // a sign on an arm looks along its yaw, the plate's own frame runs along the arm
    hang(t, form !== NameForm.Arm, x, z, yaw + Math.PI / 2, () => t.lods.forEach((g, lod) => { const q = new Plate(g, s, x - t.x, y, z - t.z, form === NameForm.Arm ? yaw + Math.PI / 2 : yaw); (form === NameForm.Arm ? onArm : form === NameForm.Acorn ? acorn : modern)(q, n, art, lod); }));
  }
  for (const p of f.transit ?? []) if (mine(p[1])) { const t = tile(p[1], p[3]); hang(t, p[0] === TransitForm.Flag, p[1], p[3], p[4], () => t.lods.forEach((g, lod) => transit(g, s, t, p, art, lod))); }
  for (const p of f.plates ?? []) if (mine(p[0])) { const [x, y, z, yaw, , a, , roll = 0] = p, t = tile(x, z); hang(t, p[4] >= 0, x, z, yaw, () => t.lods.forEach((g, lod) => traffic(new Plate(g, s, x - t.x, y, z - t.z, yaw + Math.PI / 2, roll), p, f.art[a]!, art, lod))); }
}
