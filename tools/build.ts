/**
 * Production build: bun run build → dist/, then `bun run start`. Source textures and fonts that only feed other tools are left out.
 *
 * Everything but the page itself and what is found by name from outside goes to dist/f/ under a name with a mark made of its content. The host
 * tells browsers to keep those files for good, so a second visit asks for the page and nothing else, and whatever has changed comes under a new name.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { gzipSync } from 'node:zlib';
import { BEYOND, PLACES } from '../src/app/places.ts';
import { SHEET, SHEETS, sheetWith } from '../src/shared/sheets.ts';
import { marked } from '../src/shared/at.ts';
import { atOnce } from '../src/shared/breathe.ts';
import { belongs, BUNDLES, nameOf, tie } from '../src/shared/bundle.ts';
import { openColumns, packColumns } from '../src/shared/columns.ts';
import { EARLY, FIRST, PLAN, SOONER } from '../src/app/first.ts';
import { bake } from './lib/bake.ts';
import { bundle } from './lib/bundle.ts';
import { ROOMS, roomsOf, smallCopy, SQUARES, squaresOf, TWICE } from './lib/small.ts';

const ROOT = join(import.meta.dir, '..'), OUT = join(ROOT, 'dist'), PUB = join(ROOT, 'public');
/** Inputs of `bun run textures:pack` and of the sign atlas; the app never asks for them. */
const SKIP = ['textures/pbr', 'fonts'].map((p) => join(PUB, p));
/** Of the other sheets, all in Toronto, nothing goes along: their maps, pictures of their places, and the film that is no longer shown. */
const places = new Set([...PLACES, ...BEYOND].map((p) => `${p.id}.avif`)), elsewhere = (p: string): boolean => { const n = relative(PUB, p).replaceAll('\\', '/'), d = /^data\/(?:([a-z]+)\/)?([^/]+)$/.exec(n); return SHEET.folder !== '' && ((!!d && (d[1] ? `${d[1]}/` !== SHEET.folder : !/^art\./.test(d[2]!))) || /^assets\/loading\/.*\.mp4$/.test(n) || (/^textures\/signs/.test(n) && !n.startsWith(`textures/signs-${SHEET.id}`)) || (n.startsWith('assets/places/') && !places.has(n.slice(14)) && n !== 'assets/places/montreal.avif')); };
/** The page or the home screen of a phone asks for these by name. */
const PLAIN = ['manifest.webmanifest', 'assets/icon.png', 'assets/icon-192.png', 'assets/icon-apple.png', 'assets/icon-mask.png', 'assets/icon.svg'];
const t = performance.now(), mark = (d: Uint8Array | string): string => new Bun.CryptoHasher('sha256').update(d).digest('hex').slice(0, 8), files: Record<string, string> = {};
const all = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return SKIP.includes(p) || f.startsWith('.') ? [] : statSync(p).isDirectory() ? all(p) : elsewhere(p) ? [] : [p]; });

rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT, { recursive: true });
for (const p of all(PUB)) { const name = relative(PUB, p).replaceAll('\\', '/'), plain = PLAIN.includes(name); if (!plain) files[name] = mark(readFileSync(p)); const to = join(OUT, plain ? name : marked(name, files[name]!)); mkdirSync(dirname(to), { recursive: true }); cpSync(p, to); }
// large files of the map a second time, half as large (src/shared/lines.ts); what does not come out as it went in is left alone
for (const f of Object.keys(files).filter((f) => /^data\/.*\.json$/.test(f) && statSync(join(PUB, f)).size > 5e5)) {
  const value = JSON.parse(readFileSync(join(PUB, f), 'utf8')) as unknown, b = packColumns(value), name = `packed/${f.replace(/json$/, 'bin')}`; if (!isDeepStrictEqual(atOnce(openColumns(b)), value)) { console.warn(`${f} is only there as JSON`); continue; }
  const small = gzipSync(b, { level: 9 }); files[name] = mark(small); await Bun.write(join(OUT, marked(name, files[name]!)), small);
}
await Promise.all(Object.keys(files).filter((f) => TWICE.test(f)).map(async (f) => { const small = await smallCopy(join(PUB, f), files[f]!), name = `small/${f}`; files[name] = mark(small); await Bun.write(join(OUT, marked(name, files[name]!)), small); }));
// pages that are asked for in pieces: one mark for all pieces of a page, and behind it, a bit for each, which of them there are (cutOf in src/shared/at.ts)
for (const f of Object.keys(files).filter((f) => SQUARES.test(f) || ROOMS.test(f)).sort()) {
  const all = await (ROOMS.test(f) ? roomsOf : squaresOf)(join(PUB, f), files[f]!), name = `cut/${f}`, own = mark(all.map((b) => (b ? mark(b) : '-')).join()), has = Array.from({ length: Math.ceil(all.length / 4) }, (_, k) => [0, 1, 2, 3].reduce((n, i) => n | (all[k * 4 + i] ? 1 << i : 0), 0).toString(16)).join('');
  files[name] = own + has; await Promise.all(all.map((b, k) => b && Bun.write(join(OUT, marked(name, own).replace(/\.\w+$/, ''), `${k}.webp`), b)));
}
// what is always needed together, once more in one file (src/shared/bundle.ts)
for (const b of BUNDLES) {
  const names = Object.keys(files).filter((f) => belongs(b, f)).sort(), whole = tie(names.map((f) => [f, readFileSync(join(OUT, marked(f, files[f]!)))])); files[nameOf(b)] = mark(whole); await Bun.write(join(OUT, marked(nameOf(b), files[nameOf(b)]!)), whole);
}
/** Bundles an entry, which then knows all files listed so far, and gives its address. (The list is sorted, or the same program would have another name after every build.) */
/** Words that only the list of all landmarks contains. */ const LANDMARK = 'cupping a white council chamber like an eye';
const code = async (name: string, entry: string): Promise<string> => { const r = await bundle(join(ROOT, entry), { minify: true, files: Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))) }); if (!r.ok) { console.error(r.error); process.exit(1); } if (name === 'main.js' && r.code.includes(LANDMARK)) { console.error('main.js contains the landmarks: the page must not import models/landmarks/index.ts (see Plan in src/workers/site.ts)'); process.exit(1); } files[name] = mark(r.code); const to = marked(name, files[name]!); await Bun.write(join(OUT, to), r.code); return to; };
for (const f of readdirSync(join(ROOT, 'src/workers')).filter((f) => f.endsWith('.ts')).sort()) await code(`workers/${f.replace(/\.ts$/, '.js')}`, `src/workers/${f}`);
let main = await code('main.js', 'src/main.ts');
const page = readFileSync(join(ROOT, 'index.html'), 'utf8'), start = /const q = location\.search;\s*import\('\.\/main\.js' \+ q\);/;
if (!start.test(page)) { console.error('index.html does not start main.js the way tools/build.ts expects'); process.exit(1); }
// What always comes out the same is built here, once, and not by every visitor (src/app/baked.ts). It is kept in .cache/baked for as long as nothing changes that it is made of.
if (!process.argv.includes('--unbaked')) {
  const made = mark(JSON.stringify(Object.entries(files).filter(([f]) => /^(workers|data|assets\/cars)\//.test(f)).sort()) + ['src/app/jobs.ts', 'src/app/world.ts', 'src/shared/crate.ts'].map((f) => readFileSync(join(ROOT, f), 'utf8')).join()), kept = join(ROOT, '.cache/baked', made);
  if (!existsSync(join(kept, 'done'))) {
    console.log('baking the city, about a minute'); await Bun.write(join(OUT, 'index.html'), page.replace(start, `import('./${main}');`)); const all = await bake(OUT);
    rmSync(join(ROOT, '.cache/baked'), { recursive: true, force: true }); for (const [n, b] of Object.entries(all)) await Bun.write(join(kept, `${n}.bin`), b); await Bun.write(join(kept, 'done'), '');
  }
  for (const f of readdirSync(kept).filter((f) => f.endsWith('.bin')).sort()) { const b = readFileSync(join(kept, f)), name = `baked/${f}`; if (b.length > 25e6) console.warn(`${name} is larger than Cloudflare takes: ${(b.length / 1e6).toFixed(1)} MB`); files[name] = mark(b); await Bun.write(join(OUT, marked(name, files[name]!)), b); }
  rmSync(join(OUT, main)); main = await code('main.js', 'src/main.ts');
}

// the page: the finished script instead of the one that is made on every load, and what it will ask for first
const found = (path: string): string | null => { const f = path.slice(1), small = `packed/${f.replace(/json$/, 'bin')}`, name = files[small] ? small : f; return files[name] ? marked(name, files[name]!) : null; }, soon = EARLY.map(found).filter((f) => f !== null), rest = Object.keys(files).some((f) => f.startsWith('baked/')) ? [['/workers/crate.js'] as const, ...FIRST.slice(SOONER).filter(([p]) => p !== '/workers/site.js')] : FIRST.slice(SOONER), ahead = [FIRST.slice(0, PLAN), FIRST.slice(PLAN, SOONER), rest].map((l) => l.map(([p, more = '']) => { const f = found(p); return f && `./${f}${more}`; }).filter((f) => f !== null));
/**
 * main.js itself can get lost or hang, and then nothing of ours is there to ask again (src/shared/ask.ts does that for every other file). So after twenty seconds, or at once when the browser gives up, the page fetches it
 * by itself, over another connection, and begins anew as soon as it lies in the browser's cache: three times at most, then it says so.
 */
const guard = `let here=0,timer,halt;const KEY='to.lost',wait=(s)=>{clearTimeout(timer);timer=setTimeout(lost,s*1e3)},come=()=>{here=1;clearTimeout(timer);halt?.abort();try{sessionStorage.removeItem(KEY)}catch{}};
function lost(){if(here)return;halt?.abort();let n=9;try{n=+(sessionStorage.getItem(KEY)??0)+1;sessionStorage.setItem(KEY,n)}catch{}
if(n>3){const d=document.querySelector('#first div'),p=document.createElement('p');p.style.font='500 1em/1.4 system-ui';p.textContent='The city is not arriving. Please check the connection and load the page again.';d?.append(p);clearTimeout(timer);return}
halt=new AbortController();wait(8);fetch('./${main}',{cache:'reload',credentials:n%2?'omit':'same-origin',signal:halt.signal}).then(async(r)=>{if(!r.ok)throw 0;for(const b=r.body.getReader();!(await b.read()).done;)wait(8);if(!here)location.reload()}).catch((e)=>{if(e?.name!=='AbortError')wait(2)})}
wait(20);`;
/** As soon as main.js is here, and while it is being read: the line would be idle. Phones only ask for the plan; and only for the sheet that is baked into the names. */
const beyond = BEYOND.map((p) => p.id).join('|'), lost = [...PLACES, ...BEYOND].filter((p) => (p.sheet ?? SHEETS.downtown.id) !== (sheetWith(p.id) ?? SHEET).id); if (lost.length) { console.error(`src/shared/sheets.ts does not name ${lost.map((p) => p.id).join(', ')} among the places of their sheet`); process.exit(1); }
const next = `<script>${guard}const ahead=()=>{come();const q=location.search,[plan,small,map]=${JSON.stringify(ahead)};if(!/[?&](sheet=|place=(${beyond})(&|$))/.test(q)){const get=(l)=>Promise.all(l.map((f)=>fetch(f).then((r)=>r.blob()).catch(()=>{})));if(matchMedia('(pointer: coarse)').matches||/[?&]device=/.test(q))get(plan);else get([...plan,...small]).then(()=>get(map))}}</script>`;
const early = soon.map((f) => `<link rel="preload" as="fetch" crossorigin href="./${f}">`);
await Bun.write(join(OUT, 'index.html'), page.replace(start, `import('./${main}').then(come,lost);`).replace('</head>', `${next}\n<link rel="modulepreload" href="./${main}" onload="ahead()">\n${early.join('\n')}\n</head>`));
// what Cloudflare reads beside wrangler.jsonc. The Link lines let it ask browsers for these files before the page itself has arrived (Early Hints)
await Bun.write(join(OUT, '404.html'), '<!doctype html><meta charset="utf-8"><title>Montréal Mania</title><p>Not here. <a href="/">To the city</a></p>'); // without it Cloudflare Pages answers with the start page for a file that is missing
await Bun.write(join(OUT, '_headers'), ['# written by tools/build.ts', '/', `  Link: </${main}>; rel=preload; as=script; crossorigin`, ...soon.map((f) => `  Link: </${f}>; rel=preload; as=fetch; crossorigin`), '/f/*', '  Cache-Control: public, max-age=31536000, immutable', ''].join('\n'));
const notes = readdirSync(join(ROOT, 'docs/credits')).filter((f) => f.endsWith('.md')).sort().map((f) => readFileSync(join(ROOT, 'docs/credits', f), 'utf8'));
await Bun.write(join(OUT, 'CREDITS.md'), [readFileSync(join(ROOT, 'CREDITS.md'), 'utf8'), ...notes].join('\n'));
await Bun.write(join(OUT, 'LICENSE.txt'), Bun.file(join(ROOT, 'LICENSE')));
const bare = [...PLACES, ...BEYOND].filter((p) => !files[`assets/places/${p.id}.avif`]).map((p) => p.id); if (bare.length) console.warn(`NO PICTURE for the card of ${bare.join(', ')}: run "bun tools/place-pictures.ts ${bare.join(' ')}", then build again`);
// Cloudflare takes 20,000 files of at most 25 MiB each
const out = all(OUT), heavy = out.filter((p) => statSync(p).size > 25 * 2 ** 20); if (heavy.length || out.length > 20_000) console.warn(`TOO MUCH FOR CLOUDFLARE: ${out.length} files, over 25 MiB: ${heavy.map((p) => relative(OUT, p)).join(', ') || 'none'}`);
const size = (p: string): number => (statSync(p).isDirectory() ? readdirSync(p).reduce((n, f) => n + size(join(p, f)), 0) : statSync(p).size);
console.log(`dist/ ready in ${((performance.now() - t) / 1000).toFixed(1)} s: ${(size(OUT) / 1e6).toFixed(0)} MB, main.js ${(size(join(OUT, main)) / 1e6).toFixed(2)} MB. Run it with: bun run start`);
