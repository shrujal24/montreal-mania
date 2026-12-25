/**
 * A phone held upright. The city is wide, and two thumbs need room beside each other, so on a phone it is played sideways: this page asks for that and lies over everything until it
 * has been turned. What is below goes on meanwhile, the loading too. Where the browser lets a page turn the picture by itself, one tap does it. A tablet has room either way.
 */
import { DEVICE } from '../shared/device.ts';
import { el, Flag, svg } from './dom.ts';
import { full, fullAtOnce, sideways } from './phone.ts';
import { WORDMARK } from './wordmark.ts';

const PHONE = '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="18" y="6" width="28" height="52" rx="6"/><path d="M28.5 51h7"/></svg>';

export class Turn {
  readonly root: HTMLElement; private readonly shown: Flag;
  /** `turned`: it has been turned, one way or the other. */
  constructor(signal: AbortSignal, private readonly turned: () => void) {
    const go = el('button', 'th-go th-again', { type: 'button' }, el('b', '', null, 'Turn it for me')); const lock = el('p', '', null, 'Nothing happens? Switch off the rotation lock.'); go.hidden = !fullAtOnce(); lock.hidden = !go.hidden; go.addEventListener('click', () => { if (full.on) sideways(); else full.set(true); });
    this.root = el('section', 'th-turn', { 'aria-label': 'Turn your phone sideways' }, el('div', 'th-brand', { role: 'img', 'aria-label': 'Montréal' }, svg(WORDMARK)), el('div', 'th-turn-how', null, el('div', 'th-turn-phone', null, svg(PHONE)), el('h2', '', null, 'Turn your phone sideways'), go, lock));
    this.shown = new Flag(this.root, 'is-open'); if (DEVICE !== 'phone') { this.root.inert = true; return; }
    const upright = matchMedia('(orientation: portrait)'), see = () => { this.root.inert = !upright.matches; if (this.shown.set(upright.matches)) this.turned(); }; upright.addEventListener('change', see, { signal }); see(); sideways();
  }
}
