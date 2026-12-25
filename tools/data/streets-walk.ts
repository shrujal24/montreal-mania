/**
 * Pedestrian network: a path about 2 m in from the kerb around every block, crossings at the junction mouths, and the mapped
 * paths through squares, parks and along the harbour. Laneway mouths are walked straight over; cycle paths are crossed, not
 * walked along; subway stairs, fenced sites and landmarks are walked around.
 */
import { WORLD } from '../../src/shared/geo-ref.ts';
import type { WalkEdge, WalkNode } from '../../src/shared/city-types.ts';
import { isWaterfrontTrail, type Deck, type Ground } from './streets-ground.ts';
import { REACH, type Network } from './streets-graph.ts';
import { wayLine, type Osm } from './streets-osm.ts';
import type { Crosswalk } from './streets-cross.ts';
import type { Stairs } from './streets-sites.ts';
import { Field, PointGrid, buffer, clamp, closing, diff, inter, offset, opening, polysToSet, resample, segDist, simplifyLine, tidy, toPolys, union, type Line, type Paths } from './streets-geom.ts';

export interface Walk { nodes: WalkNode[]; edges: WalkEdge[]; /** walkable ground without obstacles */ free: Field; solid: Field; roadF: Field }

interface N { x: number; z: number }
interface E { a: number; b: number; kind: 0 | 1 | 2; width: number; node?: number; edge?: number; dead?: boolean }

class Graph {
  n: N[] = []; e: E[] = [];
  private grid = new PointGrid<number>(8);
  private at: number[][] = [];
  /** Is there a live path between the two already? Only the paths that end here have to be asked. */
  private has(a: number, b: number): boolean { return (this.at[a] ?? []).some((i) => { const q = this.e[i]!; return !q.dead && (q.a === b || q.b === b); }); }
  private note(i: number): void { const q = this.e[i]!; (this.at[q.a] ??= []).push(i); (this.at[q.b] ??= []).push(i); }
  add(x: number, z: number): number { this.n.push({ x, z }); this.grid.add(x, z, this.n.length - 1); return this.n.length - 1; }
  link(a: number, b: number, kind: 0 | 1 | 2, width: number, node?: number, edge?: number): void { if (a !== b && !this.has(a, b)) { this.e.push({ a, b, kind, width, ...(node !== undefined ? { node, edge } : {}) }); this.note(this.e.length - 1); } }
  near(x: number, z: number, r: number): Generator<{ x: number; z: number; v: number; d: number }> { return this.grid.within(x, z, r); }
  /** Nearest place on any path of the given kinds; splits the path there and returns the node. */
  attach(x: number, z: number, r: number, kinds: number[], ok?: (px: number, pz: number) => boolean): number {
    let best = -1, bd = r, bx = 0, bz = 0;
    for (let i = 0; i < this.e.length; i++) {
      const q = this.e[i]!; if (q.dead || !kinds.includes(q.kind)) continue;
      const A = this.n[q.a]!, B = this.n[q.b]!;
      if (Math.min(A.x, B.x) - r > x || Math.max(A.x, B.x) + r < x || Math.min(A.z, B.z) - r > z || Math.max(A.z, B.z) + r < z) continue;
      const dx = B.x - A.x, dz = B.z - A.z, l = dx * dx + dz * dz, t = l ? clamp(((x - A.x) * dx + (z - A.z) * dz) / l, 0, 1) : 0, px = A.x + dx * t, pz = A.z + dz * t, d = Math.hypot(x - px, z - pz);
      if (d < bd && (!ok || ok(px, pz))) { bd = d; best = i; bx = px; bz = pz; }
    }
    if (best < 0) return -1;
    return this.split(best, bx, bz);
  }
  split(i: number, x: number, z: number): number {
    const q = this.e[i]!, A = this.n[q.a]!, B = this.n[q.b]!;
    if (Math.hypot(A.x - x, A.z - z) < 1.2) return q.a;
    if (Math.hypot(B.x - x, B.z - z) < 1.2) return q.b;
    const m = this.add(x, z); q.dead = true;
    this.e.push({ ...q, b: m, dead: false }, { ...q, a: m, dead: false }); this.note(this.e.length - 2); this.note(this.e.length - 1);
    return m;
  }
}

export function walkNetwork(o: Osm, net: Network, g: Ground, dk: Deck[], lanes: Paths, walks: Crosswalk[], stairs: Stairs[] = [], landmarks: Paths = []): Walk {
  // laneways are shared surfaces: for people the block does not end there
  const streets = opening(diff(g.road, offset(diff(lanes, streetCore(net)), 0.05)), 0.8);
  const land = tidy(closing(diff(g.land, streets), 0.3), 0.1, 2);
  const solidDecks = dk.filter((d) => d.kind === 'cut' || (d.kind === 'rail' && d.thickness > d.top - 1)).map((d) => d.poly);
  const bed = union(...[polysToSet(solidDecks)]);
  const obstacles = union(g.buildings, bed, g.pool, landmarks, ...g.sites, ...stairs.map((s) => s.body));
  // `open` is where people may be, `region` where their pavement is: the cycle path and the stairs end it like a street does
  const open = diff(union(land, g.boardwalk), ...stairs.map((s) => s.block)), region = diff(open, offset(g.trail, 0.2));
  const G = new Graph(), roadF = new Field(streets), solid = new Field(obstacles), freeSet = tidy(diff(open, offset(obstacles, 0.35)), 0.05, 1), free = new Field(freeSet), openF = new Field(open);

  // --- loops along the kerbs
  const loops = toPolys(offset(region, -2, 'round', 0.1), 6);
  const edgeOfMap = (x: number, z: number) => x < WORLD.minX - REACH + 3 || x > WORLD.maxX + REACH - 3 || z < WORLD.minZ - REACH + 3 || z > WORLD.maxZ + REACH - 3;
  const kerb = new Field(region), lawnF = new Field(g.grass);
  /** The first strip of paving between kerb and wall that is wide enough to walk on: [from, to]. Lawns may start or end it. */
  const paved = (x: number, z: number, nx: number, nz: number, room: number): [number, number] => {
    let from = -1; const S = 0.2;
    for (let t = 0.1; t < room + S && (from >= 0 || t < 4); t += S) { const ok = t < room && !lawnF.inside(x + nx * t, z + nz * t); if (ok) { if (from < 0) from = t < 0.35 ? 0 : t; } else if (from >= 0) { if (t - from >= (from ? 1.4 : 0.9)) return [from, Math.min(t, room)]; from = -1; } }
    return [0, room];
  };
  for (const poly of loops) for (const ring of [poly.outer, ...(poly.holes ?? [])]) {
    const q = resample([...ring, ring[0]!, ring[1]!], 2.5); q.length -= 2;
    const m = q.length / 2, ok: boolean[] = [], w: number[] = [], P: Line = [];
    for (let i = 0; i < m; i++) {
      let x = q[i * 2]!, z = q[i * 2 + 1]!, width = 2.4, good = !edgeOfMap(x, z);
      const k = kerb.near(x, z, 6);
      if (good && k.d < 6) {
        const nx = (x - k.x) / (k.d || 1), nz = (z - k.z) / (k.d || 1);
        // room between the kerb and the first wall
        let room = 7;
        for (const t of [0.15, 0.6]) if (solid.inside(k.x + nx * t, k.z + nz * t)) room = 0;
        if (room) { const hit = solid.ray(k.x + nx * 0.1, k.z + nz * 0.1, nx, nz, 7); if (hit < 7) room = hit; }
        if (room < 1.1) good = false;
        else {
          const [t0, t1] = paved(k.x, k.z, nx, nz, room), len = t1 - t0, d = t0 + (len > 4.6 ? 2.1 : clamp(len * (t0 ? 0.5 : 0.46), 0.55, 2.1));
          x = k.x + nx * d; z = k.z + nz * d; width = clamp(Math.min(len - (t1 < room ? 0.4 : 0.6), 4.5), 0.8, 4.5);
        }
      }
      if (good && (solid.inside(x, z) || !kerb.inside(x, z))) good = false;
      ok.push(good); w.push(width); P.push(x, z);
    }
    // break the loop where it is blocked, simplify each run
    const start = ok.indexOf(false), runs: { p: Line; w: number; closed: boolean }[] = [];
    if (start < 0) runs.push({ p: [...P, P[0]!, P[1]!], w: median(w), closed: true });
    else { let cur: Line = [], cw: number[] = []; for (let k = 1; k <= m; k++) { const i = (start + k) % m; if (ok[i]) { cur.push(P[i * 2]!, P[i * 2 + 1]!); cw.push(w[i]!); } else { if (cur.length >= 6) runs.push({ p: cur, w: median(cw), closed: false }); cur = []; cw = []; } } }
    for (const r of runs) {
      const s = limitSegs(simplifyLine(r.p, 0.28), 24);
      let first = -1, prev = -1;
      for (let i = 0; i < s.length; i += 2) {
        if (r.closed && i === s.length - 2) { G.link(prev, first, 0, round1(r.w)); break; }
        const id = G.add(s[i]!, s[i + 1]!); if (first < 0) first = id;
        if (prev >= 0) { const a = G.n[prev]!; if (!solid.crosses(a.x, a.z, s[i]!, s[i + 1]!)) G.link(prev, id, 0, round1(r.w)); }
        prev = id;
      }
    }
  }

  // --- crossings
  const loose: { id: number; x: number; z: number }[] = [];
  const onto = (x: number, z: number, dx: number, dz: number): number => {
    // from the kerb point step onto the pavement and join the path behind it
    const clear = (ax: number, az: number) => (px: number, pz: number) => !roadF.crosses(x + dx * 0.25, z + dz * 0.25, px, pz) && !solid.crosses(ax, az, px, pz);
    const tx = x + dx * 1.9, tz = z + dz * 1.9, id = G.attach(tx, tz, 5, [0], clear(tx, tz)); if (id >= 0) return id;
    const d = roadF.inside(x + dx * 0.9, z + dz * 0.9) ? 0.3 : 0.9, nx = x + dx * d, nz = z + dz * d, n = G.add(nx, nz);
    // a strip with trees and a cycle path may come first
    const far = G.attach(x + dx * 6, z + dz * 6, 7.5, [0], clear(nx, nz)); if (far >= 0) G.link(n, far, 2, 2.4); else loose.push({ id: n, x: nx, z: nz });
    return n;
  };
  for (const c of walks) {
    const ax = c.R[0] - c.L[0], az = c.R[1] - c.L[1], l = Math.hypot(ax, az) || 1;
    const a = onto(c.L[0], c.L[1], -ax / l, -az / l), b = onto(c.R[0], c.R[1], ax / l, az / l);
    G.link(a, b, 1, c.signal ? 3 : 2.4, c.signal ? c.node : -1, c.edge);
  }
  // refuges: crossing ends on the same median belong together
  for (let i = 0; i < loose.length; i++) for (let j = i + 1; j < loose.length; j++) { const p = loose[i]!, q = loose[j]!; if (Math.hypot(p.x - q.x, p.z - q.z) < 16 && !roadF.crosses(p.x, p.z, q.x, q.z)) G.link(p.id, q.id, 0, 2); }

  // --- mapped paths off the street
  const inLand = (x: number, z: number) => free.inside(x, z);
  const nodeOf = new Map<number, number>();
  for (const w of o.ways) {
    const t = w.tags, h = t.highway ?? '';
    if (!/^(footway|path|pedestrian|cycleway|steps|living_street)$/.test(h) || t.area === 'yes' || t.footway === 'sidewalk' || t.footway === 'crossing' || t.crossing) continue;
    if (t.foot === 'no' || isWaterfrontTrail(t) || (h === 'cycleway' && !/^(yes|designated|permissive)$/.test(t.foot ?? ''))) continue;
    if (t.indoor === 'yes' || t.tunnel === 'yes' || t.covered === 'yes' || Number(t.layer ?? 0) < 0 || Number(t.level?.split(';')[0] ?? 0) !== 0 && t.level !== undefined || (Number(t.layer ?? 0) > 0 && !/Wave Deck|Boardwalk/i.test(t.name ?? '') && t.surface !== 'wood') || t.access === 'private' || t.access === 'no') continue;
    const l = wayLine(o, w); if (l.length < 4) continue;
    const width = clamp(Number(t.width) || (h === 'pedestrian' ? 5 : 2.5), 1.2, 6);
    let prev = -1;
    for (let i = 0; i < w.refs.length; i++) {
      const p = o.pos.get(w.refs[i]!); if (!p) { prev = -1; continue; }
      if (!inLand(p[0], p[1]) || edgeOfMap(p[0], p[1])) { prev = -1; continue; }
      let id = nodeOf.get(w.refs[i]!); if (id === undefined) { id = G.add(p[0], p[1]); nodeOf.set(w.refs[i]!, id); }
      if (prev >= 0) { const a = G.n[prev]!, L = Math.hypot(a.x - p[0], a.z - p[1]); if (L < 160 && !roadF.crosses(a.x, a.z, p[0], p[1]) && !solid.crosses(a.x, a.z, p[0], p[1]) && !openF.crosses(a.x, a.z, p[0], p[1])) G.link(prev, id, 2, width); }
      prev = id;
    }
  }
  weave(G);

  // --- big squares: a loose mesh so people wander instead of marching in file
  const mesh = new Field(diff(inter(g.plaza, freeSet), offset(obstacles, 1.2)));
  for (const p of toPolys(g.plaza, 500)) {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < p.outer.length; i += 2) { x0 = Math.min(x0, p.outer[i]!); x1 = Math.max(x1, p.outer[i]!); z0 = Math.min(z0, p.outer[i + 1]!); z1 = Math.max(z1, p.outer[i + 1]!); }
    const here = new Field(polysToSet([p])), ids: { id: number; x: number; z: number }[] = [], S = 13;
    for (let i = 0, x = x0 + 4; x < x1; x += S, i++) for (let z = z0 + 4 + (i & 1) * S * 0.5; z < z1; z += S) if (here.inside(x, z) && mesh.inside(x, z) && mesh.near(x, z, 1.5).d > 1.4) { const jx = x + Math.sin(x * 12.9 + z * 78.2) * 2.2, jz = z + Math.sin(x * 39.3 + z * 11.1) * 2.2; const ok = mesh.inside(jx, jz); ids.push({ id: G.add(ok ? jx : x, ok ? jz : z), x: ok ? jx : x, z: ok ? jz : z }); }
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) { const a = ids[i]!, b = ids[j]!, d = Math.hypot(a.x - b.x, a.z - b.z); if (d < S * 1.32 && !mesh.crosses(a.x, a.z, b.x, b.z)) G.link(a.id, b.id, 2, 4); }
    for (const a of ids) { const n = G.attach(a.x, a.z, 9, [0], (px, pz) => !free.crosses(a.x, a.z, px, pz)); if (n >= 0) G.link(a.id, n, 2, 3); }
  }

  // --- join what touches, then drop what cannot be reached
  joinTails(G, (a, px, pz) => !roadF.crosses(a.x, a.z, px, pz) && !solid.crosses(a.x, a.z, px, pz) && !free.crosses(a.x, a.z, px, pz));
  let nodes = connect(G, free, roadF, solid);
  nodes = trimTails(nodes);
  return { nodes: nodes.n, edges: nodes.e as WalkEdge[], free, solid, roadF };
}

/** Street surface that is certainly not a laneway: the graph's own streets. */
function streetCore(net: Network): Paths { return union(...net.edges.filter((e) => !e.elevated).map((e) => buffer([e.pts], Math.max(2, e.width / 2 - 0.6), 'butt'))); }
const round1 = (v: number) => Math.round(v * 10) / 10;
const median = (a: number[]) => { const b = a.slice().sort((p, q) => p - q); return b[b.length >> 1] ?? 2; };
function limitSegs(p: Line, max: number): Line { const o: Line = [p[0]!, p[1]!]; for (let i = 2; i < p.length; i += 2) { const ax = p[i - 2]!, az = p[i - 1]!, l = Math.hypot(p[i]! - ax, p[i + 1]! - az), n = Math.max(1, Math.ceil(l / max)); for (let k = 1; k <= n; k++) o.push(ax + ((p[i]! - ax) * k) / n, az + ((p[i + 1]! - az) * k) / n); } return o; }

/** Cut paths of kind 2 and sidewalks where they cross, so people can turn there. */
function weave(G: Graph): void {
  const cell = 16, grid = new Map<string, number[]>();
  const walk = (i: number, f: (k: string) => void) => { const q = G.e[i]!, A = G.n[q.a]!, B = G.n[q.b]!; for (let x = Math.floor(Math.min(A.x, B.x) / cell); x <= Math.floor(Math.max(A.x, B.x) / cell); x++) for (let z = Math.floor(Math.min(A.z, B.z) / cell); z <= Math.floor(Math.max(A.z, B.z) / cell); z++) f(`${x},${z}`); };
  const put = (i: number) => walk(i, (k) => { const g = grid.get(k); if (g) g.push(i); else grid.set(k, [i]); });
  G.e.forEach((q, i) => { if (!q.dead && q.kind === 0) put(i); });
  const todo = G.e.map((q, i) => (q.kind === 2 && !q.dead ? i : -1)).filter((i) => i >= 0);
  // round a corner where several paths end within a step of each other the cuts can follow one another in a circle: after a dozen the path stays as it is
  const cuts = new Map<number, number>();
  while (todo.length) {
    const i = todo.pop()!, q = G.e[i]!; if (q.dead) continue; const age = cuts.get(i) ?? 0; if (age > 12) { put(i); continue; }
    const seen = new Set<number>(); let hit: { j: number; x: number; z: number } | null = null;
    walk(i, (k) => { for (const j of grid.get(k) ?? []) { if (hit || seen.has(j) || j === i) continue; seen.add(j); const r = G.e[j]!; if (r.dead || r.a === q.a || r.b === q.a || r.a === q.b || r.b === q.b) continue; const c = cross(G.n[q.a]!, G.n[q.b]!, G.n[r.a]!, G.n[r.b]!); if (c) hit = { j, ...c }; } });
    if (!hit) { put(i); continue; }
    const h = hit as { j: number; x: number; z: number }, before = G.e.length, m = G.split(h.j, h.x, h.z);
    for (let k = before; k < G.e.length; k++) put(k);
    q.dead = true; const p = G.e.length;
    if (m !== q.a) G.link(q.a, m, 2, q.width); if (m !== q.b) G.link(m, q.b, 2, q.width);
    for (let k = p; k < G.e.length; k++) { cuts.set(k, age + 1); todo.push(k); }
  }
}
function cross(a: N, b: N, c: N, d: N): { x: number; z: number } | null {
  const dx = b.x - a.x, dz = b.z - a.z, ex = d.x - c.x, ez = d.z - c.z, den = dx * ez - dz * ex; if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * ez - (c.z - a.z) * ex) / den, u = ((c.x - a.x) * dz - (c.z - a.z) * dx) / den;
  return t > 0 && t < 1 && u > 0 && u < 1 ? { x: a.x + dx * t, z: a.z + dz * t } : null;
}

/** A path that stops just short of another one runs on to it. */
function joinTails(G: Graph, clear: (a: N, px: number, pz: number) => boolean): void {
  const adj: E[][] = G.n.map(() => []); for (const q of G.e) if (!q.dead) { adj[q.a]!.push(q); adj[q.b]!.push(q); }
  adj.forEach((ends, v) => {
    if (ends.length !== 1 || ends[0]!.kind === 1) return;
    const own: [N, N][] = [], far = new Map([[v, 0]]), todo = [v], p = G.n[v]!; // where it comes from does not count
    while (todo.length) { const u = todo.pop()!, a = G.n[u]!; for (const q of adj[u]!) { const w = q.a === u ? q.b : q.a, b = G.n[w]!, d = far.get(u)! + Math.hypot(a.x - b.x, a.z - b.z); own.push([a, b]); if (d < 30 && d < (far.get(w) ?? Infinity)) { far.set(w, d); todo.push(w); } } }
    const id = G.attach(p.x, p.z, 9, [0, 2], (px, pz) => own.every(([a, b]) => segDist(px, pz, a.x, a.z, b.x, b.z) > 0.6) && clear(p, px, pz)); if (id >= 0) G.link(v, id, 2, 2);
  });
}

function connect(G: Graph, free: Field, roadF: Field, solid: Field): { n: N[]; e: E[] } {
  const comp = (): { id: Int32Array; size: number[] } => {
    const id = new Int32Array(G.n.length).fill(-1), adj: number[][] = G.n.map(() => []), size: number[] = [];
    for (const q of G.e) if (!q.dead) { adj[q.a]!.push(q.b); adj[q.b]!.push(q.a); }
    for (let s = 0; s < G.n.length; s++) { if (id[s] !== -1 || !adj[s]!.length) continue; const c = size.length; let n = 0; const st = [s]; id[s] = c; while (st.length) { const v = st.pop()!; n++; for (const w of adj[v]!) if (id[w] === -1) { id[w] = c; st.push(w); } } size.push(n); }
    return { id, size };
  };
  const los = (a: N, b: N) => !roadF.crosses(a.x, a.z, b.x, b.z) && !solid.crosses(a.x, a.z, b.x, b.z) && !free.crosses(a.x, a.z, b.x, b.z);
  for (let round = 0; round < 6; round++) {
    const { id, size } = comp(); const main = size.indexOf(Math.max(...size)); let joined = 0;
    const done = new Set<number>();
    // nearest free line from each island of paths to anything else
    const best = new Map<number, { a: number; b: number; d: number }[]>();
    for (let v = 0; v < G.n.length; v++) { const c = id[v]!; if (c < 0 || c === main) continue; for (const h of G.near(G.n[v]!.x, G.n[v]!.z, 22)) if (id[h.v]! >= 0 && id[h.v] !== c) (best.get(c) ?? best.set(c, []).get(c)!).push({ a: v, b: h.v, d: h.d }); }
    for (const [c, list] of best) { list.sort((p, q) => p.d - q.d); let n = 0; for (const l of list.slice(0, 60)) { if (los(G.n[l.a]!, G.n[l.b]!)) { G.link(l.a, l.b, 2, 2); joined++; if (++n >= 2) break; } } done.add(c); }
    if (!joined) break;
  }
  const { id, size } = comp(), main = size.indexOf(Math.max(...size));
  const map = new Map<number, number>(), n: N[] = [], e: E[] = [];
  const at = (v: number) => { let k = map.get(v); if (k === undefined) { k = n.length; n.push(G.n[v]!); map.set(v, k); } return k; };
  for (const q of G.e) if (!q.dead && id[q.a] === main) e.push({ ...q, a: at(q.a), b: at(q.b) });
  return { n, e };
}

/** Short dead-end twigs send people into walls: cut them. */
function trimTails(g: { n: N[]; e: E[] }): { n: N[]; e: E[] } {
  let e = g.e;
  for (let again = true; again;) {
    again = false;
    const deg = new Int32Array(g.n.length); for (const q of e) { deg[q.a]!++; deg[q.b]!++; }
    const keep = e.filter((q) => { const l = Math.hypot(g.n[q.a]!.x - g.n[q.b]!.x, g.n[q.a]!.z - g.n[q.b]!.z); const tail = deg[q.a] === 1 || deg[q.b] === 1; return !(tail && l < 7 && q.kind !== 1); });
    if (keep.length !== e.length) { e = keep; again = true; }
  }
  // two nodes on the same spot are one
  const same = g.n.map((_, i) => i), root = (i: number): number => { while (same[i] !== i) i = same[i]!; return i; };
  for (const q of e) if (q.kind !== 1 && Math.hypot(g.n[q.a]!.x - g.n[q.b]!.x, g.n[q.a]!.z - g.n[q.b]!.z) < 0.25) same[root(q.b)] = root(q.a);
  const map = new Map<number, number>(), n: N[] = [], seen = new Set<string>(), out: E[] = [];
  const at = (v: number) => { let k = map.get(v); if (k === undefined) { k = n.length; n.push(g.n[v]!); map.set(v, k); } return k; };
  for (const q of e) { const a = root(q.a), b = root(q.b), key = a < b ? `${a},${b}` : `${b},${a}`; if (a === b || seen.has(key)) continue; seen.add(key); const { dead: _, ...r } = q; out.push({ ...r, a: at(a), b: at(b) }); }
  return { e: out, n };
}

/** Narrow every path until its full width is clear of the given things, so nobody has to know about them: [x, z, radius]. */
export function narrow(w: Walk, things: [number, number, number][]): number {
  const grid = new PointGrid<number>(8); let n = 0; for (const [x, z, r] of things) grid.add(x, z, r);
  for (const e of w.edges) {
    if (e.kind === 1) continue; const a = w.nodes[e.a]!, b = w.nodes[e.b]!, mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, reach = Math.hypot(a.x - b.x, a.z - b.z) / 2 + e.width / 2 + 2; let half = e.width / 2;
    for (const q of grid.within(mx, mz, reach)) half = Math.min(half, segDist(q.x, q.z, a.x, a.z, b.x, b.z) - q.v);
    if (half < e.width / 2 - 0.04) { e.width = Math.max(0.8, Math.floor(half * 20) / 10); n++; }
  }
  return n;
}
