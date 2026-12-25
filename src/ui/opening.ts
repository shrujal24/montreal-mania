/**
 * What stands there first: "SJ Studios presents", then the start buttons over a poster of Montréal (tools/montreal/poster_scene.py). Once the city stands, the poster and the
 * city itself, at sunset and on the camera flights of the tour (src/app/tour.ts), take turns behind the buttons. "Choose a place" opens the page with the map (atlas.ts), which lies underneath all the time.
 * Everything that moves before the city is ready is handed to the browser once: the page is busy for seconds at a time while it builds.
 */
import { at } from '../shared/at.ts';
import { AREA } from './areas.ts';
import type { HudState } from './api.ts';
import { el, Flag, reducedMotion, svg, Txt } from './dom.ts';
import { ICON, MODE_ICON } from './icons.ts';
import { made } from './made.ts';
import { STUDIO } from './wordmark.ts';

/** Milliseconds that the poster and the moving city stay, in turns. */ const POSTER = 13_000, CITY = 15_000;
/** Milliseconds: the title on black; the city behind the pictures before it is shown; black between the buttons and the street. */ const TITLE = 3600, WARM = 1100, DARK = 420;

export interface OpeningActions { /** In, at the place that is chosen on the map page. */ enter(): void; map(): void; controls(): void; /** The camera flights behind the buttons, or back to the street. */ fly(on: boolean): void; word: SVGSVGElement }

export class Opening {
  readonly root: HTMLElement; open = false; private title = false; private readonly fOpen: Flag; private readonly fTitle: Flag; private readonly fLive: Flag; private readonly fDark: Flag; private readonly fBusy: Flag;
  private readonly list: HTMLButtonElement[]; private readonly step = new Txt('Building the city'); private readonly note = new Txt(''); private readonly line: HTMLElement; private p = -1; private wanted = false; private ready = false; private flying = false; private timers: number[] = [];

  constructor(private readonly act: OpeningActions) {
    const press = (cls: string, icon: string, t: string, f: () => void, ...more: Node[]): HTMLButtonElement => { const b = el('button', cls, { type: 'button' }, svg(icon), el('span', '', null, t, ...more)); b.addEventListener('click', (e) => { e.stopPropagation(); f(); }); return b; };
    this.list = [press('o-go', ICON.arrow, 'Enter the city', () => this.enter(), el('small', '', null, this.note.node)), press('', ICON.map, 'Choose a place', () => this.map()), press('', MODE_ICON.drive, 'Controls', () => this.act.controls())];
    this.line = el('i'); const pics = el('div', `o-pics${reducedMotion() ? ' is-still' : ''}`, { 'aria-hidden': 'true' }, el('img', '', { alt: '', draggable: 'false', decoding: 'async', src: at(`/assets/loading/poster-${innerHeight > innerWidth ? 'tall' : 'wide'}.avif`) }));
    const face = new FontFace('Cinzel', `url(${at('/assets/cinzel.ttf')})`, { weight: '400 900', display: 'swap' }); document.fonts.add(face); void face.load().catch(() => {}); // the buttons are in the letters of the name
    const name = el('div', 'o-name', null, act.word, el('p', '', null, 'A living city. Walk it, drive it, fly over it.'));
    this.root = el('section', 'th-opening', { 'aria-label': `${AREA.name}, start`, tabindex: -1 }, pics, el('div', 'o-shade', { 'aria-hidden': 'true' }), el('div', 'o-home', null, name, el('nav', '', { 'aria-label': 'Start' }, ...this.list)), el('div', 'o-load', { role: 'status' }, el('span', '', null, this.step.node), el('b', '', null, this.line)), made(), el('div', 'o-title', null, el('p', '', null, el('b', '', { role: 'img', 'aria-label': 'SJ Studios' }, svg(STUDIO)), el('span', '', null, 'presents'))));
    this.fOpen = new Flag(this.root, 'is-open'); this.fTitle = new Flag(this.root, 'has-title'); this.fLive = new Flag(this.root, 'is-live'); this.fDark = new Flag(this.root, 'is-dark'); this.fBusy = new Flag(this.root, 'is-busy'); this.root.inert = true;
    this.root.addEventListener('click', () => { if (this.title) this.untitle(); });
  }

  /** `first` = with the title, as the page opens; otherwise only the buttons, for whoever comes back from the map. */
  show(first: boolean): void {
    if (this.open) return; this.open = true; this.root.inert = false; this.fOpen.set(true); this.fDark.set(false); this.wanted = false; this.word();
    if (first) { this.title = true; this.fTitle.set(true); this.later(() => this.untitle(), reducedMotion() ? 1800 : TITLE); } else this.focus();
  }
  private untitle(): void { if (!this.title) return; this.title = false; this.fTitle.set(false); if (this.open) this.focus(); }
  private focus(): void { this.list[0]!.focus({ preventScroll: true }); }
  private later(f: () => void, ms: number): void { this.timers.push(window.setTimeout(f, ms)); }
  private close(): void { this.timers.forEach(clearTimeout); this.timers = []; this.open = this.title = false; this.fTitle.set(false); this.fOpen.set(false); this.fLive.set(false); this.root.inert = true; if (this.flying) { this.flying = false; this.act.fly(false); } }

  /** Pressed too early it is remembered. */
  enter(): void {
    if (!this.open || this.fDark.value) return; this.untitle(); if (!this.ready) { this.wanted = !this.wanted; this.word(); return; }
    this.fDark.set(true); this.later(() => { this.timers = []; this.close(); this.act.enter(); }, DARK); // (the street gets its picture together behind the black, which fades by itself)
  }
  private map(): void { this.close(); this.act.map(); }
  private word(): void { this.note.set(this.ready ? '' : this.wanted ? 'You go in as soon as it stands' : ''); this.fBusy.set(this.wanted && !this.ready); }

  frame(s: HudState | null): void {
    if (!this.open || !s) return; const p = s.ready ? 1 : Math.min(0.99, s.loading); if (Math.abs(p - this.p) > 0.002) { this.p = p; this.line.style.transform = `scaleX(${p.toFixed(3)})`; this.step.set(`${s.loadingLabel || 'Building the city'}  ${Math.floor(p * 100)}%`); }
    if (!s.ready) return; if (!this.ready) { this.ready = true; this.root.classList.add('is-ready'); this.word(); }
    if (this.wanted) { this.wanted = false; this.enter(); return; }
    if (!this.flying && !this.fDark.value) { this.flying = true; this.act.fly(true); this.later(() => this.turn(true), WARM); }
  }

  /** The city, then the poster again, and so on. */
  private turn(live: boolean): void { this.fLive.set(live); if (!reducedMotion()) this.later(() => this.turn(!live), live ? CITY : POSTER); }

  /** Any key ends the title; then the arrows go from button to button. True = nobody else gets this key. */
  key(e: { key: string }): boolean {
    if (!this.open) return false; if (this.title) { if (e.key === 'Tab' || e.key === 'Shift') return true; this.untitle(); return true; }
    const d = e.key === 'ArrowDown' || e.key === 's' ? 1 : e.key === 'ArrowUp' || e.key === 'w' ? -1 : 0; if (d) { const n = this.list.length, i = this.list.indexOf(document.activeElement as HTMLButtonElement); this.list[(i + d + n) % n]!.focus({ preventScroll: true }); return true; }
    if (e.key.toLowerCase() === 'm') { this.map(); return true; } if (e.key === 'Enter' && !this.list.includes(document.activeElement as HTMLButtonElement)) { this.enter(); return true; } return false;
  }
}
