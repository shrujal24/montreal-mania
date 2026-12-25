/**
 * What somebody on the pavement will see of a finished room, worked out on the processor: the march of roomHit() in rooms.wgsl, step by step, through the packed
 * pictures in public/textures/rooms. For looking at faults without the graphics chip, and for trying out changes before they go into the shader.
 *   bun tools/textures/interiors/peek.ts <room> /abs/out.png [--dist 9] [--x <half the width>] [--ey 1.65] [--glass <height>] [--slant 0] [--pitch 0] [--f 500] [--w 1058] [--h 602] [--mark] [--ray 400,300]
 * dist = metres in front of the glass, x = metres from the left wall, slant and pitch = direction of the view in radians, glass = height of the front (the room is
 * fitted to it), mark = magenta where no picture shows what a ray meets, ray = follow the ray of one pixel. Keep it the same as the shader.
 */
import sharp from 'sharp';
import { flags } from '../../lib/browser.ts';
import { EYE_Y, eyeZ, nearMin, type RoomsFile } from '../../../src/shared/rooms.ts';

type V = [number, number, number];
const W = 1536, H = 768, clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
const raw = async (file: string): Promise<{ d: Buffer; w: number }> => { const q = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true }); return { d: q.data, w: q.info.width }; };

export interface Hit { x: number; y: number; /** nearness */ near: number; /** 0 everything, 1 without the window, 2 bare walls */ pic: 0 | 1 | 2; /** no picture shows it */ lost: boolean }
/** One room, ready to be looked at. */
export class Peek {
  readonly reads = { n: 0, rays: 0, lost: 0 }; steps = 18; trace = false;
  /** how far in front of the glass the pictures were taken */ private eye: number; private gap = (a: number, b: number): number => this.eye * (1 / a - 1 / b);
  private near: [Float32Array, Float32Array]; private thick: [Float32Array, Float32Array]; private most: { w: number; h: number; d: Uint8Array }[] = []; private low: number;
  private constructor(readonly room: V, readonly top: number, readonly open: boolean, private col: { d: Buffer; w: number }, dep: { d: Buffer; w: number }) {
    this.eye = eyeZ(room[0]); const n = W * H, low = this.low = nearMin(room[2], room[0]), f = (): Float32Array => new Float32Array(n), t = (v: number): number => 0.03 + 1.5 * (v / 255) ** 2; this.near = [f(), f()]; this.thick = [f(), f()]; const a = new Uint8Array(n), b = new Uint8Array(n / 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * dep.w + x) * 3, j = ((H + (y >> 1)) * dep.w + (x >> 1)) * 3, k = y * W + x; this.near[0][k] = (dep.d[i]! / 255) * (1 - low) + low; this.thick[0][k] = t(dep.d[i + 1]!); this.near[1][k] = (dep.d[j]! / 255) * (1 - low) + low; this.thick[1][k] = t(dep.d[j + 1]!); a[k] = dep.d[i]!; b[(y >> 1) * (W / 2) + (x >> 1)] = dep.d[j]!; }
    // the nearest thing in the surroundings, 192 × 96 and smaller (depthMax)
    const max = (src: Uint8Array, sw: number, sh: number, X: number, Y: number, r: number, out: number): number => { for (let q = Y - r; q < Y + 2 * r; q++) for (let p = X - r; p < X + 2 * r; p++) if (p >= 0 && q >= 0 && p < sw && q < sh) out = Math.max(out, src[q * sw + p]!); return out; };
    for (let l = 0; l < 5; l++) { const w = 192 >> l, h = 96 >> l, d = new Uint8Array(w * h), s = this.most[l - 1]; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[y * w + x] = s ? max(s.d, s.w, s.h, x * 2, y * 2, 1, 0) : max(b, W / 2, H / 2, x * 4, y * 4, 4, max(a, W, H, x * 8, y * 8, 8, 0)); this.most.push({ w, h, d }); }
  }
  static async load(name: string, dir = Bun.fileURLToPath(new URL('../../../public/textures/rooms/', import.meta.url))): Promise<Peek> { const r = (JSON.parse(await Bun.file(`${dir}rooms.json`).text()) as RoomsFile).rooms[name]; if (!r) throw new Error(`${name} is not in rooms.json: bake and pack it first`); return new Peek(r.room, Math.max(r.room[1], r.top ?? 0), !!r.open, await raw(`${dir}${name}.webp`), await raw(`${dir}${name}.d.webp`)); }

  /** Place in the pictures: x, y, nearness. */
  private at([x, y, z]: V): V { const w = 1 / (1 + z / this.eye), [rw, rh] = this.room; return [((x - rw / 2) * w) / rw + 0.5, ((y - EYE_Y) * w + EYE_Y) / rh, w]; }
  private index(x: number, y: number): number { return Math.floor(clamp(Math.abs(1 - y) * H, 0, H - 1)) * W + Math.floor(clamp(x * W, 0, W - 1)); }
  /** Which copy of a hall is straight ahead there. */
  private copy(x: number, near: number): number { return this.open ? Math.floor((x - 0.5) / near + 0.5) : 0; }
  /** o = where the ray enters (metres from the left wall, above the floor, behind the glass), d = direction, z into the room. */
  hit(o: V, d: V, shift: number): Hit {
    const { gap, open, top, near, thick, reads, room: [rw, , rd] } = this, eps = 0.0016, side = open ? 1e9 : d[0] < -1e-5 ? -o[0] / d[0] : d[0] > 1e-5 ? (rw - o[0]) / d[0] : 1e9, up = d[1] < -1e-5 ? -o[1] / d[1] : d[1] > 1e-5 ? (top - o[1]) / d[1] : 1e9, t = Math.max(Math.min(side, up, (rd - o[2]) / Math.max(d[2], 1e-3)), 0);
    const P0 = this.at(o), P1 = this.at([o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t]), D: V = [P1[0] - P0[0], P1[1] - P0[1], P1[2] - P0[2]], on = (k: number, view: number): V => { const z = P0[2] + D[2] * k; return [P0[0] + D[0] * k - view * z, P0[1] + D[1] * k, z]; };
    const px = Math.hypot(D[0] * W, D[1] * H), n = clamp(Math.ceil(px / 28), 2, this.steps), unit = 0.125 / n, last = n * 8, lv = clamp(Math.ceil(Math.log2(Math.max(px, 1) / n / 16)), 0, 4), say = this.trace ? (...a: unknown[]) => console.log(...a) : () => {}; let was = 0, c = 0, before = [0, 0], beforeCopy = 0, fresh = true; reads.rays++;
    while (c <= last) {
      if (c < last && (c & 3) === 0) {
        let jump = 0; for (let len = (c & 7) === 0 ? 8 : 4; len >= 4; len -= 4) {
          const s = this.most[len === 4 ? Math.max(lv, 1) - 1 : lv]!, m = on((c + 0.5 * len) * unit, 0), h = 0.5 * len * unit; if (open && Math.abs(this.copy(m[0] - h * D[0], m[2] - h * D[2]) - this.copy(m[0] + h * D[0], m[2] + h * D[2])) > 0.5) continue;
          reads.n++; const most = (s.d[Math.floor(clamp(Math.abs(1 - m[1]) * s.h, 0, s.h - 1)) * s.w + Math.floor(clamp((m[0] - this.copy(m[0], m[2]) * m[2]) * s.w, 0, s.w - 1))]! / 255) * (1 - this.low) + this.low; if (P0[2] + D[2] * (c + len) * unit > most + eps) { jump = len; break; }
        }
        if (jump) { c += jump; was = c * unit; fresh = true; continue; }
      }
      const k = Math.min((c + shift) * unit, 1), z = P0[2] + D[2] * k, copy = this.copy(P0[0] + D[0] * k, z); let now = [0, 0], behind = false;
      for (let v = 0; v < 3; v++) { // the copy straight ahead; behind something in it also those on both sides
        if (v && !behind) break; const beside = v === 2 ? -1 : v, view = copy + beside, p = on(k, view); if (v && (p[0] <= 0 || p[0] >= 1)) continue;
        const i = this.index(p[0], p[1]), deep = near.map((q) => gap(z, q[i]!)); reads.n++; if (!v) { now = near.map((q) => z - q[i]!); behind = open && deep[0]! > 0.015; } if (Math.max(deep[0]!, deep[1]!) <= 0.015) continue;
        let ahead = before; if (fresh || v || beforeCopy !== copy) { const q = on(was, view), j = this.index(q[0], q[1]); reads.n++; ahead = q[0] < 0 || q[0] > 1 ? [-1, -1] : near.map((a) => q[2] - a[j]!); if (fresh && !v) ahead = ahead.map((a) => Math.max(a, 0)); }
        for (const w of [0, 1] as const) {
          if (deep[w]! <= 0.015 || (ahead[w]! <= -eps && deep[w]! >= thick[w][i]! + 0.02)) continue; let a = was, b = k, fa = ahead[w]!, fb = near[w][i]! - z, at: V = [z, near[w][i]!, thick[w][i]!];
          if (fa > -eps) for (let j = 0; j < 4; j++) { const m = a + (b - a) * (j & 1 ? 0.5 : clamp(Math.max(fa, 0) / Math.max(fa + fb, 1e-6), 0.03, 0.97)), r = on(m, view), e = this.index(r[0], r[1]), f = r[2] - near[w][e]!; reads.n++; if (f > eps) { a = m; fa = f; } else { b = m; fb = -f; at = [r[2], near[w][e]!, thick[w][e]!]; if (f > -eps) break; } } else a = b;
          const under = gap(at[0], at[1]), rest = gap(at[0], P0[2] + D[2] * a); say(`step ${c} view ${beside} picture ${'AB'[w]} z ${(this.eye * (1 / at[0] - 1)).toFixed(2)} inside ${under.toFixed(3)} of ${at[2].toFixed(2)} + ${rest.toFixed(2)}`); if (under > at[2] + Math.min(rest, 0.3) + 0.02) continue; const r = on(b, view);
          if (open && under > 0.05) { let free = false, best = under; for (const u of [-1, 0, 1]) { if (u === beside) continue; const q = on(b, copy + u); if (q[0] <= 0 || q[0] >= 1) continue; reads.n++; const f = gap(at[0], near[w][this.index(q[0], q[1])]!); if (f < -(0.04 + 0.007 / at[0] ** 2)) { free = true; break; } if (Math.abs(f) < best) { best = Math.abs(f); r[0] = q[0]; } } if (free) continue; }
          return { x: r[0], y: r[1], near: r[2], pic: w, lost: false };
        }
      }
      was = k; before = now; beforeCopy = copy; fresh = false; c++;
    }
    const x0 = P1[0] - this.copy(P1[0], P1[2]) * P1[2], close = 0.06 + 0.02 / P1[2] ** 2; for (const q of open ? [0, 1, -1] : [0]) { const x = x0 + q * P1[2]; if (q && (x <= 0 || x >= 1)) continue; const i = this.index(x, P1[1]); for (const w of [0, 1] as const) if (Math.abs(gap(P1[2], near[w][i]!)) < close) return { x, y: P1[1], near: P1[2], pic: w, lost: false }; }
    reads.lost++; return { x: x0, y: P1[1], near: P1[2], pic: 2, lost: true };
  }
  colour(h: Hit): V {
    const [ox, oy, s] = [[0, 0, W], [0, H, W / 2], [W / 2, H, W / 2]][h.pic]!, x = clamp(h.x * s! - 0.5, 0, s! - 1.001), y = clamp((Math.abs(1 - h.y) * s!) / 2 - 0.5, 0, s! / 2 - 1.001), i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, o: V = [0, 0, 0];
    for (const [a, b, k] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]] as const) { const q = ((oy! + j + b) * this.col.w + ox! + i + a) * 3; for (let c = 0; c < 3; c++) o[c]! += this.col.d[q + c]! * k; } return o;
  }
}

if (import.meta.main) {
  const { pos, f } = flags(), [name, out] = pos, P = await Peek.load(name!), [rw, , rd] = P.room, num = (k: string, d: number): number => Number(f[k] ?? d), w = num('w', 1058), h = num('h', 602), F = num('f', 500), dist = num('dist', 9), ex = num('x', rw / 2), ey = num('ey', EYE_Y), glass = num('glass', Math.min(P.room[1], 7.4)), [sp, cp, ss, cs] = [Math.sin(num('pitch', 0)), Math.cos(num('pitch', 0)), Math.sin(num('slant', 0)), Math.cos(num('slant', 0))];
  const pic = Buffer.alloc(w * h * 3, 60), fit = Math.min(P.top / glass, 1), t0 = performance.now(), one = String(f.ray ?? '').split(',').map(Number);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = (x + 0.5 - w / 2) / F, b = -(y + 0.5 - h / 2) / F, dy = b * cp + sp, z0 = cp - b * sp, dx = a * cs + z0 * ss, dz = z0 * cs - a * ss; if (dz < 0.02) continue; let ux = ex + (dx * dist) / dz; const uy = ey + (dy * dist) / dz, l = Math.hypot(dx, dy, dz); if (uy < 0 || uy > glass) continue; if (P.open) ux = ((ux % rw) + rw) % rw; else if (ux < 0 || ux > rw) continue;
    P.trace = x === one[0] && y === one[1]; const hit = P.hit([ux, uy * fit, 0.18], [dx / l, (dy / l) * fit, dz / l], (52.9829189 * ((0.06711056 * x + 0.00583715 * y) % 1)) % 1); pic.set((f.mark && hit.lost ? [255, 0, 255] : P.colour(hit)).map(Math.round), (y * w + x) * 3); if (P.trace) console.log(hit);
  }
  await sharp(pic, { raw: { width: w, height: h, channels: 3 } }).png().toFile(out!); console.log(`${name} ${P.room.join(' × ')} m${P.open ? `, open, ${P.top} m high` : ''}: ${((performance.now() - t0) / 1000).toFixed(1)} s, ${(P.reads.n / P.reads.rays).toFixed(1)} looks per ray, ${((100 * P.reads.lost) / P.reads.rays).toFixed(1)} % seen in no picture; ${rd} m deep`);
}
