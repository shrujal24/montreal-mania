/**
 * The logo of the game for home screens, tabs and bookmarks: a white M with the dome of Saint Joseph's Oratory in it, before the setting sun. All drawn here.
 *   bun tools/montreal/icon.ts   writes public/assets/icon*.png and icon.svg
 */
import { launch } from '../lib/browser.ts';

const INK = '#2A1458', M = 'M92 432V232H160L256 344L352 232H420V432H348V334L256 440L164 334V432Z';
/** `k` = size of the drawing on its ground, `r` = roundness of the corners. Phones cut out their own shape, so theirs are square. */
const logo = (k: number, r = 0): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs>
<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#35289A"/><stop offset=".45" stop-color="#9A3CB4"/><stop offset=".8" stop-color="#F0568C"/><stop offset="1" stop-color="#FF8A5C"/></linearGradient>
<linearGradient id="o" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFF3B8"/><stop offset="1" stop-color="#FFB23E"/></linearGradient>
<linearGradient id="d" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8FE3B4"/><stop offset=".45" stop-color="#2FA98C"/><stop offset="1" stop-color="#1F5C86"/></linearGradient></defs>
<rect width="512" height="512" rx="${r}" fill="url(#s)"/><g transform="translate(256 256) scale(${k}) translate(-256 -254)">
<circle cx="256" cy="232" r="158" fill="url(#o)"/>
<g stroke="${INK}" stroke-width="10" stroke-linejoin="round"><path d="M162 350V262C162 190 200 150 256 146C312 150 350 190 350 262V350Z" fill="url(#d)"/><path d="M232 150V128L256 100L280 128V150Z" fill="#E0663F"/></g>
<path d="M214 330C206 250 218 184 246 156M298 330C306 250 294 184 266 156" fill="none" stroke="#D6F7DF" stroke-width="7" stroke-linecap="round"/>
<path d="M256 104V46M236 66H276" stroke="${INK}" stroke-width="22" stroke-linecap="round"/><path d="M256 104V46M236 66H276" stroke="#FFF6CF" stroke-width="11" stroke-linecap="round"/>
<path d="${M}" transform="translate(0 10)" fill="${INK}" stroke="${INK}" stroke-width="26" stroke-linejoin="round"/><path d="${M}" fill="#FFF" stroke="#FFF" stroke-width="6" stroke-linejoin="round"/></g></svg>`;

const { page, close } = await launch({ width: 512, height: 512 });
try {
  for (const [name, size, svg] of [['icon', 512, logo(1, 112)], ['icon-192', 192, logo(1, 112)], ['icon-apple', 180, logo(0.96)], ['icon-mask', 512, logo(0.82)]] as const) {
    await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 }); await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${svg}`);
    await page.screenshot({ path: `public/assets/${name}.png`, omitBackground: true });
  }
  await Bun.write('public/assets/icon.svg', logo(1.08, 112).replaceAll('\n', ''));
} finally { await close(); }
