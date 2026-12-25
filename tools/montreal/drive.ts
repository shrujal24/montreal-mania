/** Puts the visitor at the wheel of cars and takes pictures: bun tools/montreal/drive.ts out-dir [--hour 14] [--at x,z,yaw] type[s] …  (a number of VT; `s` = from the driver's seat) */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { flags, launch, relay } from '../lib/browser.ts';
const { pos, f } = flags(), [out = '.cache/shots', ...todo] = pos, wait = (ms: number) => new Promise((r) => setTimeout(r, ms)), [x, z, yaw] = String(f.at ?? '-314,-146,-1.57').split(',').map(Number); mkdirSync(out, { recursive: true });
const { page, close } = await launch({ width: 1280, height: 720 }), errors = relay(page);
try {
  const t0 = Date.now(); await page.goto(`${f.base ?? 'http://localhost:3000'}/?ui=0&hour=${f.hour ?? 14}&weather=clear&clock=0${f.query ?? ''}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => (window as unknown as { __sim?: { state: { ready: boolean } } }).__sim?.state.ready, { timeout: 90000 }); console.log('ready after', ((Date.now() - t0) / 1000).toFixed(1), 's'); await wait(800);
  for (const t of todo) {
    await page.evaluate((q: unknown) => (window as unknown as { __sim: { travel(q: unknown): void } }).__sim.travel(q), { x, z, yaw, pitch: 0, car: { type: parseInt(t), tint: 0.05 + Number(f.tint ?? 0), name: 'car', seat: t.endsWith('s') } });
    await wait(Number(f.wait ?? 4000)); const fps = await page.evaluate(() => (window as unknown as { __stats?: () => { fps: number } }).__stats?.().fps); await page.screenshot({ path: join(out, `drive-${t}.png`) as `${string}.png`, captureBeyondViewport: false }); console.log(t, fps?.toFixed(0), 'fps');
  }
} finally { await close(); }
if (errors.length) console.log(errors.length, 'messages');
