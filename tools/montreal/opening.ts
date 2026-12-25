/** Looks at the opening as somebody sees it: title, start buttons, the city behind them, into the street, and back over the map page. bun tools/montreal/opening.ts out-dir */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { flags, launch, relay } from '../lib/browser.ts';
const { pos, f } = flags(), [out = '.cache/shots/opening'] = pos, wait = (ms: number) => new Promise((r) => setTimeout(r, ms)); mkdirSync(out, { recursive: true });
const { page, close } = await launch({ width: Number(f.w ?? 1280), height: Number(f.h ?? 720) }), errors = relay(page), t0 = Date.now();
const shot = async (n: string): Promise<void> => { await page.screenshot({ path: join(out, `${n}.png`) as `${string}.png`, captureBeyondViewport: false }); console.log(n, `${((Date.now() - t0) / 1000).toFixed(1)} s`, await page.evaluate(() => { const s = (window as any).__sim?.state, o = document.querySelector('.th-opening'); return `${o?.className} mode ${s?.mode} ready ${s?.ready} inside ${!!document.querySelector('.th.is-in')} focus ${document.activeElement?.textContent?.slice(0, 20)}`; })); };
const click = (sel: string) => page.evaluate((q: string) => (document.querySelector(q) as HTMLElement).click(), sel), ready = () => page.waitForFunction(() => (window as any).__sim?.state.ready, { timeout: 110_000, polling: 200 });
try {
  await page.goto(`${f.base ?? 'http://localhost:3000'}/?hour=${f.hour ?? 17.5}&weather=fair&season=summer`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.th-opening.is-open', { timeout: 60_000 }); await wait(1500); await shot('1-title'); await wait(3200); await shot('2-home');
  await ready(); await wait(3500); await shot('3-live'); for (let i = 0; i < Number(f.flights ?? 0); i++) { await wait(6500); await shot(`3-live-${i + 1}`); }
  await click('.o-home nav button:nth-child(3)'); await wait(700); await shot('4-controls'); await page.keyboard.press('Escape'); await wait(400);
  await click('.o-home nav button:nth-child(2)'); await wait(1800); await shot('5-map'); await click('.th-back'); await wait(2500); await shot('6-back');
  await page.keyboard.press('Enter'); await wait(2600); await shot('7-inside');
} finally { await close(); }
console.log(`${errors.length} messages`, errors.slice(0, 3));
