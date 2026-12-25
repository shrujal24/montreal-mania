/**
 * How often one meets lookalikes: everybody at busy corners is cast the way src/world/crowd.ts does it, and the people around the corner are compared.
 *
 *   bun tools/people/doubles.ts <folder with recorded walks *.f64> [folder with people.json] [--cold | --temp 11] [--old]
 *
 * `--temp`: so many degrees outside (24 if left out, `--cold` = -4); the last numbers say how many have bare arms or legs then.
 *
 * A recording is a list of 64 bit numbers: x, z and hour of the corner, then twice a second the number of people and for each of them id, x, z, look, who, flags, mate,
 * action. `--old` casts by weight alone, nobody the same within 16 m, clothes in shifted hues, as it was before looks.ts.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PFLAG, WHO } from '../../src/sim/types.ts';
import { CLEAR, Looks, wornOf, type Worn } from '../../src/world/looks.ts';
import { loadPeople } from '../../src/world/people-assets.ts';
import { suited } from '../../src/world/wardrobe.ts';

const args = process.argv.slice(2).filter((a, i, l) => !a.startsWith('--') && l[i - 1] !== '--temp'), flag = (n: string): boolean => process.argv.includes('--' + n), dir = (args[1] ?? Bun.fileURLToPath(new URL('../../public/assets/people/', import.meta.url))).replace(/\/?$/, '/'), temp = process.argv.includes('--temp') ? Number(process.argv[process.argv.indexOf('--temp') + 1]) : flag('cold') ? -4 : 24, cold = temp < 6, old = flag('old');
globalThis.fetch = (async (u: string) => { const f = Bun.file(String(u)); return new Response((await f.exists()) ? await f.arrayBuffer() : null, { status: (await f.exists()) ? 200 : 404 }); }) as unknown as typeof fetch;
const A = await loadPeople(dir), worn = wornOf(A, (await Bun.file(`${dir}wear.json`).json()) as Record<string, Worn>), P = A.people;
const weights = (out: number): number[] => suited(P, out, cold);
const hash1 = (h: number, k: number): number => { const v = (Math.imul((h + Math.imul(k, 0x9e3779b9)) >>> 0, 747796405) + 2891336453) >>> 0, w = Math.imul(((v >>> ((v >>> 28) + 4)) ^ v) >>> 0, 277803737) >>> 0; return (((w >>> 22) ^ w) >>> 8) / 16777216; };
function turned(c: readonly number[], a: number, m: number): [number, number, number] { const k = 0.57735, s = Math.sin(a), q = Math.cos(a), d = k * (c[0]! + c[1]! + c[2]!) * (1 - q) * k, x = [k * (c[2]! - c[1]!), k * (c[0]! - c[2]!), k * (c[1]! - c[0]!)]; return [0, 1, 2].map((i) => Math.max(0, c[i]! * q + x[i]! * s + d) * m) as [number, number, number]; }

const sum = { frames: 0, people: 0, bodies: 0, faces: 0, looks: 0, near: 0, twins: 0, alike: 0, seen: 0, curvy: 0, women: 0, adults: 0, arms: 0, legs: 0, tights: 0 }, rows: string[] = []; let took = 0, casts = 0;
for (const file of readdirSync(args[0]!).filter((f) => f.endsWith('.f64')).sort()) {
  const raw = readFileSync(join(args[0]!, file)), D = new Float64Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)), [cx, cz] = [D[0]!, D[1]!], L = new Looks(P, worn), M = 700, id = new Uint32Array(M), x = new Float32Array(M), z = new Float32Array(M), who = new Uint8Array(M), look = new Float32Array(M), last = new Uint32Array(M).fill(0xffffffff), pick = new Uint8Array(M), W = new Map<number, number[]>(), had = new Map<number, { p: number; lab: Float32Array }>(); L.air(temp);
  const table = (w: number): number[] => { let t = W.get(w); if (!t) W.set(w, (t = old ? weights(w) : L.weigh(weights(w)))); return t; }, one = { frames: 0, people: 0, looks: 0, twins: 0, alike: 0 };
  const choose = (i: number, add: number): number => { const w = table(who[i]!); let s = 0; for (const v of w) s += v; let r = ((((Math.imul(id[i]! + 1, 2654435761) >>> 0) / 4294967296) + look[i]! + add) % 1) * s; for (let k = 0; k < w.length; k++) { r -= w[k]!; if (r <= 0) return k; } return w.length - 1; };
  let at = 3, f = 0; while (at < D.length) {
    const n = D[at++]!; for (let i = 0; i < n; i++, at += 8) { id[i] = D[at]!; x[i] = D[at + 1]!; z[i] = D[at + 2]!; look[i] = D[at + 3]!; who[i] = D[at + 4]! + (D[at + 5]! & PFLAG.Drinks); }
    const s = { count: n, id, x, z, who }, now = new Map<number, number>(); for (let i = 0; i < n; i++) if (last[i] === id[i]) now.set(id[i]!, i);
    for (let i = 0; i < n; i++) { if (last[i] === id[i]) continue; const h = had.get(id[i]!); if (h && !old) { pick[i] = h.p; last[i] = id[i]!; continue; }
      if (h) pick[i] = h.p; else if (!old) { const t0 = performance.now(); pick[i] = L.cast(s, i, n, last, pick, table(who[i]!), who[i] === WHO.Courier ? choose(i, 0) : -1); took += performance.now() - t0; casts++; } else { const near = (p: number, d: number) => { for (let j = 0; j < n; j++) if (pick[j] === p && j !== i && last[j] === id[j] && Math.abs(x[j]! - x[i]!) < d && Math.abs(z[j]! - z[i]!) < d) return true; return false; }; let p = 0; for (let k = 0; k < 9; k++) { p = choose(i, k * 0.381966); if (!near(p, k < 5 ? 16 : 7)) break; } pick[i] = p; }
      last[i] = id[i]!; const p = pick[i]!, w = worn[P[p]!.layer]!, word = ((P[p]!.layer << 8) | ((id[i]! * 37) & 255) | (((id[i]! * 2654435761) >>> 17) << 15 & 0x7fff8000)) >>> 0; let lab = L.seen(p, old ? 0 : L.of(id[i]!));
      if (old) { const sat = (c: readonly number[]) => { const m = Math.max(...c), t = Math.max(0, Math.min(1, ((m - Math.min(...c)) / Math.max(m, 0.01) - 0.15) / 0.3)); return t * t * (3 - 2 * t); }, a = (hash1(word, 5) - 0.5) * 1.1, m = 0.66 + 0.56 * hash1(word, 9); const w2 = [...worn]; w2[P[p]!.layer] = { ...w, top: { ...w.top, mean: turned(w.top.mean, a * sat(w.top.mean), m / 0.88) }, legs: { ...w.legs, mean: turned(w.legs.mean, a * sat(w.legs.mean), m / 0.88) } }; (L as unknown as { worn: (Worn | undefined)[] }).worn = w2; lab = L.seen(p, 0); (L as unknown as { worn: (Worn | undefined)[] }).worn = worn; }
      had.set(id[i]!, { p, lab });
    }
    for (let i = n; i < M; i++) last[i] = 0xffffffff; if (f++ % 20 || f < 40) continue;
    const here: number[] = []; for (let i = 0; i < n; i++) if (Math.hypot(x[i]! - cx!, z[i]! - cz!) < 40 && (who[i]! & 63) !== WHO.Courier) here.push(i); if (here.length < 8) continue; const bodies = new Set(here.map((i) => pick[i]!)), faces = new Set(here.map((i) => P[pick[i]!]!.layer)), kept: number[] = [];
    for (const i of here) { const a = had.get(id[i]!)!, q = P[a.p]!, same = (j: number, own: boolean) => { const b = had.get(id[j]!)!; return P[b.p]!.layer === q.layer && (!own || b.p === a.p); }, alike = (j: number) => L.unlike(a.lab, had.get(id[j]!)!.lab, had.get(id[j]!)!.p !== a.p) < CLEAR; if (!kept.some((j) => same(j, false) && alike(j))) kept.push(i);
      const close = here.filter((j) => j !== i && Math.hypot(x[j]! - x[i]!, z[j]! - z[i]!) < 25 && same(j, false)); sum.seen++; if (close.length) { sum.near++; } sum.twins += close.length / 2; const al = close.filter(alike).length; sum.alike += al / 2; one.twins += close.length / 2; one.alike += al / 2; if (!q.tags.includes('child')) { sum.adults++; const [arms, legs] = worn[q.layer]?.bare ?? [0, 0]; if (arms > 0.05) sum.arms++; if (legs > 0.05) { if (!old && ((L.of(id[i]!) >>> 30) & 1)) sum.tights++; else sum.legs++; } if (q.tags.includes('female')) { sum.women++; if (q.tags.includes('curvy')) sum.curvy++; } } }
    sum.frames++; sum.people += here.length; sum.bodies += bodies.size; sum.faces += faces.size; sum.looks += kept.length; one.frames++; one.people += here.length; one.looks += kept.length;
  }
  if (one.frames) rows.push(`${file.replace('.f64', '').padEnd(18)} people ${(one.people / one.frames).toFixed(0).padStart(4)}  different ${(one.looks / one.frames).toFixed(1).padStart(5)}  same model within 25 m ${(one.twins / one.frames).toFixed(1).padStart(6)} pairs, alike ${(one.alike / one.frames).toFixed(1).padStart(5)}`);
}
console.log(rows.join('\n')); const m = (k: keyof typeof sum): string => (sum[k] / sum.frames).toFixed(1);
console.log(`${old ? 'before' : 'now'}, ${temp} °C, ${P.length} bodies, ${A.colorUrls.length} pictures: ${m('people')} people within 40 m, ${m('looks')} clearly different, ${m('bodies')} bodies, ${m('faces')} faces; ${m('twins')} pairs of one model within 25 m, ${m('alike')} of them alike (${((100 * sum.alike) / Math.max(1, sum.twins)).toFixed(0)} %); ${((100 * sum.near) / sum.seen).toFixed(0)} % have their model within 25 m; women ${((100 * sum.women) / sum.adults).toFixed(0)} %, curvy ${((100 * sum.curvy) / Math.max(1, sum.women)).toFixed(0)} % of them; bare arms ${((100 * sum.arms) / sum.adults).toFixed(1)} %, bare legs ${((100 * sum.legs) / sum.adults).toFixed(1)} %, tights ${((100 * sum.tights) / sum.adults).toFixed(1)} %; ${casts ? ((took / casts) * 1000).toFixed(0) + ' µs per newcomer' : ''}`);
process.exit(0);
