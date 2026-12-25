/**
 * Pictures of the well-known places, taken in the city itself: what the card of the start screen shows until the city stands (src/ui/lens.ts), and the one beside the message
 * for browsers without WebGPU (src/ui/start.ts). A summer afternoon, 62 degrees from top to bottom, no interface.
 *
 *   bun server.ts                                        (in another window)
 *   bun tools/place-pictures.ts [--port 3000] [id …]     all of them, on every part of the map, or only those named; "montreal" is the large one
 *
 * To be run again when a place or its view has changed. Writes public/assets/places/<id>.avif, about 60 kB each.
 */
import { mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { BEYOND, PLACES } from '../src/app/places.ts';
import { SHEETS } from '../src/shared/sheets.ts';
import { launch, relay } from './lib/browser.ts';

const a = process.argv.slice(2), cut = a.indexOf('--port'), port = cut < 0 ? '3000' : a.splice(cut, 2)[1]!, OUT = join(import.meta.dir, '../public/assets/places'), W = 1440, H = 900, wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const HERE = SHEETS.downtown.id, todo = [...[...PLACES, ...BEYOND].map((p) => ({ id: p.id, go: p.id, w: 960, slow: !!p.deck, sheet: p.sheet ?? HERE })), { id: 'montreal', go: 'skyline', w: W, slow: false, sheet: 'montreal' }].filter((p) => !a.length || a.includes(p.id)); mkdirSync(OUT, { recursive: true });
const { page, close } = await launch({ width: W, height: H }), errors = relay(page); let sum = 0;
/** Waits, half a minute at most, until nobody stands right in front of the camera; in a crowd for the moment with the most room. */
async function free(): Promise<void> {
  let best = 0;
  for (let i = 0; i < 120; i++) {
    const room = await page.evaluate(() => { const s = (window as unknown as { __sim: { player: { x: number; z: number; yaw: number }; world: { riders: { view: { count: number; x: ArrayLike<number>; z: ArrayLike<number> } } } } }).__sim, v = s.world.riders.view, p = s.player, fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw); let near = 99; for (let k = 0; k < v.count; k++) { const dx = v.x[k]! - p.x, dz = v.z[k]! - p.z, ahead = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx); if (ahead > 0.2 && side < ahead * 1.05 + 0.4) near = Math.min(near, ahead); } return near; });
    if (room > 7.5 || (i > 40 && room >= best * 0.97)) return; best = Math.max(best, room); await wait(250);
  }
}
try {
  for (const sheet of new Set(todo.map((p) => p.sheet))) {
  await page.goto(`http://127.0.0.1:${port}/?ui=0&hour=17.4&season=1&weather=fair&clock=0&quality=ultra${sheet === HERE ? '' : `&sheet=${sheet}`}`, { waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => (window as unknown as { __sim?: { state: { ready: boolean } } }).__sim?.state.ready, { timeout: 120_000 }); await wait(1500);
  for (const p of todo.filter((q) => q.sheet === sheet)) {
    await page.evaluate((id: string) => (window as unknown as { __sim: { goTo(id: string): void } }).__sim.goTo(id), p.go); await wait(300); await page.waitForFunction(() => { const f = (window as unknown as { __sim: { world: { fair?: { up: boolean; state: number } } } }).__sim.world.fair; return !f?.up || f.state !== 1; }, { timeout: 60_000 }); await wait(p.slow ? 4500 : 2300); await free(); // the light needs a moment to come to rest
    const file = join(OUT, `${p.id}.avif`); await sharp(Buffer.from(await page.screenshot({ type: 'png' }))).resize(p.w).avif({ quality: p.w > 1000 ? 52 : 50, effort: 6 }).toFile(file); sum += statSync(file).size; console.log(p.id, `${(statSync(file).size / 1000).toFixed(0)} kB`);
  }
  }
  console.log(`${todo.length} pictures, ${(sum / 1e6).toFixed(1)} MB, ${errors.length} messages`);
} finally { await close(); }
