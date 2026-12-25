/**
 * What a phone is told before anything else: the city was made for a computer. It fills the screen until one goes on anyway, and does not come back during the same visit.
 * What is below goes on meanwhile, the loading too; an upright phone is asked to be turned afterwards (turn.ts). A tablet only has the notice on the start screen (start.ts).
 */
import { DEVICE } from '../shared/device.ts';
import { el, svg } from './dom.ts';
import { NAME, WORDMARK } from './wordmark.ts';

const KEY = 'montreal.anyway', SCREEN = '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="10" width="52" height="34" rx="5"/><path d="M22 56h20M32 44v12"/><path d="M18 34l9-10 7 7 12-13"/></svg>';
const known = (): boolean => { try { return sessionStorage.getItem(KEY) !== null; } catch { return false; } };

export function pocketNotice(): HTMLElement | null {
  if (DEVICE !== 'phone' || known()) return null;
  const go = el('button', 'th-go th-again', { type: 'button', id: 'th-anyway' }, el('b', '', null, 'continue anyway')), root = el('section', 'th-turn th-pocket is-open', { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'th-pocket' }, el('div', 'th-brand', { role: 'img', 'aria-label': NAME }, svg(WORDMARK)),
    el('div', 'th-turn-how', null, svg(SCREEN), el('div', '', null, el('h2', '', { id: 'th-pocket' }, 'Not optimized for mobile'), el('p', '', null, 'The city runs best on a desktop with a graphics card or Apple silicon. On a phone it can be slow, and it uses a lot of data and battery.')), go));
  go.addEventListener('click', () => { try { sessionStorage.setItem(KEY, '1'); } catch { /* then it asks again next time */ } root.remove(); }); return root;
}
