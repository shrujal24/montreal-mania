/**
 * Looks for holes in the cabins without a browser. From the driver's eyes, and from where the head goes when the car brakes or turns, a ray runs in every direction. The body around a cabin is drawn from outside only,
 * so where a ray meets no part of the cabin, one sees through the sheet metal. A window is where the ray leaves the body through a pane; everything else that is open is a hole.
 * bun tools/drive/gaps.ts [kinds,|all] [folder for pictures] [yaw,pitch,yaw,pitch…]: prints what is wrong, and draws the whole view as a map (or, with angles, what a camera there sees):
 * With --fine it looks at the finest shape of the body, the one that is drawn for whoever drives.
 * (the lining of a door that opens on the body is dark brown: a fault only where it is not meant to be seen); magenta = one looks through metal (letters and stickers cut into a pane of the bus and the fire engine count as such, but nobody sees them from inside), orange = the body itself shows inside, red = a slit of window that is too narrow to be one, green = the painted edge of a window seen through its own pane. Light blue = window.
 */
import { deflateSync } from 'node:zlib';
const src = Bun.fileURLToPath(new URL('../../src/', import.meta.url)), { buildVehicle } = await import(src + 'models/vehicles/index.ts'), { buildFinest } = await import(src + 'models/vehicles/finest.ts'), { CABINS } = await import(src + 'models/vehicles/kit/cabins.ts'), { cockpit } = await import(src + 'drive/cabins.ts'), { materialTable } = await import(src + 'core/materials.ts');
type Geo = ReturnType<typeof cockpit>; await (await import(src + 'models/vehicles/modelled.ts')).fetchModelled(['supercar', 'supergt', 'fastback', 'wagon']);
export const ALL = ['sedan', 'hatch', 'suv', 'taxi', 'pickup', 'van', 'boxtruck', 'bus', 'police', 'ambulance', 'electric', 'crossover', 'fastback', 'supercar', 'supergt', 'fireengine', 'chauffeur', 'tallhatch', 'wagon'] as const;

/** Triangles in boxes in boxes. `front` 1: only faces that look at the one who asks. */
export class Mesh {
  readonly T: Float64Array; readonly m: Int32Array; /** Where each of them starts in `idx`. */ readonly i: Int32Array; private readonly order: Int32Array; private readonly box: Float64Array; private readonly kids: Int32Array; private n = 0; hit = -1; t = 0; facing = false;
  constructor(g: Geo, skip: (t: number) => boolean = () => false) {
    const keep: number[] = []; for (let i = 0; i < g.idx.length; i += 3) if (!skip(i)) keep.push(i); const k = keep.length; this.T = new Float64Array(k * 9); this.m = new Int32Array(k); this.i = Int32Array.from(keep); this.order = Int32Array.from({ length: k }, (_, i) => i);
    keep.forEach((i, j) => { for (let c = 0; c < 3; c++) for (let a = 0; a < 3; a++) this.T[j * 9 + c * 3 + a] = g.pos[g.idx[i + c]! * 3 + a]!; this.m[j] = g.mat[g.idx[i]!]!; }); this.box = new Float64Array(k * 12 + 12); this.kids = new Int32Array(k * 4 + 4); this.split(0, k);
  }
  private split(a: number, b: number): number {
    const me = this.n++, B = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9], { T, order } = this; for (let i = a; i < b; i++) for (let c = 0; c < 9; c++) { const v = T[order[i]! * 9 + c]!; B[c % 3] = Math.min(B[c % 3]!, v); B[3 + (c % 3)] = Math.max(B[3 + (c % 3)]!, v); } this.box.set(B, me * 6);
    if (b - a <= 4) { this.kids[me * 2] = -a - 1; this.kids[me * 2 + 1] = b; return me; } const ax = [0, 1, 2].sort((p, q) => B[3 + q]! - B[q]! - B[3 + p]! + B[p]!)[0]!, key = (i: number): number => T[i * 9 + ax]! + T[i * 9 + 3 + ax]! + T[i * 9 + 6 + ax]!; order.subarray(a, b).sort((p, q) => key(p) - key(q)); const mid = (a + b) >> 1;
    this.kids[me * 2] = this.split(a, mid); this.kids[me * 2 + 1] = this.split(mid, b); return me;
  }
  /** The nearest triangle beyond `from`; its number in `hit` (-1: none), how far in `t`. */
  cast(o: readonly number[], d: readonly number[], from: number, front: boolean, far = 40): number {
    const { T, box, kids, order } = this, stack = [0]; let best = far, hit = -1, facing = false; const ix = 1 / d[0]!, iy = 1 / d[1]!, iz = 1 / d[2]!, ox = o[0]!, oy = o[1]!, oz = o[2]!, dx = d[0]!, dy = d[1]!, dz = d[2]!;
    while (stack.length) {
      const k = stack.pop()!, q = k * 6; let a = (box[q]! - ox) * ix, b = (box[q + 3]! - ox) * ix, lo = Math.min(a, b), hi = Math.max(a, b); a = (box[q + 1]! - oy) * iy; b = (box[q + 4]! - oy) * iy; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b)); a = (box[q + 2]! - oz) * iz; b = (box[q + 5]! - oz) * iz; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b)); if (hi < lo - 1e-9 || hi < from || lo > best) continue;
      const l = kids[k * 2]!, r = kids[k * 2 + 1]!; if (l >= 0) { stack.push(l, r); continue; }
      for (let i = -l - 1; i < r; i++) { const j = order[i]!, c = j * 9, e1x = T[c + 3]! - T[c]!, e1y = T[c + 4]! - T[c + 1]!, e1z = T[c + 5]! - T[c + 2]!, e2x = T[c + 6]! - T[c]!, e2y = T[c + 7]! - T[c + 1]!, e2z = T[c + 8]! - T[c + 2]!, px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz; if (front ? det < 1e-14 : Math.abs(det) < 1e-14) continue;
        const f = 1 / det, sx = ox - T[c]!, sy = oy - T[c + 1]!, sz = oz - T[c + 2]!, u = f * (sx * px + sy * py + sz * pz); if (u < -1e-7 || u > 1 + 1e-7) continue; const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = f * (dx * qx + dy * qy + dz * qz); if (v < -1e-7 || u + v > 1 + 1e-7) continue; const t = f * (e2x * qx + e2y * qy + e2z * qz); if (t > from && t < best) { best = t; hit = j; facing = det > 0; } }
    }
    this.hit = hit; this.t = best; this.facing = facing; return hit;
  }
  normal(j: number): [number, number, number] { const T = this.T, c = j * 9, x = [0, 1, 2].map((i) => T[c + 3 + i]! - T[c + i]!), y = [0, 1, 2].map((i) => T[c + 6 + i]! - T[c + i]!), n = [x[1]! * y[2]! - x[2]! * y[1]!, x[2]! * y[0]! - x[0]! * y[2]!, x[0]! * y[1]! - x[1]! * y[0]!], l = Math.hypot(...n) || 1; return [n[0]! / l, n[1]! / l, n[2]! / l]; }
}
/** What a ray finds. */ const IN = 0, WINDOW = 1, METAL = 2, BODY = 3, EDGE = 4, SLIT = 5, NAMES = ['cabin', 'window', 'through metal', 'body inside', 'edge of a window', 'slit', 'lining of a door'], LINING = 6, INK = [[0, 0, 0], [150, 200, 235], [255, 0, 255], [255, 130, 0], [40, 200, 40], [255, 0, 0], [70, 45, 25]];
const mats = materialTable(), glassy = (m: number): boolean => !!mats[m]!.glass, painted = (m: number): boolean => !!mats[m]!.body || mats[m]!.name === 'vehicle.paint';
const way = (yaw: number, pitch: number): [number, number, number] => { const c = Math.cos(pitch); return [-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c]; };

/** Against the shape that only the driven vehicle has. */ const FINE = process.argv.includes('--fine');
export function look(kind: string): { eye: [number, number, number]; cabin: Mesh; body: Mesh; ask(o: readonly number[], d: readonly number[]): number; at: [number, number, number] } {
  const c = CABINS[kind], g = FINE ? buildFinest(kind) : buildVehicle(kind).lods[0], cabin = new Mesh(cockpit(kind)), parts = g.parts ?? [], body = new Mesh(g, (i: number) => { const d = parts[g.part[g.idx[i]!]! - 1]; return !!d && (d.kind === 'wipe' || d.kind === 'wheel' || (d.kind === 'door' && d.when === 2)); }), at: [number, number, number] = [0, 0, 0];
  const ask = (o: readonly number[], d: readonly number[]): number => {
    cabin.cast(o, d, 0.03, true); const near = cabin.hit < 0 ? 1e9 : cabin.t; body.cast(o, d, 0.03, false); const t = body.hit < 0 ? 1e9 : body.t, m = body.hit < 0 ? -1 : body.m[body.hit]!, facing = body.facing; if (near <= t + 0.0005) return IN; for (let i = 0; i < 3; i++) at[i] = o[i]! + d[i]! * Math.min(t, 40); if (m < 0) return METAL; if (facing) { const p = parts[g.part[g.idx[body.i[body.hit]!]!]! - 1]; return p?.kind === 'door' && !painted(m) ? LINING : BODY; }
    if (near < 1e8 && near < t + 0.5) return glassy(m) ? WINDOW : IN; if (kind === 'electric' && Math.abs(body.normal(body.hit)[1]) > 0.8) return WINDOW; /* its roof is one pane of dark glass, with a bow across */ if (!glassy(m)) return METAL; // (a piece of the cabin outside the body still hides the street, if one does not look at it through a pane)
    body.cast(o, d, t + 0.0005, false, t + 0.16); return body.hit >= 0 && body.facing && painted(body.m[body.hit]!) ? EDGE : WINDOW;
  };
  return { eye: [-c.hip[0], Math.min(c.hip[1] + 0.665, c.shell[3] - 0.07), c.hip[2] + 0.02], cabin, body, ask, at };
}

/** A picture without a browser: enough light to see how things meet. */
function png(w: number, h: number, rgb: Uint8Array): Uint8Array {
  const raw = new Uint8Array(h * (w * 3 + 1)); for (let y = 0; y < h; y++) raw.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (w * 3 + 1) + 1); const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const chunk = (name: string, data: Uint8Array): Buffer => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(name, 4, 'latin1'); b.set(data, 8); let c = 0xffffffff; for (let i = 4; i < 8 + data.length; i++) c = crcT[(c ^ b[i]!) & 255]! ^ (c >>> 8); b.writeUInt32BE((c ^ 0xffffffff) >>> 0, 8 + data.length); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8); return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())]);
}
const SUN = [0.35, 0.75, 0.56];
/** Casts every pixel: what it finds, and its colour. `slits` marks panes narrower than so many pixels. */
function draw(L: ReturnType<typeof look>, o: readonly number[], w: number, h: number, dir: (x: number, y: number) => [number, number, number], slits: number, round: boolean, colour: boolean): { what: Uint8Array; rgb: Uint8Array; where: Float32Array } {
  const what = new Uint8Array(w * h), rgb = new Uint8Array(w * h * 3), where = new Float32Array(w * h * 3); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const d = dir(x, y), i = y * w + x, k = L.ask(o, d); what[i] = k; if (k !== IN) where.set(L.at, i * 3); else if (colour && L.cabin.hit >= 0) { const n = L.cabin.normal(L.cabin.hit), m = mats[L.cabin.m[L.cabin.hit]!]!, s = 0.45 + 0.35 * Math.abs(n[0] * SUN[0]! + n[1] * SUN[1]! + n[2] * SUN[2]!) + 0.2 * Math.max(0, n[1]); for (let c = 0; c < 3; c++) rgb[i * 3 + c] = 255 * Math.min(1, (m.color[c]! * 0.92 + 0.05) * s * 1.15); } }
  // a pane shrunk and grown again loses whatever is thinner than the shrinking: that is a slit
  const win = Uint8Array.from(what, (k) => (k === WINDOW ? 1 : 0)), pass = (a: Uint8Array, keep: 0 | 1): Uint8Array => { const b = new Uint8Array(a), R = slits; for (const [sx, sy] of [[1, 0], [0, 1]] as const) { const s = new Uint8Array(b); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = keep ? 1 : 0; for (let r = -R; r <= R; r++) { let p = x + sx * r; const q = y + sy * r; if (round) p = (p + w) % w; const e = p < 0 || p >= w || q < 0 || q >= h ? (keep ? 1 : 0) : s[q * w + p]!; if (keep ? !e : e) { v = keep ? 0 : 1; break; } } b[y * w + x] = v; } } return b; }, open = pass(pass(win, 1), 0);
  for (let i = 0; i < what.length; i++) { if (win[i] && !open[i]) what[i] = SLIT; if (what[i] !== IN) rgb.set(INK[what[i]!]!, i * 3); } return { what, rgb, where };
}

if (import.meta.main) {
  const [kinds = 'all', out = '', views = ''] = process.argv.slice(2).filter((a) => a !== '--fine'), list = kinds === 'all' ? [...ALL] : kinds.split(',');
  for (const kind of list) {
    const L = look(kind), W = 720, H = 300, P = 1.31, dir = (x: number, y: number): [number, number, number] => way(Math.PI - ((x + 0.5) / W) * 2 * Math.PI, P - ((y + 0.5) / H) * 2 * P);
    if (views) { const v = views.split(',').map(Number), w = 960, h = 540, f = Math.tan((62 * Math.PI) / 360); for (let i = 0; i + 1 < v.length; i += 2) { const cy = Math.cos(v[i]!), sy = Math.sin(v[i]!), cp = Math.cos(v[i + 1]!), sp = Math.sin(v[i + 1]!), r = draw(L, L.eye, w, h, (x, y) => { const a = ((x + 0.5) / w * 2 - 1) * f * (w / h), b = (1 - (y + 0.5) / h * 2) * f, Y = b * cp + sp, Z = -cp + b * sp, l = Math.hypot(a, b, 1); return [(cy * a + sy * Z) / l, Y / l, (-sy * a + cy * Z) / l]; }, 4, false, true); await Bun.write(`${out}/${kind}-${i / 2}.png`, png(w, h, r.rgb)); } continue; }
    const share = new Array<number>(7).fill(0), first = draw(L, L.eye, W, H, dir, 2, true, !!out); if (out) await Bun.write(`${out}/${kind}.png`, png(W, H, first.rgb));
    const area = (y: number): number => Math.cos(P - ((y + 0.5) / H) * 2 * P) * ((2 * Math.PI) / W) * ((2 * P) / H) * (180 / Math.PI) ** 2; first.what.forEach((k, i) => (share[k]! += area(Math.floor(i / W))));
    let worst = ''; { const w = 360, h = 150, d2 = (x: number, y: number): [number, number, number] => way(Math.PI - ((x + 0.5) / w) * 2 * Math.PI, P - ((y + 0.5) / h) * 2 * P); for (const m of [[0.06, 0, 0], [-0.06, 0, 0], [0, 0, -0.075], [0, 0, 0.055], [0, 0.03, 0], [0, -0.03, 0]]) { const r = draw(L, L.eye.map((v, i) => v + m[i]!), w, h, d2, 1, true, false), n = new Array<number>(7).fill(0); r.what.forEach((k, i) => (n[k]! += Math.cos(P - ((Math.floor(i / w) + 0.5) / h) * 2 * P) * ((2 * Math.PI) / w) * ((2 * P) / h) * (180 / Math.PI) ** 2)); worst += ` ${(n[METAL]! + n[BODY]!).toFixed(1)}`; } }
    console.log(`${kind}: ${[METAL, BODY, EDGE, SLIT].map((k) => `${NAMES[k]} ${share[k]!.toFixed(1)}`).join(', ')} square degrees; with the head moved, metal and body:${worst}; ${L.cabin.m.length} triangles`);
    // neighbours belong together
    const seen = new Uint8Array(W * H), spots: [number, string][] = []; for (let i = 0; i < W * H; i++) { const k = first.what[i]!; if (seen[i] || k === IN || k === WINDOW) continue; const q = [i]; seen[i] = 1; let a = 0, sx = 0, sy = 0; const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], x0 = i % W; while (q.length) { const j = q.pop()!, x = j % W, y = Math.floor(j / W), s = area(y); a += s; sx += s * (((x - x0 + W * 1.5) % W) - W / 2); sy += s * y; for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c]!, first.where[j * 3 + c]!); hi[c] = Math.max(hi[c]!, first.where[j * 3 + c]!); } for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]] as const) { const n = ((x + u + W) % W) + (y + v) * W; if (y + v < 0 || y + v >= H || seen[n] || first.what[n] !== k) continue; seen[n] = 1; q.push(n); } }
      if (a < 0.6) continue; const yaw = Math.PI - (((x0 + sx / a + W) % W) / W) * 2 * Math.PI, pitch = P - (sy / a / H) * 2 * P; spots.push([a, `  ${NAMES[k]!.padEnd(16)} ${a.toFixed(1).padStart(6)}  yaw ${yaw.toFixed(2).padStart(5)} pitch ${pitch.toFixed(2).padStart(5)}  x ${lo[0]!.toFixed(2)}…${hi[0]!.toFixed(2)}  y ${lo[1]!.toFixed(2)}…${hi[1]!.toFixed(2)}  z ${lo[2]!.toFixed(2)}…${hi[2]!.toFixed(2)}`]); }
    for (const [, s] of spots.sort((a, b) => b[0] - a[0]).slice(0, 14)) console.log(s);
  }
}
