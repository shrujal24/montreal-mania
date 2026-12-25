/** Fetches the Rocketbox files the build needs (MIT, © Microsoft) into data/raw/people. Existing files are never fetched twice. */
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const REPO = 'https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/master/';
export const RAW = Bun.fileURLToPath(new URL('../../data/raw/people/', import.meta.url));

async function pull(url: string, to: string): Promise<void> {
  if (existsSync(to)) return;
  mkdirSync(dirname(to), { recursive: true });
  for (let i = 0; ; i++) {
    const r = await fetch(url, { headers: { 'user-agent': 'asset-fetch/1.0' } });
    if (r.ok) { await Bun.write(to, await r.arrayBuffer()); return; }
    if (r.status === 404 || i === 3) throw new Error(`${url} → HTTP ${r.status}`);
    await Bun.sleep(2000 * (i + 1));
  }
}

/** Every path of the repository, from one cached call to the trees API. */
async function tree(): Promise<string[]> {
  const f = `${RAW}tree.json`;
  await pull('https://api.github.com/repos/microsoft/Microsoft-Rocketbox/git/trees/master?recursive=1', f);
  return ((await Bun.file(f).json()) as { tree: { path: string; type: string }[] }).tree.filter((t) => t.type === 'blob').map((t) => t.path);
}

/** Without `online` nothing is ever fetched: what is missing stops the build by name, because a missing sheet would otherwise only show as a person without colours. */
export async function fetchSources(avatars: string[], clips: string[], online: boolean): Promise<void> {
  if (!online && !existsSync(`${RAW}tree.json`)) throw new Error('no list of sources in data/raw/people; run with --fetch to load it');
  if (!online && !existsSync(`${RAW}LICENSE.md`)) throw new Error('no licence in data/raw/people; run with --fetch to load it');
  await pull(`${REPO}LICENSE.md`, `${RAW}LICENSE.md`);
  const licence = await Bun.file(`${RAW}LICENSE.md`).text();
  if (!/MIT License/.test(licence) || !/Microsoft/.test(licence)) throw new Error('Rocketbox licence changed; stop and read data/raw/people/LICENSE.md');
  const paths = await tree(), jobs: [string, string][] = [];
  for (const a of avatars) {
    const dir = paths.find((p) => p.endsWith(`/${a}/Export/${a}.fbx`))?.replace(/Export\/[^/]+$/, '');
    if (!dir) throw new Error(`avatar ${a} not in the repository`);
    jobs.push([`${dir}Export/${a}.fbx`, `${RAW}fbx/${a}.fbx`]);
    for (const p of paths) if (p.startsWith(`${dir}Textures/`) && /_(body|head|opacity|helmet|equipment)_color(_a)?\.tga$/i.test(p)) jobs.push([p, `${RAW}tex/${p.split('/').pop()!.toLowerCase()}`]);
  }
  for (const c of clips) {
    const p = ['static', 'xy', 'xyz'].map((k) => `Assets/Animations/all_animations_max_motextr_${k}/${c}.max.fbx`), hit = /_(walk|run)_/.test(c) ? p[1]! : p[0]!;
    jobs.push([paths.includes(hit) ? hit : p.find((q) => paths.includes(q)) ?? hit, `${RAW}anim/${c}.fbx`]);
  }
  const todo = jobs.filter(([, to]) => !existsSync(to));
  if (todo.length && !online) throw new Error(`${todo.length} sources are missing in data/raw/people (run with --fetch to load them): ${todo.slice(0, 8).map(([, to]) => to.split('/').pop()).join(', ')}`);
  if (todo.length) console.log(`fetching ${todo.length} files`);
  await Promise.all(Array.from({ length: 6 }, async () => { for (let j = todo.pop(); j; j = todo.pop()) await pull(REPO + j[0].split('/').map(encodeURIComponent).join('/'), j[1]); }));
}
