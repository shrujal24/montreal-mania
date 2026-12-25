/** Asks the running city something: bun tools/montreal/ask.ts "x,z,yaw,pitch,y" "expression with s = the simulation" …  An answer for every expression. */
import { flags, launch, relay } from '../lib/browser.ts';
const { pos, f } = flags(), [spot = '0,0,0,0,30', ...asks] = pos, { page, close } = await launch({ width: 1280, height: 720 }), errors = relay(page), wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
try {
  await page.goto(`${f.base ?? 'http://localhost:3000'}/?ui=0&hour=14&weather=clear&clock=0${f.query ?? ''}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => (window as unknown as { __sim?: { state: { ready: boolean } } }).__sim?.state.ready, { timeout: 90000 }); await wait(1000);
  await page.evaluate((v: number[]) => (window as unknown as { __sim: { travel(p: unknown): void } }).__sim.travel({ x: v[0], z: v[1], yaw: v[2] ?? 0, pitch: v[3] ?? 0, y: v[4] }), spot.split(',').map(Number)); await wait(2000);
  for (const a of asks) console.log(a, '→', await page.evaluate((e: string) => { try { return JSON.stringify(new Function('s', `return (${e})`)((window as unknown as { __sim: unknown }).__sim)); } catch (x) { return String(x); } }, a));
  if (f.shot) await page.screenshot({ path: f.shot as `${string}.png`, captureBeyondViewport: false });
} finally { await close(); }
if (errors.length) console.log(`${errors.length} messages`);
