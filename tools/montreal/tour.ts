/** Pictures of many places from one load of the page: bun tools/montreal/tour.ts out-dir [--hour 14] [--weather clear] [--query "&quality=ultra"] place … or x,z,yaw,pitch[,y] …  Prints the speed at every stop. */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { flags, launch, relay } from '../lib/browser.ts';
const { pos, f } = flags(), [out = '.cache/shots', ...todo] = pos, W = Number(f.w ?? 1280), H = Number(f.h ?? 720), wait = (ms: number) => new Promise((r) => setTimeout(r, ms)); mkdirSync(out, { recursive: true });
interface Sim { state: { ready: boolean }; goTo(id: string): void; places(): unknown }
const { page, close } = await launch({ width: W, height: H }), errors = relay(page);
try {
  await page.goto(`${f.base ?? 'http://localhost:3000'}/?ui=0&hour=${f.hour ?? 14}&weather=${f.weather ?? 'clear'}&clock=0${f.query ?? ''}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => (window as unknown as { __sim?: Sim }).__sim?.state.ready, { timeout: Number(f.timeout ?? 90000) }); await wait(1200);
  for (const t of todo) {
    if (/^-?[\d.]+,/.test(t)) await page.evaluate((v: number[]) => { const s = (window as unknown as { __sim: { travel(p: unknown): void } }).__sim; s.travel({ x: v[0]!, z: v[1]!, yaw: v[2] ?? 0, pitch: v[3] ?? 0, ...(v[4] !== undefined ? { y: v[4] } : {}) }); }, t.split(',').map(Number));
    else await page.evaluate((id: string) => (window as unknown as { __sim: Sim }).__sim.goTo(id), t);
    await wait(Number(f.wait ?? 2200)); const s = await page.evaluate(() => { const q = (window as unknown as { __stats?: () => { fps: number; counts?: { people: number; vehicles: number } } }).__stats?.(), p = (window as unknown as { __sim: { player: { x: number; y: number; z: number; yaw: number } } }).__sim.player; return { fps: q?.fps, at: [p.x, p.y, p.z, p.yaw].map((v) => Math.round(v * 100) / 100) }; });
    const file = join(out, `${t.replace(/[^\w-]+/g, '_')}.png`); await page.screenshot({ path: file as `${string}.png`, captureBeyondViewport: false }); console.log(t, s.fps, 'fps, at', s.at.join(' '));
  }
} finally { await close(); }
if (errors.length) console.log(`${errors.length} messages`);
