/** What stands there instead of the city when it cannot be shown: the name, what is the matter, and beside it a picture that was taken in the city. Needs no engine and no data. */
import { at } from '../shared/at.ts';
import { DEVICE, LEAN } from '../shared/device.ts';
import { el, svg } from './dom.ts';
import { NAME, WORDMARK } from './wordmark.ts';

/** Who drew the map that this city was made from. */
const CREDIT = 'The city is made from map data © OpenStreetMap contributors (ODbL) and open data of the City of Montréal (CC BY 4.0): the 3-D model of its buildings, streets, trees and addresses; bike stations: BIXI Montréal. Ground heights: HRDEM, Natural Resources Canada (Open Government Licence – Canada).';
function instead(matter: string, ...body: Node[]): HTMLElement {
  const picture = el('img', 'th-still', { alt: 'The city from the river', src: at('/assets/places/montreal.avif') }); picture.addEventListener('error', () => picture.remove());
  return el('section', 'th-none', { role: 'alert' }, picture, el('div', 'th-none-body', null, el('h1', 'th-brand', { 'aria-label': NAME }, svg(WORDMARK)), el('h2', '', null, matter), ...body, el('p', 'th-none-credit', null, CREDIT)));
}

/** Which browsers can draw the city on this kind of device, in one sentence. (Where WebGPU is on without anybody's doing: github.com/gpuweb/gpuweb/wiki/Implementation-Status, December 2026) */
function works(): string {
  const a = navigator.userAgent, finger = matchMedia('(pointer: coarse)').matches; if (/iPhone|iPad/.test(a) || (/Macintosh/.test(a) && finger)) return 'Safari can, on an iPhone or iPad with iOS 26 or newer.';
  if (/Android/.test(a)) return 'The newest Chrome can, on a phone or tablet with Android 12 or newer.'; if (/Windows/.test(a)) return 'The newest Chrome, Edge or Firefox can.'; if (/Macintosh/.test(a)) return 'The newest Chrome, Edge, Firefox or Safari can.'; return 'The newest Chrome can, on most computers.';
}
/** A notice on the start screen: what the city runs best on. Nothing at all for whoever has just that, Chrome on a computer. Edge, Opera and the like also call themselves Chrome, but not in their list of brands. Chrome is only
 *  mentioned to those who came with something else, and not on an iPhone or iPad, where every browser is Safari inside. An Android tablet likes to pass for a computer; the finger gives it away. */
export function bestOn(): HTMLElement | null {
  if (DEVICE === 'phone') return null; // it has been told already, see pocket.ts
  const n = navigator as Navigator & { userAgentData?: { brands: { brand: string }[] } }, a = n.userAgent, chrome = n.userAgentData ? n.userAgentData.brands.some((b) => /Google Chrome|HeadlessChrome/.test(b.brand)) : /Chrome\//.test(a) && !/Edg|OPR|Vivaldi|SamsungBrowser|YaBrowser/.test(a);
  if (chrome && !LEAN && !/Android|Mobile/.test(a)) return null;
  const apple = /iPhone|iPad/.test(a) || (/Macintosh/.test(a) && matchMedia('(pointer: coarse)').matches), named = chrome || apple;
  const p = el('p', 'th-best for-start', null, el('strong', '', null, named ? 'Works best on a desktop' : 'Works best in Chrome'), el('span', '', null, named ? 'with a graphics card or Apple silicon.' : 'on a desktop with a graphics card or Apple silicon.'));
  p.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="26" height="17" rx="2.4"/><path d="M11 28h10M16 22v6"/><path d="M9 17l4.2-5 3.4 3.4L23 9.6"/></svg>'); return p;
}
/** When the browser cannot draw the city. `off` = it knows how to, but gets no graphics chip: mostly a switch in its settings. */
export function unsupportedPage(off: boolean): HTMLElement {
  const copy = el('button', 'th-go th-again', { type: 'button' }, el('b', '', null, 'Copy the link')), said = copy.firstElementChild!; copy.addEventListener('click', () => { navigator.clipboard?.writeText(location.href).then(() => { said.textContent = 'Copied'; setTimeout(() => { said.textContent = 'Copy the link'; }, 2400); }, () => {}); });
  if (off) return instead('The graphics of this browser are switched off.', el('p', '', null, 'Turn on “Use graphics acceleration” in its settings and reload this page, or open the page in another browser.'), copy);
  return instead('This browser can’t draw the city yet.', el('p', '', null, works()), copy);
}

/** When the browser is fine and loading went wrong anyway. */
export function failedPage(reason: string): HTMLElement {
  const again = el('button', 'th-go th-again', { type: 'button' }, el('b', '', null, 'Reload the page')); again.addEventListener('click', () => location.reload());
  return instead('The city couldn’t be loaded.', el('p', '', null, reason), again);
}
