/**
 * What stands behind buildings is not drawn. In a street most of the city is hidden by the first row of houses, yet the engine only leaves out what lies beside the picture.
 *
 * The graphics chip notes for 64 × 32 fields of the picture how far away the farthest thing in each is. The page gets that some frames later and compares: whatever lies wholly behind it need not be drawn.
 * Whoever moves sees around corners before the next note arrives, so the note counts for less the further the eye has gone since, and what was outside of that picture is always drawn.
 */
import * as pc from 'playcanvas';
import { easy } from '../shared/easy.ts';
import { riseAt } from '../shared/rise.ts';
import { Kernel } from './gpu.ts';

const W = 64, H = 32, SKY = 1e9;
/** Notes on their way at once; frames after which one is too old; metres after which it is; turn after which the edge of its picture no longer counts as the edge of what can be seen. */ const AWAY = 3, OLD = 14, FAR = 5, TURNED = 0.012;
/** The land under a house is not flat, and houses stand level: metres of room above and below. */ const ROOM = 3;
const CODE = `
var halfN: texture_2d<f32>;
var<storage, read_write> fields: array<f32>;
@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= ${W}u || id.y >= ${H}u) { return; }
  let size = textureDimensions(halfN); let a = id.xy * size / vec2u(${W}u, ${H}u); let b = max((id.xy + 1u) * size / vec2u(${W}u, ${H}u), a + 1u); var far = 0.0;
  for (var y = a.y; y < b.y; y++) { for (var x = a.x; x < b.x; x++) { let z = textureLoad(halfN, vec2u(x, y), 0).z; far = max(far, select(z, ${SKY.toExponential()}, z < 0.0)); } }
  fields[id.y * ${W}u + id.x] = far;
}`;

/** Lower and upper corner on the picture's side of the land: x0, y0, z0, x1, y1, z1. */
export type Box = Float32Array;
export function boxOf(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Box {
  let lo = Infinity, hi = -Infinity; for (const x of [x0, (x0 + x1) / 2, x1]) for (const z of [z0, (z0 + z1) / 2, z1]) { const h = riseAt(x, z); if (h < lo) lo = h; if (h > hi) hi = h; }
  return new Float32Array([x0, y0 + lo - ROOM, z0, x1, y1 + hi + ROOM, z1]);
}

interface Note { fields: Float32Array; vp: Float32Array; x: number; y: number; z: number; fx: number; fy: number; fz: number; frame: number }
export class Veil {
  on = easy(); private readonly kernel: Kernel; private readonly buf: pc.StorageBuffer; private note: Note | null = null; private away = 0; private frame = 0;
  private readonly at = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 0, vp: new Float32Array(16) }; private usable = false; private turned = false; private grow = 1;
  /** How many boxes were asked for and hidden in this frame. */ asked = 0; hidden = 0;
  constructor(device: pc.GraphicsDevice) { this.buf = new pc.StorageBuffer(device, W * H * 4, pc.BUFFERUSAGE_COPY_SRC | pc.BUFFERUSAGE_COPY_DST); this.kernel = new Kernel(device, 'Veil', CODE); this.kernel.set({ fields: this.buf }).groups(W / 8, H / 8); }

  /** Once per frame before anything is culled: where the eye is, `vp` without the jitter. */
  look(vp: Float32Array, x: number, y: number, z: number, fx: number, fy: number, fz: number, open: boolean): void {
    this.frame++; this.asked = this.hidden = 0; const a = this.at; a.vp.set(vp); a.x = x; a.y = y; a.z = z; a.fx = fx; a.fy = fy; a.fz = fz; const n = this.note; this.usable = false; if (!n || !this.on || !open) return;
    const gone = Math.hypot(x - n.x, y - n.y, z - n.z); if (gone > FAR || this.frame - n.frame > OLD) return; this.usable = true; this.turned = Math.hypot(fx - n.fx, fy - n.fy, fz - n.fz) > TURNED; this.grow = 1 + Math.min(6, Math.ceil(gone * 2.5));
  }
  /** Notes the distances in this frame, behind the pass that writes `halfN`. The copy has to go in with the same frame. */
  pass(device: pc.GraphicsDevice, halfN: () => pc.Texture | null): pc.FramePass {
    const p = new pc.FramePass(device); p.name = 'Veil'; p.execute = () => { const t = halfN(); if (!t || !this.on || this.away >= AWAY) return; this.kernel.set({ halfN: t }); device.computeDispatch([this.kernel.compute], 'Veil'); this.fetch(); }; return p;
  }
  private fetch(): void {
    this.away++; const a = this.at, n: Note = { fields: new Float32Array(W * H), vp: a.vp.slice(), x: a.x, y: a.y, z: a.z, fx: a.fx, fy: a.fy, fz: a.fz, frame: this.frame };
    (this.buf.read(0, W * H * 4, n.fields as never, false) as Promise<Float32Array>).then(() => { if (!this.note || n.frame > this.note.frame) this.note = n; }, () => {}).finally(() => { this.away--; });
  }
  /** Whether nothing of this can be seen. In doubt it can. */
  hides(b: Box): boolean {
    if (!this.usable) return false; this.asked++; const n = this.note!, m = n.vp; let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, near = Infinity;
    for (let k = 0; k < 8; k++) { const x = b[k & 1 ? 3 : 0]!, y = b[k & 2 ? 4 : 1]!, z = b[k & 4 ? 5 : 2]!, w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!; if (w < 1) return false; const u = (m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) / w, v = (m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) / w; if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v; if (w < near) near = w; }
    if (this.turned && (x0 < -1 || x1 > 1 || y0 < -1 || y1 > 1)) return false; const g = this.grow;
    const a = Math.max(0, Math.floor((x0 * 0.5 + 0.5) * W) - g), e = Math.min(W - 1, Math.floor((x1 * 0.5 + 0.5) * W) + g), c = Math.max(0, Math.floor((0.5 - y1 * 0.5) * H) - g), d = Math.min(H - 1, Math.floor((0.5 - y0 * 0.5) * H) + g); if (a > e || c > d) return false;
    const lim = near - 1.5 - near * 0.01, f = n.fields; for (let y = c; y <= d; y++) for (let x = a, i = y * W + a; x <= e; x++, i++) if (f[i]! > lim) return false; this.hidden++; return true;
  }
  /** From now on this is only drawn where it can be seen. */
  over(mi: pc.MeshInstance): void {
    if (!this.on) return; let box: Box | null = null; mi.cull = true;
    mi.isVisibleFunc = ((cam: { frustum: pc.Frustum }) => { const q = mi.aabb; if (!cam.frustum.containsAabb(q)) return false; if (!box) { const p = q.getMin(), r = q.getMax(); box = boxOf(p.x, p.y, p.z, r.x, r.y, r.z); } return !this.hides(box); }) as never;
  }
}
