/**
 * Beginning and end of every camera flight of the tour (src/app/tour.ts), from one load of the page: bun tools/montreal/flights.ts out-dir [number …] [--hour 17.5] [--at 0.05,0.95]
 * With --scenes a,b,c (flight:part[:hour[:mood]] …) it takes the pictures behind the start buttons instead, public/assets/loading/wide*.avif and tall*.avif, best picture quality.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { flags, launch, relay } from '../lib/browser.ts';
const { pos, f } = flags(), [out = '.cache/shots/flights', ...only] = pos, wait = (ms: number) => new Promise((r) => setTimeout(r, ms)); mkdirSync(out, { recursive: true });
const scenes = f.scenes ? String(f.scenes).split(',').map((s) => s.split(':')) : null, W = scenes ? 1920 : 1280, H = scenes ? 1080 : 720, PUB = join(import.meta.dir, '../../public/assets/loading');
const { page, close } = await launch({ width: W, height: H }), errors = relay(page);
const at = async (i: number, u: number, ms: number): Promise<Buffer> => { await page.evaluate((i: number, u: number) => { const S = (window as any).__sim, t = S.tour; if (S.state.mode !== 'tour') S.setMode('tour'); const d = t.lasts(i); t.i = i; t.t = u * d; S.world.renderer.cut(); t.update = ((was) => () => { t.t = u * d; return was.call(t, 0); })(Object.getPrototypeOf(t).update); }, i, u); await wait(ms); return Buffer.from(await page.screenshot({ type: 'png', captureBeyondViewport: false })); };
try {
  await page.goto(`${f.base ?? 'http://localhost:3000'}/?ui=0&hour=${f.hour ?? 17.5}&weather=fair&season=summer&clock=0${scenes ? '&quality=ultra' : ''}`, { waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => (window as any).__sim?.state.ready, { timeout: 100_000, polling: 200 }); await wait(800);
  if (scenes) for (const [k, [i, u, hour, mood]] of scenes.entries()) {
    if (hour) await page.evaluate((h: number, m: string | undefined) => { const S = (window as any).__sim; S.setMood(m || 'auto'); S.setHour(h); S.director.settle(); }, Number(hour), mood); const png = await at(Number(i), Number(u), 5000), n = k ? `-${k + 1}` : ''; await Bun.write(join(out, `scene${n}.png`), png);
    await sharp(png).resize(1600).avif({ quality: 48, effort: 5 }).toFile(join(PUB, `wide${n}.avif`)); await sharp(png).extract({ left: Math.round((W - 607) / 2), top: 0, width: 607, height: H }).avif({ quality: 45, effort: 5 }).toFile(join(PUB, `tall${n}.avif`)); console.log('scene', k + 1);
  } else { const n = await page.evaluate(() => (window as any).__sim.tour.count), parts = String(f.at ?? '0.05,0.95').split(',').map(Number); for (let i = 0; i < n; i++) if (!only.length || only.includes(String(i))) for (const u of parts) { await Bun.write(join(out, `${String(i).padStart(2, '0')}-${u}.png`), await at(i, u, 1500)); console.log(i, u, await page.evaluate(() => (window as any).__stats?.().fps)); } }
} finally { await close(); }
console.log(`${errors.length} messages`);
