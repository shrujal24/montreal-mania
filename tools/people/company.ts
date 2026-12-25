/**
 * Do three or four who are out together look like it, and still like four people? Dresses many groups of every kind the way src/world/crowd.ts does it, in summer and in winter, and counts: how many
 * figures there are to choose from, how often two of a group have the same body or the same face, the shares of grey, neutral and coloured clothes, and whether anybody who keeps away from bars is among
 * those on a night out.
 *   bun tools/people/company.ts [--temp 24,-4] [--show 2]
 */
import { CREW, CREW_NAMES, bandOf } from '../../src/sim/party.ts';
import { WHO } from '../../src/sim/types.ts';
import { among } from '../../src/world/company.ts';
import { Looks, LEGS, TOPS, openLook, wornOf, type Worn } from '../../src/world/looks.ts';
import { loadPeople } from '../../src/world/people-assets.ts';
import { abstains, suited } from '../../src/world/wardrobe.ts';

const dir = Bun.fileURLToPath(new URL('../../public/assets/people/', import.meta.url)), arg = (k: string, d: string): string => { const i = process.argv.indexOf(k); return i < 0 ? d : process.argv[i + 1]!; }, show = Number(arg('--show', '1'));
globalThis.fetch = (async (u: string) => { const f = Bun.file(String(u)); return new Response((await f.exists()) ? await f.arrayBuffer() : null, { status: (await f.exists()) ? 200 : 404 }); }) as unknown as typeof fetch;
const A = await loadPeople(dir), P = A.people, worn = wornOf(A, (await Bun.file(`${dir}wear.json`).json()) as Record<string, Worn>), hex = (n: number): string => (n ? `#${n.toString(16).padStart(6, '0')}` : 'as is');
const ROLE: Record<number, number> = { [CREW.Friends]: WHO.Late, [CREW.Students]: WHO.Young, [CREW.Office]: WHO.Office, [CREW.Tourists]: WHO.Leisure, [CREW.Fans]: WHO.Late, [CREW.Family]: WHO.Shopper, [CREW.Elders]: WHO.Late, [CREW.Teens]: WHO.Young, [CREW.Night]: WHO.Night };
/** A top that catches the eye, as looks.ts measures it (`QUIET` 24), whatever it was dyed or is by itself. */ const LOUD = 32; let bad = 0;
for (const temp of arg('--temp', '24,-4').split(',').map(Number)) for (const crew of Object.values(CREW)) {
  if (!crew) continue; const L = new Looks(P, worn); L.air(temp); let bodies = 0, faces = 0, colour = 0, all = 0, dry = 0, two = 0, id = 1; const used = new Set<number>(), N = 200;
  for (let g = 0; g < N; g++) {
    const n = 3 + (g & 1), s = { count: n, id: new Uint32Array(n), x: Float32Array.from({ length: n }, (_, k) => k * 0.7), z: new Float32Array(n), who: new Uint8Array(n), band: new Uint16Array(n) }, last = new Uint32Array(n).fill(0xffffffff), pick = new Uint8Array(n), told: string[] = []; let loud = 0;
    for (let k = 0; k < n; k++) { const child = crew === CREW.Family && (k === 1 || k === 3) ? 1 : 0; s.id[k] = id++ * 7 + g; s.who[k] = child ? WHO.Leisure : ROLE[crew]!; s.band[k] = bandOf(g, crew, child); }
    for (let k = 0; k < n; k++) { const w = among(L.weigh(suited(P, s.who[k]!, temp < 6)), P, s.band[k]!), p = L.cast(s, k, n, last, pick, w); last[k] = s.id[k]!; pick[k] = p; used.add(p); const c = openLook(L.of(s.id[k]!)); all++; const q = L.seen(p, L.of(s.id[k]!)); if (Math.hypot(q[1]!, q[2]!) > LOUD) { colour++; loud++; } if (abstains(P[p]!)) dry++; told.push(`${P[p]!.id} ${hex(TOPS[c.top]![0])}/${c.legs < 31 ? hex(LEGS[c.legs]![0]) : 'dress'}`); }
    if (loud > 1) two++; if (new Set(pick).size < n) bodies++; if (new Set([...pick].map((p) => P[p]!.layer)).size < n) faces++; if (g < show) console.log(`      ${told.join('  ')}`);
  }
  if (crew === CREW.Night && dry) bad = 1; console.log(`${String(temp).padStart(3)}° ${CREW_NAMES[crew]!.padEnd(13)} ${String(used.size).padStart(3)} figures; the same body twice in ${((100 * bodies) / N).toFixed(1)} % of the groups, the same face in ${((100 * faces) / N).toFixed(1)} %; in strong colours ${((100 * colour) / all).toFixed(0)} %, two or more of them in ${((100 * two) / N).toFixed(0)} % of the groups; ${dry} who keep away from bars`);
}
process.exit(bad);
