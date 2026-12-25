/**
 * Pictures of a car in front of the city, for the start screen: bun tools/montreal/poster.ts out-dir name:type:x,z,yaw:round,far,high,lookup:hour …
 * type = number in VEHICLE_IDS; yaw = where the car points; round = degrees round the car from its nose, far and high = metres of the camera, lookup = height it looks at beyond the car.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { flags, launch, relay } from '../lib/browser.ts';
const { pos, f } = flags(), [out = '.cache/shots/poster', ...todo] = pos, wait = (ms: number) => new Promise((r) => setTimeout(r, ms)); mkdirSync(out, { recursive: true });
const { page, close } = await launch({ width: Number(f.w ?? 1280), height: Number(f.h ?? 720) }), errors = relay(page);
try {
  await page.goto(`${f.base ?? 'http://localhost:3514'}/?ui=0&hour=20.2&weather=${f.weather ?? 'fair'}&season=summer&clock=0${f.quality ? `&quality=${f.quality}` : ''}`, { waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => (window as any).__sim?.state.ready, { timeout: 90_000, polling: 200 }); await wait(500);
  for (const t of todo) {
    const [name, type, spot, cam, hour] = t.split(':'), [x, z, yaw] = spot!.split(',').map(Number), [round, far, high, up] = cam!.split(',').map(Number);
    const got = await page.evaluate((q: any) => {
      const S = (window as any).__sim; S.setHour(q.hour); S.director.settle(); S.travel({ x: q.x, z: q.z, yaw: q.yaw, pitch: 0, name: 'car', car: { type: q.type, tint: q.tint, name: 'car', seat: false } });
      return new Promise((done) => setTimeout(() => { const o = S.drive.own, c = o ? { x: o.x, y: o.y, z: o.z, yaw: o.yaw ?? o.heading } : { x: q.x, y: S.world.heightAt(q.x, q.z), z: q.z, yaw: q.yaw }; const keys = o ? Object.keys(o).slice(0, 14) : [];
        S.setMode('tour'); const T = S.tour, a = q.yaw + (q.round * Math.PI) / 180, y0 = S.world.heightAt(c.x, c.z), cx = c.x - Math.sin(a) * q.far, cz = c.z - Math.cos(a) * q.far; T.update = () => { T.x = cx; T.y = y0 + q.high; T.z = cz; T.yaw = Math.atan2(-(c.x - cx), -(c.z - cz)); T.pitch = Math.atan2(q.up - q.high, q.far); return false; }; S.world.renderer.cut(); done({ c, y0, keys }); }, 1500));
    }, { type: Number(type), x, z, yaw, round, far, high, up, hour: Number(hour ?? 20.2), tint: Number(f.tint ?? 0.05) });
    await wait(Number(f.wait ?? 3500)); await page.screenshot({ path: join(out, `${name}.png`) as `${string}.png`, captureBeyondViewport: false }); console.log(name, JSON.stringify(got));
  }
} finally { await close(); }
if (errors.length) console.log(errors.length, 'messages', errors[0]?.slice(0, 200));
