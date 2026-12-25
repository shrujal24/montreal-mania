/**
 * Streetcar and railway lines. The file holds loose track pieces whose direction means nothing and which stop or curve
 * away at every switch. Here they become ROUTES: continuous lines, one point per metre, in the direction of travel.
 * Traffic keeps right, so the opposite track always lies to the left; that settles which way each track is used.
 */
import type { StreetsFile } from '../shared/city-types.ts';
import { WAYS_END } from '../shared/geo-ref.ts';
import { RAIL_H, diveAt } from '../shared/rail.ts';
import { DOWNTOWN, RAIL_FINE } from '../shared/sheets.ts';
import { FAR_IN, FAR_NORTH, FAR_OUT, LINES, type RailLine, type RailRoute } from './rail-lines.ts';
import { Guide, SERVICES, mendTracks } from './services.ts';
import { boundsOf, hypot, polyLength, relax, resample, smooth, within, wrap } from './util.ts';

export interface Route {
  /** One point per metre. */ x: Float32Array; z: Float32Array; n: number;
  /** Ends at the edge of the world (true) or somewhere in the open, e.g. a tunnel portal. */ rimStart: boolean; rimEnd: boolean;
  /** Share of forks at which it goes straight on; side branches run less often. */ weight: number;
  /** Stops: arc length of the front bumper, dwell happens there. */ stops: number[];
  /** Number of the service; '' for trains. */ line: string;
  /** What the display says from which metre on: whoever turns round in a loop has another destination afterwards. */ signs: { from: number; to: string }[];
}

const NEAR = 0.55, LOOK = 14;
interface Hit { t: number; i: number; dir: number; d: number }

/** Uniform grid over all track points. */
class TrackIndex {
  readonly line: Float64Array[]; /** Cache for deadEnd(). */ readonly ends = new Map<number, boolean>();
  /** Cells of 4 m: where the points of each start, then their tracks and positions. */ private readonly start: Int32Array; private readonly ofT: Int32Array; private readonly ofI: Int32Array;
  private readonly c0: number; private readonly r0: number; private readonly nc: number; private readonly nr: number;
  constructor(lines: number[][]) {
    this.line = lines.map((l) => Float64Array.from(resample(l, 1)));
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, n = 0; for (const l of this.line) { const b = boundsOf(l); x0 = Math.min(x0, b[0]); z0 = Math.min(z0, b[1]); x1 = Math.max(x1, b[2]); z1 = Math.max(z1, b[3]); n += l.length / 2; }
    this.c0 = Math.floor(x0 / 4); this.r0 = Math.floor(z0 / 4); this.nc = Math.floor(x1 / 4) - this.c0 + 1; this.nr = Math.floor(z1 / 4) - this.r0 + 1;
    const start = (this.start = new Int32Array(this.nc * this.nr + 1)), cell = (l: Float64Array, i: number) => (Math.floor(l[i * 2 + 1]! / 4) - this.r0) * this.nc + Math.floor(l[i * 2]! / 4) - this.c0; this.ofT = new Int32Array(n); this.ofI = new Int32Array(n);
    for (const l of this.line) for (let i = 0; i < l.length / 2; i++) { const k = cell(l, i) + 1; start[k] = start[k]! + 1; } for (let k = 1; k < start.length; k++) start[k] = start[k]! + start[k - 1]!;
    const at = start.slice(); this.line.forEach((l, t) => { for (let i = 0; i < l.length / 2; i++) { const k = cell(l, i), o = at[k]!; at[k] = o + 1; this.ofT[o] = t; this.ofI[o] = i; } });
  }
  len(t: number): number { return this.line[t]!.length / 2; }
  /** Direction of track t at point i when travelling with sign dir, measured over a few metres. */
  yaw(t: number, i: number, dir: number, span = 2): number { const l = this.line[t]!, n = l.length / 2, a = Math.max(0, Math.min(n - 1, i - dir)), b = Math.max(0, Math.min(n - 1, i + dir * span)); return Math.atan2(l[b * 2]! - l[a * 2]!, l[b * 2 + 1]! - l[a * 2 + 1]!); }
  /** Nearest point of every track within r. */
  around(x: number, z: number, r: number): Hit[] {
    const best: Hit[] = [], { start, ofT, ofI, nc, nr } = this, cx = Math.floor(x / 4) - this.c0, cz = Math.floor(z / 4) - this.r0, q = Math.ceil(r / 4);
    for (let a = Math.max(0, cx - q); a <= Math.min(nc - 1, cx + q); a++) for (let b = Math.max(0, cz - q); b <= Math.min(nr - 1, cz + q); b++) for (let k = start[b * nc + a]!, e = start[b * nc + a + 1]!; k < e; k++) {
      const t = ofT[k]!, i = ofI[k]!, l = this.line[t]!, d = hypot(l[i * 2]! - x, l[i * 2 + 1]! - z); if (d > r) continue;
      let h: Hit | undefined; for (const o of best) if (o.t === t) { h = o; break; } if (!h) best.push({ t, i, dir: 0, d }); else if (d < h.d) { h.i = i; h.d = d; }
    }
    return best;
  }
}

/** Does track t, followed in direction dir, simply stop somewhere in the open? */
function deadEnd(ix: TrackIndex, t: number, dir: number, rim: (x: number, z: number) => boolean): boolean {
  const k = t * 2 + (dir > 0 ? 1 : 0), known = ix.ends.get(k); if (known !== undefined) return known;
  const v = stopsShort(ix, t, dir, rim); ix.ends.set(k, v); return v;
}
function stopsShort(ix: TrackIndex, t: number, dir: number, rim: (x: number, z: number) => boolean): boolean {
  const l = ix.line[t]!, e = dir > 0 ? ix.len(t) - 1 : 0, x = l[e * 2]!, z = l[e * 2 + 1]!, yaw = ix.yaw(t, e - dir * 3, dir);
  return !rim(x, z) && !ix.around(x, z, 1.6).some((h) => { if (h.t === t) return false; const f = Math.cos(ix.yaw(h.t, h.i, 1) - yaw); if (Math.abs(f) < 0.9) return false; return (f > 0 ? ix.len(h.t) - 1 - h.i : h.i) > 7; });
}
/** Side of the neighbouring parallel track at a point: 1 left, -1 right, 0 none or both. */
function mateSide(ix: TrackIndex, t: number, i: number, dir: number): number {
  const l = ix.line[t]!, k = Math.max(0, Math.min(ix.len(t) - 1, i)), x = l[k * 2]!, z = l[k * 2 + 1]!, yaw = ix.yaw(t, k, dir), dx = Math.sin(yaw), dz = Math.cos(yaw); let s = 0;
  for (const h of ix.around(x, z, 5.4)) { if (h.t === t || h.d < 2.3 || Math.abs(Math.cos(ix.yaw(h.t, h.i, 1) - yaw)) < 0.96) continue; s += -(ix.line[h.t]![h.i * 2]! - x) * dz + (ix.line[h.t]![h.i * 2 + 1]! - z) * dx > 0 ? -1 : 1; }
  return Math.sign(s);
}

/** Follow the tracks from the end of piece t0; at a fork take the straightest branch, or the `branch`-th at a forced one, or the one that leads where the `guide` wants to go. */
function walk(ix: TrackIndex, t0: number, i0: number, dir0: number, branch: number, rim: (x: number, z: number) => boolean, right = true, guide?: Guide): { pts: number[]; forks: number } {
  let t = t0, i = i0, dir = dir0, forks = 0, ox = 0, oz = 0, fade = 1e9, x = ix.line[t]![i * 2]!, z = ix.line[t]![i * 2 + 1]!; const pts = [x, z];
  for (let guard = 0; guard < 16000; guard++) {
    const yaw = ix.yaw(t, i, dir), left = dir > 0 ? ix.len(t) - 1 - i : i;
    if (guard % 2 === 0 || left < 3) {
      const own = left < 55 && left >= 6 && deadEnd(ix, t, dir, rim) ? 1.1 : left >= 6 ? Math.abs(wrap(ix.yaw(t, i, dir, Math.min(LOOK, left)) - yaw)) : 9; let best: Hit | null = null, bd = own - 0.045; const turns: { h: Hit; w: number }[] = [];
      for (const h of ix.around(ix.line[t]![i * 2]!, ix.line[t]![i * 2 + 1]!, left < 3 ? 1.3 : NEAR)) {
        if (h.t === t) continue;
        const fwd = Math.cos(ix.yaw(h.t, h.i, 1) - yaw); if (Math.abs(fwd) < 0.955) continue;
        h.dir = fwd > 0 ? 1 : -1; const rem = h.dir > 0 ? ix.len(h.t) - 1 - h.i : h.i; if (rem < 7 || (rem < 55 && deadEnd(ix, h.t, h.dir, rim))) continue;
        const w = wrap(ix.yaw(h.t, h.i, h.dir, Math.min(LOOK, rem)) - yaw); turns.push({ h, w });
        if (Math.abs(w) < bd) { bd = Math.abs(w); best = h; }
      }
      // a service that turns off here, or must not
      let told = false;
      if (guide) {
        guide.pass(ix.line[t]![i * 2]!, ix.line[t]![i * 2 + 1]!, yaw, pts.length / 2 - 1);
        // first whatever reaches the next street, then whatever stays on this one
        if (turns.length || own > 0.07) for (const [k, near, far] of guide.next ? [[guide.at + 1, 0, 140], [guide.at, 48, 72]] as const : [[guide.at, 48, 72]] as const) {
          if (k < 0 || told) continue; if (own < 9 && guide.leads(ix, k, t, i, dir, near, far)) { best = null; told = true; continue; }
          let least = 9; for (const c of turns) if (Math.abs(c.w) < least && guide.leads(ix, k, c.h.t, c.h.i, c.h.dir, near, far)) { least = Math.abs(c.w); best = c.h; told = true; }
        }
      }
      // the survey leaves gaps where tracks cross: is there a track ahead on the far side of the junction?
      if (!told && Math.min(own, bd) > 0.07) {
        const hx = Math.sin(yaw), hz = Math.cos(yaw), px = ix.line[t]![i * 2]!, pz = ix.line[t]![i * 2 + 1]!, tried = new Set<number>(); let jump: Hit | null = null, cost = 1e9;
        for (let d = 4; d <= 46; d += 2) for (const h of ix.around(px + hx * d, pz + hz * d, 1 + d * 0.085)) {
          if (h.t === t && Math.abs(h.i - i) < 60) continue;
          const fwd = Math.cos(ix.yaw(h.t, h.i, 1) - yaw); if (Math.abs(fwd) < 0.99) continue;
          h.dir = fwd > 0 ? 1 : -1; const rem = h.dir > 0 ? ix.len(h.t) - 1 - h.i : h.i, key = h.t * 2 + (h.dir > 0 ? 1 : 0);
          if (rem < 14 || (rem < 45 && h.d > 0.6) || tried.has(key) || Math.abs(wrap(ix.yaw(h.t, h.i, h.dir, 24) - yaw)) > 0.12) continue;
          tried.add(key);
          const mate = mateSide(ix, h.t, h.i + h.dir * Math.min(14, rem >> 1), h.dir) * (right ? 1 : -1); if (mate < 0) continue; // that is the track of the other direction
          const c = d * 0.05 + h.d + (mate ? 0 : 2); if (c < cost) { cost = c; jump = h; }
        }
        if (jump) {
          const tx = ix.line[jump.t]![jump.i * 2]!, tz = ix.line[jump.t]![jump.i * 2 + 1]!, y2 = ix.yaw(jump.t, jump.i, jump.dir), D = hypot(tx - px, tz - pz), m = Math.max(1, Math.round(D));
          for (let k = 1; k < m; k++) { const u = k / m, r = 1 - u, c0 = r * r * (1 + 2 * u), c1 = r * r * u * D, c2 = u * u * (3 - 2 * u), c3 = -u * u * r * D; pts.push(px * c0 + hx * c1 + tx * c2 + Math.sin(y2) * c3, pz * c0 + hz * c1 + tz * c2 + Math.cos(y2) * c3); }
          t = jump.t; i = jump.i; dir = jump.dir; ox = oz = 0; fade = 1e9; pts.push(tx, tz); continue;
        }
      }
      // nothing goes straight on: a real choice between curves
      if (!told && Math.min(own, bd) > 0.3 && turns.length) { const all = turns.filter((q) => Math.abs(q.w) < 1.4); if (own < 1.4) all.push({ h: { t, i, dir, d: 0 }, w: wrap(ix.yaw(t, i, dir, Math.min(LOOK, left)) - yaw) }); all.sort((a, b) => a.w - b.w); const sides = all.filter((q, k) => k === 0 || q.w - all[k - 1]!.w > 0.25); if (sides.length > 1) { forks++; best = sides[branch % sides.length]!.h; } }
      if (best && (best.t !== t || best.dir !== dir)) { ox = pts[pts.length - 2]! - ix.line[best.t]![best.i * 2]!; oz = pts[pts.length - 1]! - ix.line[best.t]![best.i * 2 + 1]!; fade = 0; t = best.t; i = best.i; dir = best.dir; }
      else if (left < 1) break;
    }
    i += dir; if (i < 0 || i >= ix.len(t)) break;
    fade++; const f = fade < 12 ? 1 - smooth(0, 12, fade) : 0; x = ix.line[t]![i * 2]! + ox * f; z = ix.line[t]![i * 2 + 1]! + oz * f;
    pts.push(x, z);
  }
  return { pts, forks };
}

/** Does the opposite track lie on the left all the way, as it must? */
function keepsRight(ix: TrackIndex, p: number[]): boolean {
  let l = 0, r = 0, n = 0;
  for (let i = 10; i < p.length / 2 - 10; i += 12) {
    n++; const x = p[i * 2]!, z = p[i * 2 + 1]!, dx = p[i * 2 + 4]! - p[i * 2 - 4]!, dz = p[i * 2 + 5]! - p[i * 2 - 3]!, m = hypot(dx, dz) || 1; let bl = false, br = false;
    for (const h of ix.around(x, z, 5.4)) { if (h.d < 2.3 || Math.abs(Math.cos(ix.yaw(h.t, h.i, 1) - Math.atan2(dx, dz))) < 0.95) continue; const o = (-(ix.line[h.t]![h.i * 2]! - x) * dz + (ix.line[h.t]![h.i * 2 + 1]! - z) * dx) / m; if (o > 0) br = true; else bl = true; }
    if (bl && !br) l++; else if (br && !bl) r++;
  }
  return l > n * 0.3 && r <= Math.max(1, n * 0.05);
}
/** Corners taken: places where the heading swings by more than 60° within 35 m. */
function corners(p: number[]): number {
  let c = 0;
  for (let i = 0; i + 35 < p.length / 2; i += 4) { const y = (k: number) => Math.atan2(p[k * 2 + 6]! - p[k * 2]!, p[k * 2 + 7]! - p[k * 2 + 1]!); if (i + 38 < p.length / 2 && Math.abs(wrap(y(i + 35) - y(i))) > 1.05) { c++; i += 40; } }
  return c;
}

/** The services of the TTC (services.ts), then whatever else runs right through the area over tracks that none of them uses. */
export function tramRoutes(s: StreetsFile): Route[] {
  if (!s.tram.length) return [];
  const ix = new TrackIndex([...s.tram, ...mendTracks(s)].filter((l) => l.length >= 4 && polyLength(l) > 4)), out: Route[] = [];
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const e of s.edges) if (!e.elev && e.cls !== 'pedestrian') { const b = boundsOf(e.pts); x0 = Math.min(x0, b[0]); z0 = Math.min(z0, b[1]); x1 = Math.max(x1, b[2]); z1 = Math.max(z1, b[3]); }
  const rim = (x: number, z: number) => x < x0 + 14 || x > x1 - 14 || z < z0 + 14 || z > z1 - 14;
  const own = s.edges.filter((e) => e.cls === 'pedestrian' && e.tram).map((e) => e.pts), halts = s.stops.filter((q) => q.kind === 'streetcar');
  /** An end in the open is a tunnel portal if the track has its own right of way there; otherwise the survey just stops. */
  const portal = (x: number, z: number) => own.some((e) => within(e, x, z, 7));
  /** Points of the lines laid so far and whose they are, in cells of 2 m. */
  const laid = new Map<number, number[]>(), cell = (x: number, z: number) => Math.floor(x / 2) * 65536 + Math.floor(z / 2);
  const known = (x: number, z: number): number => { for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const c = laid.get(cell(x + a * 2, z + b * 2)); if (c) for (let k = 0; k < c.length; k += 3) if (hypot(c[k]! - x, c[k + 1]! - z) < 1) return c[k + 2]!; } return -1; };
  const lay = (p: number[], line: string, signs: Route['signs'], weight: (fresh: number) => number): void => {
    // stops stand to the right of the track they serve
    const n = p.length / 2, stops: number[] = []; let fresh = 0;
    for (const h of halts) { let b = 0, d = 81; for (let k = 0; k < n; k++) { const q = (p[k * 2]! - h.x) ** 2 + (p[k * 2 + 1]! - h.z) ** 2; if (q < d) { d = q; b = k; } } if (d > 80 || b < 2 || b > n - 3) continue; const dx = p[b * 2 + 2]! - p[b * 2 - 2]!, dz = p[b * 2 + 3]! - p[b * 2 - 1]!, o = (-(h.x - p[b * 2]!) * dz + (h.z - p[b * 2 + 1]!) * dx) / (hypot(dx, dz) || 1); if (o < 1 || o > 8.8) continue; stops.push(b); if (known(p[b * 2]!, p[b * 2 + 1]!) < 0) fresh++; }
    stops.sort((q, w) => q - w);
    const q = relax(p, 3), r: Route = { x: new Float32Array(n), z: new Float32Array(n), n, rimStart: rim(p[0]!, p[1]!), rimEnd: rim(p[n * 2 - 2]!, p[n * 2 - 1]!), weight: weight(fresh), stops, line, signs };
    for (let k = 0; k < n; k++) { r.x[k] = q[k * 2]!; r.z[k] = q[k * 2 + 1]!; const c = cell(q[k * 2]!, q[k * 2 + 1]!), l = laid.get(c); if (l) l.push(q[k * 2]!, q[k * 2 + 1]!, out.length); else laid.set(c, [q[k * 2]!, q[k * 2 + 1]!, out.length]); }
    out.push(r);
  };
  // 1. the lines of the plan, from the edge of the map or the tunnel to the edge or the tunnel
  for (const v of SERVICES) {
    if (!new Guide(s, v.legs).known) continue; let best: number[] | null = null, signs: Route['signs'] = [];
    ix.line.forEach((l, t) => { for (const dir of [1, -1]) {
      const i = dir > 0 ? 0 : l.length / 2 - 1, x = l[i * 2]!, z = l[i * 2 + 1]!; if (!rim(x, z) && !(portal(x, z) && deadEnd(ix, t, -dir, rim))) continue;
      const g = new Guide(s, v.legs); if (![0, 6, 12].some((d) => { const j = i + dir * Math.min(d, ix.len(t) - 1); return g.on(0, l[j * 2]!, l[j * 2 + 1]!, ix.yaw(t, j, dir)); })) continue;
      const p = walk(ix, t, i, dir, 0, rim, true, g).pts, n = p.length; if (g.next || n < 640 || (best && best.length >= n) || !(rim(p[n - 2]!, p[n - 1]!) || portal(p[n - 2]!, p[n - 1]!)) || !keepsRight(ix, p)) continue;
      best = p; signs = [{ from: 0, to: v.to }]; if (v.back !== undefined) signs.push({ from: Math.round((g.to[v.turn!]! + g.from[v.turn! + 1]!) / 2), to: v.back });
    } });
    if (best) lay(best, v.no, signs, () => v.share);
  }
  // 2. starts of the others: every end that does not run into another piece; from an end in the open the line is followed back as well
  const found: { p: number[]; forced: number; turns: number }[] = [];
  ix.line.forEach((l, t) => { for (const dir of [1, -1]) {
    const i = dir > 0 ? 0 : l.length / 2 - 1, x = l[i * 2]!, z = l[i * 2 + 1]!, atRim = rim(x, z);
    if (!atRim && (ix.len(t) < 60 || !deadEnd(ix, t, -dir, rim))) continue;
    for (let b = 0; b < 2; b++) {
      const w = walk(ix, t, i, dir, b, rim); if (b > 0 && !w.forks) break;
      for (let c = 0; c < 2; c++) {
        let p = w.pts, forced = w.forks;
        if (!atRim) {
          const back = walk(ix, t, Math.min(ix.len(t) - 1, Math.max(0, i + dir * 8)), -dir, c, rim, false); if (c > 0 && !back.forks) break;
          if (back.pts.length > 60) { const q: number[] = []; for (let k = back.pts.length - 2; k >= 0; k -= 2) q.push(back.pts[k]!, back.pts[k + 1]!); p = [...q, ...w.pts.slice(18)]; forced += back.forks; }
        } else if (c > 0) break;
        if (p.length < 640 || !keepsRight(ix, p)) continue;
        found.push({ p, forced, turns: corners(p) });
      }
      // the same line seen from its far end: whoever leaves the area here, where did they come from?
      const back = walk(ix, t, i, dir, b, rim, false).pts, q: number[] = []; for (let k = back.length - 2; k >= 0; k -= 2) q.push(back[k]!, back[k + 1]!);
      if (q.length >= 640 && keepsRight(ix, q)) found.push({ p: q, forced: w.forks, turns: corners(q) });
    }
  } });
  found.sort((a, b) => (a.turns - a.forced) - (b.turns - b.forced) || b.p.length - a.p.length);
  for (const { p, forced, turns } of found) {
    const extra = turns - forced, n = p.length / 2, a = rim(p[0]!, p[1]!), b = rim(p[n * 2 - 2]!, p[n * 2 - 1]!); if (extra > 1 || (!a && !b)) continue;
    if ((!a && !portal(p[0]!, p[1]!)) || (!b && !portal(p[n * 2 - 2]!, p[n * 2 - 1]!))) continue;
    // nothing new compared with a better line?
    const like = new Map<number, number>(); let old = 0, m = 0; for (let k = 5; k < n; k += 20) { m++; const o = known(p[k * 2]!, p[k * 2 + 1]!); if (o >= 0) { old++; like.set(o, (like.get(o) ?? 0) + 1); } }
    if (old > m * 0.9) continue;
    // a detour or a short turn of the line it shares most of its way with: it goes where that one goes, or to the street at its own end
    let kin: Route | null = null, most = 0; for (const [o, c] of like) if (c > most) { most = c; kin = out[o]!; }
    const x = p[n * 2 - 2]!, z = p[n * 2 - 1]!, same = kin && hypot(kin.x[kin.n - 1]! - x, kin.z[kin.n - 1]! - z) < 5, end = s.edges.find((e) => e.tram && e.name && within(e.pts, x, z, 8))?.name ?? 'Short Turn';
    lay(p, kin?.line ?? '', [{ from: 0, to: same ? kin!.signs.at(-1)!.to : end.replace(/ (Street|Avenue|Road)( West| East)?$/, '') }], (fresh) => (extra <= 0 || fresh >= 4 ? 1 : 0.15));
  }
  return out;
}

/** As `relax`, for long lines. */
function even(p: ArrayLike<number>, passes: number): Float64Array {
  let a = Float64Array.from(p), b = a.slice(); const n = a.length - 2; for (let k = 0; k < passes; k++) { for (let i = 2; i < n; i++) b[i] = a[i]! * 0.5 + (a[i - 2]! + a[i + 2]!) * 0.25; const c = a; a = b; b = c; } return a;
}
/**
 * The way of every railway line of LINES over the tracks of the map, one point per metre. Trains change tracks only where two of them share a point and meet at a flat angle, that is at switches.
 * Empty on maps without a railway of ours. `s.rail` has to hold the tracks through the tunnel in one piece, see throughRails.
 */
export function railRoutes(s: StreetsFile): RailRoute[] {
  if (!DOWNTOWN || !s.rail.length) return [];
  const L = s.rail, off: number[] = []; let N = 0; for (const l of L) { off.push(N); N += l.length / 2; }
  const x = new Float64Array(N), z = new Float64Array(N), own = new Int32Array(N), seat = new Map<number, number>(), mates: number[][] = []; let n = 0;
  L.forEach((l, i) => { for (let k = 0; k < l.length; k += 2, n++) { x[n] = l[k]!; z[n] = l[k + 1]!; own[n] = i; const key = Math.round(x[n]! * 20) * 2 ** 20 + Math.round(z[n]! * 20), o = seat.get(key); mates.push([]); if (o === undefined) seat.set(key, n); else { for (const m of [o, ...mates[o]!]) { mates[m]!.push(n); mates[n]!.push(m); } } } });
  const deep = L.map((l) => (s.low ?? []).some((q) => { for (let k = 0; k < l.length; k += 2) if (l[k] === q[2] && l[k + 1] === q[3]) return true; return false; })), last = (i: number): number => off[i]! + L[i]!.length / 2 - 1;
  /** Direction of a track over the 9 m before (back) or after point p, going up (1) or down (-1) in its list. */
  const heading = (p: number, d: number, back: boolean): number => { const e = back ? -d : d, i = own[p]!, a = off[i]!, b = last(i); let q = p, run = 0; while (run < 9 && q + e >= a && q + e <= b) { run += hypot(x[q + e]! - x[q]!, z[q + e]! - z[q]!); q += e; } return q === p ? NaN : back ? Math.atan2(x[p]! - x[q]!, z[p]! - z[q]!) : Math.atan2(x[q]! - x[p]!, z[q]! - z[p]!); };
  const find = (via: RailLine['via']): { pts: number[]; low: Uint8Array } | null => {
    // state = point * 2 + direction in its list; the cost is the way, a little for every switch, and a lot for being on the wrong track where the line has a given one
    const cost = new Float64Array(N * 2).fill(Infinity), from = new Int32Array(N * 2).fill(-1), done = new Uint8Array(N * 2), heap: [number, number][] = [], east = via[via.length - 1]![0] > via[0]![0] ? 1 : -1;
    const push = (c: number, q: number, f: number): void => { if (c >= cost[q]!) return; cost[q] = c; from[q] = f; let i = heap.push([c, q]) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p]![0] <= heap[i]![0]) break; [heap[p], heap[i]] = [heap[i]!, heap[p]!]; i = p; } };
    const pop = (): [number, number] => { const t = heap[0]!, e = heap.pop()!; if (heap.length) { heap[0] = e; let i = 0; for (;;) { let m = i; for (const k of [i * 2 + 1, i * 2 + 2]) if (k < heap.length && heap[k]![0] < heap[m]![0]) m = k; if (m === i) break; [heap[m], heap[i]] = [heap[i]!, heap[m]!]; i = m; } } return t; };
    const first = via[0]!, end = via[via.length - 1]!, rim = Math.abs(first[0]) > 1000;
    for (let i = 0; i < L.length; i++) for (const p of rim ? [off[i]!, last(i)] : Array.from({ length: L[i]!.length / 2 }, (_, k) => off[i]! + k)) for (const d of [1, -1]) { const q = p + d; if (q < off[i]! || q > last(i) || (x[q]! - x[p]!) * east <= 0) continue; if (rim ? Math.abs(x[p]! - (east > 0 ? WAYS_END.west : WAYS_END.east)) < 1 : Math.abs(x[p]! - first[0]) < 60 && Math.abs(z[p]! - first[1]) < 1.7) push(0, p * 2 + (d > 0 ? 1 : 0), -1); }
    let goal = -1; const out = Math.abs(end[0]) > 1000 ? (east > 0 ? WAYS_END.east - 1 : -WAYS_END.west - 1) : end[0] * east;
    while (heap.length) {
      const [c, q] = pop(); if (done[q]) continue; done[q] = 1; const p = q >> 1, d = q & 1 ? 1 : -1, i = own[p]!; if (x[p]! * east >= out) { goal = q; break; }
      const r = p + d; if (r >= off[i]! && r <= last(i)) { let w = hypot(x[r]! - x[p]!, z[r]! - z[p]!); for (const [vx, vz] of via) if ((x[p]! < vx) !== (x[r]! < vx) && Math.abs(z[p]! + ((z[r]! - z[p]!) * (vx - x[p]!)) / (x[r]! - x[p]!) - vz) > 2) w += 1e4; push(c + w, r * 2 + (q & 1), q); }
      if (!mates[p]!.length) continue; const h = heading(p, d, true); for (const o of mates[p]!) for (const e of [1, -1]) { const g = heading(o, e, false), w = Number.isNaN(h) ? 0 : Math.abs(wrap(g - h)); if (Number.isNaN(g) || w > 0.2) continue; push(c + 8 + w * 300, o * 2 + (e > 0 ? 1 : 0), q); }
    }
    if (goal < 0 || cost[goal]! > 1e4) return null; const way: number[] = []; for (let q = goal; q >= 0; q = from[q]!) way.push(q >> 1); way.reverse();
    const line: number[] = [], under: number[] = []; for (const p of way) { const m = line.length; if (m && hypot(line[m - 2]! - x[p]!, line[m - 1]! - z[p]!) < 0.06) continue; line.push(x[p]!, z[p]!); under.push(deep[own[p]!] ? 1 : 0); }
    const pts = resample(line, 1), low = new Uint8Array(pts.length / 2); let run = 0; for (let k = 1; k < under.length; k++) { const len = hypot(line[k * 2]! - line[k * 2 - 2]!, line[k * 2 + 1]! - line[k * 2 - 1]!); if (under[k] && under[k - 1]) low.fill(1, Math.floor(run), Math.ceil(run + len) + 1); run += len; } return { pts, low };
  };
  const out: RailRoute[] = [], shore = [FAR_OUT, FAR_IN].map((F) => { const flat: number[] = [], run = [0]; for (let i = 0; i < F.length; i += 3) { flat.push(F[i]!, F[i + 1]!); if (i) run.push(run[run.length - 1]! + hypot(F[i]! - F[i - 3]!, F[i + 1]! - F[i - 2]!)); } return { F, run, f: even(resample(flat, 1), 60) }; });
  LINES.forEach((line, q) => {
    const way = find(line.via); if (!way) { console.warn(`no way over the tracks for ${line.name} (${q})`); return; }
    // beyond the map it goes on along the shore; the two ends are up to half a metre apart, which is evened out over 60 m
    let p: number[] = way.pts; const m = p.length / 2, up: number[] = Array.from({ length: m }, (_, i) => (way.low[i] ? -diveAt(p[i * 2]!) : 0));
    if (line.far) {
      const away = line.via[line.via.length - 1]![0] > 1000, { F, run, f: g } = shore[away ? 0 : 1]!, f = g.slice(), e = away ? m - 1 : 0, dz = p[e * 2 + 1]! - f[1]!, y: number[] = []; for (let i = 0, k = 0; i < f.length; i += 2) { const s1 = (i / 2 / (f.length / 2 - 1)) * run[run.length - 1]!; while (k < run.length - 2 && run[k + 1]! < s1) k++; y.push(F[k * 3 + 2]! + (F[k * 3 + 5]! - F[k * 3 + 2]!) * Math.min(1, (s1 - run[k]!) / (run[k + 1]! - run[k]! || 1)) - RAIL_H); f[i + 1]! += dz * (1 - smooth(0, 60, i / 2)); }
      if (away) { p = [...p.slice(0, -2), ...f]; up.pop(); up.push(...y); } else { const b: number[] = []; for (let i = f.length - 2; i > 0; i -= 2) b.push(f[i]!, f[i + 1]!); p = [...b, ...p]; up.unshift(...y.slice(1).reverse()); }
    }
    if (RAIL_FINE) for (const last of [false, true]) { // the same in the north-west, where the height is that of `farBed`
      const e = last ? p.length - 2 : 0, f = FAR_NORTH.find((q) => hypot(q[0]! - p[e]!, q[1]! - p[e + 1]!) < 1.5); if (!f) continue; const g = resample(f.slice(), 1), k = g.length / 2 - 1;
      if (last) { p = [...p, ...g.slice(2)]; for (let i = 0; i < k; i++) up.push(0); } else { const b: number[] = []; for (let i = g.length - 2; i > 0; i -= 2) b.push(g[i]!, g[i + 1]!); p = [...b, ...p]; up.unshift(...b.slice(k).fill(0)); }
    }
    const o = even(p, 30), n = o.length / 2, r: RailRoute = { x: new Float32Array(n), z: new Float32Array(n), n, rimStart: line.group !== 'airportOut', rimEnd: line.group !== 'airportIn', weight: 1, stops: [], line: '', signs: [], way: q, up: Float32Array.from(up), near: [], holds: [] };
    for (let k = 0; k < n; k++) { r.x[k] = o[k * 2]!; r.z[k] = o[k * 2 + 1]!; } const east = r.x[n - 1]! > r.x[0]!;
    for (const [hx, kind] of line.holds) { let k = 0; while (k < n - 1 && (east ? r.x[k]! < hx : r.x[k]! > hx)) k++; r.holds.push({ s: k, kind }); } out.push(r);
  });
  // where two routes come so close that trains on them would touch
  const cells = new Map<number, number[]>(), T = 3.5; out.forEach((r, q) => { for (let i = 0; i < r.n; i += 2) { const c = (Math.floor(r.x[i]! / 4) + 5000) * 20000 + Math.floor(r.z[i]! / 4) + 5000, l = cells.get(c); if (l) l.push(q, i); else cells.set(c, [q, i]); } });
  for (const r of out) {
    const m = Math.ceil(r.n / 4), near = (r.near = out.map(() => new Int16Array(m).fill(-1))), bd = new Float32Array(out.length);
    for (let k = 0; k < m; k++) { bd.fill(T * T); const i = k * 4, px = r.x[i]!, pz = r.z[i]!, a = Math.floor(px / 4) + 5000, b = Math.floor(pz / 4) + 5000; for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) { const c = cells.get((a + u) * 20000 + b + v); if (c) for (let j = 0; j < c.length; j += 2) { const o = out[c[j]!]!, g = c[j + 1]!, d = ((o.x[g]! - px) ** 2 + (o.z[g]! - pz) ** 2) * (px > WAYS_END.east ? 1.5 : 1); if (d < bd[c[j]!]! && Math.abs(o.up[g]! - r.up[i]!) < 4) { bd[c[j]!] = d; near[c[j]!]![k] = g >> 2; } } } }
  }
  return out;
}

/** Finds the track that runs in a given direction near a point. */
export class RouteIndex {
  private readonly grid = new Map<number, number[]>();
  constructor(readonly routes: readonly Route[]) {
    routes.forEach((r, q) => { for (let i = 0; i < r.n; i++) { const k = this.key(r.x[i]!, r.z[i]!), c = this.grid.get(k); if (c) c.push(q, i); else this.grid.set(k, [q, i]); } });
  }
  private key(x: number, z: number): number { return (Math.floor(x / 4) + 5000) * 20000 + Math.floor(z / 4) + 5000; }
  /** Sideways distance to it, right positive, or NaN if there is none within r. */
  offset(x: number, z: number, dx: number, dz: number, r: number): number {
    const cx = Math.floor(x / 4), cz = Math.floor(z / 4); let best = r, off = NaN;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const c = this.grid.get((cx + a + 5000) * 20000 + cz + b + 5000); if (!c) continue;
      for (let k = 0; k < c.length; k += 2) {
        const q = this.routes[c[k]!]!, i = Math.min(q.n - 2, c[k + 1]!), tx = q.x[i + 1]! - q.x[i]!, tz = q.z[i + 1]! - q.z[i]!, l = hypot(tx, tz) || 1; if ((tx * dx + tz * dz) / l < 0.94) continue;
        const ox = q.x[i]! - x, oz = q.z[i]! - z, ahead = ox * dx + oz * dz; if (Math.abs(ahead) > 1.1) continue;
        const o = -(ox - (tx / l) * ahead) * dz + (oz - (tz / l) * ahead) * dx; if (Math.abs(o) < best) { best = Math.abs(o); off = o; }
      }
    }
    return off;
  }
}
