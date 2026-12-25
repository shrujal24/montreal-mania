/**
 * Development and production server.
 *   bun run dev     bundles src/main.ts on every page load
 *   bun run start   serves the pre-built dist/
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { bundle } from './tools/lib/bundle.ts';

const ROOT = import.meta.dir;
const prod = process.argv.includes('--prod');
const port = Number(process.env.PORT ?? 3000);
/** Only this computer. WebGPU needs https anywhere else, so opening the port to the network would not help anybody. */
const hostname = process.env.HOST ?? '127.0.0.1';
const TYPES: Record<string, string> = { '.json': 'application/json', '.webp': 'image/webp', '.bin': 'application/octet-stream', '.wgsl': 'text/plain', '.ogg': 'audio/ogg' };

/** What the page asks for first, as Cloudflare tells it to browsers (dist/_headers). Read every time: the build may be a newer one. */
const links = (): string[] => prod && existsSync(join(ROOT, 'dist/_headers')) ? [...readFileSync(join(ROOT, 'dist/_headers'), 'utf8').matchAll(/^ {2}Link: (.+)$/gm)].map((m) => m[1]!) : [];

const file = (p: string, cache = 'no-cache') => {
  const f = Bun.file(p), ext = p.slice(p.lastIndexOf('.'));
  return new Response(f, { headers: { 'cache-control': cache, ...(TYPES[ext] ? { 'content-type': TYPES[ext]! } : {}) } });
};
/** Resolve a URL path inside `dir`, refusing anything that escapes it. */
const inside = (dir: string, path: string): string | null => {
  const p = normalize(join(dir, path));
  return p.startsWith(dir) && existsSync(p) && statSync(p).isFile() ? p : null;
};
const js = async (entry: string, debug: boolean) => {
  const r = await bundle(join(ROOT, entry), { debug, minify: false });
  return r.ok
    ? new Response(r.code, { headers: { 'content-type': 'text/javascript', 'cache-control': 'no-store' } })
    : new Response(`document.body.innerText=${JSON.stringify(r.error)};console.error(${JSON.stringify(r.error)})`, { headers: { 'content-type': 'text/javascript' } });
};

const server = Bun.serve({
  port, hostname,
  idleTimeout: 120,
  async fetch(req) {
    const url = new URL(req.url), path = decodeURIComponent(url.pathname);
    if (prod) {
      const p = inside(join(ROOT, 'dist'), path === '/' ? 'index.html' : path);
      if (!p) return new Response('Not found', { status: 404 }); const r = file(p, path.startsWith('/f/') ? 'public, max-age=31536000, immutable' : 'no-cache'); // as in dist/_headers
      if (path === '/') for (const l of links()) r.headers.append('link', l); return r;
    }
    if (path === '/') return file(join(ROOT, 'index.html'));
    if (path === '/main.js') return js('src/main.ts', url.searchParams.has('debug'));
    const worker = path.match(/^\/workers\/([\w-]+)\.js$/); if (worker) return js(`src/workers/${worker[1]}.ts`, false);
    const p = inside(join(ROOT, 'public'), path);
    return p ? file(p) : new Response('Not found', { status: 404 });
  },
});
console.log(`Montréal Mania ${prod ? '(production build)' : '(dev)'}  →  http://localhost:${server.port}`);
