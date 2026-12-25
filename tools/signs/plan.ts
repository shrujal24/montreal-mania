/** Decides what hangs on every shopfront: context (street, district, house number), design by trade and building, spacing. */
import { DOWNTOWN, downtown, SHEET, type SheetId } from '../../src/shared/sheets.ts';
import type { BuildingsFile, ShopKind, StreetsFile } from '../../src/shared/city-types.ts';
import { FacadeStyle } from '../../src/shared/city-types.ts';
import { rng } from '../../src/core/geo.ts';
import { shopDoor } from '../../src/shared/shops.ts';
import { signBand } from '../../src/world/signs.ts';
import { lookOf } from './brands.ts';
import { branded, brandBlade, HOUSE } from './branded.ts';
import * as D from './designs.ts';
import { houseNumbers } from './doors.ts';
import { clamp, luma, pick, range, type Rand } from './draw.ts';
import { hash, isChain, resolveNames, splitName, subOf, type Sub } from './names.ts';

export interface Planned { shop: number; /** house number for the glass over the door */ number: string; made: D.Made; items: D.Item[]; name: string; district: string; rank: number }

// ---- where am I ------------------------------------------------------------------------------------------------------
/** Main streets as straight lines, used until streets.json exists: [name, axis the street runs along, position across]. */
const LINES: [string, 'x' | 'z', number, number, number][] = downtown([
  ['Yonge Street', 'z', 308, -1400, 640], ['Spadina Avenue', 'z', -1130, -1400, 640], ['Bay Street', 'z', 74, -1400, 640], ['Church Street', 'z', 603, -1400, 170], ['University Avenue', 'z', -297, -1400, 140], ['Jarvis Street', 'z', 817, -1400, -70], ['John Street', 'z', -688, -694, 134],
  ['Queen Street West', 'x', -539, -1380, 300], ['Queen Street East', 'x', -535, 300, 1180], ['King Street West', 'x', -160, -1380, 300], ['King Street East', 'x', -158, 300, 1180], ['Dundas Street West', 'x', -1020, -1380, 300], ['Dundas Street East', 'x', -956, 300, 1180],
  ['Richmond Street West', 'x', -451, -1380, 300], ['Adelaide Street West', 'x', -306, -1380, 300], ['Wellington Street West', 'x', -5, -1380, 300], ['Front Street West', 'x', 145, -1380, 300], ['Front Street East', 'x', -41, 300, 1180], ['Queens Quay West', 'x', 733, -1380, 231], ['Gerrard Street West', 'x', -1315, -328, 290], ['Gerrard Street East', 'x', -1312, 301, 1180],
]);
type Locate = (x: number, z: number, nx: number, nz: number) => { name: string; along: number; axis: 'x' | 'z' };
export function streetFinder(streets: StreetsFile | null): Locate {
  if (streets) {
    const C = 40, grid = new Map<number, number[]>(), seg: [number, number, number, number, string][] = [], key = (i: number, j: number) => i * 4096 + j;
    for (const e of streets.edges) {
      if (!e.name || e.cls === 'motorway' || e.cls === 'service' || e.elev) continue;
      for (let i = 2; i < e.pts.length; i += 2) {
        const a = e.pts[i - 2]!, b = e.pts[i - 1]!, c = e.pts[i]!, d = e.pts[i + 1]!, id = seg.push([a, b, c, d, e.name]) - 1;
        for (let q = Math.floor((Math.min(a, c) - 30 + 4000) / C); q <= Math.floor((Math.max(a, c) + 30 + 4000) / C); q++) for (let w = Math.floor((Math.min(b, d) - 30 + 4000) / C); w <= Math.floor((Math.max(b, d) + 30 + 4000) / C); w++) { const k = key(q, w); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(id); }
      }
    }
    return (x, z, nx, nz) => {
      let best = 1e9, name = '';
      for (const id of grid.get(key(Math.floor((x + 4000) / C), Math.floor((z + 4000) / C))) ?? []) {
        const [a, b, c, d, n] = seg[id]!, L = (c - a) ** 2 + (d - b) ** 2 || 1, t = clamp(((x - a) * (c - a) + (z - b) * (d - b)) / L, 0, 1), px = a + (c - a) * t - x, pz = b + (d - b) * t - z, q = Math.hypot(px, pz) || 1;
        const facing = (px * nx + pz * nz) / q; if (facing < 0.25) continue; // the street is in front of the wall, not behind it
        if (q / (0.4 + 0.6 * facing) < best) { best = q / (0.4 + 0.6 * facing); name = n; }
      }
      const axis = Math.abs(nx) > Math.abs(nz) ? 'z' : 'x'; return { name, along: axis === 'x' ? x : z, axis };
    };
  }
  return (x, z, nx, nz) => {
    const axis = Math.abs(nx) > Math.abs(nz) ? 'z' : 'x'; let best = 45, name = '';
    for (const [n, ax, at, lo, hi] of LINES) { if (ax !== axis) continue; const al = ax === 'x' ? x : z, ac = (ax === 'x' ? z : x) - at; if (al < lo || al > hi) continue; if (Math.abs(ac) < best && ac * (ax === 'x' ? nz : nx) < 0) { best = Math.abs(ac); name = n; } }
    return { name, along: axis === 'x' ? x : z, axis };
  };
}
/** Shopping strips of the other sheets, by street: small old houses with a shop in each, as a rule. */
const STRIPS: Partial<Record<SheetId, RegExp>> = {
  midtown: /^(Yonge|Eglinton|Mount Pleasant|Bayview|Avenue Road|Spadina)\b/, mimico: /^(Lake Shore Boulevard|Royal York|The Queensway|Islington|Mimico)\b/,
  queenspark: /^(Yonge|Bloor|Yorkville|Cumberland|Spadina|Harbord|College|Baldwin|Church|Dupont)\b/,
  montreal: /(Saint-Laurent|Saint-Denis|Mont-Royal|Crescent|Bishop|de la Montagne|Prince-Arthur|Duluth|Saint-Paul|Notre-Dame|Rachel|Ontario|du Parc)\b/,
};
export function districtAt(x: number, z: number, street = ''): string {
  if (SHEET.id === 'montreal') return x > 780 && x < 1080 && z > 130 && z < 330 ? 'chinatown' : /Sainte-Catherine/.test(street) ? (x > 1560 ? 'village' : 'yonge') : z > 420 && x > 560 && x < 1760 ? 'oldtown' : STRIPS.montreal!.test(street) ? 'queenwest' : x > -700 && x < 560 && z > -60 && z < 420 ? 'financial' : 'downtown';
  if (!DOWNTOWN) return /^Yonge/.test(street) ? 'yonge' : STRIPS[SHEET.id as SheetId]?.test(street) ? 'queenwest' : 'downtown';
  if ((x > -1215 && x < -1045 && z < -800) || (Math.abs(z + 1027) < 45 && x < -780) || (x > -1130 && x < -960 && z < -960 && z > -1060)) return 'chinatown';
  if (x < -1180 && z < -1055) return 'kensington';
  if (Math.abs(z + 539) < 48 && x < -330) return 'queenwest';
  if (Math.abs(x - 308) < 55 && z < -470) return 'yonge';
  if (Math.abs(x - 603) < 60 && z < -1150) return 'village';
  if (x > -1010 && x < -330 && z > -480 && z < 60) return 'entertainment';
  if (x >= -330 && x < 330 && z > -480 && z < 160) return 'financial';
  if (x >= 330 && z > -470) return 'oldtown';
  if (z > 330) return 'harbour';
  if (z < -1000 && Math.abs(x) < 330) return 'discovery';
  return 'downtown';
}

const BIG = /^(King|Queen|Dundas|Bay|Richmond|Adelaide|Wellington|Front|Church|Spadina|University|Jarvis|College|Gerrard|John|Augusta|Baldwin|Elm|Bremner|Queens Quay|Victoria|Peter|York|Simcoe|McCaul|Beverley|Sherbourne|Parliament|Mutual|The Esplanade|Market|Wood|Carlton)\b/;
/** Corners people come to see: signs here get close-up detail even in the single-mesh build. */
const SPOTS: [number, number, number][] = SHEET.id === 'midtown' ? [[0, 0, 110]] : SHEET.id === 'queenspark' ? [[622, -15, 110], [614, 1050, 80]] : SHEET.id === 'montreal' ? [[-320, -160, 110], [0, -165, 110], [-706, -200, 90], [608, -230, 100], [920, 230, 80], [1230, 640, 90], [982, -900, 80], [1484, -700, 80]] : downtown([[330, -950, 95], [-1130, -1025, 85], [-1215, -1120, 80], [-1130, -540, 60], [-688, -540, 70], [-688, -165, 75], [70, 140, 60], [640, -60, 80]]);
/** 4 = famous corners, 3 = main shopping strips, 2 = big streets, 1 = side streets, 0 = lanes and backs. */
export function rankAt(district: string, street: string, x: number, z: number): number {
  if (!street) return 0;
  if (!DOWNTOWN) return SPOTS.some(([a, b, r]) => Math.hypot(x - a, z - b) < r) ? 4 : STRIPS[SHEET.id as SheetId]?.test(street) || /^(chinatown|village|yonge)$/.test(district) ? 3 : /\b(Avenue|Road|Boulevard|Drive|avenue|boulevard|Sherbrooke|Sainte-Catherine|McGill|Peel|Guy|Berri)\b/.test(street) ? 2 : 1;
  if (SPOTS.some(([a, b, r]) => Math.hypot(x - a, z - b) < r)) return 4;
  if (district === 'chinatown' || district === 'kensington' || district === 'queenwest' || district === 'village') return 3;
  if (/^Yonge/.test(street) && z < 120) return 3;
  if (/^King Street W/.test(street) && x < -330 && x > -1010) return 3;
  if (/^(Front|King|Church|Wellington)\b/.test(street) && x > 250 && x < 900 && z > -200) return 3;
  if (/^(John|Peter|Richmond|Adelaide)\b/.test(street) && district === 'entertainment' && x < -560 && x > -900) return 3;
  return BIG.test(street) ? 2 : 1;
}

// ---- which design suits whom --------------------------------------------------------------------------------------------
type Id = 'board' | 'lightbox' | 'corner' | 'chalk' | 'gilt' | 'neon' | 'zh' | 'retro' | 'deco' | 'channel' | 'halo' | 'flatcut' | 'cloud' | 'minimal' | 'bulb' | 'awning' | 'canopy' | 'marquee';
/** What each trade hangs over its door in Toronto: mostly plastic boxes, lit letters and flat letters on a dark front; painted boards, gold leaf and neon here and there; chalk, cinema bulbs and two-tone cloud boards are rare. */
const W0: Record<ShopKind, Partial<Record<Id, number>>> = {
  cafe: { flatcut: 24, minimal: 22, channel: 16, lightbox: 9, board: 12, awning: 9, gilt: 3, neon: 3, chalk: 0.8, retro: 0.6 }, restaurant: { channel: 27, lightbox: 17, flatcut: 17, minimal: 10, awning: 10, board: 10, halo: 4, neon: 4, gilt: 4, cloud: 1.5, retro: 0.6, bulb: 0.4, deco: 0.4 },
  fastfood: { channel: 36, lightbox: 36, flatcut: 7, awning: 5, minimal: 4, cloud: 3, neon: 1.5, board: 1.5, retro: 0.6 }, bar: { flatcut: 20, board: 20, channel: 15, neon: 13, gilt: 10, lightbox: 9, minimal: 8, awning: 5, bulb: 1, deco: 0.6 },
  fashion: { minimal: 28, flatcut: 25, channel: 22, halo: 11, lightbox: 5, board: 3, awning: 3, gilt: 3, neon: 1 }, grocery: { lightbox: 40, awning: 22, channel: 22, board: 6, flatcut: 5, cloud: 1, retro: 0.6 },
  convenience: { corner: 36, lightbox: 38, awning: 14, channel: 9 }, pharmacy: { channel: 44, lightbox: 38, minimal: 6, flatcut: 6, halo: 4 }, bank: { channel: 42, halo: 24, flatcut: 18, minimal: 14 },
  beauty: { lightbox: 26, channel: 22, minimal: 18, flatcut: 16, awning: 8, halo: 4, neon: 2.5, board: 2, gilt: 2, cloud: 1.5 }, electronics: { lightbox: 42, channel: 40, minimal: 10, flatcut: 5, cloud: 1.5 }, books: { flatcut: 28, board: 20, channel: 14, awning: 12, lightbox: 12, minimal: 10, gilt: 5 },
  jewelry: { channel: 24, lightbox: 20, halo: 18, flatcut: 14, gilt: 12, awning: 7, minimal: 6 }, home: { flatcut: 27, channel: 26, minimal: 22, lightbox: 10, board: 7, halo: 6 }, bakery: { lightbox: 20, channel: 20, flatcut: 18, awning: 17, board: 14, minimal: 10, cloud: 1.5, retro: 1 }, gym: { channel: 46, minimal: 22, flatcut: 17, lightbox: 9, halo: 4 },
  hotel: { canopy: 38, halo: 34, flatcut: 11, channel: 9, gilt: 4 }, office: { minimal: 36, flatcut: 28, halo: 22, channel: 14 }, theatre: { marquee: 48, channel: 18, flatcut: 12, neon: 6, bulb: 5 }, cannabis: { minimal: 34, channel: 28, flatcut: 16, halo: 13, lightbox: 9 }, gallery: { minimal: 46, flatcut: 36, halo: 9 }, other: { lightbox: 30, channel: 26, flatcut: 17, minimal: 12, awning: 8, board: 5, halo: 2, gilt: 1.5 },
};
const OLD: Partial<Record<Id, number>> = { board: 1.45, gilt: 1.35, awning: 1.4, flatcut: 1.15, halo: 0.55, minimal: 0.75, channel: 0.85 };
const NEW: Partial<Record<Id, number>> = { board: 0.12, chalk: 0.1, gilt: 0.35, awning: 0.18, retro: 0.2, deco: 0.4, neon: 0.7, corner: 0.8, halo: 1.6, channel: 1.4, minimal: 1.35 };
const DIST: Record<string, Partial<Record<Id, number>>> = {
  chinatown: { zh: 60, lightbox: 1.6, awning: 1.4, minimal: 0.35, chalk: 0, gilt: 0.5 }, kensington: { board: 2.4, chalk: 2.5, awning: 1.8, minimal: 0.5, halo: 0.2, retro: 3, cloud: 1.5 }, queenwest: { board: 1.3, neon: 1.5, minimal: 1.1, lightbox: 0.85 }, yonge: { lightbox: 1.5, neon: 1.6, bulb: 3, cloud: 1.4, channel: 1.2, minimal: 0.6 },
  entertainment: { neon: 1.6, lightbox: 0.5, bulb: 2 }, financial: { lightbox: 0.2, corner: 0.5, retro: 0, cloud: 0.2, chalk: 0, halo: 1.6, flatcut: 1.2, awning: 0.4 }, village: { neon: 1.4, cloud: 1.4, retro: 1.4 }, oldtown: { board: 1.5, gilt: 1.6, awning: 1.3 }, harbour: { channel: 1.3, minimal: 1.2 },
};
/** Designs so usual that two of them side by side surprise nobody. */
const USUAL = /^(channel|flatcut|minimal|lightbox|zh)$/;
const heritageOf = (style: number) => ({ [FacadeStyle.BrickVictorian]: 1, [FacadeStyle.BrickHouse]: 1, [FacadeStyle.BrickWarehouse]: 0.8, [FacadeStyle.LimestoneClassic]: 0.65, [FacadeStyle.ConcreteSlab]: 0.2, [FacadeStyle.Blank]: 0.25 } as Record<number, number>)[style] ?? 0;

const FOOD = /^(cafe|restaurant|fastfood|bakery|bar|grocery)$/;
export function planCity(b: BuildingsFile, streets: StreetsFile | null, o: { only?: (i: number) => boolean; /** text of tools/data/shops-doors.tsv */ doors?: string } = {}): Planned[] {
  const find = streetFinder(streets), n = b.shops.length;
  const place = b.shops.map((s) => {
    const q = b.buildings[s.b]!, r = q.outer, m = r.length / 2, i = s.e, j = (s.e + 1) % m, x0 = r[i * 2]!, z0 = r[i * 2 + 1]!, dx = r[j * 2]! - x0, dz = r[j * 2 + 1]! - z0, L = Math.hypot(dx, dz) || 1, u = (s.u0 + s.u1) / 2, x = x0 + (dx / L) * u, z = z0 + (dz / L) * u, nx = -dz / L, nz = dx / L;
    const st = find(x + nx * 2, z + nz * 2, nx, nz), side = st.axis === 'x' ? (nz < 0 ? 1 : 0) : nx < 0 ? 1 : 0; // buildings facing north or west stand on the south / east side
    const door = shopDoor(s).u; return { x, z, L, street: st.name, along: st.along, side, district: districtAt(x, z, st.name), door: { street: st.name, x: x0 + (dx / L) * door, z: z0 + (dz / L) * door, tx: dx / L, tz: dz / L, nx, nz, width: s.u1 - s.u0 } };
  });
  const numbers = houseNumbers(o.doors ?? '', place.map((p, i) => (b.shops[i]!.type === 'vacant' ? null : p.door)));
  const names = resolveNames(b.shops, (i) => place[i]!.district === 'chinatown');
  const order = Array.from({ length: n }, (_, i) => i).filter((i) => !o.only || o.only(i)).sort((a, c) => { const p = place[a]!, q = place[c]!; return p.street < q.street ? -1 : p.street > q.street ? 1 : p.side - q.side || p.along - q.along || a - c; });
  const out: Planned[] = [], hist: { id: string; font: string; tint: string; key: string }[] = [], uses = new Map<string, number>();
  let lastBlade = { b: -1, e: -1, u: -1e9 };
  const inside = insideTest(b), solid = (x: number, z: number) => !!inside(x, z), spans = freeSpans(b, solid, (x, z) => !!inside(x, z, true)), seen = new Map<string, number>();
  names.forEach((q, i) => { if (b.shops[i]!.real) seen.set(q, (seen.get(q) ?? 0) + 1); });

  const second = secondFronts(b, place, names, spans);
  for (const i of order) {
    const span = spans[i]; if (!span || second.gone.has(i)) continue;
    if (b.shops[i]!.type === 'vacant') continue; // whoever was here has taken the sign along; the notice in the window is part of the front
    const rec = { ...b.shops[i]!, u0: span[0], u1: span[1] }, bl = b.buildings[rec.b]!, pl = place[i]!, name = names[i]!, house = HOUSE.find(([b, own]) => bl.name && b.test(bl.name) && !own.test(name))?.[2], look = house ?? (rec.real ? lookOf(name, pl.x, pl.z) : undefined), chain = !!look || isChain(name) || (rec.real && (seen.get(name) ?? 0) > 1), seed = chain ? hash(name, 5) : hash(name, Math.round(pl.x * 3 + pl.z * 7)), r = rng(seed), parts = splitName(name), H = bl.y1, sb = signBand(bl.groundH, H), band = { y0: sb.y0, y1: Math.min(sb.y1, sb.y0 + 1.42) }, W = rec.u1 - rec.u0, rank = rankAt(pl.district, pl.street, pl.x, pl.z);
    if (W < 1.6) continue; if (look?.up !== undefined) { band.y0 = look.up; band.y1 = Math.min(look.up + 1.42, H - 0.1); } const roof = look?.out ?? roofOver(b, inside, i, span, band); if (roof === null || band.y1 - band.y0 < 0.4) continue;
    const heritage = heritageOf(bl.style), glassTower = bl.style === FacadeStyle.GlassCurtain || bl.style === FacadeStyle.GlassCondo || bl.style === FacadeStyle.GoldGlass || bl.style === FacadeStyle.SteelGridDark;
    const sub: Sub = subOf(name, rec.kind, rec.type), zhOK = !look && (parts.zh ? rank > 0 : !rec.real && !chain && pl.district === 'chinatown'); // a real shop shows Chinese only when it has a Chinese name
    D.setTrade(rec.kind, sub);
    const s: D.Shop = { i, name, parts, sub, kind: rec.kind, chain, real: rec.real, W, y0: band.y0, y1: band.y1, heritage, district: pl.district, street: pl.street, number: numbers[i]!, type: rec.type ?? '', H, seed, rank };
    const ring = bl.outer, k1 = ((rec.e + 1) % (ring.length / 2)) * 2, ex = ring[rec.e * 2]!, ez = ring[rec.e * 2 + 1]!, tx = (ring[k1]! - ex) / pl.L, tz = (ring[k1 + 1]! - ez) / pl.L;
    /** Would something reaching `out` metres from the wall between a and b stay clear of the buildings? */
    const free = (a: number, c: number, out: number) => { for (const u of [a, (a + c) / 2, c]) for (const o of [0.35, out]) if (solid(ex + tx * u - tz * o, ez + tz * u + tx * o)) return false; return true; };

    // hang a small blade at one end when there is room for it
    const bladeP = (heritage > 0.5 ? 0.55 : 0.2) * ({ chinatown: 1.25, yonge: 1.2, financial: 0.35, kensington: 1.2, queenwest: 1.25, village: 1.2 }[pl.district] ?? 1) * (FOOD.test(rec.kind) || rec.kind === 'beauty' ? 1.15 : rec.kind === 'office' || rec.kind === 'bank' ? 0.35 : 1) * [0.15, 0.4, 0.6, 1.1, 1.3][rank]!;
    const left = r() < 0.5, bu = left ? rec.u0 + 0.2 : rec.u1 - 0.2, clash = lastBlade.b === rec.b && lastBlade.e === rec.e && Math.abs(bu - lastBlade.u) < 1.9;
    let blade = r() < bladeP && W > 3 && !clash && pl.L > 2.4 && roof === undefined && free(bu, bu, 1.05);
    const m0 = left && blade ? 0.42 : 0.1, m1 = !left && blade ? 0.42 : 0.1, u0 = rec.u0 + m0, w = W - m0 - m1;

    // candidate designs: draw several, keep the one that differs most from what hangs next door
    const wt = new Map<Id, number>();
    for (const [k, v] of Object.entries(W0[rec.kind]) as [Id, number][]) {
      let q = v * (heritage > 0.5 ? OLD[k] ?? 1 : heritage < 0.15 ? NEW[k] ?? 1 : 1) * (DIST[pl.district]?.[k] ?? 1);
      if (chain) q *= ({ channel: 2, halo: 1.6, minimal: 1.8, flatcut: 1.6, lightbox: 1 } as Partial<Record<Id, number>>)[k] ?? 0;
      if (k === 'corner' && W < 3.4) q *= 0.2; if (k === 'marquee' && (W < 4.5 || glassTower)) q = 0; if (k === 'awning' && (W < 2.4 || chain || band.y0 < 2.75)) q = 0; if (k === 'canopy' && W < 2.8) q = 0; if (q > 0 && (k === 'canopy' || k === 'marquee' || k === 'awning') && (roof !== undefined || !free(u0, u0 + w, k === 'awning' ? 1.4 : 1.9))) q = 0;
      if (q > 0) wt.set(k, q);
    }
    if (wt.has('neon') && rank < 3) wt.set('neon', wt.get('neon')! * 0.6);
    if (zhOK && parts.zh) wt.clear(); // whoever has a Chinese name writes it over the door
    if (zhOK) wt.set('zh', parts.zh ? 1 : DIST.chinatown!.zh! * (rec.kind === 'office' || rec.kind === 'cannabis' ? 0.25 : 1));
    if (chain && !wt.size) wt.set('channel', 1);
    if (chain) { wt.set('channel', (wt.get('channel') ?? 0) + 12); wt.set('minimal', (wt.get('minimal') ?? 0) + 8); wt.set('lightbox', (wt.get('lightbox') ?? 0) * 0.5 + (glassTower ? 1 : 6)); }
    // in towers and bank halls the coloured part is as long as the name, not as the front
    const known = look ? branded(s, look, r, u0, w, { quiet: glassTower || (pl.district === 'financial' && bl.style !== FacadeStyle.BrickVictorian && H > 30) }) : null;
    const total = [...wt.values()].reduce((a, c) => a + c, 0);
    const draw = (): Id => { let q = r() * total; for (const [k, v] of wt) if ((q -= v) <= 0) return k; return 'lightbox'; };
    let best: D.Made | null = null, bestCost = Infinity;
    for (let t = 0; t < (known ? 0 : chain ? 1 : rank > 1 ? 6 : 4); t++) {
      const id = draw(), made = build(id, s, r, u0, w), key = `${pl.street}|${pl.side}`;
      let cost = (USUAL.test(id) ? 0.15 : Math.log2(1 + (uses.get(made.id) ?? 0) / (1 + out.length / 40)) * 0.12) + t * 0.12;
      for (let k = 1; k <= 4 && k <= hist.length; k++) { const p = hist[hist.length - k]!; if (p.key !== key) break; const f = 1 / k; if (p.id.split('-')[0] === made.id.split('-')[0]) cost += (USUAL.test(id) ? 0.5 : 3.2) * f; if (p.font === made.font) cost += 1.6 * f; cost += Math.max(0, 1 - colourGap(p.tint, made.tint) / 90) * 1.3 * f; }
      if (cost < bestCost) { best = made; bestCost = cost; }
    }
    const made = houseStyle(bl.osm, pl.z, s, r, u0, w) ?? known ?? best!; D.noteFont(made.font); const items = [...made.items], signLow = Math.min(...items.filter((q) => q.t === 'box' || q.t === 'cut' || q.t === 'slab').map((q) => (q as { y: number; h: number }).y - (q as { h: number }).h / 2), 99);
    uses.set(made.id, (uses.get(made.id) ?? 0) + 1); hist.push({ id: made.id, font: made.font, tint: made.tint, key: `${pl.street}|${pl.side}` });
    const big = items.some((q) => q.t === 'awning' || q.t === 'canopy' || q.t === 'marquee');

    // small shade under the sign
    const top = band.y0 + 0.06, val = 0.24, drop = Math.min(0.62, top - val - 2.42);
    if (!big && !look && drop > 0.24 && w > 2.4 && signLow > top - 0.02 && free(u0, u0 + w, 1.2) && r() < ({ cafe: 0.4, bakery: 0.45, grocery: 0.55, restaurant: 0.32, fashion: 0.18, jewelry: 0.22, books: 0.3, beauty: 0.22, convenience: 0.3 }[rec.kind as string] ?? 0.08) * (heritage > 0.5 ? 1.15 : 0.45) * (chain ? 0.35 : 1) * [0.2, 0.4, 0.65, 1.1, 1.3][rank]!) {
      const f = D.cloth(r, (q) => colourGap(q.a, made.tint) > 40), written = r() < (rank > 1 ? 0.5 : 0.2) && !chain;
      const it: D.Item = { t: 'awning', u: u0 + w / 2, w: Math.min(w, 9), y: top, drop, proj: range(r, 0.85, 1.15), val, fabric: f.id, form: r() < 0.3 ? 'retract' : 'slope', edge: written ? 'straight' : pick(r, ['straight', 'scallop', 'scallop', 'wave'] as const) };
      if (written) { if (f.b) it.edge = 'band'; it.s = D.awningText({ ...s, parts: r() < 0.5 && !rec.real ? { main: (D.tagline(s, r) ?? parts.main) } : parts }, r, f, it.w, val, false); it.on = 'valance'; }
      items.push(it);
    }
    // projecting signs
    if (blade) {
      const kind = zhOK ? pick(r, ['zh', 'zh', 'zh', 'box']) : pl.district === 'chinatown' && !chain ? pick(r, ['box', 'box', 'panel']) : heritage > 0.5 ? pick(r, chain ? ['panel', 'box'] : ['panel', 'panel', 'round', 'round', 'enamel', 'box']) : pick(r, chain ? ['box', 'panel'] : ['box', 'box', 'round', 'panel']);
      const y = clamp(3.18, 3.0, 3.4), bi = look ? brandBlade(s, look, r, bu, y) : kind === 'zh' ? D.bladeBox(s, r, bu, y, true) : kind === 'box' ? D.bladeBox(s, r, bu, y, false) : kind === 'round' ? D.bladeRound(s, r, bu, y) : kind === 'enamel' ? D.bladeEnamel(s, r, bu, y) : D.bladePanel(s, r, bu, y);
      bi.y = Math.max(bi.y, 2.62 + bi.h / 2); if (bi.y + bi.h / 2 + 0.3 > H - 0.1) blade = false; else { items.push(bi); lastBlade = { b: rec.b, e: rec.e, u: bu }; }
    }
    // tall sign on the upper storeys
    const tallP = ({ chinatown: 0.34, yonge: 0.3, entertainment: 0.13, queenwest: 0.1, kensington: 0.08, village: 0.14 }[pl.district] ?? 0.03) * (rec.kind === 'hotel' || rec.kind === 'theatre' ? 3 : FOOD.test(rec.kind) ? 1.3 : /office|bank|gallery|cannabis/.test(rec.kind) ? 0.1 : 0.8);
    if (!glassTower && !chain && bl.style !== FacadeStyle.LimestoneClassic && H > bl.groundH + 3.4 && W > 3.4 && rank > 1 && r() < tallP * (zhOK || !rec.real ? 1 : 0.6) && free(left ? rec.u1 - 0.3 : rec.u0 + 0.3, left ? rec.u1 - 0.3 : rec.u0 + 0.3, 1.3) && !(lastBlade.b === rec.b && lastBlade.e === rec.e && Math.abs((left ? rec.u1 : rec.u0) - lastBlade.u) < 1.5)) {
      const tu = left ? rec.u1 - 0.3 : rec.u0 + 0.3, t = D.bladeTall(s, r, tu, bl.groundH + 0.75, Math.min(5.2, H - bl.groundH - 1.4), zhOK); if (t) { items.push(t); if (!left) lastBlade = { b: rec.b, e: rec.e, u: tu }; else lastBlade = { b: rec.b, e: rec.e, u: tu }; }
    }
    if (rank > 0 && ((rec.kind === 'office' && r() < 0.6) || (rec.kind === 'hotel' && r() < 0.6))) items.push({ t: 'vinyl', s: D.plaque(s, r), u: rec.u0 + 0.36, y: 1.72, w: 0.52, h: 0.34, face: 'metal' });
    if (roof !== undefined) { // under a canopy or on its front edge: only what lies flat, and no lamps on arms
      for (let k = items.length - 1; k >= 0; k--) { const q = items[k]!; if (q.t === 'box' || q.t === 'cut' || q.t === 'slab') q.z += roof; else if (q.t !== 'vinyl') items.splice(k, 1); }
    }
    if (second.plain.has(i)) { const plain = made.items.filter((q) => q.t === 'slab'); if (plain.length) out.push({ shop: i, number: '', made, items: plain, name, district: pl.district, rank }); continue; }
    out.push({ shop: i, number: numbers[i]!, made, items, name, district: pl.district, rank });
  }
  return out;
}
/**
 * A business with several fronts side by side has its name on the widest of them; the others keep the plain band (`plain`). Pieces of one
 * wall become one front (`spans` grows, the rest is `gone`). Round a corner each street gets the name.
 */
function secondFronts(b: BuildingsFile, place: { x: number; z: number; door: { nx: number; nz: number } }[], names: string[], spans: ([number, number] | null)[]): { plain: Set<number>; gone: Set<number> } {
  const by = new Map<string, number[]>(), plain = new Set<number>(), gone = new Set<number>(), W = (i: number) => spans[i]![1] - spans[i]![0];
  b.shops.forEach((s, i) => { if (!s.real || s.type === 'vacant' || !spans[i]) return; const k = `${names[i]}|${s.b}`, l = by.get(k); if (l) l.push(i); else by.set(k, [i]); });
  for (const l of by.values()) {
    if (l.length < 2) continue; const has: number[] = [];
    for (const i of l) for (const j of l) { if (i === j || gone.has(i) || gone.has(j) || b.shops[i]!.e !== b.shops[j]!.e) continue; const p = spans[i]!, q = spans[j]!; if (q[0] < p[1] - 0.01 || q[0] - p[1] > 0.6) continue; spans[i] = [p[0], q[1]]; gone.add(j); }
    for (const i of l.filter((i) => !gone.has(i)).sort((a, c) => W(c) - W(a) || a - c)) { const p = place[i]!; if (has.some((j) => { const q = place[j]!, same = p.door.nx * q.door.nx + p.door.nz * q.door.nz, d = Math.hypot(p.x - q.x, p.z - q.z); return (same > 0.9 && d < 22) || (same > 0.55 && d < 9 && W(i) < 5); })) plain.add(i); else has.push(i); }
  }
  return { plain, gone };
}
/** Houses that give all their shops one sign: green awnings with yellow lettering on the street-level bays of St. Lawrence Market South (its other shops lie under the terrace). */
function houseStyle(osm: string | undefined, z: number, s: D.Shop, r: Rand, u0: number, w: number): D.Made | null {
  if (osm !== 'w24626769' || z > 43) return null; const f = D.HOUSE_FABRICS.find((q) => q.id === 'market')!, val = 0.36, top = s.y1 - 0.04;
  return { id: 'awning', items: [{ t: 'awning', u: u0 + w / 2, w, y: top, drop: top - val - 2.42, proj: 1.35, val, fabric: f.id, form: 'slope', edge: 'straight', s: D.awningText(s, r, f, w, val, false), on: 'valance' }], font: 'awning', tint: f.a };
}
export function build(id: Id, s: D.Shop, r: Rand, u0: number, w: number): D.Made {
  switch (id) {
    case 'board': return D.board(s, r, u0, w); case 'lightbox': return D.lightbox(s, r, u0, w); case 'corner': return D.corner(s, r, u0, w); case 'chalk': return D.chalk(s, r, u0, w); case 'gilt': return D.gilt(s, r, u0, w); case 'neon': return D.neon(s, r, u0, w);
    case 'zh': return D.chinatown(s, r, u0, w); case 'retro': return D.retro(s, r, u0, w); case 'deco': return D.deco(s, r, u0, w); case 'channel': return D.channel(s, r, u0, w); case 'halo': return D.halo(s, r, u0, w); case 'flatcut': return D.flatcut(s, r, u0, w);
    case 'cloud': return D.cloud(s, r, u0, w); case 'minimal': return D.minimal(s, r, u0, w); case 'bulb': return D.bulbSign(s, r, u0, w); case 'marquee': return D.marquee(s, r, u0, w);
    case 'awning': {
      const f = D.cloth(r), aw = Math.min(w, 8.5), top = s.y1 - 0.12, val = 0.36, drop = clamp(top - val - 2.5, 0.5, 1.25), proj = range(r, 1.05, 1.35), len = Math.hypot(drop, proj), form = r() < 0.22 ? 'dome' as const : 'slope' as const, onSlope = form === 'slope' && !f.b && len > 1.15 && r() < 0.65;
      const it: D.Item = { t: 'awning', u: u0 + w / 2, w: aw, y: top, drop, proj, val, fabric: f.id, form, edge: onSlope ? pick(r, ['straight', 'scallop', 'wave'] as const) : f.b ? 'band' : 'straight', s: D.awningText(s, r, f, aw, val, onSlope, len * 0.62), on: onSlope ? 'slope' : 'valance' };
      return { id: 'awning', items: [it], font: 'awning', tint: f.a };
    }
    case 'canopy': {
      const cw = Math.min(w, 5.2), h = 0.34, body = pick(r, ['black', 'bronze', 'charcoal', 'alu', 'white'] as D.Body[]), t = D.canopyText(s, r, cw, h, luma(D.bodyHex(body)) < 0.3), y = clamp(s.y0 + 0.1, 2.9, 3.6);
      return { id: 'canopy', items: [{ t: 'canopy', u: u0 + w / 2, w: cw, y, proj: range(r, 1.4, 1.9), h, body, rods: r() < 0.6, s: t.s, face: t.face }], font: 'canopy', tint: D.bodyHex(body) };
    }
  }
}
/**
 * The stretch of wall each shop can really use. Map buildings overlap here and there, so a front may be buried in the
 * neighbour (no sign), partly covered (sign on the free part) or share its wall with another front (the better one wins).
 */
function freeSpans(b: BuildingsFile, solid: (x: number, z: number) => boolean, ground: (x: number, z: number) => boolean): ([number, number] | null)[] {
  const fr = b.shops.map((s) => { const r = b.buildings[s.b]!.outer, m = r.length / 2, j = (s.e + 1) % m, x = r[s.e * 2]!, z = r[s.e * 2 + 1]!, dx = r[j * 2]! - x, dz = r[j * 2 + 1]! - z, L = Math.hypot(dx, dz) || 1; return { x, z, tx: dx / L, tz: dz / L, L }; });
  const span = (i: number, solid: (x: number, z: number) => boolean): [number, number] | null => {
    const s = b.shops[i]!, f = fr[i]!, hit = (u: number, o: number) => solid(f.x + f.tx * u - f.tz * o, f.z + f.tz * u + f.tx * o); let best: [number, number] = [0, 0], a = NaN;
    const n = Math.max(3, Math.ceil((s.u1 - s.u0) / 0.25)), at = (i: number) => s.u0 + 0.06 + ((s.u1 - s.u0 - 0.12) * i) / n;
    for (let i = 0; i <= n + 1; i++) { const ok = i <= n && !hit(at(i), 0.16); if (ok && Number.isNaN(a)) a = at(i); if (!ok && !Number.isNaN(a)) { const e = at(i - 1); if (e - a > best[1] - best[0]) best = [a, e]; a = NaN; } }
    if (best[1] - best[0] < Math.max(1.7, (s.u1 - s.u0) * 0.35)) return null;
    let u0 = best[0] <= s.u0 + 0.07 ? s.u0 : best[0] + 0.1, u1 = best[1] >= s.u1 - 0.07 ? s.u1 : best[1] - 0.1;
    if (hit(u0 - 0.08, 0.3)) u0 += 0.22; if (hit(u1 + 0.08, 0.3)) u1 -= 0.22; // inner corner: leave room for the sign round the bend
    return [u0, u1];
  };
  const out = b.shops.map((_, i) => span(i, solid) ?? span(i, ground)); // a front that lies wholly behind a canopy or under a storey that juts out counts too, see roofOver
  const C = 12, grid = new Map<string, number[]>(), mid = (i: number) => { const f = fr[i]!, s = b.shops[i]!, u = (s.u0 + s.u1) / 2; return [f.x + f.tx * u, f.z + f.tz * u] as const; };
  b.shops.forEach((_, i) => { if (!out[i]) return; const [x, z] = mid(i), k = `${Math.floor(x / C)},${Math.floor(z / C)}`; const l = grid.get(k); if (l) l.push(i); else grid.set(k, [i]); });
  const worth = (i: number) => (b.shops[i]!.real ? 4 : 0) + Math.min(3, (b.shops[i]!.u1 - b.shops[i]!.u0) / 4) + (i % 7) * 0.01;
  b.shops.forEach((s, i) => {
    const f = fr[i]!, [mx, mz] = mid(i), gx = Math.floor(mx / C), gz = Math.floor(mz / C);
    for (let q = gx - 1; q <= gx + 1; q++) for (let w = gz - 1; w <= gz + 1; w++) for (const j of grid.get(`${q},${w}`) ?? []) {
      const me = out[i], o = out[j]; if (j === i || !me || !o || worth(j) < worth(i) || (worth(j) === worth(i) && j > i)) continue; const g = fr[j]!; if (g.tx * f.tx + g.tz * f.tz < 0.85) continue;
      const lat = (g.x + g.tx * o[0] - f.x) * -f.tz + (g.z + g.tz * o[0] - f.z) * f.tx; if (Math.abs(lat) > 0.6) continue;
      const a = (g.x + g.tx * o[0] - f.x) * f.tx + (g.z + g.tz * o[0] - f.z) * f.tz, c = (g.x + g.tx * o[1] - f.x) * f.tx + (g.z + g.tz * o[1] - f.z) * f.tz, lo = Math.max(a, me[0]), hi = Math.min(c, me[1]); if (hi - lo < 0.12) continue;
      const left = lo - me[0], right = me[1] - hi; if (Math.max(left, right) < Math.max(1.8, (s.u1 - s.u0) * 0.4)) { out[i] = null; break; } if (left > right) me[1] = lo - 0.06; else me[0] = hi + 0.06;
    }
  });
  return out;
}
/** What stands or hangs at this place at the height of the signs: the building with the lowest underside; with `ground` only those that stand on it. */
type Inside = (x: number, z: number, ground?: boolean) => { y0: number; y1: number } | null;
function insideTest(b: BuildingsFile): Inside {
  const C = 32, grid = new Map<number, number[]>(), key = (i: number, j: number) => i * 4096 + j, cell = (v: number) => Math.floor((v + 4096) / C);
  b.buildings.forEach((q, n) => {
    if (q.y0 > 4 || q.y1 < 2.6) return; let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let i = 0; i < q.outer.length; i += 2) { x0 = Math.min(x0, q.outer[i]!); x1 = Math.max(x1, q.outer[i]!); z0 = Math.min(z0, q.outer[i + 1]!); z1 = Math.max(z1, q.outer[i + 1]!); }
    for (let i = cell(x0); i <= cell(x1); i++) for (let j = cell(z0); j <= cell(z1); j++) { const k = key(i, j); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(n); }
  });
  return (x, z, ground) => {
    let low: { y0: number; y1: number } | null = null;
    for (const n of grid.get(key(cell(x), cell(z))) ?? []) { const q = b.buildings[n]!, r = q.outer; if ((ground && q.y0 >= 2.5) || (low && low.y0 <= q.y0)) continue; let inside = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const zi = r[i + 1]!, zj = r[j + 1]!; if (zi > z !== zj > z && x < ((r[j]! - r[i]!) * (z - zi)) / (zj - zi) + r[i]!) inside = !inside; } if (inside) low = q; }
    return low;
  };
}
/**
 * A canopy or a storey that juts out over the front. The band then ends under it; where too little is left the sign goes to its
 * front edge. Gives how far the sign comes forward, undefined under the open sky, null where neither works. Changes `band`.
 */
function roofOver(b: BuildingsFile, inside: Inside, shop: number, [u0, u1]: [number, number], band: { y0: number; y1: number }): number | null | undefined {
  const s = b.shops[shop]!, r = b.buildings[s.b]!.outer, m = r.length / 2, j = (s.e + 1) % m, x = r[s.e * 2]!, z = r[s.e * 2 + 1]!, dx = r[j * 2]! - x, dz = r[j * 2 + 1]! - z, L = Math.hypot(dx, dz) || 1, tx = dx / L, tz = dz / L, at = (u: number, o: number) => inside(x + tx * u - tz * o, z + tz * u + tx * o);
  const us = [0.04, 0.27, 0.5, 0.73, 0.96].map((f) => u0 + (u1 - u0) * f), over = us.map((u) => at(u, 0.16)).filter((q) => q && q.y0 >= 2.5) as { y0: number; y1: number }[]; if (!over.length) return undefined;
  const low = over.reduce((a, c) => (c.y0 < a.y0 ? c : a)); if (low.y0 - 0.05 - band.y0 >= 0.4) { band.y1 = Math.min(band.y1, low.y0 - 0.05); return 0; }
  const out = us.map((u) => { let o = 0.2; while (o < 8 && at(u, o)) o += 0.04; return o; }), far = Math.max(...out); if (far >= 8 || far - Math.min(...out) > 0.3) return null;
  band.y0 = low.y0 + 0.08; band.y1 = Math.min(low.y1 - 0.06, low.y0 + 0.95); return far;
}
export function colourGap(a: string, b: string): number {
  const p = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16)), q = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return Math.hypot((p[0]! - q[0]!) * 0.9, (p[1]! - q[1]!) * 1.2, (p[2]! - q[2]!) * 0.7);
}
