/**
 * Puts the real businesses of downtown Toronto on the walls they stand behind: right street, right side, right order, believable widths.
 *   bun tools/data/shops-real.ts [--csv <file>]      writes new shops into public/data/buildings.json, every building stays as it is
 * buildings.ts does the same during its run. Who is where: shops-lists.tsv (made by shops-merge.ts), corrected by hand in shops-known.ts.
 * Nothing is invented: where no list knows a shop there is a lobby, a plain wall or, on a shopping street, an empty shop to let.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Flatbush from 'flatbush';
import type { BuildingRec, BuildingsFile, ShopRec } from '../../src/shared/city-types.ts';
import { FacadeStyle } from '../../src/shared/city-types.ts';
import { frontOf, shopRoom, type ShopType } from '../../src/shared/shops.ts';
import { bounds, hash32, inRing } from './buildings-geom.ts';
import { LET, type Frontage, type Street } from './buildings-shops.ts';
import { CHINESE, GONE, KNOWN, NAMES, NOT, PATH, TRADES, type Known } from './shops-known.ts';
import { DOORS, LIST, read, readDoors, type Biz } from './shops-merge.ts';
import { DISTRICTS } from './places/all.ts';
import type { District } from './places/types.ts';
import { alike, sameHouse } from './shops-names.ts';
import { streetKey } from './shops-source.ts';
import { baked } from '../lib/where.ts';
import { DOWNTOWN, downtown, SHEET } from '../../src/shared/sheets.ts';

export interface Shop extends Biz { /** what the hand table says about the front */ hand?: Known }

/** Fronts in metres: narrowest, usual, widest. */
const WIDE: Record<ShopType, readonly [number, number, number]> = {
  cafe: [3.6, 6.5, 11], tea: [3.3, 5, 8], bakery: [3.6, 6, 10], sweets: [3.3, 5.2, 9], counter: [3.4, 5.6, 9.5], pizza: [3.4, 5.6, 9.5], burger: [4, 7.5, 13], breakfast: [4.2, 7.5, 12], bistro: [4.2, 7.5, 13], italian: [4.2, 7.5, 13], sushi: [3.6, 6.5, 11], noodles: [3.6, 6.5, 11], chinese: [4.2, 8, 14], pub: [4.5, 9, 14], sportsbar: [6, 12, 14], cocktail: [4, 7.5, 12], club: [4, 9, 13],
  fashion: [4, 8.5, 14], streetwear: [4, 7.5, 13], shoes: [3.8, 7, 12], jewelry: [3.3, 5, 9], optician: [3.6, 6, 10], cosmetics: [3.8, 7, 11], furniture: [4.5, 9, 14], florist: [3.4, 5.6, 9], books: [3.8, 7, 12], gifts: [3.5, 6.2, 11], gallery: [3.8, 7, 12], electronics: [3.6, 6.2, 11], grocery: [6, 13, 14], market: [3.6, 6.5, 11], liquor: [4.5, 9, 14],
  convenience: [3.4, 6, 10], cannabis: [3.5, 6, 10], pharmacy: [5, 12, 14], hair: [3.3, 5.4, 8.5], barber: [3.3, 5, 7.5], spa: [3.3, 5.4, 9], clinic: [3.4, 6.2, 10], cleaners: [3.3, 5.4, 8.5], bank: [5, 11, 14], bureau: [3.4, 5.8, 9], gym: [4.5, 9, 14], hotel: [5, 10, 14], theatre: [5, 12, 14], arcade: [4.5, 9, 14], vacant: [3.4, 6, 10],
};
/** Whoever cooks or pours has a licence and gets inspected: if only the map or a web directory still knows such a place, it has closed. */
const KITCHEN: ReadonlySet<ShopType> = new Set(['cafe', 'tea', 'bakery', 'sweets', 'counter', 'pizza', 'burger', 'breakfast', 'bistro', 'italian', 'sushi', 'noodles', 'chinese', 'pub', 'sportsbar', 'cocktail', 'club']);
/** SLIM: the narrowest Victorian front; PAD: masonry kept at the ends of a wall; the renderer takes 63 shops a wall. */
const SLIM = 3.25, PAD = 0.3, MOST = 60;

const MTL: [RegExp, number][] = [
  [/^(rue (ste|sainte) catherine (ouest|est)|rue cres|boulevard st laurent|rue st denis|rue st paul (ouest|est)|avenue (du )?mont royal (ouest|est)|place jacques cartier|rue de la gauchetiere ouest|rue prince arthur (ouest|est))$/, 1], [/^(rue sherbrooke (ouest|est)|rue (bishop|mackay|guy|peel|stanley|drummond|st jacques|notre dame (ouest|est)|clark|duluth (ouest|est))|avenue (mcgill college|duluth (ouest|est)|du parc)|boulevard de maisonneuve (ouest|est)|rue university|rue ontario est|rue rachel (ouest|est))$/, 0.8],
];
const PRIME: [RegExp, number][] = SHEET.id === 'montreal' ? MTL : [
  [/^(yonge st|queen st w|kensington ave|augusta ave|dundas sq|spadina ave|dundas st w|ossington ave)$/, 1], [/^(king st [we]|queen st e|church st|baldwin st|st andrew st|market st|john st|the esplanade|front st e)$/, 0.8], [/^(dundas st e|elm st|gerrard st [we]|front st w|wellington st [we]|adelaide st w|richmond st w|peter st|blue jays way|queens quay [we]|jarvis st|bay st|temperance st|colborne st|bathurst st|east liberty st|hanna ave|lynn williams st|atlantic ave|jefferson ave|fraser ave|liberty st)$/, 0.5],
];
/** How much of a shopping street this is, 0..1. */
const retail = (key: string): number => PRIME.find(([re]) => re.test(key))?.[1] ?? 0;

interface Wall { k: number; b: number; e: number; key: string; ax: number; az: number; tx: number; tz: number; len: number; area: number; /** metres to the middle of the street */ dist: number }
interface Claim { s: Shop; u: number; /** how much it wants this wall, for when there is not room for all */ want: number }
interface Span { s: Shop; u0: number; u1: number; /** second front of the same shop, round the corner */ again?: boolean }

const round = (v: number) => Math.round(v * 100) / 100;

/** The lists after the corrections by hand: those of shops-known.ts and those of the districts (places/). */
export function businesses(log: (s: string) => void = () => {}, more: readonly District[] = DISTRICTS): Shop[] {
  const KN = [...downtown(KNOWN), ...more.flatMap((d) => d.known)], GN = [...GONE, ...more.flatMap((d) => d.gone)], NM: Record<string, string> = Object.assign({}, NAMES, ...more.map((d) => d.names));
  const list: Shop[] = read(readFileSync(LIST, 'utf8')), doors = readDoors(readFileSync(DOORS, 'utf8')), not = new Set([...NOT.split(' · '), ...more.flatMap((d) => d.not)]), trade = new Map([...TRADES, ...more.flatMap((d) => d.trades)].flatMap(([kind, type, names]) => names.split(' · ').map((n) => [n, [kind, type] as const]))); let gone = 0, met = 0;
  const near = (where: string, s: Shop): boolean => { if (!DOWNTOWN) return false; if (where[0] !== '@') return where === '*' || where === s.street || where === `${s.no}${s.suf} ${s.street}`; const [x, z] = where.slice(1).split(',').map(Number) as [number, number]; return Math.hypot(s.x - x, s.z - z) < 20; };
  const kept = list.filter((s) => { const out = not.has(s.name) || KITCHEN.has(s.type) && !/[fl]/.test(s.from) && s.trust < 2 || PATH.has(`${s.no}${s.suf} ${s.street}`) || GN.some(([who, where]) => near(where, s) && (typeof who === 'string' ? alike(who, s.name) >= 0.9 : who.test(s.name))); if (out) gone++; return !out; });
  for (const s of kept) { const t = trade.get(s.name); if (t) { s.kind = t[0]; s.type = t[1]; } s.name = NM[s.name] ?? s.name; if (s.type === 'hotel') { s.crowd = false; if (s.level) { s.level = null; s.house = true; } } } // a hotel has its door on the street, whatever floor the lists found its desk on
  const door = (at: string) => { const m = /^(\d+)(1\/2|[A-Z])?\s+(.+)$/.exec(at), no = m ? Number(m[1]) : 0, suf = m?.[2] ?? '', street = streetKey(m ? m[3]! : at), row = doors.get(street) ?? []; return { no, suf, street, a: row.find((q) => q.no === no && q.suf === suf) ?? row.find((q) => q.no === no) ?? row.filter((q) => (q.no & 1) === (no & 1)).sort((p, q) => Math.abs(p.no - no) - Math.abs(q.no - no))[0] }; };
  for (const l of DOWNTOWN ? CHINESE.split('; ') : []) { const [name, at, zh] = l.split('|') as [string, string, string], a = door(at).a, s = a && kept.filter((q) => Math.hypot(q.x - a.x, q.z - a.z) < 45 && alike(q.name, name) >= 0.8).sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z))[0]; if (s) s.zh = zh; else log(`nobody at ${at} is called ${name}`); }
  for (const k of KN) {
    const { no, suf, street, a } = door(k.at);
    if (k.x === undefined && !a) throw new Error(`shops-known: nobody knows where this is: ${k.name}, ${k.at}`);
    const x = k.x ?? a!.x, z = k.z ?? a!.z, names = [k.name, ...(k.aka ?? [])], same = kept.filter((s) => Math.hypot(s.x - x, s.z - z) < 90 && (s.no === no && s.street === street || Math.hypot(s.x - x, s.z - z) < 40) && names.some((n) => Math.max(alike(n, s.name), sameHouse(n, s.name)) >= 0.7)), spot = k.x === undefined ? same.find((s) => s.exact) : undefined;
    for (const s of same) kept.splice(kept.indexOf(s), 1); if (same.length) met++;
    kept.push({ name: k.name, ...(k.zh ?? same.find((s) => s.zh)?.zh ? { zh: k.zh ?? same.find((s) => s.zh)!.zh! } : {}), kind: k.kind, type: k.type, tier: 1, no, suf, street, level: 0, x: spot?.x ?? x, z: spot?.z ?? z, exact: k.x !== undefined || !!spot, from: `h${same[0]?.from ?? ''}`, seen: same[0]?.seen ?? '2026-12', trust: 10, hand: k, ...(k.type === 'vacant' ? { vacant: true } : {}) });
  }
  log(`${list.length} businesses on the lists, ${gone} closed since or no shops, ${KN.length} by hand (${met} of them on the lists)`); return kept;
}

/** Shops on walls. `front` comes from findFrontage(). */
export function layoutShops(buildings: BuildingRec[], streets: Street[], front: Frontage, list: Shop[], log: (s: string) => void = () => {}): { shops: ShopRec[]; at: (Shop | null)[]; left: { s: Shop; why: string }[] } {
  const walls: Wall[] = []; for (const f of front.edges) { if (f.len < SLIM) continue; const o = buildings[f.b]!.outer, n = o.length, ax = o[f.e * 2]!, az = o[f.e * 2 + 1]!, q = bounds(o); walls.push({ k: walls.length, b: f.b, e: f.e, key: streetKey(streets[f.street]!.name), ax, az, tx: (o[(f.e * 2 + 2) % n]! - ax) / f.len, tz: (o[(f.e * 2 + 3) % n]! - az) / f.len, len: f.len, area: (q[2] - q[0]) * (q[3] - q[1]), dist: f.dist }); }
  const tree = new Flatbush(walls.length); for (const w of walls) { const x = w.ax + w.tx * w.len, z = w.az + w.tz * w.len; tree.add(Math.min(w.ax, x), Math.min(w.az, z), Math.max(w.ax, x), Math.max(w.az, z)); } tree.finish();
  const ground: number[] = [], boxes: [number, number, number, number][] = []; buildings.forEach((r, b) => { if (r.y0 < 0.5) { ground.push(b); boxes.push(bounds(r.outer)); } }); const homes = new Flatbush(ground.length); for (const q of boxes) homes.add(...q); homes.finish();
  const home = (x: number, z: number): number => { for (const k of homes.search(x, z, x, z)) if (inRing(x, z, buildings[ground[k]!]!.outer)) return ground[k]!; return -1; };
  const left: { s: Shop; why: string }[] = [], claims: Claim[][] = walls.map(() => []), hold = new Set(walls.map((w) => w.key));

  /** Where along the wall somebody stands, how far beyond its ends, how deep inside. */
  const see = (w: Wall, x: number, z: number) => { const u = (x - w.ax) * w.tx + (z - w.az) * w.tz; return { u: Math.max(0, Math.min(w.len, u)), over: Math.max(0, -u, u - w.len), deep: (x - w.ax) * w.tz - (z - w.az) * w.tx }; };
  const SIDE = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] } as const;
  const twins = new Map<number, Shop[]>(); // the same shop filed at both streets of its corner
  for (const s of list.slice().sort((a, b) => b.trust - a.trust)) {
    const at = home(s.x, s.z), steps = s.level !== null && s.level < 0; if (s.crowd && !s.exact) { left.push({ s, why: 'somewhere in a mall' }); continue; }
    const kin = twins.get(at) ?? []; if (at >= 0 && !s.vacant && kin.some((q) => alike(q.name, s.name) >= 0.9 && Math.hypot(q.x - s.x, q.z - s.z) < 80)) { left.push({ s, why: 'there already' }); continue; } twins.set(at, [...kin, s]);
    const named = s.street !== '' && hold.has(s.street), reach = s.house ? 60 : 48; let best: Wall | null = null, cost = s.house ? 46 : s.exact ? 30 : 26, spot = 0, inner = false;
    for (const k of tree.search(s.x - reach, s.z - reach, s.x + reach, s.z + reach)) {
      const w = walls[k]!, { u, over, deep } = see(w, s.x, s.z), same = !named || w.key === s.street, far = Math.abs(deep); if (over > (s.hand ? 30 : s.exact ? 6 : 16) || !s.hand && deep < -w.dist - 1) continue; /* never across the street */ if (s.hand?.side) { const [nx, nz] = SIDE[s.hand.side]; if (-w.tz * nx + w.tx * nz < 0.6) continue; }
      const c = over * 1.2 + (s.exact && !s.house ? far * (deep < 0 ? 1.2 : 0.45) : s.house ? far * 0.2 : deep < -2 ? 8 + far : Math.max(0, far - 10) * 0.3) + (same ? 0 : s.exact ? 13 : 26) + (at >= 0 && w.b !== at ? (s.house ? 20 : s.exact ? 7 : 3) : 0);
      if (c >= cost) continue; if (s.exact && !s.house && !s.hand && deep > (w.b === at && w.area < 900 ? 28 : same ? 17 : 12)) { inner = true; continue; } cost = c; best = w; spot = u; // a shop deep inside belongs to a mall, unless another street is close
    }
    if (!best) { left.push({ s, why: inner ? 'inside a large building' : 'no wall on a street near by' }); continue; }
    if (steps && (s.crowd || buildings[best.b]!.y1 > 25)) { left.push({ s, why: 'underground' }); continue; } // down some steps: under an old house that is a door and a sign on the street, under a tower it is the concourse
    claims[best.k]!.push({ s, u: spot, want: s.trust + (s.exact ? 1 : 0) + (s.level === 0 ? 0.6 : s.level === null ? 0 : steps ? -7.5 : -9) - (s.tier - 1) * 1.6 - (s.vacant ? 2.6 : 0) - cost / 25 });
    if (s.hand?.whole) for (const w of walls) if (w.b === best.b && w !== best && w.len > 5) claims[w.k]!.push({ s, u: w.len / 2, want: 20 });
  }

  const spans: Span[][] = walls.map((w) => {
    const l = claims[w.k]!.sort((a, b) => b.want - a.want || (a.s.name < b.s.name ? -1 : 1)), pad = w.len < 4.6 ? 0.08 : w.len < 14 ? 0.18 : PAD, lo = pad, hi = w.len - pad, row: Claim[] = [], late: Claim[] = [];
    for (const c of l) {
      if (row.some((q) => q.s.name === c.s.name || (q.s.exact && c.s.exact && alike(q.s.name, c.s.name) >= 0.85))) { left.push({ s: c.s, why: 'there already' }); continue; }
      if ((c.s.level ?? 0) >= 1 && !c.s.hand) { late.push(c); continue; }
      if (row.length < MOST && fits([...row, c], lo, hi, c.s.tier > 1 || c.s.vacant || c.s.trust < 2 || (c.s.level ?? 0) < 0 ? 0.55 : 0)) row.push(c); else left.push({ s: c.s, why: 'no room on the wall' });
    }
    // upstairs, but with a door and a sign on the street: only where nobody else is
    for (const c of late) if (c.s.tier === 1 && !row.length && w.len < 13 && !c.s.crowd) row.push(c); else left.push({ s: c.s, why: 'upstairs' });
    return grow(pack(row, lo, hi), lo, hi, retail(w.key));
  });

  // a shop on a corner has windows on both streets
  const byEdge = new Map(walls.map((w) => [`${w.b}:${w.e}`, w]));
  for (const w of walls) for (const end of [0, 1] as const) {
    const n = buildings[w.b]!.outer.length / 2, o = byEdge.get(`${w.b}:${(w.e + (end ? 1 : n - 1)) % n}`), row = spans[w.k]!, me = end ? row.at(-1) : row[0]; if (!o || !me || me.again || me.s.vacant || me.s.tier > 1 || me.s.hand?.whole || (end ? w.len - me.u1 : me.u0) > 0.9) continue;
    if ((w.tx * o.tz - w.tz * o.tx) * (end ? -1 : 1) < 0.6 || retail(w.key) < retail(o.key)) continue; // only round an outer corner, and only from the busier street into the quieter one
    const next = spans[o.k]!, first = end ? next[0] : next.at(-1), free = first ? (end ? first.u0 : o.len - first.u1) : o.len, pad = 0.35, [min, usual] = WIDE[me.s.type], width = Math.min(usual * 0.85, free - 2 * pad - (first ? 0.4 : 0), o.len * 0.7); if (width < Math.max(3.4, min * 0.85) || next.length >= MOST) continue;
    const span: Span = { s: me.s, u0: end ? pad : o.len - pad - width, u1: end ? pad + width : o.len - pad, again: true }; if (end) next.unshift(span); else next.push(span);
  }

  const shops: ShopRec[] = [], at: (Shop | null)[] = [], put = (w: Wall, u0: number, u1: number, s: Shop | null) => { shops.push({ name: s ? (s.zh && !s.name.includes(s.zh) ? `${s.name} ${s.zh}` : s.name) : 'For Lease', kind: s && !s.vacant ? s.kind : 'office', b: w.b, e: w.e, u0: round(u0), u1: round(u1), real: !!s && !s.vacant, type: s && !s.vacant ? s.type : 'vacant' }); at.push(s); };
  // rows of shops nobody has told us about: here and there one stands empty, never two side by side; the others are houses without a shop
  const bare = walls.flatMap((w) => spans[w.k]!.filter((q) => q.s.vacant).map((q): [number, number] => [w.ax + w.tx * (q.u0 + q.u1) / 2, w.az + w.tz * (q.u0 + q.u1) / 2])); let empty = 0;
  for (const w of walls) {
    const row = spans[w.k]!, r = buildings[w.b]!, x = w.ax + w.tx * w.len / 2, z = w.az + w.tz * w.len / 2; for (const q of row) put(w, q.u0, q.u1, q.s);
    if (!row.length && retail(w.key) >= 0.8 && w.len < 12 && (LET.get(r) ?? r).style === FacadeStyle.BrickVictorian && !r.name && (LET.get(r) ?? r).use !== 4 && hash32(w.ax, w.az, 11) % 100 < 34 && !bare.some(([p, q]) => Math.hypot(p - x, q - z) < 45)) { put(w, 0.2, w.len - 0.2, null); bare.push([x, z]); empty++; }
  }
  const order = shops.map((_, i) => i).sort((i, j) => shops[i]!.b - shops[j]!.b || shops[i]!.e - shops[j]!.e || shops[i]!.u0 - shops[j]!.u0), out = order.map((i) => shops[i]!), whose = order.map((i) => at[i]!);
  for (let i = 1; i < out.length; i++) { const p = out[i - 1]!, q = out[i]!; if (p.b === q.b && p.e === q.e && p.u1 > q.u0) p.u1 = q.u0; } // rounding must never create an overlap
  // a door and a window need three metres: a narrower front takes what is free beside it
  out.forEach((q, i) => {
    if (q.u1 - q.u0 >= 3) return; const o = buildings[q.b]!.outer, k = q.e * 2, m = (k + 2) % o.length, L = Math.hypot(o[m]! - o[k]!, o[m + 1]! - o[k + 1]!), beside = (j: number) => { const s = out[j]; return s && s.b === q.b && s.e === q.e ? s : null; };
    const lo = beside(i - 1)?.u1 ?? 0, hi = beside(i + 1)?.u0 ?? L; if (hi - lo < 3) return; const u = Math.max(lo, Math.min(hi - 3, (q.u0 + q.u1) / 2 - 1.5)); q.u0 = Math.floor(u * 100) / 100; q.u1 = Math.min(Math.floor(hi * 100) / 100, Math.round((q.u0 + 3.01) * 100) / 100);
  });
  const why = new Map<string, number>(); for (const q of left) why.set(q.why, (why.get(q.why) ?? 0) + 1);
  log(`${out.length} shop fronts: ${out.filter((s) => s.real).length} real (${spans.flat().filter((q) => q.again).length} of them round a corner), ${out.filter((s) => !s.real).length} to let (${empty} unknown to all lists); left out: ${[...why].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${k}`).join(', ')}`);
  return { shops: out, at: whose, left };
}

/** Can all of them stand on [lo, hi] near where they belong, each at its narrowest (`ease` 0) or nearer to its usual width (1)? */
function fits(row: Claim[], lo: number, hi: number, ease: number): boolean {
  if (row.length === 1) return true; const l = row.slice().sort((a, b) => a.u - b.u), w = l.map((c) => { const [min, use] = WIDE[c.s.type]; return min + (use - min) * ease; }); if (w.reduce((a, v) => a + v, 0) > hi - lo + 1e-6) return false;
  const p = squeeze(l.map((c) => c.u), w, lo, hi); return l.every((c, i) => Math.abs(p[i]! - c.u) <= (c.s.exact ? 6.5 : 11));
}
/** Middles of intervals of given widths, kept in order, without overlap, close to where they want to be. */
function squeeze(u: number[], w: number[], lo: number, hi: number): number[] {
  // neighbours that touch move together: the middle of a block is the mean of what its members want
  interface Block { from: number; to: number; w: number; sum: number; n: number; at: number } const B: Block[] = [], start = (b: Block) => Math.max(lo, Math.min(hi - b.w, b.sum / b.n));
  for (let i = 0; i < u.length; i++) { let b: Block = { from: i, to: i, w: w[i]!, sum: u[i]! - w[i]! / 2, n: 1, at: 0 }; b.at = start(b); for (;;) { const a = B.at(-1); if (!a || a.at + a.w <= b.at + 1e-9) break; B.pop(); b = { from: a.from, to: b.to, w: a.w + b.w, sum: a.sum + b.sum - a.w * b.n, n: a.n + b.n, at: 0 }; b.at = start(b); } B.push(b); }
  const out: number[] = []; for (const b of B) { let x = b.at; for (let i = b.from; i <= b.to; i++) { out.push(x + w[i]! / 2); x += w[i]!; } } return out;
}
/** Everybody at the usual width where there is room, narrower where there is not. */
function pack(row: Claim[], lo: number, hi: number): Span[] {
  const l = row.slice().sort((a, b) => a.u - b.u || (a.s.no - b.s.no)); if (!l.length) return []; const L = hi - lo, min = l.map((c) => Math.min(WIDE[c.s.type][0], L)), use = l.map((c, i) => Math.max(min[i]!, Math.min(L, c.s.hand?.w ?? WIDE[c.s.type][1]))), a = min.reduce((q, v) => q + v, 0), b = use.reduce((q, v) => q + v, 0), k = b > L ? (b - a > 1e-6 ? Math.max(0, (L - a) / (b - a)) : 0) : 1;
  const w = use.map((v, i) => min[i]! + (v - min[i]!) * k), p = squeeze(l.map((c) => c.u), w, lo, hi); return l.map((c, i) => ({ s: c.s, u0: p[i]! - w[i]! / 2, u1: p[i]! + w[i]! / 2 }));
}
/** Neighbours share the wall between them as far as their trade fills it; strips too thin for a shop go to whoever is next to them. */
function grow(row: Span[], lo: number, hi: number, shopping: number): Span[] {
  const n = row.length, room = (q: Span) => Math.max(0, (q.s.hand?.w ?? WIDE[q.s.type][2] * (n === 1 && hi - lo < 16 ? 1.12 : shopping > 0.7 ? 1 : 0.86)) - (q.u1 - q.u0));
  for (let i = 0; i <= n; i++) {
    const a = row[i - 1], b = row[i], g0 = a ? a.u1 : lo, g1 = b ? b.u0 : hi, g = g1 - g0; if (g < 0.02) continue;
    if (a && b) { const ra = room(a) * (i === n - 0 ? 1 : 0.7), rb = room(b) * 0.7, all = ra + rb, take = Math.min(g, all), pa = all ? (take * ra) / all : 0; a.u1 += pa; b.u0 -= all ? take - pa : 0; } else if (a) a.u1 += Math.min(g, room(a)); else if (b) b.u0 -= Math.min(g, room(b) * (n === 1 ? 0.5 : 0.7));
  }
  if (n) { const f = row[0]!; if (f.u0 > lo) f.u0 -= Math.min(f.u0 - lo, room(f)); }
  for (let i = 0; i <= n; i++) { const a = row[i - 1], b = row[i], g0 = a ? a.u1 : lo, g1 = b ? b.u0 : hi, g = g1 - g0; if (g < 0.02 || g >= 2.4) continue; const wa = a ? a.u1 - a.u0 : 99, wb = b ? b.u1 - b.u0 : 99; if (a && wa <= wb && wa + g < 15) a.u1 = g1; else if (b && wb + g < 15) b.u0 = g0; }
  return row;
}

/** The table for people: what stands where and who says so. */
export function csv(buildings: BuildingRec[], shops: ShopRec[], at: (Shop | null)[]): string {
  const q = (v: string | number | boolean | undefined) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
  return `address,name,kind,type,room,x,z,width,real,sources,last seen\n${shops.map((s, i) => { const a = at[i], f = frontOf(buildings[s.b]!, s); return [a?.no ? `${a.no}${a.suf} ${a.street}` : (a?.street ?? ''), s.name, s.kind, s.type, shopRoom(s), f.x.toFixed(1), f.z.toFixed(1), f.width.toFixed(1), s.real, a?.from ?? '', a?.seen ?? ''].map(q).join(','); }).join('\n')}\n`;
}

if (import.meta.main) {
  const { loadOsm } = await import('./buildings-osm.ts'), { OSM_PBF, RAW } = await import('./buildings-source.ts'), { findFrontage, publicStreets } = await import('./buildings-shops.ts'), { validate } = await import('./buildings-validate.ts'), { giveGrounds } = await import('./buildings-landmarks.ts');
  const path = baked('buildings.json'), file = JSON.parse(readFileSync(path, 'utf8')) as BuildingsFile, before = JSON.stringify(file.buildings), kept = file.buildings.map((b) => b.frontage), streets = publicStreets(loadOsm(OSM_PBF, join(RAW, 'osm-crop.json')));
  const front = findFrontage(file.buildings, streets), { shops, at } = layoutShops(file.buildings, streets, front, businesses(console.log), console.log); file.buildings.forEach((b, i) => { b.frontage = kept[i]!; }); file.shops = shops.filter((s) => { const f = file.buildings[s.b]!.frontage; return !f || f.includes(s.e); }); giveGrounds(file);
  if (JSON.stringify(file.buildings) !== before) throw new Error('the buildings changed'); const whose = new Map(shops.map((s, i) => [s, at[i]!])), v = validate(file); for (const e of v.errors) console.log('ERROR', e); if (v.errors.length) process.exit(1);
  writeFileSync(path, JSON.stringify(file)); const c = process.argv.indexOf('--csv'); if (c > 0) writeFileSync(process.argv[c + 1]!, csv(file.buildings, file.shops, file.shops.map((s) => whose.get(s) ?? null))); console.log(`wrote ${path}`);
}
