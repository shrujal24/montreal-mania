/** Opens what tools/lib/bake.ts has built beforehand (shared/crate.ts), beside the page: fetches, unzips, unpacks and hands it over. */
import '../shared/awake.ts';
import { ask } from '../shared/ask.ts';
import { blocksOf, unpack } from '../shared/crate.ts';

/** Seconds after which it can be told how long the rest will take, and how long that may be: beyond, the city is sooner built than fetched. */ const LOOK = 3, MOST = 14;
/** Reads all of it, or gives up when the line is too slow. */
function watched(body: ReadableStream<Uint8Array<ArrayBuffer>>, size: number): ReadableStream<Uint8Array<ArrayBuffer>> {
  const from = performance.now(); let had = 0; return body.pipeThrough(new TransformStream({ transform(b, to) { had += b.length; const s = (performance.now() - from) / 1000; if (size && s > LOOK && ((size - had) / had) * s > MOST) throw new Error('the line is too slow'); to.enqueue(b); } }));
}
const scope = self as unknown as { onmessage: (e: MessageEvent<{ url: string }>) => void; postMessage(m: unknown, t?: Transferable[]): void };
scope.onmessage = async ({ data: { url } }) => {
  try { const r = await ask(url); if (!r.ok || !r.body) throw new Error(`${url}: HTTP ${r.status}`); const value = unpack(await new Response(watched(r.body as ReadableStream<Uint8Array<ArrayBuffer>>, Number(r.headers.get('content-length'))).pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); scope.postMessage({ value }, blocksOf(value)); } catch (err) { scope.postMessage({ error: String((err as Error)?.message ?? err) }); }
};
