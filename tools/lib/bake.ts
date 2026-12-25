/** Lets a finished build do once what always comes out the same (src/app/baked.ts), in a browser, since the ground is painted on a canvas. Returns the files, zipped, by name. */
import { existsSync, statSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { gzipSync } from 'node:zlib';
import { CRATES } from '../../src/app/baked.ts';
import { comb, refine } from '../../src/shared/crate.ts';
import { launch } from './browser.ts';

/** The way of laying out a block that zips best, tried on up to a megabyte of its middle. */
function best(b: Uint8Array): [number, number] {
  if (b.length < 2000) return [0, 0]; const from = Math.max(0, (Math.floor((b.length - 1e6) / 2) >> 6) << 6), part = b.subarray(from, from + 1e6); let way: [number, number] = [0, 0], least = gzipSync(part, { level: 6 }).length * 0.95;
  for (const s of [2, 4, 8, 12, 16, 28, 48, 64]) for (const d of [0, 1]) { const n = gzipSync(comb(part, s, d), { level: 6 }).length; if (n < least) { least = n; way = [s, d]; } } return way;
}

export async function bake(dist: string): Promise<Record<string, Uint8Array>> {
  const out: Record<string, Uint8Array> = {}, built = await Bun.build({ entrypoints: [join(import.meta.dir, 'bake-page.ts')], target: 'browser', format: 'iife', minify: true }), hook = await built.outputs[0]!.text(); let last = Date.now();
  const server = Bun.serve({ port: 0, hostname: '127.0.0.1', idleTimeout: 200, maxRequestBodySize: 5e8, async fetch(req) {
    const path = decodeURIComponent(new URL(req.url).pathname); if (req.method === 'POST') { const b = new Uint8Array(await req.arrayBuffer()); last = Date.now(); out[path.slice(1)] = b; return new Response('ok'); }
    const p = normalize(join(dist, path === '/' ? 'index.html' : path)); return p.startsWith(normalize(dist)) && existsSync(p) && statSync(p).isFile() ? new Response(Bun.file(p)) : new Response('', { status: 404 });
  } });
  const { page, close } = await launch({ width: 320, height: 200 }), wrong: string[] = []; page.on('console', (m) => { if (/bake:/.test(m.text())) wrong.push(m.text()); });
  try {
    await page.evaluateOnNewDocument(hook); await page.goto(`http://localhost:${server.port}/?ui=0`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
    const whole = (): boolean => CRATES.every((n) => out[n]);
    while (!whole()) { if (wrong.length) throw new Error(wrong[0]); if (Date.now() - last > 150_000) throw new Error(`nothing more comes; there is ${Object.keys(out).join(', ')}`); await new Promise((r) => setTimeout(r, 200)); }
  } finally { await close().catch(() => {}); await server.stop(true); }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)).map(([n, b]) => [n, gzipSync(refine(b as Uint8Array<ArrayBuffer>, best), { level: 9 })]));
}
