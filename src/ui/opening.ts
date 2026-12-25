/**
 * What stands there first: "SJ Studios presents", then the start buttons over a poster of Montréal (tools/montreal/poster_scene.py). Once the city stands, the poster and the
 * city itself, at sunset and on the camera flights of the tour (src/app/tour.ts), take turns behind the buttons. "Enter the city" opens the loading screen (waiting.ts), and from there one goes in.
 * Whose work this is stands at the end of the menu (made.ts). "Choose a place" opens the page with the map (atlas.ts), which lies underneath all the time.
 * Everything that moves before the city is ready is handed to the browser once: the page is busy for seconds at a time while it builds.
 */
import { at } from '../shared/at.ts';
import { AREA } from './areas.ts';
import type { HudState } from './api.ts';
import { el, Flag, reducedMotion, svg } from './dom.ts';
import { ICON, MODE_ICON } from './icons.ts';
import { jukebox } from '../audio/jukebox.ts';
import { Waiting } from './waiting.ts';
import { STUDIO } from './wordmark.ts';

/** Milliseconds that the poster and the moving city stay, in turns. */ const POSTER = 13_000, CITY = 15_000;
/** Milliseconds: the title on black; the city behind the pictures before it is shown; black between the buttons and the street. */ const TITLE = 3600, WARM = 1100, DARK = 420;
/** Milliseconds the loading screen stays even if the city is there: behind it the street in front of the visitor gets its picture together. */ const LEAST = 2600;

export interface OpeningActions { /** In, at the place that is chosen on the map page. */ enter(): void; map(): void; controls(): void; /** The camera flights behind the buttons, or back to the street. */ fly(on: boolean): void; word: SVGSVGElement; /** Name of the place where one comes in. */ goal(): string }

export class Opening {
  readonly root: HTMLElement; open = false; private title = false; private readonly fOpen: Flag; private readonly fTitle: Flag; private readonly fLive: Flag; private readonly fDark: Flag; private readonly wait: Waiting;
  private readonly list: HTMLButtonElement[]; private readonly home: HTMLElement; private since = 0; private flying = false; private timers: number[] = [];

  constructor(private readonly act: OpeningActions) {
    const press = (cls: string, icon: string, t: string, f: () => void, ...more: Node[]): HTMLButtonElement => { const b = el('button', cls, { type: 'button' }, svg(icon), el('span', '', null, t, ...more)); b.addEventListener('click', (e) => { e.stopPropagation(); f(); }); return b; };
    this.list = [press('o-go', ICON.arrow, 'Enter the city', () => this.enter()), press('', ICON.map, 'Choose a place', () => this.map()), press('', MODE_ICON.drive, 'Controls', () => this.act.controls())];
    const pics = el('div', `o-pics${reducedMotion() ? ' is-still' : ''}`, { 'aria-hidden': 'true' }, el('img', '', { alt: '', draggable: 'false', decoding: 'async', src: at(`/assets/loading/poster-${innerHeight > innerWidth ? 'tall' : 'wide'}.avif`) }));
    const name = el('div', 'o-name', null, act.word, el('p', '', null, 'A living city. Walk it, drive it, fly over it.'));
    const tune = press('w-back o-tune', ICON.music, '', () => { jukebox.set(!jukebox.on); say(); }), say = (): void => { tune.lastElementChild!.textContent = jukebox.on ? 'Music on' : 'Music off'; tune.setAttribute('aria-pressed', String(jukebox.on)); }; say();
    this.home = el('div', 'o-home', null, name, el('nav', '', { 'aria-label': 'Start' }, ...this.list)); this.wait = new Waiting(() => this.stay());
    this.root = el('section', 'th-opening', { 'aria-label': `${AREA.name}, start`, tabindex: -1 }, pics, el('div', 'o-shade', { 'aria-hidden': 'true' }), this.home, this.wait.root, tune, el('div', 'o-title', null, el('p', '', null, el('b', '', { role: 'img', 'aria-label': 'SJ Studios' }, svg(STUDIO)), el('span', '', null, 'presents'))));
    this.fOpen = new Flag(this.root, 'is-open'); this.fTitle = new Flag(this.root, 'has-title'); this.fLive = new Flag(this.root, 'is-live'); this.fDark = new Flag(this.root, 'is-dark'); this.root.inert = true;
    this.root.addEventListener('click', () => { if (this.title) this.untitle(); });
  }

  /** `first` = with the title, as the page opens; otherwise only the buttons, for whoever comes back from the map. */
  show(first: boolean): void {
    if (this.open) return; this.open = true; this.root.inert = false; this.fOpen.set(true); this.fDark.set(false);
    if (first) { this.title = true; this.fTitle.set(true); this.later(() => this.untitle(), reducedMotion() ? 1800 : TITLE); } else this.focus();
  }
  private untitle(): void { if (!this.title) return; this.title = false; this.fTitle.set(false); if (this.open) this.focus(); }
  private focus(): void { this.list[0]!.focus({ preventScroll: true }); }
  private later(f: () => void, ms: number): void { this.timers.push(window.setTimeout(f, ms)); }
  private close(): void { this.timers.forEach(clearTimeout); this.timers = []; this.open = this.title = false; this.fTitle.set(false); this.fOpen.set(false); this.wait.hide(); this.home.inert = false; this.root.inert = true; this.land(); }
  /** The city leaves the camera flights and goes back to the street. */
  private land(): void { this.fLive.set(false); if (this.flying) { this.flying = false; this.act.fly(false); } }

  /** To the loading screen; from there it goes in by itself. */
  enter(): void {
    if (!this.open || this.wait.open) return; this.untitle(); this.timers.forEach(clearTimeout); this.timers = []; this.since = performance.now(); this.home.inert = true; this.wait.show(this.act.goal()); this.land();
  }
  /** Back from the loading screen to the buttons. */
  private stay(): void { if (!this.wait.open || this.fDark.value) return; this.wait.hide(); this.home.inert = false; this.focus(); }
  private map(): void { this.close(); this.act.map(); }

  frame(s: HudState | null): void {
    if (!this.open || !s) return; 
    if (this.wait.open) {
      const u = (performance.now() - this.since) / LEAST; this.wait.progress(s.ready ? Math.min(1, Math.max(u, this.early)) : (this.early = Math.min(0.99, s.loading)), s.ready ? 'Opening the doors' : s.loadingLabel || 'Building the city');
      if (s.ready && u >= 1 && !this.fDark.value) { this.fDark.set(true); this.later(() => { this.timers = []; this.close(); this.act.enter(); }, DARK); } // (black, which fades by itself over the street)
      return;
    }
    if (s.ready && !this.flying && !this.fDark.value) { this.flying = true; this.act.fly(true); this.later(() => this.turn(true), WARM); }
  }
  /** How far the city was when it was last asked before it stood: the line never goes back. */ private early = 0;

  /** The city, then the poster again, and so on. */
  private turn(live: boolean): void { this.fLive.set(live); if (!reducedMotion()) this.later(() => this.turn(!live), live ? CITY : POSTER); }

  /** Any key ends the title; then the arrows go from button to button. True = nobody else gets this key. */
  key(e: { key: string }): boolean {
    if (!this.open) return false; if (this.title) { if (e.key === 'Tab' || e.key === 'Shift') return true; this.untitle(); return true; }
    if (this.wait.open) { if (e.key === 'Escape') this.stay(); return e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Tab'; }
    const d = e.key === 'ArrowDown' || e.key === 's' ? 1 : e.key === 'ArrowUp' || e.key === 'w' ? -1 : 0; if (d) { const n = this.list.length, i = this.list.indexOf(document.activeElement as HTMLButtonElement); this.list[(i + d + n) % n]!.focus({ preventScroll: true }); return true; }
    if (e.key.toLowerCase() === 'm') { this.map(); return true; } if (e.key === 'Enter' && !this.list.includes(document.activeElement as HTMLButtonElement)) { this.enter(); return true; } return false;
  }
}
