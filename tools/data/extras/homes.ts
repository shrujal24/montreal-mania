/**
 * Before the front doors of houses: steps and porches, and the garden between house and pavement with its path, beds and hedges, mailbox and number,
 * bicycle and bins. Which bay has the door comes from src/world/backs.ts; where there is room for steps the ground floor is raised (`floors`). A garden has
 * a fence or a wall only in the streets where one has been seen (GARDENS in ../fences-seen.ts), else a low hedge or nothing.
 */
import { join } from 'node:path';
import { rng } from '../../../src/core/geo.ts';
import { CURB_H, WORLD } from '../../../src/shared/geo-ref.ts';
import { BAY, openings, packFloor, readFloor, STOOP, type GroundFloor, type Opening } from '../../../src/world/backs.ts';
import type { ExtrasFile } from '../../../src/world/extras-types.ts';
import { BAY_W, FENCE, HEDGE, PART, RISE, STANDS, TREAD, type HomesFile } from '../../../src/world/homes-types.ts';
import { GARDENS } from '../fences-seen.ts';
import { readOsm } from '../harbour-osm.ts';
import { lineLen, PointGrid, pointAt, r2, r3 } from '../streets-geom.ts';
import { hash1, ROOT, yawOf, type Site, type Wall } from './site.ts';

/** How far steps and gardens keep from the line that people walk along; a pavement of three metres and more is left to them. */
const LANE_STEPS = 1.2, LANE_YARD = 1.55;
/** Doors nearer to each other than this share a porch; under CLOSE it is one porch with one flight of steps. */
const PAIR = 2.95, CLOSE = 1.68;
/** Before the wall stand: three short steps, a flat stone. */
const SHORT = 1.0;

/** A house in its row: the stretch a … b of the wall with a door in the middle of a bay. */
interface Home {
  f: Front; u: number; a: number; b: number; bay: number; mate: Home | null; no: number;
  /** What stands before the door: half width to both sides (as u), depth of the floor and of the steps or else of the flat stone, stretches of the steps. */ p0: number; p1: number; floor: number; deep: number; flat: number; steps: [number, number][];
  /** Depth of the garden, 0 = none. */ yard: number; look: Look; /** The way to the door: middle, half its width. */ mid: number; half: number; /** One flight of steps leads to this door and the next. */ shared: boolean;
}
interface Front { /** where it begins in its row */ off: number; w: Wall; g: GroundFloor; yaw: number; holes: Opening[]; homes: Home[]; raised: boolean; next: Front | null; prev: Front | null; /** free way out, every half metre along the wall */ steps: number[]; yards: number[]; lawn: number[] }
/** What one row of houses has in common. */
interface Look { kind: 'gable' | 'lean' | 'brick' | 'iron' | 'plain'; hood: boolean; line: 'iron' | 'picket' | 'brick' | 'hedge' | 'none'; path: number; stone: string; recipe: number; /** fences and walls that have been seen in this street, and what a garden has instead of others */ seen: readonly string[]; low: 'hedge' | 'none' }
/** How much of a garden's depth its fence, hedge or wall takes. */
const INSIDE: Record<Look['line'], number> = { iron: 0.13, picket: 0.13, hedge: 0.62, brick: 0.25, none: 0.02 };
/** One thing before one or two doors. */
interface Offer { id: string; at: number; s: number }

const hex = (h: string): number => parseInt(h.slice(1, 3), 16) | (parseInt(h.slice(3, 5), 16) << 8) | (parseInt(h.slice(5, 7), 16) << 16);
const STONES = ['#c9c5ba', '#c9c5ba', '#b9b2a3', '#a9a7a2', '#d2cbb9', '#8f8d89'], BOXES = ['#17181a', '#17181a', '#e9e6de', '#6b5a35', '#2c3b34', '#5a1f1c'], POTS = ['#a9583a', '#a9583a', '#3c5a6b', '#6b7a5a', '#8a8a86', '#29292c'], FLOWERS = ['annual', 'annual', 'box', 'spike', 'hosta'];

export async function frontYards(site: Site, ways: ExtrasFile): Promise<HomesFile> {
  const { walls, road, grass, land, solid, paths, crossing, streets } = site, R = rng(4711), any = <T>(l: readonly T[]): T => l[Math.floor(R() * l.length)]!, chance = (p: number): boolean => R() < p;
  const out: HomesFile = { version: 1, models: {}, props: {}, fences: [], parts: [], beds: [], hedges: [], plants: [], yards: [] }, tally: Record<string, number> = {}, count = (k: string, n = 1): void => { tally[k] = (tally[k] ?? 0) + n; };
  const at = (w: Wall, u: number, o: number): [number, number] => [w.x0 + w.dx * u + w.nx * o, w.z0 + w.dz * u + w.nz * o], trim = (w: Wall): number => w.b.trim[0] | (w.b.trim[1] << 8) | (w.b.trim[2] << 16);
  const model = (id: string, w: Wall, yaw: number, u: number, o: number, y: number, s: number, tint: number): void => { const [x, z] = at(w, u, o); (out.models[id] ??= []).push([r3(x), r3(y), r3(z), r3(yaw), r3(s), tint]); count(id); };
  const part = (kind: number, w: Wall, yaw: number, u: number, o: number, y: number, a = 0, b = 0, c = 0, tint = 0): void => { const [x, z] = at(w, u, o), q = [kind, r3(x), r3(y), r3(z), r3(yaw), r2(a), r2(b), c, tint]; while (!q.at(-1)) q.pop(); out.parts.push(q); };
  const rect = (w: Wall, u0: number, u1: number, o0: number, o1: number): number[] => [[u0, o1], [u1, o1], [u1, o0], [u0, o0]].flatMap(([u, o]) => at(w, u!, o!).map(r2));

  /** Which row of houses claimed a place; that of others has to be kept clear of. */
  const owner = new Map<string, number>(); let mine = 0; const claim = (x: number, z: number, r: number): void => { owner.set(`${x},${z}`, mine); site.claim(x, z, r); };
  // ---- where something stands that is not a tree
  const trees = new Set(streets.trees.map(([x, z]) => `${x},${z}`)), blocked = (x: number, z: number, r: number, wood = true): boolean => { for (const q of site.used.within(x, z, r + 4.2)) if (q.d < r + q.v && (wood || !trees.has(`${q.x},${q.z}`))) return true; return false; };
  /** How far one gets from a wall before the road, another house or people are in the way. */
  const reach = (w: Wall, u: number, lane: number, wood: boolean, max: number): number => { for (let o = 0.3; o <= max; o += 0.1) { const [x, z] = at(w, u, o); if (!land.inside(x, z) || road.inside(x, z) || solid.inside(x, z) || paths.near(x, z, lane).d < Infinity || road.near(x, z, 0.6).d < Infinity || crossing.any(x, z, 1.8) || (o > 0.8 && solid.near(x, z, 0.3).d < Infinity) || blocked(x, z, 0.12, wood)) return o - 0.1; } return max; };
  /** Outer edge of the lawn before a wall, 0 = there is none. */
  const green = (w: Wall, u: number): number => { let last = 0; for (let o = 0.2; o < 9; o += 0.15) { const [x, z] = at(w, u, o); if (grass.inside(x, z)) last = o; else if (last || o > 2.2) break; } return last; };

  /** The doors of all houses, also at the side and behind: nothing is put before them. */
  const doorways = new PointGrid<number>(4); for (const w of walls) { const g = w.shops.length ? null : readFloor(w.b, w.L, w.word); if (g) for (const q of openings(w.b, g)) if (q.kind === BAY.Door) for (const o of [0.5, 1.15]) doorways.add(...at(w, (q.u0 + q.u1) / 2, o), 1); }
  // ---- the fronts, and which of them stand in one row
  const fronts: Front[] = [], start = new PointGrid<Front>(4);
  for (const w of walls) {
    const g = readFloor(w.b, w.L, w.word); if (!g?.front) continue; const x = w.x0 + (w.dx * w.L) / 2, z = w.z0 + (w.dz * w.L) / 2; if (x < WORLD.minX - 60 || x > WORLD.maxX + 60 || z < WORLD.minZ - 60 || z > WORLD.maxZ + 60) continue;
    const n = Math.max(2, Math.ceil(w.L / 0.5) + 1), along = Array.from({ length: n }, (_, i) => Math.min(w.L - 0.33, Math.max(0.33, (i * w.L) / (n - 1))));
    const f: Front = { off: 0, w, g, yaw: yawOf(w.nx, w.nz), holes: openings(w.b, g), homes: [], raised: false, next: null, prev: null, steps: along.map((u) => reach(w, u, LANE_STEPS, true, 3.4)), yards: along.map((u) => reach(w, u, LANE_YARD, false, 8)), lawn: along.map((u) => green(w, u)) }; fronts.push(f); start.add(w.x0, w.z0, f);
  }
  for (const f of fronts) for (const q of start.within(f.w.x0 + f.w.dx * f.w.L, f.w.z0 + f.w.dz * f.w.L, 0.4)) if (q.v !== f && !q.v.prev && f.w.dx * q.v.w.dx + f.w.dz * q.v.w.dz > 0.998 && Math.abs((q.v.w.x0 - f.w.x0) * f.w.nx + (q.v.w.z0 - f.w.z0) * f.w.nz) < 0.12) { f.next = q.v; q.v.prev = f; break; }
  const least = (f: Front, l: number[], u0: number, u1: number): number => { let m = 99; const n = l.length - 1; for (let i = Math.max(0, Math.floor((u0 / f.w.L) * n)); i <= Math.min(n, Math.ceil((u1 / f.w.L) * n)); i++) m = Math.min(m, l[i]!); return m; };

  // ---- houses: each door has a stretch of the wall to itself
  for (const f of fronts) {
    const { w, g } = f, doors: number[] = []; for (let i = 0; i < g.n; i++) if (g.bays[i % g.bays.length] === BAY.Door) doors.push(i);
    const mid = (i: number): number => (i + 0.5) * g.w; doors.forEach((bay, k) => { const cut = (p: number | undefined, q: number | undefined): number | null => (p === undefined || q === undefined ? null : q - p === 1 ? q * g.w : Math.round((p + q + 1) / 2 + (hash1(w.b.seed, p) < 0.5 ? 0.01 : -0.01)) * g.w); f.homes.push({ f, u: mid(bay), a: cut(doors[k - 1], bay) ?? 0, b: cut(bay, doors[k + 1]) ?? w.L, bay, mate: null, no: 0, p0: 0, p1: 0, floor: 0, deep: 0, flat: 0, steps: [], yard: 0, look: null!, mid: 0, half: 0, shared: false }); });
  }
  const rows: Front[][] = fronts.filter((f) => !f.prev).map((f) => { const l = [f]; for (let q = f.next; q && l.length < 60; q = q.next) l.push(q); for (const q of l) q.off = (q.w.x0 - f.w.x0) * f.w.dx + (q.w.z0 - f.w.z0) * f.w.dz; return l; });
  const place = (h: Home): [number, number] => at(h.f.w, h.u, 0);
  for (const row of rows) { const all = row.flatMap((f) => f.homes); for (let i = 1; i < all.length; i++) { const p = all[i - 1]!, q = all[i]!; if (p.mate) continue; const [x, z] = place(p), [X, Z] = place(q); if (Math.hypot(X - x, Z - z) > PAIR) continue; if (p.f !== q.f && (Math.abs((q.f.w.x0 - p.f.w.x0) * p.f.w.nx + (q.f.w.z0 - p.f.w.z0) * p.f.w.nz) > 0.04 || Math.abs(p.f.g.w - q.f.g.w) > 0.35)) continue; if (p.f === q.f && q.bay - p.bay !== 1) continue; p.mate = q; q.mate = p; } }

  // ---- what stands before the doors of a row
  /** Free as far as the thing reaches: its floor, and the steps before it. Stretches of wall may run on into the next house. */
  const span = (f: Front, u0: number, u1: number, list: 'steps' | 'yards'): number => { let m = least(f, f[list], Math.max(0, u0), Math.min(f.w.L, u1)); if (u1 > f.w.L + 0.05) m = Math.min(m, f.next ? least(f.next, f.next[list], 0, u1 - f.w.L) : u1 - f.w.L < 0.35 ? 99 : 0); if (u0 < -0.05) m = Math.min(m, f.prev ? least(f.prev, f.prev[list], f.prev.w.L + u0, f.prev.w.L) : u0 > -0.35 ? 99 : 0); return m; };
  const fitsHere = (f: Front, o: Offer): boolean => { const q = STANDS[o.id]!, s = o.s; if (span(f, o.at - q.hw * s, o.at + q.hw * s, 'steps') < q.floor * s + 0.06) return false; return q.steps.every((x) => span(f, o.at - (x + q.wide / 2) * s, o.at - (x - q.wide / 2) * s, 'steps') >= (q.floor + 2 * TREAD) * s + 0.04); };
  const between = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
  /** All that could stand before a door, or before two, best first. An empty list: nothing with steps fits here. */
  const offers = (h: Home, look: Look): Offer[][] => {
    const { f } = h, W = f.g.w, l: Offer[][] = [], porchy = look.kind === 'gable' || look.kind === 'lean' || look.kind === 'brick', window = (i: number): boolean => i >= 0 && i < f.g.n && f.g.bays[i % f.g.bays.length] === BAY.Window;
    if (h.mate && h.mate !== null) {
      const q = h.mate, d = Math.hypot(place(q)[0] - place(h)[0], place(q)[1] - place(h)[1]), m = h.u + d / 2, s = d / BAY_W; if (porchy && d < CLOSE) l.push([{ id: 'porch_gable', at: m, s: (d / 2 + 0.67) / (BAY_W / 2) }]);
      if (porchy && d >= CLOSE) l.push([{ id: look.kind === 'gable' ? 'porch_gable2' : look.kind === 'lean' ? 'porch_lean2' : 'porch_brick2', at: m, s }]); if (d > 1.75 && d < 2.55) l.push([{ id: 'stoop_iron2', at: m, s }]); l.push([{ id: 'stoop_iron', at: h.u, s: between(d / 1.5, 0.92, 1.05) }, { id: 'stoop_iron', at: h.u + d, s: between(d / 1.5, 0.92, 1.05) }]); return l;
    }
    if (look.kind === 'lean' || look.kind === 'brick') { const s = (2 * W - 0.02) / 4.5, id = look.kind === 'lean' ? 'veranda_' : 'veranda_brick_', low = window(h.bay - 1) && h.u - W * 1.5 > h.a - 0.05, high = window(h.bay + 1) && h.u + W * 1.5 < h.b + 0.05; if (s > 0.78 && s < 1.34) for (const side of hash1(f.w.b.seed, h.bay) < 0.5 ? ['l', 'r'] : ['r', 'l']) if (side === 'l' ? low : high) l.push([{ id: id + side, at: h.u + (side === 'l' ? -1 : 1) * (BAY_W / 2) * s, s }]); }
    if (porchy) l.push([{ id: 'porch_gable', at: h.u, s: between(W / BAY_W, 0.88, 1.12) }]); l.push([{ id: 'stoop_iron', at: h.u, s: between(W / 2.05, 0.92, 1.1) }]); return l;
  };
  const before = streetBefore(site), taste = (row: Front[]): Look => {
    const f = row[0]!, doors = row.flatMap((q) => q.homes).map((h) => { const [x, z] = place(h); return { x, z }; }), [x, z] = at(f.w, f.w.L / 2, 0), near = Math.floor(hash1(Math.round(x / 70) * 7919 + Math.round(z / 70), 5) * 1e6), k = hash1(near, 1) * 0.55 + R() * 0.45, tall = f.w.b.y1 > 11.5; const kinds: Look['kind'][] = tall ? ['iron', 'iron', 'brick', 'gable', 'lean'] : ['gable', 'lean', 'brick', 'iron', 'lean', 'gable', 'plain'], lines: Look['line'][] = ['iron', 'hedge', 'iron', 'picket', 'none', 'brick', 'hedge', 'iron'];
    return { kind: kinds[Math.floor(k * kinds.length)]!, hood: chance(0.5), line: lines[Math.floor((hash1(near, 2) * 0.5 + R() * 0.5) * lines.length)]!, path: chance(0.3) ? 1 : chance(0.25) ? 2 : 0, stone: any(STONES), recipe: any([1, 3, 5, 2, 6, 3, 4, 1]), seen: (doors.length && GARDENS[before(f.w, [doors[0]!, doors.at(-1)!])]) || [], low: hash1(near, 3) * 0.5 + hash1(f.w.b.seed, 31) * 0.5 < 0.45 ? 'hedge' : 'none' };
  };
  const set = (h: Home, o: Offer): void => { const q = STANDS[o.id]!; h.p0 = Math.min(h.p0 || 99, o.at - q.hw * o.s); h.p1 = Math.max(h.p1, o.at + q.hw * o.s); h.floor = q.floor * o.s; h.deep = Math.max(h.deep, (q.floor + 2 * TREAD) * o.s); const near = q.steps.map((x): [number, number] => [o.at - (x + q.wide / 2) * o.s, o.at - (x - q.wide / 2) * o.s]).filter(([a, b]) => h.u > a - 0.7 && h.u < b + 0.7); h.steps.push(...near); };
  for (const [i, row] of rows.entries()) {
    mine = i; const look = taste(row); for (const f of row) for (const h of f.homes) h.look = look; const best = new Map<Home, Offer[] | 'short' | null>();
    const all = row.flatMap((f) => f.homes); for (const h of all) { if (h.mate && best.has(h.mate) && h.mate !== null && all.indexOf(h.mate) < all.indexOf(h)) { best.set(h, best.get(h.mate)!); continue; } const l = offers(h, look), fit = l.find((o) => o.every((q) => fitsHere(h.f, q))), low = [h, ...(h.mate ? [h.mate] : [])].every((q) => span(q.f, q.u - 0.75, q.u + 0.75, 'steps') >= SHORT + 0.06); best.set(h, look.kind === 'plain' && low ? 'short' : fit ?? (low ? 'short' : null)); }
    // the floor of a wall is raised as a whole; a shared porch binds two walls together
    const up = new Map<Front, boolean>(); for (const f of row) up.set(f, f.homes.length > 0 && f.homes.every((h) => best.get(h))); for (let again = true; again; ) { again = false; for (const h of all) if (h.mate && h.mate.f !== h.f && up.get(h.f) !== up.get(h.mate.f)) { up.set(h.f, false); up.set(h.mate.f, false); again = true; } }
    for (const f of row) if (!f.homes.length) up.set(f, !!((f.prev && up.get(f.prev)) || (f.next && up.get(f.next)))); for (const f of row) { f.raised = up.get(f)!; if (f.raised) { f.g.raised = true; f.holes = openings(f.w.b, f.g); } }
    const done = new Set<Home>(); for (const h of all) {
      if (done.has(h)) continue; done.add(h); const two = h.mate && !done.has(h.mate) ? h.mate : null; if (two) done.add(two); const { f } = h, { w, yaw } = f, color = trim(w), stone = hex(look.stone), mates = two ? [h, two] : [h], fit = best.get(h);
      if (f.raised && Array.isArray(fit)) {
        const shift = two && two.f !== f ? f.w.L : 0; for (const o of fit) { model(o.id, w, yaw, o.at, 0, CURB_H, o.s, STANDS[o.id]!.roof ? color : stone); for (const q of mates) { const m = q === two && shift ? { ...o, at: o.at - shift } : o; if (fit.length === 1 || Math.abs(m.at - q.u) < 0.1) set(q, m); } }
        if (!STANDS[fit[0]!.id]!.roof && look.hood) for (const q of mates) model('door_hood', q.f.w, yaw, q.u, 0, CURB_H + 2.52 + STOOP, between(q.f.g.w / 2.1, 0.8, 1.05), trim(q.f.w));
      } else for (const q of mates) {
        if (f.raised) { part(PART.Steps, q.f.w, yaw, q.u, 0, CURB_H, 1.34, 0, 0, stone); Object.assign(q, { p0: q.u - 0.67, p1: q.u + 0.67, floor: 0.42, deep: SHORT, steps: [[q.u - 0.67, q.u + 0.67]] }); count('short steps'); }
        else { const room = span(q.f, q.u - 0.7, q.u + 0.7, 'steps'), flat = room > 0.5 ? Math.min(room - 0.05, 0.5) : 0; if (flat) part(PART.Plate, q.f.w, yaw, q.u, 0, CURB_H, 1.36, flat, 0, stone); Object.assign(q, { p0: q.u - 0.68, p1: q.u + 0.68, flat, steps: [[q.u - 0.6, q.u + 0.6]] }); count(room > 0.5 ? 'flat stones' : 'bare doors'); }
        if (look.hood || (f.raised && chance(0.5)) || chance(0.2)) model('door_hood', q.f.w, yaw, q.u, 0, CURB_H + 2.52 + (f.raised ? STOOP : 0), between(q.f.g.w / 2.1, 0.8, 1.05), trim(q.f.w));
      }
      for (const q of mates) for (const [a, b] of q.steps) for (let o = 0.4; o < Math.max(q.deep, 0.9); o += 0.6) { const [x, z] = at(q.f.w, (a + b) / 2, o); claim(x, z, 0.62); } for (const q of mates) if (q.floor > 1) for (let u = q.p0 + 0.4; u < q.p1; u += 0.7) { const [x, z] = at(q.f.w, u, q.floor * 0.55); claim(x, z, 0.75); }
    }
  }

  console.log(`house numbers: ${await numbers(site, rows, before)}`);

  // ---- gardens
  const all = rows.map((row) => row.flatMap((f) => f.homes)), mask = new Map<string, Home>(), cell = (x: number, z: number): string => `${Math.floor(x * 2)},${Math.floor(z * 2)}`;
  for (const l of all) {
    for (const h of l) { const { f } = h, n = f.lawn.length - 1, green = f.lawn.slice(Math.ceil(((h.a + 0.2) / f.w.L) * n), Math.floor(((h.b - 0.2) / f.w.L) * n) + 1), edge = green.filter((v) => v > 0.8); h.yard = Math.min(least(f, f.yards, h.a + 0.2, h.b - 0.2), edge.length > green.length * 0.6 ? Math.min(...edge) + 0.05 : 99); }
    // neighbours have their fences in one line
    for (let i = 0; i < l.length; ) { let j = i, lo = l[i]!.yard, hi = lo; while (j + 1 < l.length && Math.max(hi, l[j + 1]!.yard) - Math.min(lo, l[j + 1]!.yard) < 1.1) { j++; lo = Math.min(lo, l[j]!.yard); hi = Math.max(hi, l[j]!.yard); } for (; i <= j; i++) l[i]!.yard = lo; }
    for (const h of l) { if (h.yard < 1.05) { h.yard = 0; continue; } let mine = 0, theirs = 0; const spots: string[] = []; for (let u = h.a + 0.25; u < h.b; u += 0.5) for (let o = 0.3; o < h.yard; o += 0.5) { const k = cell(...at(h.f.w, u, o)), q = mask.get(k); mine++; if (q && Math.abs(q.f.w.dx * h.f.w.dx + q.f.w.dz * h.f.w.dz) < 0.99) theirs++; spots.push(k); } if (theirs > mine * 0.06) { h.yard = 0; continue; } for (const k of spots) mask.set(k, h); }
  }
  /** What a garden has when it would like this one. */
  const real = (l: Look['line'], { seen, low }: Look): Look['line'] => (l === 'hedge' || l === 'none' || seen.includes(l) ? l : low);
  const lawnAt = (h: Home): boolean => { let n = 0; for (const u of [0.2, 0.5, 0.8]) { const [x, z] = at(h.f.w, h.a + (h.b - h.a) * u, h.yard * 0.6); if (grass.inside(x, z)) n++; } return n > 1; };
  /** Free stretches of a line between two points before a wall; there is none where it would run along a house. */
  const runs = (w: Wall, u0: number, o0: number, u1: number, o1: number, r: number): [number, number][] => { const L = Math.hypot(u1 - u0, o1 - o0), n = Math.max(1, Math.round(L / 0.12)), l: [number, number][] = [], px = (w.dx * (o1 - o0) - w.nx * (u1 - u0)) / L, pz = (w.dz * (o1 - o0) - w.nz * (u1 - u0)) / L; let from = -1; for (let i = 0; i <= n + 1; i++) { let ok = i <= n; if (ok) { const [x, z] = at(w, u0 + ((u1 - u0) * i) / n, o0 + ((o1 - o0) * i) / n); ok = solid.ray(x, z, px, pz, 0.4) === Infinity && solid.ray(x, z, -px, -pz, 0.4) === Infinity && land.inside(x, z) && !road.inside(x, z) && !solid.inside(x, z) && !blocked(x, z, r) && paths.near(x, z, 1.1).d === Infinity; } if (ok && from < 0) from = i; if (!ok && from >= 0) { if (((i - 1 - from) / n) * L > 0.62) l.push([from / n, (i - 1) / n]); from = -1; } } return l; };
  /** Where the lines of this row run; the rows after it keep away, so that no two fences stand on one boundary. */
  let lines: [number, number][] = [];
  /** Puts a fence, a hedge or a low wall along such a line; the street is on the right of its direction. */
  const line = (kind: Look['line'], w: Wall, u0: number, o0: number, u1: number, o1: number, tint: number, seed: number, front: boolean): void => {
    if (kind === 'none' || Math.hypot(u1 - u0, o1 - o0) < 0.6) return; for (const [a, b] of runs(w, u0, o0, u1, o1, kind === 'hedge' ? 0.3 : kind === 'brick' ? 0.14 : 0.05)) {
      const p = (t: number): [number, number] => at(w, u0 + (u1 - u0) * t, o0 + (o1 - o0) * t), [x0, z0] = p(a), [x1, z1] = p(b), L = Math.hypot(x1 - x0, z1 - z0); for (let t = 0; t <= L; t += 0.4) lines.push([x0 + ((x1 - x0) * t) / L, z0 + ((z1 - z0) * t) / L]); if (kind === 'hedge') { out.hedges.push([Math.floor(hash1(seed, 21) * HEDGE.length), r2(0.72 + 0.3 * hash1(seed, 22)), r2(x0), r2(z0), r2(x1), r2(z1)]); count('hedges'); }
      else if (kind === 'brick') { const q = [PART.Wall, r3((x0 + x1) / 2), CURB_H, r3((z0 + z1) / 2), r3(yawOf(-(z1 - z0), x1 - x0)), r2(L), front ? 0.44 : 0.36, front ? 3 : 0, tint]; out.parts.push(q); count('low walls'); }
      else { out.fences.push([kind === 'iron' ? FENCE.Iron : FENCE.Picket, kind === 'iron' ? 0 : tint, r2(x0), r2(z0), r2(x1), r2(z1)]); count(`${kind} fences`); }
    }
  };
  const prop = (id: string, w: Wall, u: number, o: number, y: number, yaw: number): void => { const [x, z] = at(w, u, o); (out.props[id] ??= []).push([r2(x), r3(y), r2(z), r2(yaw)]); count(id); };
  const over1 = (l: readonly [number, number][], u: number, r: number): boolean => l.some(([a, b]) => u + r > a && u - r < b);
  const cart = (w: Wall, u: number, o: number, yaw: number): void => { const [x, z] = at(w, u, o); (ways.things.cart ??= []).push([r2(x), CURB_H, r2(z), r2(yaw)]); claim(x, z, 0.36); count('house carts'); };
  /** What others have before a stretch of wall: [along, away from it, radius]; trunks and poles count as thin. */
  const alien = (w: Wall, u0: number, u1: number, deep: number): [number, number, number][] => { const m = at(w, (u0 + u1) / 2, deep / 2), l: [number, number, number][] = []; for (const q of site.used.within(...m, Math.hypot(u1 - u0, deep) / 2 + 1.5)) { const k = `${q.x},${q.z}`; if (owner.get(k) === mine) continue; const u = (q.x - w.x0) * w.dx + (q.z - w.z0) * w.dz, o = (q.x - w.x0) * w.nx + (q.z - w.z0) * w.nz, r = trees.has(k) || q.v < 0.36 ? 0 : q.v; if (u > u0 - 0.6 - r && u < u1 + 0.6 + r && o > -r && o < deep + 0.6 + r) l.push([u, o, r]); } return l; };
  for (const [row, l] of all.entries()) {
    for (const [x, z] of lines) claim(x, z, 0.3); lines = []; mine = row;
    /** What reaches out from the walls of this row: from, to, how far. All the houses know it of each other. */
    const things: [number, number, number][] = [], out0 = (a: number, b: number): number => { let o = 0.1; for (const [p, q, d] of things) if (b > p && a < q) o = Math.max(o, d); return o; }, ways0: [number, number][] = [], stairs: [number, number][] = [];
    for (const [i, h] of l.entries()) {
      const { off } = h.f, m = h.mate; if (h.floor) things.push([off + h.p0 - 0.04, off + h.p1 + 0.04, h.floor + 0.09]); else if (h.flat) things.push([off + h.p0 - 0.04, off + h.p1 + 0.04, h.flat + 0.05]); if (h.deep) for (const [a, b] of h.steps) { things.push([off + a - 0.06, off + b + 0.06, h.deep + 0.1]); stairs.push([off + a - 0.05, off + b + 0.05]); }
      h.shared = !!m && !!h.deep && h.steps.some(([a, b]) => b - a > 2 || Math.abs((a + b) / 2 - h.u) > 0.4); h.mid = h.shared ? (m === l[i + 1] ? h.b : h.a) : h.steps.length ? (h.steps[0]![0] + h.steps[0]![1]) / 2 : h.u; h.half = h.shared || !h.deep ? 0.72 : 0.58; if (h.deep || h.yard) ways0.push([off + h.mid - h.half - 0.05, off + h.mid + h.half + 0.05]);
    }
    const traits = l.map((h, i) => { const first = h.mate && h.mate !== l[i + 1] ? h.mate : h, seed = Math.floor(hash1(first.f.w.b.seed, first.bay + 77) * 1e8); return { first, seed, pick: (k: number): number => hash1(seed, k), own: hash1(h.f.w.b.seed, h.bay + 5), line: h.yard < 1.9 || h.yard < h.deep + 0.3 ? 'none' : real(hash1(seed, 8) < 0.7 ? h.look.line : (['iron', 'hedge', 'picket', 'none', 'brick'] as const)[Math.floor(hash1(seed, 9) * 5)]!, h.look), lawn: h.yard > 0 && lawnAt(h), hedge: false, lo: i === 0 || (l[i - 1]!.f.next !== h.f && l[i - 1]!.f !== h.f), hi: i === l.length - 1 || (l[i + 1]!.f !== h.f && h.f.next !== l[i + 1]!.f) }; });
    l.forEach((h, i) => { const t = traits[i]!; if (t.line === 'hedge' && h.yard < h.deep + 0.7) t.line = h.look.seen.includes('iron') ? 'iron' : 'none'; }); // no room for leaves before the steps
    for (const t of traits) t.hedge = t.line === 'hedge' || (t.line === 'brick' && t.pick(12) < 0.5); // between neighbours
    /** Does a hedge stand at this end of a garden? */
    const hedged = (i: number, low: boolean): boolean => { const t = traits[i]!, q = traits[i - 1]; return low ? (t.lo ? t.hedge : l[i - 1] !== l[i]!.mate && !!q?.hedge) : t.hedge && (t.hi || l[i + 1] !== l[i]!.mate); };

    // ---- bins and bicycles first: beds and fences leave them their place
    for (const [i, h] of l.entries()) {
      const { f } = h, { w, g, yaw } = f, { pick, own, lo, hi, line: edge } = traits[i]!, Y = h.yard, a0 = h.a + (hedged(i, true) ? 0.36 : 0.1), b0 = h.b - (hedged(i, false) ? 0.36 : 0.1);
      if (own < 0.62) { // in the gap beside the house, else beside the porch, never before a door or a low window
        const want = own < 0.3 ? 2 : own < 0.36 ? 3 : 1, stands = (u: number, o: number): boolean => { const [x, z] = at(w, u, o); return land.inside(x, z) && !road.inside(x, z) && !solid.inside(x, z) && solid.near(x, z, 0.33).d === Infinity && !blocked(x, z, 0.32) && !mask.has(cell(x, z)) && !doorways.any(x, z, 0.95); }, gapAt = [lo ? h.a - 0.5 : null, hi ? h.b + 0.5 : null].find((u) => u !== null && stands(u, -0.75));
        if (gapAt !== undefined && gapAt !== null && pick(31) < 0.7) { for (let k = 0; k < Math.min(want, 2); k++) if (stands(gapAt, -0.75 - k * 0.84)) cart(w, gapAt, -0.75 - k * 0.84, yaw + (R() - 0.5) * 0.12); }
        else {
          const glass = f.raised ? [] : f.holes.filter((q) => q.kind === BAY.Window).map((q) => { const m = (q.bay + 0.5) * g.w, e = Math.min(0.37 * g.w, 1.05) + 0.13; return [m - e, m + e] as const; }), doors = f.holes.filter((q) => q.kind === BAY.Door).map((q) => [q.u0 - 0.1, q.u1 + 0.1] as const), over = (list: readonly (readonly [number, number])[], u: number): boolean => list.some(([a, b]) => u + 0.33 > a && u - 0.33 < b), rim = edge === 'none' ? 99 : Y - INSIDE[edge];
          const okay = (u: number): number => { const U = f.off + u, before = out0(U - 0.33, U + 0.33), o = before > 0.1 ? before + 0.41 : 0.47; if (u - 0.33 < a0 || u + 0.33 > b0 || over(ways0, U) || over(stairs, U) || (before <= 0.1 && over([...glass, ...doors], u)) || o + 0.4 > rim) return 0; const [x, z] = at(w, u, o); return span(f, u - 0.33, u + 0.33, 'steps') > o + 0.42 && !blocked(x, z, 0.3) && !doorways.any(x, z, 0.8) ? o : 0; };
          const spots: [number, number][] = [], low = h.u - h.a > h.b - h.u; for (let k = 0; k * 0.1 < h.b - h.a && spots.length < want; k++) { const u = low ? a0 + 0.36 + k * 0.1 : b0 - 0.36 - k * 0.1; if (spots.length && Math.abs(u - spots.at(-1)![0]) < 0.68) continue; const o = okay(u); if (o) { spots.push([u, o]); const [x, z] = at(w, u, o); (ways.things.cart ??= []).push([r2(x), CURB_H, r2(z), r2(yaw + (R() - 0.5) * 0.12)]); count('house carts'); } else if (spots.length) break; } for (const [u, o] of spots) { things.push([f.off + u - 0.4, f.off + u + 0.4, o + 0.46]); claim(...at(w, u, o), 0.36); }
        }
      }
      if (Y > 2.4 && own > 0.4 && own < 0.56) for (const low of h.u - h.a > h.b - h.u ? [true, false] : [false, true]) { const u = low ? a0 + 0.42 : b0 - 0.42, U = f.off + u, o = out0(U - 0.4, U + 0.4) + 0.05; if (over1(ways0, U, 0.4) || o + 1.85 > Y - 0.35 || span(f, u - 0.35, u + 0.35, 'yards') < o + 1.85) continue; const [x, z] = at(w, u, o + 0.92); if (blocked(x, z, 0.75) || doorways.any(x, z, 1.1)) continue; prop('bike_parked', w, u, o + 0.92, CURB_H, yaw + (R() < 0.5 ? 0 : Math.PI) + (R() - 0.5) * 0.08); claim(x, z, 0.8); things.push([U - 0.45, U + 0.45, o + 1.9]); break; }
    }

    for (const [i, h] of l.entries()) {
      const { f, look, mate } = h, { w, g, yaw } = f, { first, seed, pick, own, lawn, lo, hi } = traits[i]!, floorY = CURB_H + (f.raised ? RISE : 0), Y = h.yard, next = l[i + 1], pair = !!mate && !h.shared, base = (u: number): number => out0(f.off + u, f.off + u);
      // ---- on the porch and beside the door
      if (h.floor > 1.1 && h.p1 - h.p0 > 3 && !h.shared && !mate && own > 0.3 && own < 0.72) { const side = h.u > (h.p0 + h.p1) / 2 ? -1 : 1, m = (h.p0 + h.p1) / 2 + (side * (h.p1 - h.p0)) / 4; prop('muskoka_chair', w, m + (R() - 0.5) * 0.3, 0.62, floorY, yaw + (R() - 0.5) * 0.5); }
      if (h.floor > 1.1 && pick(3) < 0.55) for (const s of [-1, 1]) { const u = h.u + s * 0.84; if (u < h.p0 + 0.28 || u > h.p1 - 0.28 || R() < 0.3) continue; const kind = Math.floor(pick(5) * 3), size = r2(0.85 + 0.3 * R()); part(PART.Pot, w, yaw, u, 0.27, floorY, size, 0, kind, hex(POTS[Math.floor(pick(6) * POTS.length)]!)); const [x, z] = at(w, u, 0.27); out.plants.push([FLOWERS[Math.floor(pick(7) * FLOWERS.length)]!, r2(x), r2(floorY - CURB_H + 0.27 * size), r2(z), r2(0.62 * size)]); count('pots'); }
      if (h.deep && own < 0.58) part(PART.Mat, w, yaw, h.u, 0.34, floorY, 0.74, 0, Math.floor(own * 97) % 3);
      { const room = Math.min(0.8, (0.62 + 0.63 * g.w - 0.1) / 2), y = CURB_H + (f.raised ? RISE : 0.02); if (h.no) { part(PART.Number, w, yaw, h.u + Math.min(0.78, room), 0, y + 1.52, h.no, 0.105, own < 0.45 ? 1 : 0, own < 0.45 && w.b.wall[0] < 120 ? 0xe8e4da : 0x1c1a19); count('numbers'); } if (hash1(w.b.seed, h.bay + 9) < 0.6) { part(PART.Mailbox, w, yaw, h.u - room, 0, y + 1.16, 0, 0, Math.floor(own * 1000) % 3, hex(BOXES[Math.floor(hash1(w.b.seed, h.bay + 11) * BOXES.length)]!)); count('mailboxes'); } }
      if (!Y) { if (h.deep) out.yards.push(rect(w, h.a, h.b, -0.25, h.deep)); continue; }

      // ---- the garden: what bounds it towards the street, between neighbours and at the ends of the row
      const kind = traits[i]!.line, tint = kind === 'picket' ? trim(first.f.w) : kind === 'brick' ? w.b.wall[0] | (w.b.wall[1] << 8) | (w.b.wall[2] << 16) : 0, inset = kind === 'hedge' ? 0.3 : kind === 'brick' ? 0.12 : 0.05, D = Math.max(Y, h.deep); out.yards.push(rect(w, h.a, h.b, -0.25, D)); count('gardens'); count(lawn ? 'gardens on lawn' : 'gardens on slabs');
      /** The two sides of the way to the door; between the ways of a pair it is one piece, which the first of the two lays out. */
      const shift = next ? next.f.off - f.off : 0, sides: [number, number, number, number][] = []; if (!(pair && mate === l[i - 1])) sides.push([h.a, h.mid - h.half, lo ? 0.05 : 0, 0]); if (pair && mate === next && next.yard) sides.push([h.mid + h.half, next.mid + shift - next.half, 0, 0]); else if (!(h.shared && mate === next)) sides.push([h.mid + h.half, h.b, 0, hi ? 0.05 : 0]);
      for (const [a, b, p, q] of sides) if (!(pair && mate === next && a > h.mid && b - a < 1.7) && !(h.shared && ((mate === next && a > h.mid) || (mate === l[i - 1] && b < h.mid)))) {
        let u0 = a + (p || (a === h.a ? 0 : 0.04)), u1 = b - (q || (b === h.b ? 0 : 0.04)); if (Y - h.deep < 0.8) for (const [s0, s1] of stairs) if (s1 - f.off > u0 && s0 - f.off < u1) { if (s0 - f.off - u0 > u1 - s1 + f.off) u1 = s0 - f.off - 0.06; else u0 = s1 - f.off + 0.06; } // right before the steps it is open as wide as they are
        line(kind, w, u0, Y - inset, u1, Y - inset, tint, seed, true);
      }
      const side = (u: number, deep: number): void => { const k = traits[i]!.hedge ? 'hedge' : kind, r = k === 'hedge' ? 0.32 : 0.07; line(k, w, u, out0(f.off + u - r, f.off + u + r) + (k === 'hedge' ? 0.05 : -0.02), u, deep - (k === 'hedge' ? 0.62 : inset), tint, seed, false); };
      if (lo) side(h.a + 0.05, Y); if (hi) side(h.b - 0.05, Y); else if (next && next !== mate && next.yard > 0) side(h.b, traits[i + 1]!.line === kind ? Math.max(Y, next.yard) : Y);

      // ---- the path to the door, on slabs only one of brick; it ends before a tree
      if ((lawn || look.path === 1) && !(h.shared && mate === l[i - 1])) { const from = h.deep ? h.deep - 0.04 : h.flat || 0.05; let to = Y + (lawn ? 0.12 : 0); for (const [u, o, r] of alien(w, h.mid - h.half, h.mid + h.half, Y)) if (Math.abs(u - h.mid) < h.half + 0.16 + r && o + r > from) to = Math.min(to, o - (r || 0.45)); if (to - from > 0.35) part(PART.Path, w, yaw, h.mid, from, CURB_H, to - from, h.half * 2 - 0.02, look.path, hex(look.stone)); }

      // ---- beds fill what is left; on a lawn some keep to the wall and to the fence
      const front = Y - INSIDE[kind], stone = lawn ? 0 : 1, recipe = pick(10) < 0.6 ? look.recipe : [1, 3, 5, 2, 6, 3, 4, 0][Math.floor(pick(11) * 8)]!, plan = lawn ? (pick(13) < 0.4 ? 'full' : pick(13) < 0.86 ? 'edges' : 'none') : pick(13) < 0.8 ? 'full' : pick(13) < 0.93 ? 'edges' : 'none';
      const bed = (a0: number, b0: number, from: (u: number) => number, to: number): void => {
        let u0 = a0, u1 = b0, end = to; for (const [u, o, r] of alien(w, a0, b0, to)) { if (r) { if (u + r < u0 || u - r > u1 || o - r > end) continue; const low = from((u0 + u1) / 2), keep = [(u1 - u0) * (o - r - low), (u - r - u0) * (end - low), (u1 - u - r) * (end - low)], best = keep.indexOf(Math.max(...keep)); if (best === 0) end = o - r - 0.03; else if (best === 1) u1 = u - r - 0.03; else u0 = u + r + 0.03; } else if (Math.abs(o - end) < 0.42 && u > u0 - 0.3 && u < u1 + 0.3) end = o - 0.46; else if (o < end) { if (Math.abs(u - u0) < 0.36) u0 = u + 0.46; else if (Math.abs(u - u1) < 0.36) u1 = u - 0.46; } }
        if (u1 - u0 < 0.45) return; const cuts = [u0, u1, ...things.flatMap(([a, b]) => [a - f.off, b - f.off])].filter((u) => u >= u0 && u <= u1).sort((a, b) => a - b), pieces: { a: number; b: number; o: number }[] = [];
        for (let k = 1; k < cuts.length; k++) { const a = cuts[k - 1]!, b = cuts[k]!; if (b - a < 0.02) continue; const o = from((a + b) / 2), q = pieces.at(-1); if (q && Math.abs(q.o - o) < 0.05) { q.b = b; q.o = Math.max(q.o, o); } else pieces.push({ a, b, o }); }
        for (let k = pieces.length - 1; k >= 0; k--) { const q = pieces[k]!; if (q.b - q.a >= 0.3) continue; const n = pieces[k - 1] ?? pieces[k + 1]; if (!n) continue; n.o = Math.max(n.o, q.o); n.a = Math.min(n.a, q.a); n.b = Math.max(n.b, q.b); pieces.splice(k, 1); }
        let run: typeof pieces = []; const flush = (): void => { if (run.length && run.at(-1)!.b - run[0]!.a > 0.42) { const ring: number[] = [...at(w, run[0]!.a, end).map(r2), ...at(w, run.at(-1)!.b, end).map(r2)]; for (let k = run.length - 1; k >= 0; k--) for (const u of [run[k]!.b, run[k]!.a]) ring.push(...at(w, u, run[k]!.o).map(r2)); out.beds.push([recipe, stone, ...ring]); count('beds'); } run = []; };
        for (const q of pieces) { if (end - q.o > 0.42) run.push(q); else flush(); } flush();
      };
      if (plan !== 'none') for (const [a1, b1] of sides) { const a = a1 + (a1 === h.a ? (hedged(i, true) ? 0.34 : 0.13) : 0.03), b = b1 - (b1 === h.b ? (hedged(i, false) ? 0.34 : 0.13) : 0.03); if (b - a < 0.45) continue; if (plan === 'full' || front - Math.max(...[a, (a + b) / 2, b].map(base)) <= 2.3) bed(a, b, base, front); else { bed(a, b, (u) => (front - 0.62 > base(u) ? front - 0.62 : 99), front); bed(a, b, base, Math.min(...[a + 0.1, (a + b) / 2, b - 0.1].map(base)) + 0.85); } }
    }
  }

  const f0 = fronts.filter((f) => f.raised); ways.floors = [...(ways.floors ?? []), ...f0.map((f) => [r2(f.w.x0), r2(f.w.z0), Math.round(Math.atan2(f.w.dz, f.w.dx) * 1e3) / 1e3, packFloor(f.g)])];
  console.log(`houses: ${all.flat().length} doors in ${fronts.length} walls and ${rows.length} rows, ${f0.length} walls raised; ${Object.entries(tally).map(([k, v]) => `${k} ${v}`).join(', ')}`); return out;
}

/** Finds the street that doors in a wall look to, '' = none. */
function streetBefore(site: Site): (w: Wall, doors: readonly { x: number; z: number }[]) => string {
  const { edges } = site.streets, segs = new PointGrid<number>(12); edges.forEach((e, i) => { if (e.elev || !e.name) return; const L = lineLen(e.pts); for (let s = 0; s <= L; s += 4) { const p = pointAt(e.pts, s); segs.add(p.x, p.z, i); } });
  return (w, doors) => { let street = '', best = 1e9; for (const s of doors) for (const q of segs.within(s.x + w.nx * 8, s.z + w.nz * 8, 24)) { const front = (q.x - s.x) * w.nx + (q.z - s.z) * w.nz; if (front > 1 && q.d < best) { best = q.d; street = edges[q.v]!.name; } } return street; };
}

/** The numbers beside the doors: those of the map where it has one behind the door, else what lies between the next ones known in that street. */
async function numbers(site: Site, rows: Front[][], before: ReturnType<typeof streetBefore>): Promise<string> {
  const file = await readOsm(join(ROOT, 'data/raw/osm/Montreal.osm.pbf'), [WORLD.minX - 120, WORLD.minZ - 120, WORLD.maxX + 120, WORLD.maxZ], (t) => !!t['addr:housenumber'] && !!t['addr:street']), known: { x: number; z: number; n: number; street: string }[] = [], add = (x: number, z: number, t: Record<string, string>): void => { const n = parseInt(t['addr:housenumber']!, 10); if (n > 0 && n < 4000) known.push({ x, z: z + 0.75, n, street: t['addr:street']! }); }; // (that map lies 0.75 m north of the survey)
  for (const p of file.points) add(p.x, p.z, p.tags); for (const w of file.ways) { let x = 0, z = 0; const n = w.pts.length / 2; for (let i = 0; i < n; i++) { x += w.pts[i * 2]! / n; z += w.pts[i * 2 + 1]! / n; } add(x, z, w.tags); }
  const grid = new PointGrid<number>(25); known.forEach((k, i) => grid.add(k.x, k.z, i)); let real = 0, guessed = 0; const given = new Map<string, Set<number>>();
  interface Spot { h: Home; x: number; z: number; u: number }
  const plan: { w: Wall; street: string; spots: Spot[]; list: { u: number; n: number }[]; taken: Set<number> }[] = [];
  for (const row of rows) {
    const homes = row.flatMap((f) => f.homes); if (!homes.length) continue; const w = row[0]!.w, spots = homes.map((h): Spot => { const x = h.f.w.x0 + h.f.w.dx * h.u, z = h.f.w.z0 + h.f.w.dz * h.u; return { h, x, z, u: (x - w.x0) * w.dx + (z - w.z0) * w.dz }; }), first = spots[0]!, last = spots.at(-1)!;
    const street = before(w, [first, last]); if (!street) continue;
    const seen = new Map<number, { u: number; n: number }>(); for (const s of [first, last, spots[spots.length >> 1]!]) for (const q of grid.within(s.x - w.nx * 5, s.z - w.nz * 5, 75)) { const k = known[q.v]!, o = (k.x - w.x0) * w.nx + (k.z - w.z0) * w.nz; if (k.street === street && o < 3 && o > -17) seen.set(k.n, { u: (k.x - w.x0) * w.dx + (k.z - w.z0) * w.dz, n: k.n }); }
    if (!seen.size) continue; let list = [...seen.values()]; const odd = list.filter((q) => q.n % 2 === 1).length > list.length / 2 ? 1 : 0; list = list.filter((q) => q.n % 2 === odd).sort((a, b) => a.u - b.u); let taken = given.get(street); if (!taken) given.set(street, (taken = new Set())); plan.push({ w, street, spots, list, taken });
  }
  for (const { s, q, taken } of plan.flatMap(({ spots, list, taken }) => spots.flatMap((s) => list.map((q) => ({ s, q, taken, d: Math.abs(q.u - s.u) })))).filter((p) => p.d < 3.6).sort((a, b) => a.d - b.d)) if (!s.h.no && !taken.has(q.n)) { s.h.no = q.n; taken.add(q.n); real++; }
  for (const { w, street, spots, list, taken } of plan) {
    const a = list[0]!, z = list.at(-1)!, rise = z.n !== a.n ? Math.sign((z.n - a.n) * (z.u - a.u)) || 1 : (Math.abs(w.dx) > Math.abs(w.dz) ? (/ West$/.test(street) || (!/ East$/.test(street) && w.x0 < 300) ? w.dx < 0 : w.dx > 0) : w.dz < 0) ? 1 : -1;
    for (const s of spots) {
      if (s.h.no) continue; const lo = list.filter((q) => q.u <= s.u).at(-1), hi = list.find((q) => q.u > s.u), q = (lo ?? hi)!, n = lo && hi ? lo.n + 2 * Math.round(((hi.n - lo.n) * (s.u - lo.u)) / (hi.u - lo.u) / 2) : q.n + 2 * Math.round((rise * (s.u - q.u)) / 6 / 2);
      const free = (v: number): boolean => v > 0 && !taken.has(v) && !list.some((e) => e.n === v), min = lo && hi ? Math.min(lo.n, hi.n) : 1, max = lo && hi ? Math.max(lo.n, hi.n) : 9999, d = [0, 2, -2, 4, -4, 6, -6].find((e) => free(n + e) && n + e >= min && n + e <= max); if (d !== undefined) { s.h.no = n + d; taken.add(n + d); guessed++; }
    }
  }
  return `${real} numbers from the map, ${guessed} between them`;
}
