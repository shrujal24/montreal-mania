/** The list of controls: behind a button and the ? key, never in the way. One sheet with three sides, one for keys and a mouse, one for fingers and one for a controller; the one in use lies on top. */
import { el, mark, svg } from './dom.ts';
import { made } from './made.ts';
import { ICON, MODE_ICON } from './icons.ts';
import { padLines } from './padhands.ts';
import { full } from './phone.ts';

type Line = [keys: string[], what: string];
/** Only where there is one. */ const LIFT = 'Take the elevator, when you stand at one';
const KEYS: [string, Line[]][] = [
  ['Moving', [[['W', 'A', 'S', 'D'], 'Walk. The arrow keys do the same'], [['Mouse'], 'Look around'], [['Shift'], 'Run'], [['Space'], 'Jump, or climb a car, a bench, a planter'], [['E'], 'Get into a car or onto a bike, and out again'], [['C'], 'At the wheel: from behind, or from the seat'], [['F'], 'Fly, and land again'], [['E', 'Q'], 'Up and down while flying'], [['E'], LIFT], [['T'], 'Take the tour, or leave it']]],
  ['The city', [[['M'], 'Map of the city, to see where you are or go elsewhere'], [['/'], 'Search the map'], [['1', '–', '9'], 'Straight to a well-known place'], [['Tab'], 'Menu: time, weather and settings'], [['[', ']'], 'Earlier, later. Hold to keep going'], [['R'], 'More rain, or snow in winter']]],
  ['The screen', [[['P'], 'Take a photo'], [['H'], 'Hide the HUD, or bring it back'], [['Esc'], 'Let go of the mouse, or close what is open'], [['?'], 'This list']]],
];
const TOUCH: [string, [icon: string, what: string][]][] = [
  ['Moving', [[ICON.stick, 'The stick at the bottom left walks. Push it past the rim to run'], [ICON.look, 'Drag anywhere else to look around. A flick turns further'], [ICON.jump, 'Jump'], [ICON.climb, 'Turns blue when there is something to climb: a car, a bench, a planter'], [ICON.leap, 'Get down again'], [ICON.lift, LIFT]]],
  ['The city', [[ICON.map, 'Tap the compass for the map of the whole city, and go anywhere'], [ICON.pinch, 'Two fingers zoom the map'], [ICON.menu, 'Time, weather and settings'], [MODE_ICON.fly, 'Fly, from the menu. Two arrows go up and down'], [MODE_ICON.tour, 'Lean back and take the tour, from the menu']]],
];
/** Only a page on the home screen of an iPhone gets rid of the bars of the browser. */
const HOME = 'On an iPhone, Share and then Add to Home Screen gives the city the whole screen.';

export class Controls {
  readonly root: HTMLElement; open = false;
  private readonly credit = el('p', 'th-credit'); private readonly tabs: HTMLButtonElement[] = []; private readonly sides: HTMLElement[] = []; private side = 0; private readonly bar = el('div', 'th-seg fit', { role: 'group', 'aria-label': 'Which controls' }); private readonly lines = el('div'); private readonly shut: HTMLButtonElement; private back: Element | null = null;

  constructor(close: () => void, lift: boolean) {
    const group = (t: string, rows: Node[]) => el('section', '', null, el('h3', '', null, t), el('dl', '', null, ...rows)), cap = (k: string) => (k === '–' ? el('span', '', null, 'to') : el('kbd', '', null, k));
    const keys = el('div', 'th-lines', null, ...KEYS.map(([t, l]) => group(t, l.filter((r) => lift || r[1] !== LIFT).flatMap(([k, what]) => [el('dt', '', null, ...k.map(cap)), el('dd', '', null, what)]))));
    const touch = el('div', 'th-lines', null, ...TOUCH.map(([t, l]) => group(t, l.filter((r) => lift || r[1] !== LIFT).flatMap(([icon, what]) => [el('dt', '', null, svg(icon)), el('dd', '', null, what)])))); if (!full.can && /iPhone/.test(navigator.userAgent)) touch.append(el('p', 'th-home', null, HOME));
    this.add('Keys and mouse', keys); this.add('Touch', touch); this.add('Controller', padLines(lift));
    this.shut = el('button', 'th-round', { type: 'button', 'aria-label': 'Close' }, svg(ICON.close)); this.shut.addEventListener('click', close);
    const sheet = el('div', 'th-paper', null, el('header', '', null, el('h2', '', { id: 'th-controls' }, 'Controls'), this.bar, this.shut), el('div', 'th-scroll', { tabindex: 0, role: 'group', 'aria-labelledby': 'th-controls' }, this.lines, this.credit, made()));
    this.root = el('div', 'th-controls', { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'th-controls', 'aria-hidden': 'true' }, sheet); this.root.inert = true; this.root.addEventListener('click', (e) => { if (e.target === this.root) close(); });
    this.root.addEventListener('keydown', (e) => { // Tab stays on the sheet
      if (e.key !== 'Tab') return; const l = [...this.root.querySelectorAll<HTMLElement>('button,[tabindex="0"]')], i = l.indexOf(document.activeElement as HTMLElement); e.preventDefault(); l[(i + (e.shiftKey ? -1 : 1) + l.length) % l.length]!.focus();
    });
  }
  private add(title: string, side: HTMLElement): void { const i = this.sides.push(side) - 1, b = el('button', '', { type: 'button', 'aria-pressed': 'false' }, title); b.addEventListener('click', () => this.turn(i)); this.tabs.push(b); this.bar.append(b); this.lines.append(side); side.hidden = i !== this.side; }
  /** For a controller: the next side, and up and down by so many pixels. */ readonly hand = { step: (d: number): void => this.turn((this.side + d + this.sides.length) % this.sides.length), scroll: (dy: number): void => { this.root.querySelector('.th-scroll')!.scrollTop += dy; } };
  private turn(i: number): void { this.side = i; this.tabs.forEach((b, k) => mark(b, 'aria-pressed', k === i)); this.sides.forEach((s, k) => { s.hidden = k !== i; }); }
  setCredit(t: string): void { this.credit.textContent = t; }
  /** `side` = what is in use lies on top: 0 keys, 1 fingers, 2 a controller. */
  show(on: boolean, side: 0 | 1 | 2 = 0): void {
    if (on === this.open) return; this.open = on; this.root.classList.toggle('is-open', on); this.root.setAttribute('aria-hidden', String(!on)); this.root.inert = !on;
    if (on) { this.back = document.activeElement; this.turn(side); this.shut.focus({ preventScroll: true }); } else if (this.back instanceof HTMLElement && this.back !== document.body) { this.back.focus({ preventScroll: true }); this.back = null; }
  }
}
