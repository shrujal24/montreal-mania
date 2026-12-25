/**
 * The interface over the city. Before the walk it is one screen: the plan of the city with a card on it that asks where to begin (atlas.ts). It needs no engine and
 * stands there at once; `openStart` puts it up, `createHud` joins it to the running city. During the walk there are two objects made of the same enamel, with the same distance to
 * the edges and one lower edge: a street SIGN that says where and when you are, and a small MAP. Whatever is asked for comes on top of them: the map (M), the menu with the time, the
 * weather and the settings (Tab), the list of controls (?). They are eggshell by day and sign-blue by night, and get out of the way as soon as nothing is changing.
 *
 * Fingers get smaller things in the four corners instead: thumbs.ts and compass.ts.
 * With a controller in use a strip at the bottom shows its buttons; see padhands.ts, which works everything through `remote`.
 *
 * Keys: every shortcut lives here (Tab Esc M H P ? / F T R [ ] 1-9). Movement (W A S D, arrows, Shift, Space, E, Q) belongs to the app
 * and is never held back: no event is ever stopped. When a focused control has used an arrow or Space, the event
 * still arrives, with `defaultPrevented` set, so the app can choose to ignore it.
 */
import { WORLD } from '../shared/geo-ref.ts';
import { Season, type WeatherKind } from '../shared/env.ts';
import type { HudState, Place, SimApi, Stand } from './api.ts';
import { openArea } from './areas.ts';
import { jukebox } from '../audio/jukebox.ts';
import { Atlas } from './atlas.ts';
import { CityMap, type HudMapData } from './citymap.ts';
import { Controls } from './controls.ts';
import { Compass } from './compass.ts';
import { Dial } from './dial.ts';
import driveCss from './drive.css' with { type: 'text' };
import { Gauge } from './drive.ts';
import { el, Flag, svg, Txt } from './dom.ts';
import { SIGN_WOFF2, WALL_WOFF2 } from './fonts.ts';
import { clockDigits, clockText, degrees, meridiem, minuteOf, WEATHER_LABEL } from './format.ts';
import type { Target } from './gazetteer.ts';
import css from './hud.css' with { type: 'text' };
import { ICON } from './icons.ts';
import { Opening } from './opening.ts';
import { WORDMARK_TALL } from './wordmark.ts';
import { PadHands, type PadHooks } from './padhands.ts';
import { Panel, type Page, type Press } from './panel.ts';
import { fetchParks } from './parks.ts';
import { answerBack, buzz, full, fullAtOnce, stayAwake } from './phone.ts';
import { pocketNotice } from './pocket.ts';
import { Turn } from './turn.ts';
import { Sign } from './sign.ts';
import { failedPage, unsupportedPage } from './start.ts';
import { Thumbs } from './thumbs.ts';
import { keepVisit, recall, remember } from './visit.ts';

export type { HudMapData } from './citymap.ts';
export interface Hud { /** Call once per rendered frame. */ frame(): void; /** Nothing without WebGPU. */ readonly remote: Remote | null }

/** What lies over the street: nothing, the menu, the map, the list of controls. */ export type Over = 'none' | 'panel' | 'map' | 'help';
/** The whole interface for whoever has no keys, no mouse and no fingers on it: a game controller. The names stay, whatever becomes of the rest; padhands.ts needs those of `PadHooks`. */
export interface Remote extends PadHooks {
  /** What is open, whether the walk has begun, whether the HUD is hidden. */ now(): { over: Over; inside: boolean; hidden: boolean };
  /** Opens one thing, or closes everything with 'none'. For the menu, `page` asks for one of its two pages. */ go(to: Over, page?: Page): void;
  /** As if this key had been pressed. */ press(key: string): void;
  /** Moves the focus through what is open and presses (arrow keys, Space, Enter). True when it was of use. */ key(e: Press): boolean; /** The same for one arrow key. */ walk(key: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'): void;
  /** The next page of the menu, or the one before. */ page(d: number): void;
  /** Into the city from the start page, to the place that is chosen there; pressed too early it is remembered. */ enter(): void;
  /** The map, before the walk and during it: moved by pixels and brought closer by a factor, says what is under the cross in its middle, takes it or goes there, next place, any place. */ readonly map: { move(dx: number, dy: number, k: number): void; aim(): void; press(): void; step(d: number): void; any(): void };
  /** Something is chosen on the map, and `map.press` goes there. */ set(): boolean;
  photo(on: boolean): void; shoot(): void; /** The HUD away, or back. */ hide(on: boolean): void;
  /** The list of controls: its next side, and up and down by pixels. */ readonly sheet: { step(d: number): void; scroll(dy: number): void };
  /** A short remark at the bottom. */ say(t: string): void; /** Somebody is there: the screen stays on. */ used(): void;
}
/** How long the sign and dial stay up after something changed, ms. */
const LINGER = 6000;
/** Said to a screen reader when one takes off; on the screen it is three key caps with a word each. */ const FLYING = 'Flying. E up, Q down, F land';
/** What R steps through: more and more rain, or snow in winter, then clear again. */
const WET: readonly WeatherKind[] = ['clear', 'drizzle', 'rain', 'storm'], WHITE: readonly WeatherKind[] = ['clear', 'flurries', 'snow', 'blizzard'];

/** Who made the data. start.ts says the same where the city cannot be shown. */
const DATA = 'The city is made from map data © OpenStreetMap contributors (ODbL) and open data of the City of Montréal (CC BY 4.0): the 3-D model of its buildings, streets, trees and addresses. Bike stations: BIXI Montréal. Ground heights: HRDEM, Natural Resources Canada (Open Government Licence – Canada).';
function creditLine(all: string): string { return all.includes('OpenStreetMap') ? DATA : all.trim(); }

/** Hour of the city behind the start buttons. */ const SUNSET = 20.35;
let fontsReady: Promise<unknown> | null = null;
/** An empty page in our dress. Whatever stood there before is gone, the drawing in index.html included. */
function dress(root: HTMLElement): HTMLElement {
  if (!document.getElementById('th-css')) {
    const s = el('style', '', { id: 'th-css' }); s.textContent = (css as string) + (driveCss as string); document.head.append(s);
    const face = (family: string, b64: string, weight: string) => { const f = new FontFace(family, `url(data:font/woff2;base64,${b64})`, { weight }); document.fonts.add(f); return f.load(); };
    fontsReady = Promise.allSettled([face('TO Sign', SIGN_WOFF2, '400 800'), face('TO Wall', WALL_WOFF2, '600')]);
  }
  const host = el('div', 'th'); if (matchMedia('(pointer: coarse)').matches) host.classList.add('is-touch'); root.replaceChildren(host);
  return host;
}
/** Until the city has an hour of its own, the page is as light or as dark as the rest of the computer. */
const dark = (): boolean => matchMedia('(prefers-color-scheme: dark)').matches;

/** The interface on screen, so that a page that replaces it can take it down first. */
let current: Interface | null = null;

/**
 * Full-page message instead of the city. Without a `reason`: this browser has no WebGPU, and here is one that does. With a `reason`:
 * the browser is fine, but loading failed; says why and offers to try again. Safe to call before, after or instead of `createHud`.
 */
export function showUnsupported(root: HTMLElement, reason?: string): void {
  current?.close(); current = null; const host = dress(root); host.classList.toggle('is-night', dark());
  const page = reason ? failedPage(reason) : unsupportedPage(!!navigator.gpu); host.append(page); page.querySelector('button')?.focus({ preventScroll: true });
}

/** The start screen, before there is an engine. `asked` = where the address says that the walk begins; `fov` = how much the camera will take in from top to bottom, degrees. */
export function openStart(root: HTMLElement, map: HudMapData | Promise<HudMapData>, places: readonly Place[], asked: Stand | null = null, fov = (): number => 62, /** Well-known places in other parts of the city. */ beyond: readonly Place[] = [], /** Somebody who comes from another part of the city, where the place was chosen: in as soon as it stands. */ atOnce = false): void {
  if (!navigator.gpu) { showUnsupported(root); return; }
  current = new Interface(dress(root), places, asked, map, fov, beyond, atOnce);
}

export function createHud(root: HTMLElement, api: SimApi, map: HudMapData | Promise<HudMapData>): Hud {
  if (!current) openStart(root, map, api.places); const it = current; if (!it) return { frame() {}, remote: null };
  it.connect(api); return it;
}

class Interface implements Hud {
  /** The running city; until it is there only the start screen and the list of controls work. */ private api!: SimApi; private joined = false;
  private readonly sign = new Sign();
  private readonly gauge = new Gauge(); private readonly dial = new Dial(); /** What fingers get instead of the two. */ private readonly compass = new Compass(() => this.go('map'));
  readonly atlas: Atlas; /** SJ Studios and the start buttons, over the page with the map. */ private readonly opening: Opening; private readonly fOpening: Flag;
  private readonly controls: Controls;
  private panel!: Panel;
  private thumbs!: Thumbs; private pads!: PadHands;
  /** What stands on the picture, and what comes over it. */ private readonly street = el('div', 'th-layer-street'); private readonly upper = el('div', 'th-layer-upper');
  /** The note about the end of the map has been shown. */ private atEdge = false;
  private readonly hint = new Txt(''); private readonly hintBox: HTMLElement; private readonly firstBox = el('div', 'th-toast th-first'); /** What a key does right here. */ private readonly askBox = el('div', 'th-toast th-first th-prompt'); private asked = ''; private readonly bar: HTMLElement; private readonly rate = new Txt(''); private readonly counter = el('div', 'th-fps', { 'aria-hidden': 'true' }, this.rate.node, ' FPS');
  private readonly tell = el('div', 'th-live', { 'aria-live': 'polite' });
  /** Ends every listener on the window. */ private readonly off = new AbortController(); /** Once the walk has begun: remembers where it ends. */ private readonly walks = keepVisit(this.off.signal);
  private readonly fNight: Flag; private readonly fQuiet: Flag; private readonly fOver: Flag; private readonly fPhoto: Flag; private readonly fHidden: Flag; private readonly fIn: Flag; private readonly fHint: Flag; private readonly fFly: Flag; private readonly fTouch: Flag; private readonly fLoose: Flag; private readonly fFirst: Flag; private readonly fAsk: Flag; private readonly fCount: Flag;
  private over: Over = 'none'; private inside = false;
  private last = performance.now(); private quietAt = 0; private hintUntil = 0; private openedAt = 0; private freeSince = 0; private modeAt = 0; private enteredAt = 0;
  private resized = true; private em = 15; /** There is room beside the card that asks where to start. */ private wide = false; private mini = true; private ratedAt = 0; private highAt = 0;
  private wasLocked = false; private awake = false; /** Tells the screen that somebody is there. */ private used: (() => void) | null = null; private photo = false; private mode = ''; private weather = ''; private minute = -1; private temp = 999; private hour = -1; private muted = false; private snapped = 0; private dragged = false;
  /** Direction of a held [ or ] and when it was pressed. */ private sweep = 0; private sweepAt = 0;
  /** Somebody who has never walked here: where they stood, and how far they turned, until they have got the hang of it. */ private newcomer = recall('to.walked') !== '1'; private fromX = NaN; private fromZ = 0; private fromYaw = 0;

  /** The hour before the city was shown at sunset behind the start buttons. */ private hourWas = NaN;
  constructor(private readonly host: HTMLElement, places: readonly Place[], asked: Stand | null, map: HudMapData | Promise<HudMapData>, fov: () => number, beyond: readonly Place[], private atOnce: boolean) {
    const back = () => this.go('none'); this.controls = new Controls(back, places.some((p) => (p as Stand).deck));
    this.atlas = new Atlas(places, { start: () => this.enter(), go: (t) => this.travel(t), close: back, controls: () => this.go('help'), sky: () => this.go('panel', true, 'world'), tell: (t) => { this.atOnce = false; this.tell.textContent = t; }, cross: (area, place) => { if (this.joined) this.api.cross(area, place); else openArea(area, place?.id); } }, asked, fov, beyond);
    this.opening = new Opening({ enter: () => { this.fOpening.set(false); this.atlas.begin(); if (!this.inside) this.atlas.root.focus({ preventScroll: true }); }, map: () => { this.fOpening.set(false); this.atlas.root.focus({ preventScroll: true }); }, controls: () => this.go('help'), fly: (on) => { if (!this.joined) return; const e = this.api.state.env; if (on) { this.hourWas = e.hour; this.api.setHour(SUNSET); } else if (!Number.isNaN(this.hourWas)) { this.api.setHour(this.hourWas); this.hourWas = NaN; } this.api.setMode(on ? 'tour' : 'walk'); }, word: svg(WORDMARK_TALL), goal: () => this.atlas.goal }); this.fOpening = new Flag(host, 'has-opening');
    if (!asked && !atOnce) { const back = el('button', 'th-plain th-back', { type: 'button' }, svg(ICON.back), 'Start screen'); back.addEventListener('click', () => this.home()); this.atlas.root.append(back); }
    this.hintBox = el('div', 'th-hintbox', null, el('div', 'th-toast', null, this.hint.node, el('span', 'th-flykeys', null, ...[['E', 'up'], ['Q', 'down'], ['F', 'land']].map(([k, t]) => el('span', '', null, el('kbd', '', null, k), t))))); this.fFly = new Flag(this.hintBox, 'is-fly');
    const tool = (icon: string, t: string, k: string, to: Over) => { const b = el('button', '', { type: 'button', 'aria-keyshortcuts': k }, svg(icon), el('span', '', null, t), el('kbd', '', { 'aria-hidden': 'true' }, k)); b.addEventListener('click', (e) => { e.stopPropagation(); this.go(to); }); return b; };
    this.bar = el('nav', 'th-corner k-keys', { 'aria-label': 'Menu' }, tool(ICON.menu, 'Menu', 'Tab', 'panel'));
    this.street.append(this.sign.root, this.dial.root, this.compass.root, this.counter, this.bar, this.gauge.root, this.hintBox, this.firstBox, this.askBox); host.append(this.street, this.atlas.root, this.opening.root, this.upper, this.controls.root, this.tell, new Turn(this.off.signal, () => { this.resized = true; }).root, pocketNotice() ?? '');
    const flag = (c: string) => new Flag(host, c);
    this.fNight = flag('is-night'); this.fQuiet = flag('is-quiet'); this.fOver = flag('has-over'); this.fPhoto = flag('is-photo'); this.fHidden = flag('is-hidden'); this.fIn = flag('is-in'); this.fHint = flag('has-hint'); this.fTouch = flag('is-touch'); this.fLoose = flag('is-loose'); this.fFirst = flag('is-first'); this.fAsk = flag('has-prompt'); this.fCount = flag('has-fps'); this.fCount.set(recall('to.fps') === '1');
    this.fTouch.set(host.classList.contains('is-touch')); host.classList.toggle('is-new', this.newcomer); this.night(dark()); this.host.dataset.over = 'none'; this.bar.inert = true;
    this.mini = recall('to.minimap') !== '0'; this.dial.setMini(this.mini);
    const { signal } = this.off; window.addEventListener('resize', () => { this.resized = true; }, { signal });
    // a phone that is turned end for end keeps its size, but the notch changes sides, a moment later
    screen.orientation?.addEventListener?.('change', () => { this.resized = true; setTimeout(() => { this.resized = true; }, 400); }, { signal }); window.addEventListener('keydown', (e) => this.key(e), { capture: true, signal });
    void fontsReady?.then(() => { this.resized = true; }); void this.load(map); this.measure(); if (!asked && !atOnce) this.home(true);
    // the app may be too busy building to draw frames yet, or not be there at all: keep the plan and the progress moving until it does
    const tick = () => { if (this.inside || signal.aborted) return; if (!this.joined || performance.now() - this.last > 80) this.frame(); requestAnimationFrame(tick); }; requestAnimationFrame(tick);
  }

  /** From here on there is a city to talk to. */
  connect(api: SimApi): void {
    this.api = api; const { signal } = this.off, on = { signal }, back = () => this.go('none');
    this.panel = new Panel(api, { close: back, map: () => this.go('map'), photo: () => { this.go('none'); api.setPhoto(true); }, hide: () => { this.go('none'); this.hide(true); }, help: () => this.go('help'), mini: (v) => this.setMini(v), fps: (v) => { this.fCount.set(v); this.panel.setCount(v); remember('to.fps', v ? '1' : '0'); }, move: (m) => { this.go('none', m !== 'tour'); if (m !== api.state.mode) api.setMode(m); } });
    this.thumbs = new Thumbs(api, { menu: () => { if (this.fHidden.value) this.hide(false); this.go(this.over === 'none' ? 'panel' : 'none'); }, shoot: () => this.shoot() });
    const scrim = el('div', 'th-scrim'); scrim.addEventListener('click', back); this.street.insertBefore(this.thumbs.root, this.bar); this.upper.append(scrim, this.panel.root); this.host.insertBefore(this.thumbs.menu, this.tell); this.panel.setMini(this.mini); this.panel.setCount(this.fCount.value);
    this.pads = new PadHands(this.host, api, this.remote);
    // for a mouse that is free the small map is the way to the large one, and the sign with the hour and the weather the way to changing them
    this.dial.root.addEventListener('click', () => this.go('map')); this.sign.root.addEventListener('click', () => this.go('panel', true, 'world'));
    window.addEventListener('keyup', (e) => { if (e.code === 'BracketLeft' || e.code === 'BracketRight') this.sweep = 0; }, on); window.addEventListener('blur', () => { this.sweep = 0; }, on);
    window.addEventListener('mousedown', (e) => { if (this.photo && e.button === 0 && !api.state.drag && !api.state.touch.on) this.shoot(); }, on);
    window.addEventListener('mousemove', (e) => { if (api.state.drag && e.buttons & 1) this.dragged = true; }, on);
    window.addEventListener('click', () => { if (this.inside && this.over === 'none' && !this.photo && !api.state.locked && !api.state.touch.on && api.state.mode !== 'tour' && performance.now() - this.enteredAt > 400) api.enter(); }, on);
    answerBack(() => this.inside && api.state.touch.on, () => { if (!api.state.touch.on) return; if (this.over !== 'none') back(); else if (this.photo) api.setPhoto(false); else this.say('Once more to leave the city', performance.now(), 2600); }, signal);
    this.joined = true; this.resized = true; this.atlas.connect(api);
  }

  private async load(map: HudMapData | Promise<HudMapData>): Promise<void> {
    try {
      const parks = fetchParks(), [m] = await Promise.all([map, fontsReady]), have = await Promise.race([parks, Promise.resolve(null)]); // a few kilobytes, there long before the streets; if not, their names come later
      const credit = creditLine(`${m.streets.attribution} ${m.buildings.attribution}`); this.controls.setCredit(credit); this.atlas.setCredit(credit);
      const city = await CityMap.build(m); this.atlas.setMap(city, m, have ?? []); if (!have) void parks.then((l) => this.atlas.setParks(l)); if (!this.inside) this.frame(); this.dial.setMap(city);
    } catch (err) { console.warn('[hud] the map data could not be read', err); this.atlas.setLost(); this.dial.setMini(false); }
  }

  /** The start buttons, over the page with the map; `first` with the title of the studio before them. */
  private home(first = false): void { if (this.inside) return; this.atlas.aside(); this.fOpening.set(true); this.opening.show(first); }

  /** Leave the page for good. The app may go on calling `frame`. */
  close(): void { this.off.abort(); this.host.remove(); }

  // --- every frame --------------------------------------------------------------------------------------------------
  frame(): void {
    if (this.off.signal.aborted) return;
    const now = performance.now(), dt = Math.min(0.1, (now - this.last) / 1000); this.last = now;
    if (!this.joined) { if (this.resized) this.measure(); this.atlas.frame(dt, null, this.over !== 'none'); return; }
    this.pads.frame(); const s = this.api.state, env = s.env, touch = s.touch.on; if (this.fTouch.set(touch)) this.resized = true;
    if (this.resized) this.measure();
    if (!this.inside) {
      this.opening.frame(s); this.atlas.frame(dt, s, this.opening.open || this.over === 'help' || (this.over === 'panel' && !this.wide)); if (s.ready && (s.locked || (this.atOnce && this.over === 'none'))) this.enter(true); // the app let itself in, or everything was said before
    } else {
      if (this.fNight.value ? env.night < 0.42 : env.night > 0.58) this.night(!this.fNight.value); if (this.over === 'map') this.atlas.frame(dt, s, false);
    }
    if (this.sweep && now - this.sweepAt > 260) this.api.setHour((env.hour + this.sweep * dt * 2.6 + 24) % 24);
    this.watch(s, now, dt);
    const visible = this.inside && !this.photo && !this.fHidden.value, street = visible && this.over === 'none';
    this.gauge.frame(s, dt, street); if (visible) {
      this.fQuiet.set(now > this.quietAt);
      if (touch) this.compass.frame(s.yaw); else { this.sign.step(dt); if (this.over !== 'map') this.dial.frame(s.x, s.z, s.yaw); }
      if (now > this.highAt) { this.highAt = now + 250; this.sign.setUp(s.mode === 'fly' ? (s.y > 60 ? Math.round(s.y / 5) * 5 : Math.max(0, s.y)) : s.mode === 'walk' && s.y > 20 ? s.y : -1); if (touch && !this.fQuiet.value) this.compass.setWords(this.sign.words); }
      if (this.fCount.value && now > this.ratedAt) { this.ratedAt = now + 500; this.rate.set(String(Math.round(s.fps))); }
    }
    if (touch && this.inside) { this.thumbs.frame(s, dt); this.stay(); }
    if (this.over === 'panel') this.panel.frame(s, now);
    // a mouse that is free finds buttons at the top; the first moments show them too, with their keys. And after a moment a word on how to look around again
    const bare = this.bare, loose = street && !s.locked && !bare; this.fLoose.set(loose || (street && !bare && now - this.enteredAt < 9000));
    if (!loose || s.mode === 'tour' || (s.drag && this.dragged)) this.freeSince = now; else if (!s.prompt && now - this.freeSince > 700 && now > this.hintUntil) { this.write(s.drag ? 'Drag to look around' : 'Click to look around'); this.hintUntil = now + 400; }
    this.fHint.set(now < this.hintUntil); const free = street && now > this.hintUntil, ask = s.prompt; if (ask && ask !== this.asked) this.offer(s.touch.on ? ask.replace(/: press [A-Z]$/, '') : ask); this.asked = ask; this.fAsk.set(!!ask && free);
    if (this.newcomer) this.teach(s, free && !ask && now - this.enteredAt > 1100 && s.mode === 'walk');
  }

  /** What can be done right here: "Skip the ride: press E", with the letter drawn as a key. */
  private offer(t: string): void { const [, a = t, k = '', b = ''] = /^(.*\bpress )([A-Z])\b(.*)$/.exec(t) ?? []; this.askBox.replaceChildren(el('span', '', null, a), ...(k ? [el('kbd', '', null, k), b] : [])); this.tell.textContent = t; }

  /** One line for whoever is here for the first time. It goes with the first steps, and never comes back. Fingers are told by two words beside the thumbs (thumbs.ts). */
  private teach(s: HudState, show: boolean): void {
    if (show && this.fFirst.set(true)) { const key = (k: string) => el('kbd', '', null, k); this.fromX = s.x; this.fromZ = s.z; this.fromYaw = s.yaw; if (!s.touch.on) this.firstBox.replaceChildren(el('span', 'th-wasd', null, key('W'), key('A'), key('S'), key('D')), ' to walk, ', s.drag ? 'drag to look' : 'mouse to look'); }
    if (!show) { this.fFirst.set(false); return; } const far = Math.hypot(s.x - this.fromX, s.z - this.fromZ), turned = Math.abs(s.yaw - this.fromYaw); if (far > 7 || (far > 2.5 && turned > 0.3)) { this.newcomer = false; this.fFirst.set(false); this.host.classList.remove('is-new'); remember('to.walked', '1'); }
  }
  /** Fingers, or a controller, whose own strip says which button does what: no word about keys then. */ private get bare(): boolean { return this.fTouch.value || (this.joined && this.api.state.pad.on); }
  private stay(): void { if (!this.awake) { this.awake = true; this.used = stayAwake(this.off.signal); } }
  private night(n: boolean): void { this.fNight.set(n); this.dial.setNight(n); this.atlas.setNight(n); }

  /** Notice what changed, and only then touch the page. */
  private watch(s: HudState, now: number, dt: number): void {
    const env = s.env, touch = s.touch.on, bare = this.bare, pad = bare && !touch;
    if (this.sign.setPlace(s.street, s.nearby)) { this.wake(now); this.highAt = 0; }
    const step = s.clockRate >= 300 ? 30 : s.clockRate >= 20 ? 5 : 1, m = minuteOf(env.hour), shown = m - (m % step);
    if (shown !== this.minute) { this.minute = shown; this.sign.setTime(clockDigits(shown), meridiem(shown)); }
    const t = Math.round(env.temperature);
    if (s.weather !== this.weather || t !== this.temp) {
      if (s.weather !== this.weather) this.wake(now);
      this.weather = s.weather; this.temp = t; this.sign.setWeather(WEATHER_LABEL[s.weather], degrees(t));
    }
    // someone turned the clock without the panel: say what time it is now
    if (this.hour >= 0) {
      let d = Math.abs(env.hour - this.hour - (s.clockRate * dt) / 3600); if (d > 12) d = 24 - d;
      if (d > 0.02 + s.clockRate * 0.00008 && this.inside && now - this.enteredAt > 1500) { this.wake(now); if (this.over === 'none') { this.write(clockText(m)); this.hintUntil = now + 1500; } }
    }
    this.hour = env.hour;
    if (s.mode !== this.mode) {
      if (this.mode && this.inside && touch) { this.modeAt = now; this.hintUntil = 0; this.tell.textContent = s.mode === 'fly' ? 'Flying' : s.mode === 'tour' ? 'On tour' : s.mode === 'drive' ? 'At the wheel' : 'Walking'; /* for screen readers */ this.wake(now); /* the buttons show it */ } else if (s.mode === 'drive' || s.mode === 'walk') { this.hintUntil = 0; this.wake(now); /* the instruments show it, and whoever walks sees it */ } else if (this.mode && this.inside) { this.modeAt = now; this.say(s.mode === 'fly' ? (bare ? 'Flying' : FLYING) : (bare ? 'On tour' : 'On tour. T to walk on your own'), now, s.mode === 'fly' ? 3000 : 2600); this.wake(now); }
      this.mode = s.mode; this.host.classList.toggle('is-driving', s.mode === 'drive');
    }
    // nobody gets any further here: say why, once each time
    if (s.mode === 'walk' || s.mode === 'drive') {
      const out = Math.min(s.x - WORLD.minX, WORLD.maxX - s.x, s.z - WORLD.minZ, WORLD.maxZ - s.z); if (out > 30) this.atEdge = false; else if (!this.atEdge && this.inside && s.y > -1 && out < (s.mode === 'drive' ? 13 : 6.6)) { this.atEdge = true; if (this.over === 'none') this.say('The map ends here', now, 3200); }
    }
    if (s.muted !== this.muted) { this.muted = s.muted; if (this.inside && this.over === 'none') this.say(s.muted ? 'Sound off' : 'Sound on', now, 1600); }
    if (s.photo !== this.photo) {
      this.photo = s.photo; this.fPhoto.set(s.photo);
      if (s.photo) { this.go('none', false); if (!pad) this.say(touch ? 'Drag to frame the picture' : `${s.drag ? '' : 'Click or '}Enter takes the picture. P to leave`, now, 4200); } else { this.hintUntil = 0; this.wake(now); }
    }
    if (this.snapped && now > this.snapped) { this.snapped = 0; this.say(touch ? 'Picture taken' : 'Saved to your downloads', now, 1700); }
    if (s.locked !== this.wasLocked) {
      this.wasLocked = s.locked;
      if (!s.locked && this.inside && document.hasFocus() && now - this.modeAt > 500) {
        if (this.photo) this.api.setPhoto(false); // Esc
        else if (this.over === 'none') this.go('panel');
      }
    }
  }

  private wake(now: number, ms = LINGER): void { this.quietAt = Math.max(this.quietAt, now + ms); }
  private write(t: string): void { this.fFly.set(t === FLYING); this.hint.set(t === FLYING ? '' : t); }
  private say(t: string, now: number, ms: number): void { this.write(t); this.hintUntil = now + ms; this.fHint.set(true); this.tell.textContent = t; }

  private measure(): void {
    this.resized = false;
    const w = this.host.clientWidth || innerWidth, h = this.host.clientHeight || innerHeight, dpr = devicePixelRatio || 1, look = getComputedStyle(this.host);
    this.em = parseFloat(look.fontSize); this.wide = matchMedia('(min-aspect-ratio: 1/1) and (min-width: 960px) and (min-height: 500px)').matches;
    this.dial.resize(parseFloat(getComputedStyle(this.dial.root).fontSize), dpr); this.atlas.resize(w, h, dpr, this.em);
    const touch = this.fTouch.value; if (!touch) this.sign.refit(parseFloat(getComputedStyle(this.sign.root).fontSize), Math.round(Math.min(w * 0.46, this.em * 40)));
    if (touch && this.inside) this.thumbs.place();
  }

  // --- what is open -------------------------------------------------------------------------------------------------
  private enter(already = false): void {
    if (this.inside) return; if (this.over !== 'none') this.go('none');
    this.inside = this.resized = true; this.enteredAt = this.freeSince = performance.now(); // (what fingers use has a size from now on)
    this.fIn.set(true); this.bar.inert = false; this.atlas.leave(); this.wake(this.enteredAt, LINGER + 2500); this.walks(this.api.state);
    if (!already) this.api.enter(); if (this.fTouch.value && fullAtOnce()) full.set(true);
    (document.activeElement as HTMLElement | null)?.blur(); for (const m of document.querySelectorAll('meta[name="theme-color"]')) m.setAttribute('content', '#0b0f14');
  }

  private go(next: Over, lock = true, page?: Page): void {
    if (!this.inside && next === 'map') next = 'none'; // it is there already
    const prev = this.over; if (prev === next && next === 'panel' && page) this.panel.turn(page); if (prev === next || (!this.joined && next === 'panel')) return;
    this.over = next; this.openedAt = performance.now(); if (this.inside) jukebox.cue(next === 'none' ? 'back' : 'open');
    if (prev === 'none' && document.pointerLockElement) document.exitPointerLock();
    this.controls.show(next === 'help', this.fTouch.value ? 1 : this.bare ? 2 : 0); this.fOver.set(next !== 'none'); this.host.dataset.over = next; this.bar.inert = next !== 'none' || !this.inside; if (!this.joined) return;
    this.panel.show(next === 'panel', page); if (this.inside) { this.atlas.show(next === 'map'); this.thumbs.opened(next !== 'none'); }
    if (next === 'none' && this.inside) {
      (document.activeElement as HTMLElement | null)?.blur();
      this.freeSince = this.openedAt; this.wake(this.openedAt, 3500);
      if (lock) this.api.enter(); // take the mouse back, even if it is only just being let go
    }
  }

  /** Back on the street the mouse looks around again, whatever had let go of it: a menu, the map or the tour. */
  private grab(): void { if (!this.api.state.locked) this.api.enter(); }
  /** To a well-known place, by its number, or to any spot of the plan. */
  private travel(to: string | Target): void {
    if (typeof to === 'string') this.api.goTo(to); else this.api.travel(to.stand); if (this.over === 'none') this.grab(); else this.go('none');
    const t = typeof to === 'string' ? this.api.places.find((q) => q.id === to)?.blurb : to.about; if (this.fTouch.value && t) this.say(t, performance.now(), 4200); // a mouse has read it on the plan
  }
  private hide(on: boolean): void { this.fHidden.set(on); const now = performance.now(); if (on) { if (!this.bare || this.fTouch.value) this.say(this.fTouch.value ? 'The menu brings it back' : 'H brings it back', now, 1800); } else { this.hintUntil = 0; this.wake(now); } }
  private setMini(on: boolean): void { this.mini = on; this.dial.setMini(on); this.panel.setMini(on); remember('to.minimap', on ? '1' : '0'); }
  private shoot(): void { this.hintUntil = 0; this.fHint.set(false); if (this.fTouch.value) buzz(14); this.api.capture(); this.snapped = performance.now() + 350; }

  // --- for a controller ---------------------------------------------------------------------------------------------
  readonly remote: Remote = {
    now: () => ({ over: this.over, inside: this.inside, hidden: this.fHidden.value }), go: (to, page) => this.go(to, true, page), press: (key) => this.key(new KeyboardEvent('keydown', { key })),
    key: (e) => { const o = this.over, a = e.key === 'Enter' ? { key: ' ', shiftKey: e.shiftKey, repeat: e.repeat } : e; if (o === 'panel') return this.panel.key(a); if (this.opening.open && o === 'none') return this.opening.key(e); if (o === 'map' || (!this.inside && o === 'none')) return this.atlas.key(new KeyboardEvent('keydown', { key: e.key, shiftKey: e.shiftKey, repeat: e.repeat })); return false; },
    walk: (key) => { if (this.over === 'panel') this.panel.key({ key, shiftKey: false, repeat: false }); }, page: (d) => { if (this.over === 'panel') this.panel.page(d); }, enter: () => { if (this.opening.open) this.opening.enter(); else if (!this.inside) this.atlas.begin(); },
    map: { move: (dx, dy, k) => this.atlas.hand.move(dx, dy, k), aim: () => this.atlas.hand.aim(), press: () => this.atlas.hand.press(), step: (d) => this.atlas.hand.step(d), any: () => this.atlas.hand.any() }, set: () => this.atlas.set,
    photo: (on) => { if (!this.inside || on === this.photo) return; if (on) this.go('none', false); this.api.setPhoto(on); }, shoot: () => { if (this.photo) this.shoot(); }, hide: (on) => { if (on) this.go('none'); this.hide(on); },
    sheet: { step: (d) => this.controls.hand.step(d), scroll: (dy) => this.controls.hand.scroll(dy) },
    say: (t) => this.say(t, performance.now(), 3000), used: () => { this.stay(); this.used?.(); },
  };

  // --- keys ---------------------------------------------------------------------------------------------------------
  private key(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey || this.atlas.typing) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (!this.inside) {
      if (k === '?') { this.go(this.over === 'help' ? 'none' : 'help'); return; } if (this.over !== 'none') { if (k === 'Escape' || (k === 'Tab' && this.over === 'panel')) { e.preventDefault(); this.go('none'); } else if (this.over === 'panel' && this.panel.key(e)) e.preventDefault(); return; }
      if (this.opening.open) { if (this.opening.key(e)) e.preventDefault(); return; }
      if (this.atlas.key(e)) { e.preventDefault(); return; } if (/^Key[WASD]$/.test(e.code) && !e.repeat && this.joined && this.api.state.ready) this.enter(); return; // whoever starts walking is inside
    }
    const s = this.api.state; if ((this.over === 'panel' && this.panel.key(e)) || (this.over === 'map' && this.atlas.key(e))) { e.preventDefault(); return; }

    // the clock: a tap moves a quarter of an hour, holding sweeps
    const turn = e.code === 'BracketLeft' || k === '[' ? -1 : e.code === 'BracketRight' || k === ']' ? 1 : 0;
    if (turn) { if (!e.repeat) { this.sweep = turn; this.sweepAt = performance.now(); this.api.setHour((s.env.hour + turn * 0.25 + 24) % 24); } return; }

    if (this.photo && (k === 'Tab' || k === 'm' || k === '/' || k === '?')) this.api.setPhoto(false); // whoever asks for the map while framing a picture gets the map
    if (k === 'Tab') {
      if (this.over === 'map' || this.over === 'help') return; // walks from one thing to the next
      e.preventDefault(); if (e.repeat) return;
      if (this.fHidden.value) this.hide(false);
      this.go(this.over === 'none' ? 'panel' : 'none');
      return;
    }
    if (e.repeat) return;
    if (/^Digit[1-9]$/.test(e.code) || /^[1-9]$/.test(k)) {
      const place = this.api.places[Number(/[1-9]/.exec(e.code)?.[0] ?? k) - 1];
      if (place) this.travel(place.id);
      return;
    }
    switch (k) {
      case 'Escape':
        e.preventDefault();
        if (this.photo) this.api.setPhoto(false);
        else if (this.over !== 'none') { if (performance.now() - this.openedAt > 250) this.go('none'); } else this.go('panel');
        break;
      case 'Enter': if (this.photo) this.shoot(); break;
      case 'm': this.go(this.over === 'map' ? 'none' : 'map'); break;
      case '/': e.preventDefault(); if (this.over !== 'map') this.go('map'); this.atlas.find(); break;
      case 'p': if (this.photo) this.api.setPhoto(false); else { this.go('none', false); this.api.setPhoto(true); } break;
      case 'h': if (this.over !== 'none') this.go('none'); this.hide(!this.fHidden.value); break;
      case '?': this.go(this.over === 'help' ? 'none' : 'help'); break;
      case 'f': this.api.setMode(s.mode === 'fly' ? 'walk' : 'fly'); if (this.over === 'none') this.grab(); break;
      case 't': if (s.mode === 'tour') { this.api.setMode('walk'); if (this.over === 'none') this.grab(); } else this.api.setMode('tour'); break;
      case 'r': { const c = s.env.season === Season.Winter ? WHITE : WET; this.api.setWeather(c[(Math.max(0, c.indexOf(s.weather)) + 1) % c.length]!); break; }
    }
  }
}
