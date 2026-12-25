/**
 * Whatever a worker would send to the page, as one file: what structured cloning knows of plain things (objects, arrays, maps, sets, typed arrays and the memory they share), and nothing else.
 * tools/lib/bake.ts writes such files, app/baked.ts reads them. All numbers lie in one block behind the text, so that opening one costs next to nothing.
 * `refine` puts bytes that resemble each other side by side, which makes the zipped file a third smaller.
 */
const KINDS = { f32: Float32Array, f64: Float64Array, u32: Uint32Array, i32: Int32Array, u16: Uint16Array, i16: Int16Array, u8: Uint8Array, u8c: Uint8ClampedArray, i8: Int8Array } as const;
type Kind = keyof typeof KINDS;
const MAGIC = 0x43524154;
/** Marks what JSON has no word for. */ const TAG = '\u0001';

export function pack(value: unknown): Uint8Array<ArrayBuffer> {
  const blocks: ArrayBuffer[] = [], known = new Map<ArrayBuffer, number>(), block = (b: ArrayBuffer): number => { let k = known.get(b); if (k === undefined) { known.set(b, (k = blocks.length)); blocks.push(b); } return k; };
  const put = (v: unknown): unknown => {
    if (v === undefined) return { [TAG]: 'none' }; if (typeof v === 'number') return Number.isFinite(v) && !Object.is(v, -0) ? v : { [TAG]: 'num', v: Object.is(v, -0) ? '-0' : String(v) };
    if (v === null || typeof v !== 'object') { if (typeof v === 'function' || typeof v === 'symbol' || typeof v === 'bigint') throw new Error(`cannot be packed: ${typeof v}`); return v; }
    if (Array.isArray(v)) return v.map(put); if (v instanceof ArrayBuffer) return { [TAG]: 'buf', b: block(v) }; if (v instanceof Map) return { [TAG]: 'map', v: [...v].map(put) }; if (v instanceof Set) return { [TAG]: 'set', v: [...v].map(put) };
    if (ArrayBuffer.isView(v)) { const k = (Object.keys(KINDS) as Kind[]).find((q) => v instanceof KINDS[q]); if (!k) throw new Error(`cannot be packed: ${v.constructor.name}`); return { [TAG]: k, b: block(v.buffer as ArrayBuffer), o: v.byteOffset, n: (v as Uint8Array).length }; }
    return Object.fromEntries(Object.entries(v).map(([k, q]) => [k, put(q)]));
  };
  const text = new TextEncoder().encode(JSON.stringify([put(value), blocks.map((b): Sized => [b.byteLength, 0, 0])])), from = (12 + text.length + 7) & ~7, all = blocks.reduce((n, b) => n + ((b.byteLength + 7) & ~7), from), out = new Uint8Array(all);
  new Uint32Array(out.buffer, 0, 3).set([MAGIC, text.length, from]); out.set(text, 12); let o = from; for (const b of blocks) { out.set(new Uint8Array(b), o); o += (b.byteLength + 7) & ~7; } return out;
}

/** Bytes of a block; how many of them make one entry (0: as they are); whether each stands for its difference to the same one of the entry before. */ type Sized = [bytes: number, stride: number, delta: number];
export function comb(b: Uint8Array, s: number, delta: number): Uint8Array { const n = Math.floor(b.length / s), o = new Uint8Array(b.length); let k = 0; for (let p = 0; p < s; p++) { let was = 0; for (let i = 0, q = p; i < n; i++, q += s) { const v = b[q]!; o[k++] = delta ? v - was : v; was = v; } } o.set(b.subarray(n * s), k); return o; }
function uncomb(b: Uint8Array, s: number, delta: number): ArrayBuffer { const n = Math.floor(b.length / s), o = new Uint8Array(b.length); let k = 0; for (let p = 0; p < s; p++) { let was = 0; for (let i = 0, q = p; i < n; i++, q += s) { const v = b[k++]!; o[q] = was = delta ? (v + was) & 255 : v; } } o.set(b.subarray(k), n * s); return o.buffer; }
/** The same crate with every block as `best` wants it. */
export function refine(file: Uint8Array<ArrayBuffer>, best: (block: Uint8Array) => [stride: number, delta: number]): Uint8Array<ArrayBuffer> {
  const [, n, from] = new Uint32Array(file.buffer, 0, 3), [value, sizes] = JSON.parse(new TextDecoder().decode(file.subarray(12, 12 + n!))) as [unknown, Sized[]], body = file.slice(from); let o = 0;
  for (const s of sizes) { const b = body.subarray(o, o + s[0]), [stride, delta] = best(b); if (stride) { b.set(comb(b, stride, delta)); s[1] = stride; s[2] = delta; } o += (s[0] + 7) & ~7; }
  const text = new TextEncoder().encode(JSON.stringify([value, sizes])), start = (12 + text.length + 7) & ~7, out = new Uint8Array(start + body.length); new Uint32Array(out.buffer, 0, 3).set([MAGIC, text.length, start]); out.set(text, 12); out.set(body, start); return out;
}

/** All memory in it, for handing it over. */
export function blocksOf(v: unknown, to = new Set<ArrayBuffer>()): ArrayBuffer[] {
  const look = (q: unknown): void => { if (!q || typeof q !== 'object') return; if (q instanceof ArrayBuffer) to.add(q); else if (ArrayBuffer.isView(q)) to.add(q.buffer as ArrayBuffer); else if (Array.isArray(q)) { if (typeof q[0] === 'number' && typeof q[q.length - 1] === 'number') return; for (const x of q) look(x); } else if (q instanceof Map) for (const [a, b] of q) { look(a); look(b); } else if (q instanceof Set) for (const x of q) look(x); else for (const k in q) look((q as Record<string, unknown>)[k]); };
  look(v); return [...to];
}

/** Every block becomes memory of its own again: it can be handed on and let go of by itself. */
export function unpack<T>(file: ArrayBuffer): T {
  const [magic, n, from] = new Uint32Array(file, 0, 3); if (magic !== MAGIC) throw new Error('not a crate'); const [value, sizes] = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 12, n))) as [unknown, Sized[]]; let o = from!;
  const blocks = sizes.map(([s, stride, delta]) => { const b = stride ? uncomb(new Uint8Array(file, o, s), stride, delta) : file.slice(o, o + s); o += (s + 7) & ~7; return b; });
  const get = (v: any): unknown => {
    if (v === null || typeof v !== 'object') return v; if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) if (typeof v[i] === 'object') v[i] = get(v[i]); return v; } const t = v[TAG] as string | undefined;
    if (t === undefined) { for (const k in v) if (typeof v[k] === 'object') v[k] = get(v[k]); return v; } if (t === 'none') return undefined; if (t === 'num') return Number(v.v); if (t === 'buf') return blocks[v.b]; if (t === 'map') return new Map((get(v.v) as [unknown, unknown][])); if (t === 'set') return new Set(get(v.v) as unknown[]);
    return new KINDS[t as Kind](blocks[v.b]!, v.o, v.n);
  };
  return get(value) as T;
}
