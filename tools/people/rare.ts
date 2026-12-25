/**
 * How rare is the goth of src/world/goth.ts? Everybody of the recorded walks (see doubles.ts) is cast as src/world/crowd.ts does it, and those who are her are counted, by place and errand,
 * with the smallest distance there ever is between two of them.
 *
 *   bun tools/people/rare.ts <folder with recorded walks *.f64> [folder with people.json] [--temp 11]
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PFLAG, WHO } from '../../src/sim/types.ts';
import { GOTH } from '../../src/world/goth.ts';
import { Looks, openLook, wornOf, type Worn } from '../../src/world/looks.ts';
import { loadPeople } from '../../src/world/people-assets.ts';
import { suited } from '../../src/world/wardrobe.ts';

const args = process.argv.slice(2).filter((a, i, l) => !a.startsWith('--') && l[i - 1] !== '--temp'), dir = (args[1] ?? Bun.fileURLToPath(new URL('../../public/assets/people/', import.meta.url))).replace(/\/?$/, '/'), t = process.argv.indexOf('--temp'), temp = t < 0 ? 24 : Number(process.argv[t + 1]);
globalThis.fetch = (async (u: string) => { const f = Bun.file(String(u)); return new Response((await f.exists()) ? await f.arrayBuffer() : null, { status: (await f.exists()) ? 200 : 404 }); }) as unknown as typeof fetch;
const A = await loadPeople(dir), worn = wornOf(A, (await Bun.file(`${dir}wear.json`).json()) as Record<string, Worn>), names = Object.fromEntries(Object.entries(WHO).map(([k, v]) => [v, k])), by = new Map<number, [number, number]>(); let all = 0, hers = 0, least = Infinity, met = 0, frames = 0, changed = 0;
for (const file of readdirSync(args[0]!).filter((f) => f.endsWith('.f64')).sort()) {
  const raw = readFileSync(join(args[0]!, file)), D = new Float64Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)), L = new Looks(A.people, worn), M = 700, id = new Uint32Array(M), x = new Float32Array(M), z = new Float32Array(M), who = new Uint8Array(M), last = new Uint32Array(M).fill(0xffffffff), pick = new Uint8Array(M), had = new Map<number, number>(), W = new Map<number, number[]>(); L.air(temp); let one = 0, close = Infinity;
  for (let at = 3; at < D.length; ) {
    const n = D[at++]!; for (let i = 0; i < n; i++, at += 8) { id[i] = D[at]!; x[i] = D[at + 1]!; z[i] = D[at + 2]!; who[i] = D[at + 4]! + (D[at + 5]! & PFLAG.Drinks); } const s = { count: n, id, x, z, who };
    for (let i = 0; i < n; i++) { if (last[i] === id[i]) continue; let w = W.get(who[i]!); if (!w) W.set(who[i]!, (w = L.weigh(suited(A.people, who[i]!, temp < 6)))); const p = (who[i]! & 63) === WHO.Courier ? 0 : L.cast(s, i, n, last, pick, w); last[i] = id[i]!; pick[i] = p; const now = p * 2 ** 32 + L.of(id[i]!); if (had.has(id[i]!)) { if (had.get(id[i]!) !== now) changed++; continue; } had.set(id[i]!, now); if ((who[i]! & 63) === WHO.Courier) continue; const b = by.get(who[i]! & 63) ?? [0, 0], g = openLook(L.of(id[i]!)).print >= GOTH ? 1 : 0; by.set(who[i]! & 63, [b[0] + 1, b[1] + g]); all++; hers += g; one += g; }
    for (let i = n; i < M; i++) last[i] = 0xffffffff; frames++; const her: number[] = []; for (let i = 0; i < n; i++) if (openLook(L.of(id[i]!)).print >= GOTH) her.push(i); if (her.length) met++; for (const i of her) for (const j of her) if (i < j) close = Math.min(close, Math.hypot(x[i]! - x[j]!, z[i]! - z[j]!));
  }
  least = Math.min(least, close); console.log(`${file.replace('.f64', '').padEnd(18)} ${String(had.size).padStart(5)} people, goths ${String(one).padStart(3)} = one in ${one ? (had.size / one).toFixed(0) : '-'}${close < Infinity ? `, two of them never closer than ${close.toFixed(0)} m` : ''}`);
}
console.log([...by].sort((a, b) => b[1][0] - a[1][0]).map(([k, [n, g]]) => `${names[k]} ${n}: ${g ? 'one in ' + (n / g).toFixed(0) : 'none'}`).join('; ')); console.log(`${temp} °C: ${all} people, ${hers} goths, one in ${(all / Math.max(1, hers)).toFixed(0)}; one is around ${((100 * met) / frames).toFixed(0)} % of the time; smallest distance ${least.toFixed(0)} m; ${changed} people changed their look`); process.exit(0);
