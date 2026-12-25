/**
 * Cars that people modelled by hand and gave away under a free licence, instead of ones that are drawn by code like the rest of the fleet. tools/montreal/cars.ts makes the files, and
 * tools/montreal/README.md says whose they are. A file holds four levels: the finest for whoever drives, near, middle and far.
 */
import { Geo } from '../../core/geo.ts';
import { at } from '../../shared/at.ts';
import { type Cabin, type CabinKind, CABINS } from './kit/cabins.ts';
import { FINE } from './kit/fine.ts';
import { FM, VM } from './kit/mats.ts';
import { plate } from './kit/parts.ts';

/** Which file stands for which vehicle. Take a line out and the city goes back to the one drawn by code. */
export const MODELLED: Readonly<Record<string, string>> = { supercar: 'concept', supergt: 'm4', fastback: 'rs7', wagon: 'gclass' };
interface Head { names: string[]; parts: { pivot: [number, number, number]; radius: number; steer: boolean }[]; plate: [number, number, number]; size: [number, number, number]; levels: [vertices: number, indices: number][] }
const there = new Map<string, { head: Head; data: ArrayBuffer; from: number }>();

const PATH = (name: string): string => `/assets/cars/${name}.bin`;
async function bytes(name: string): Promise<ArrayBuffer> {
  const own = (globalThis as { Bun?: { file(p: string): Blob; fileURLToPath(u: URL): string } }).Bun, packed: ReadableStream | null = own ? own.file(own.fileURLToPath(new URL(`../../../public${PATH(name)}`, import.meta.url))).stream() : await fetch(at(PATH(name))).then((r) => { if (!r.ok) throw new Error(`${PATH(name)}: ${r.status}`); return r.body; });
  return new Response(packed!.pipeThrough(new DecompressionStream('gzip') as unknown as ReadableWritablePair)).arrayBuffer();
}
/** Has to be done before one of these is built. A file that is missing only means that the city has the drawn car instead. */
export async function fetchModelled(ids: readonly string[]): Promise<void> {
  await Promise.all(ids.map((id) => MODELLED[id]).filter((n): n is string => !!n && !there.has(n)).map(async (n) => {
    try { const data = await bytes(n), long = new DataView(data).getUint32(0, true); there.set(n, { head: JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, long))) as Head, data, from: 4 + long }); } catch (err) { console.warn('a car stays as it was drawn:', err); }
  }));
}
const KEYS: Record<string, number> = { ...VM, disc: FM.disc };
/** Red like a brake calliper, not like a fire engine that gets dirty. */ KEYS.red = VM.red2;

/**
 * A body is drawn from outside only. Whoever sits in it would look through the sheet metal wherever the plain cabin does not reach (src/drive/cockpit.ts), so the finest level is lined: its own
 * skin around the cabin once more, dark, turned inwards and half a finger thick.
 */
function lining(g: Geo, id: string): void {
  const c: Cabin | undefined = id in CABINS ? CABINS[id as CabinKind] : undefined; if (!c) return; const [zs, , dash] = c.screen, z0 = zs - 0.15, z1 = Math.max(c.tail[0], c.hip[2] + 0.6) + 0.15, y0 = dash - 0.35, count = g.idx.length, to = new Map<number, number>();
  const at = (i: number): number => { let v = to.get(i); if (v === undefined) { const p = g.pos, n = g.nrm; g.use(VM.trim); v = g.v([p[i * 3]! - n[i * 3]! * 0.006, p[i * 3 + 1]! - n[i * 3 + 1]! * 0.006, p[i * 3 + 2]! - n[i * 3 + 2]! * 0.006], [-n[i * 3]!, -n[i * 3 + 1]!, -n[i * 3 + 2]!]); to.set(i, v); } return v; };
  for (let t = 0; t < count; t += 3) {
    const v = [g.idx[t]!, g.idx[t + 1]!, g.idx[t + 2]!] as const; if (v.some((i) => g.mat[i] === VM.glass || g.part[i] || g.pos[i * 3 + 1]! < y0 || g.pos[i * 3 + 2]! < z0 || g.pos[i * 3 + 2]! > z1)) continue;
    g.tri(at(v[0]), at(v[2]), at(v[1]));
  }
}

/** One level of it, or null if there is no file. */
export function modelled(id: string, lod: number): Geo | null {
  const f = there.get(MODELLED[id] ?? ''); if (!f) return null; const { head, data } = f, l = FINE.on && !lod ? 0 : lod + 1; let o = f.from;
  for (let k = 0; k < l; k++) { const [n, i] = head.levels[k]!; o += (n * 3 + ((n * 3) & 1)) * 2 + n * 4 + i * 4; }
  const [n, count] = head.levels[l]!, pos = new Int16Array(data, o, n * 3), rest = o + (n * 3 + ((n * 3) & 1)) * 2, nrm = new Int8Array(data, rest, n * 4), more = new Uint8Array(data, rest, n * 4), idx = new Uint32Array(data, rest + n * 4, count), g = new Geo(), mats = head.names.map((k) => KEYS[k] ?? VM.trim);
  for (const p of head.parts) { g.beginPart({ kind: p.steer ? 'steer' : 'wheel', pivot: p.pivot, radius: p.radius }); g.endPart(); }
  g.more(n); const { pos: P, nrm: N, mat, part } = g;
  for (let i = 0; i < n; i++) { for (let c = 0; c < 3; c++) { P[i * 3 + c] = pos[i * 3 + c]! / 8192; N[i * 3 + c] = nrm[i * 4 + c]! / 127; } const k = more[i * 4 + 3]!; mat[i] = mats[k & 31]!; part[i] = k >> 5; }
  for (let i = 0; i < count; i += 3) g.tri(idx[i]!, idx[i + 1]!, idx[i + 2]!);
  if (FINE.on && !lod) lining(g, id);
  if (lod < 2) plate(g, head.plate, [0, 0, 1], 'K47 HDN', lod, FINE.on ? FM.plate : VM.plate); return g;
}
/** For tools/preview.ts. */
export const show = async (id: string, lod = 0, fine = false): Promise<Geo> => { await fetchModelled([id]); FINE.on = fine; try { return modelled(id, lod)!; } finally { FINE.on = false; } };
