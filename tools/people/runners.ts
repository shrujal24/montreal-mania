/**
 * How many men run past without a shirt? The living city at places by the lake and elsewhere, everybody cast as src/world/crowd.ts does it; counted is who comes within 25 m of the place.
 *
 *   bun tools/people/runners.ts [minutes = 10] [folder with people.json] [--town]      (--town: three places away from the lake instead)
 */
import { CitySim } from '../../src/sim/index.ts';
import { PFLAG, WHO } from '../../src/sim/types.ts';
import { Looks, wornOf, type Worn } from '../../src/world/looks.ts';
import { loadPeople } from '../../src/world/people-assets.ts';
import { lakeside, mild } from '../../src/world/shirtless.ts';
import { suited } from '../../src/world/wardrobe.ts';
import { env, load } from '../sim/town.ts';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--')), T = Number(args[0] ?? 10), dir = args[1] ?? Bun.fileURLToPath(new URL('../../public/assets/people/', import.meta.url)), get = globalThis.fetch;
globalThis.fetch = (async (u: string) => { if (!String(u).startsWith('/')) return get(u); const f = Bun.file(String(u)); return new Response((await f.exists()) ? await f.arrayBuffer() : null, { status: (await f.exists()) ? 200 : 404 }); }) as unknown as typeof fetch;
const A = await loadPeople(dir), P = A.people, worn = wornOf(A, (await Bun.file(`${dir.replace(/\/?$/, '/')}wear.json`).json()) as Record<string, Worn>), S = await load();
const PLACES: [string, number, number][] = [['Queens Quay/Spadina', -1090, 745], ['Queens Quay/York', -60, 740], ['Queens Quay/Parliament', 885, 610]], DRY = { rain: 0, wet: 0 };
const TIMES: [string, number, Partial<ReturnType<typeof env>>][] = [['summer, 26°, 15 h', 15, { temperature: 26, ...DRY }], ['summer, 24°, 18.5 h', 18.5, { temperature: 24, ...DRY }], ['summer, 22°, 22 h', 22, { temperature: 22, ...DRY }], ['autumn, 11°, 15 h', 15, { temperature: 11, ...DRY }], ['summer, rain, 21°, 15 h', 15, { temperature: 21, rain: 0.6, wet: 1 }]];
const only = process.argv.includes('--town') ? [['King/Bay', -130, -290], ['Queen/Spadina', -1116, -532], ['Dundas/Yonge', 135, -960]] as [string, number, number][] : PLACES;
for (const [name, cx, cz] of only) for (const [when, hour, more] of TIMES) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sim = new CitySim(S.streets, { seed: 31 + Math.round(hour), maxVehicles: 520, maxPeds: 640, solid: S.solid, made: S.made }) as any, e = env(hour, more), cam = { x: cx, y: 1.7, z: cz, yaw: 0 }, L = new Looks(P, worn), M = 700, last = new Uint32Array(M).fill(0xffffffff), pick = new Uint8Array(M), W = new Map<number, number[]>(), seen = new Map<number, boolean>(), ran = new Map<number, [boolean, number]>(); L.air(e.temperature); L.sun = mild(e.temperature, e.rain, e.wet, e.hour); let two = 0, all = 0, wrong = 0, inland = 0, metres = 0; const pairs = new Set<number>(), used = new Map<string, number>();
  for (let f = 0; f < T * 60 * 30; f++) {
    sim.update(1 / 30, cam, e); if (f % 6) continue; const s = sim.peds, n = s.count as number; for (let i = 0; i < n; i++) { if (last[i] === s.id[i]) continue; const who = s.who[i] + (s.flags[i] & PFLAG.Drinks); let w = W.get(who); if (!w) W.set(who, (w = L.weigh(suited(P, who, e.temperature < 6)))); pick[i] = (who & 63) === WHO.Courier ? 0 : L.cast(s, i, n, last, pick, w); last[i] = s.id[i]; }
    for (let i = n; i < M; i++) last[i] = 0xffffffff; for (let i = 0; i < n; i++) { const bare = P[pick[i]!]!.tags.includes('bare'); if ((s.who[i] & 63) !== WHO.Runner) { if (bare) wrong++; continue; } if (!ran.has(s.id[i])) { ran.set(s.id[i], [bare, lakeside(s.x[i], s.z[i])]); all++; if (bare) { used.set(P[pick[i]!]!.id, (used.get(P[pick[i]!]!.id) ?? 0) + 1); if (ran.get(s.id[i] - 1)?.[0]) { two++; pairs.add(s.id[i]); } } } if (bare) { metres++; if (lakeside(s.x[i], s.z[i]) < -40) inland++; } if (Math.hypot(s.x[i] - cx, s.z[i] - cz) < 25) seen.set(s.id[i], bare); }
  }
  const b = [...seen.values()].filter(Boolean).length, by = [...ran.values()].filter((q) => q[1] > -16), bb = by.filter((q) => q[0]).length; console.log(`${name.padEnd(23)} ${when.padEnd(24)} runners per hour ${((seen.size * 60) / T).toFixed(0).padStart(4)}, without shirt ${((b * 60) / T).toFixed(0).padStart(3)}; around the place ${all} runners, ${by.length} of them by the lake, ${bb} without shirt (${bb ? 'one in ' + (by.length / bb).toFixed(1) : 'none'}), ${pairs.size} pairs, away from the lake ${metres ? ((100 * inland) / metres).toFixed(0) : 0} % of their time${wrong ? `, ${wrong} OTHERS` : ''} ${[...used].map(([k, v]) => k + '×' + v).join(' ')}`);
}
process.exit(0);
