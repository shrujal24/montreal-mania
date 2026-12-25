/**
 * The loading screen, after "Enter the city" on the start screen (opening.ts): scenes of Montréal over the whole screen, where one is going, how far the city is, and what the keys do.
 * The page is busy for seconds at a time while the city is built, so everything that moves here is handed to the browser once.
 */
import { at } from '../shared/at.ts';
import { el, Flag, reducedMotion, svg, Txt } from './dom.ts';
import { ICON } from './icons.ts';
import { easy } from '../shared/easy.ts';
import { WORDMARK } from './wordmark.ts';

/** Pictures in public/assets/loading (tools/montreal/flights.ts --scenes takes them), and seconds each of them stays. */ const SCENES = 6, EVERY = 5;
/** Milliseconds that a line stays. */ const READ = 5200;
const TIPS = [
  'Walk up to any parked car and press E to drive it.', 'Press F to fly over the city, and F again to land.', 'Press C at the wheel to change the view.', 'Press M for the map and jump to any street corner.',
  'Press Tab to change the hour, the weather and the season.', 'Mount Royal gave Montréal its name.', 'The lookout on Mount Royal shows all of downtown.', 'After dark, the cross on the mountain lights up.',
];
/** For whoever has a fast graphics chip that the browser leaves idle, see shared/easy.ts. */ export const FASTER = 'Laptop with a gaming graphics chip? In Windows: Settings, System, Display, Graphics, choose your browser, High performance. Then restart it.';
export const fastChip = (): boolean => easy() && /Windows/.test(navigator.userAgent);
const TOUCH = ['The left thumb walks, the right thumb looks.', 'Mount Royal gave Montréal its name.', 'The lookout on Mount Royal shows all of downtown.', 'After dark, the cross on the mountain lights up.'];
const KEYS: [string[], string][] = [[['W', 'A', 'S', 'D'], 'Walk'], [['Mouse'], 'Look'], [['Shift'], 'Run'], [['E'], 'Drive'], [['F'], 'Fly'], [['M'], 'Map'], [['Tab'], 'Menu']];

export class Waiting {
  readonly root: HTMLElement; readonly back: HTMLButtonElement; private readonly shown: Flag; private readonly to = new Txt(''); private readonly step = new Txt(''); private readonly much = new Txt('0'); private readonly tip = new Txt(''); private readonly bar: HTMLElement; private readonly line: HTMLElement; private readonly pics: HTMLElement;
  open = false; private p = -1; private n = Math.floor(Math.random() * TIPS.length); private timer = 0;

  constructor(cancel: () => void) {
    this.back = el('button', 'w-back', { type: 'button' }, svg(ICON.back), el('span', '', null, 'Back')); this.back.addEventListener('click', (e) => { e.stopPropagation(); cancel(); });
    this.line = el('i'); this.bar = el('div', 'w-bar', { role: 'progressbar', 'aria-label': 'Loading the city', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': 0 }, this.line); this.pics = el('div', `w-pics${reducedMotion() ? ' is-still' : ''}`, { 'aria-hidden': 'true' });
    this.root = el('section', 'o-wait', { 'aria-label': 'Loading' }, this.pics, el('div', 'w-shade', { 'aria-hidden': 'true' }), el('header', '', null, svg(WORDMARK), this.back),
      el('div', 'w-foot', null, el('dl', 'w-keys', null, ...KEYS.map(([k, t]) => el('div', '', null, el('dt', '', null, ...k.map((c) => el('kbd', '', null, c))), el('dd', '', null, t)))),
        el('div', 'w-row', null, el('div', '', null, el('p', 'w-lead', null, 'Next stop'), el('h2', '', null, this.to.node)), el('p', 'w-much', { 'aria-hidden': 'true' }, this.much.node, el('small', '', null, '%'))), this.bar, el('div', 'w-row w-small', null, el('p', '', { role: 'status' }, this.step.node), el('p', 'w-tip', null, this.tip.node))));
    this.shown = new Flag(this.root, 'is-open'); this.root.inert = true;
  }
  show(to: string): void {
    if (this.open) return; this.open = true; this.p = -1; this.to.set(to); this.shown.set(true); this.root.inert = false; this.back.focus({ preventScroll: true }); this.next();
    if (!this.pics.firstChild) { const still = reducedMotion(), cut = innerHeight > innerWidth ? 'tall' : 'wide'; for (let k = 0; k < (still ? 1 : SCENES); k++) { const i = el('img', '', { alt: '', draggable: 'false', decoding: 'async', src: at(`/assets/loading/${cut}${k ? `-${k + 1}` : ''}.avif`) }); i.style.animationDelay = `${k * EVERY - 0.6}s`; this.pics.append(i); } }
  }
  hide(): void { if (!this.open) return; this.open = false; clearTimeout(this.timer); this.shown.set(false); this.root.inert = true; }
  private next(): void { const l = document.querySelector('.th.is-touch') ? TOUCH : TIPS; this.tip.set(fastChip() && this.n++ % 2 === 0 ? FASTER : l[this.n++ % l.length]!); this.timer = window.setTimeout(() => this.next(), READ); }
  progress(p: number, step: string): void {
    this.step.set(step); if (Math.abs(p - this.p) < 0.004 && p < 1) return; this.p = p; const n = Math.floor(p * 100); this.line.style.transform = `scaleX(${p.toFixed(3)})`; this.much.set(String(n)); this.bar.setAttribute('aria-valuenow', String(n));
  }
}
