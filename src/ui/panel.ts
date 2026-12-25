/**
 * The menu, on one card that stands where the card of the map stands. At the top what one can do: walk, fly, take the tour, open the map, take a photo, hide the HUD, look up the controls.
 * Below it two pages: the time and the weather, and the settings. Every thing has one place. Before the walk only the two pages are there, beside the card that asks where to start.
 */
import { Season, WEATHER_KINDS, type Mood, type SeasonId, type WeatherKind } from '../shared/env.ts';
import type { HudState, MoveMode, QualityId, RtFeature, SimApi } from './api.ts';
import { el, mark, svg, Txt } from './dom.ts';
import { jukebox } from '../audio/jukebox.ts';
import { FASTER, fastChip } from './waiting.ts';
import { made } from './made.ts';
import { degrees, WEATHER_LABEL } from './format.ts';
import { ICON, MODE_ICON, WEATHER_ICON } from './icons.ts';
import { padSwitches } from './padhands.ts';
import { full } from './phone.ts';
import { TimeBar } from './timebar.ts';

export interface PanelActions { close(): void; map(): void; photo(): void; hide(): void; help(): void; mini(on: boolean): void; /** The small counter in the corner. */ fps(on: boolean): void; /** Walk, fly or go on tour: at once, the menu gets out of the way. */ move(m: MoveMode): void }
/** What the menu wants to know about a key. A controller has no real ones. */ export type Press = Pick<KeyboardEvent, 'key' | 'shiftKey' | 'repeat'>;
/** The two pages, in this order. */ export type Page = 'world' | 'settings';
const PAGES: readonly [Page, string][] = [['world', 'Time & weather'], ['settings', 'Settings']];

const MODES: readonly [MoveMode, string, string, string][] = [['walk', 'Walk', '', 'Walk through the city'], ['fly', 'Fly', 'F', 'Above the city'], ['tour', 'Tour', 'T', 'Lean back, the city shows itself']];
const RATES: readonly [number, string, string][] = [[0, 'Stopped', 'The clock stands still'], [1, 'Real time', 'As fast as outside'], [20, 'Fast', 'A minute every three seconds'], [600, 'Very fast', 'Ten minutes every second']];
const SEASONS: readonly [SeasonId, string][] = [[Season.Spring, 'Spring'], [Season.Summer, 'Summer'], [Season.Autumn, 'Fall'], [Season.Winter, 'Winter']];
const EVENINGS: readonly [Mood | 'auto', string, string][] = [['auto', 'Any', 'Every day has its own sunset. Press again for another one'], ['golden', 'Golden', 'Clear and golden'], ['hazy', 'Hazy', 'An orange sun in haze'], ['burning', 'Fiery', 'Clouds on fire'], ['violet', 'Purple', 'Pink and purple']];
const QUALITY: readonly [QualityId, string, string][] = [['auto', 'Auto', 'As good as this device can do smoothly'], ['performance', 'Low', 'For the highest FPS'], ['balanced', 'Medium', 'Between the two'], ['ultra', 'High', 'Looks best, needs a fast graphics card']];
const RAYS: readonly [RtFeature, string, string][] = [['reflections', 'Reflections', 'In glass, water and wet streets'], ['shadows', 'Shadows', 'Sharp shadows of the sun'], ['gi', 'Global illumination', 'Light that walls and streets throw back'], ['volumetrics', 'Sun rays', 'Beams of light in haze and fog']];
/** Before and after the sunset, in hours: in between a colour chosen for the evening can be seen. */ const DUSK = [1, 0.7] as const;

const seg = (label: string, kids: Node[], cls = '') => el('div', `th-seg ${cls}`, { role: 'group', 'aria-label': label }, ...kids);
const pick = (label: string, fn: () => void, title: string | null = null, ...kids: Node[]) => { const b = el('button', '', { type: 'button', 'aria-pressed': 'false', title }, ...kids, label); b.addEventListener('click', fn); return b; };
/** A setting with its name above it, and at the right what it says now. */ const field = (label: string, control: Node, now: Node | null = null) => el('div', 'th-field', null, el('div', 'th-label', null, el('span', '', null, label), now), control);
const MANY: readonly ['people' | 'vehicles', string][] = [['people', 'People'], ['vehicles', 'Vehicles']];
/** Settings that belong together. */ const group = (label: string, ...kids: Node[]) => el('section', 'th-group', { role: 'group', 'aria-label': label }, el('h2', '', null, label), ...kids);
function toggle(label: string, fn: (on: boolean) => void, note = ''): HTMLButtonElement {
  const b = el('button', 'th-switch', { type: 'button', role: 'switch', 'aria-checked': 'false', 'aria-label': label }, el('span', '', null, label, note ? el('small', '', null, note) : null), el('i')); b.addEventListener('click', () => fn(b.getAttribute('aria-checked') !== 'true')); return b;
}

export class Panel {
  readonly root: HTMLElement; open = false; private side: Page = 'world';
  private readonly time: TimeBar; private readonly tabs: HTMLButtonElement[]; private readonly pages: HTMLElement[]; private readonly scroll: HTMLElement; private back: Element | null = null;
  private readonly rates: HTMLButtonElement[]; private readonly weather = new Map<WeatherKind, HTMLButtonElement>(); private readonly auto: HTMLButtonElement; private readonly seasons: HTMLButtonElement[]; private readonly evenings: HTMLButtonElement[]; private readonly modes: HTMLButtonElement[]; private readonly quality: HTMLButtonElement[]; private readonly rays: HTMLButtonElement[];
  private readonly mini: HTMLButtonElement; private readonly count: HTMLButtonElement; private readonly whole: HTMLButtonElement; private readonly sound: HTMLButtonElement; private readonly music: HTMLButtonElement; private readonly volume: HTMLInputElement;
  /** How many people and vehicles are out. */ private readonly many: HTMLButtonElement; private readonly crowd: HTMLInputElement[]; private readonly much = MANY.map(() => new Txt(''));
  private readonly sky = new Txt(''); private readonly fps = new Txt('–'); private readonly loud = new Txt(''); private readonly level = new Txt(''); private due = 0; private stale = true; private vol = -1;

  constructor(private readonly api: SimApi, private readonly act: PanelActions) {
    // what one can do
    this.modes = MODES.map(([m, t, k, long]) => { const b = pick(t, () => act.move(m), k ? `${long} (${k})` : long, svg(MODE_ICON[m])); if (k) b.setAttribute('aria-keyshortcuts', k); return b; });
    const tile = (k: string, t: string, fn: () => void, icon: string, touch = '') => { const b = el('button', '', { type: 'button', 'aria-keyshortcuts': k }, svg(icon, touch && 'k-keys'), touch && svg(touch, 'k-touch'), el('span', '', null, t), el('kbd', 'k-keys', { 'aria-hidden': 'true' }, k)); b.addEventListener('click', fn); return b; };
    const shut = el('button', 'th-plain th-shut', { type: 'button', 'aria-keyshortcuts': 'Tab' }, 'Close', el('kbd', 'k-keys', { 'aria-hidden': 'true' }, 'Tab')); shut.addEventListener('click', () => act.close());
    const quick = el('div', 'th-quick', null, seg('Getting around', this.modes, 'th-modes'), el('div', 'th-acts', null, tile('M', 'Map', () => act.map(), ICON.map), tile('P', 'Photo', () => act.photo(), ICON.photo), tile('H', 'Hide HUD', () => act.hide(), ICON.hide), tile('?', 'Controls', () => act.help(), ICON.keys, ICON.stick)));

    // time and weather
    this.time = new TimeBar(api);
    this.rates = RATES.map(([r, t, long]) => pick(t, () => api.setClockRate(r), long)); this.seasons = SEASONS.map(([k, t]) => pick(t, () => api.setSeason(k))); this.evenings = EVENINGS.map(([k, t, long]) => pick(t, () => { api.setMood(k); this.toSunset(); }, long));
    const skies = el('div', 'th-skies', { role: 'group', 'aria-label': 'Weather' }, ...WEATHER_KINDS.map((k) => { const b = el('button', '', { type: 'button', 'aria-pressed': 'false' }, svg(WEATHER_ICON[k]), el('span', '', null, WEATHER_LABEL[k])); b.addEventListener('click', () => api.setWeather(k)); this.weather.set(k, b); return b; }));
    this.auto = toggle('Automatic', (on) => api.setWeather(on ? 'auto' : api.state.weather));
    const world = el('div', 'th-page', null, this.time.root, field('Speed of time', seg('Speed of time', this.rates)), field('Weather', el('div', 'th-weather', null, this.auto, skies), this.sky.node), field('Season', seg('Season', this.seasons)), field('Sunset', seg('Colour of the sunset', this.evenings)));

    // settings, and nothing but settings
    this.count = toggle('Show FPS', (on) => act.fps(on)); this.quality = QUALITY.map(([q, t, long]) => pick(t, () => api.setQuality(q), long)); this.rays = RAYS.map(([r, t, note]) => toggle(t, (on) => api.setRt(r, on), note));
    this.sound = toggle('Sound', () => api.toggleMute()); this.music = toggle('Music', (on) => { jukebox.set(on); this.stale = true; }); this.mini = toggle('Mini map', (on) => act.mini(on)); this.mini.classList.add('k-keys'); /* fingers have the compass */ this.whole = toggle('Full screen', (on) => full.set(on)); this.whole.hidden = !full.can;
    this.volume = el('input', '', { type: 'range', min: 0, max: 100, step: 1, 'aria-label': 'Volume' }); this.volume.addEventListener('input', () => { api.setVolume(this.volume.valueAsNumber / 100); if (api.state.muted) api.toggleMute(); });
    this.many = toggle('Automatic', (on) => api.setCrowdAuto(on), 'As many as run smoothly on this device'); const most = Math.round(api.state.crowd.most * 100);
    this.crowd = MANY.map(([k, t]) => { const c = el('input', '', { type: 'range', min: 0, max: most, step: 10, 'aria-label': t }); c.addEventListener('input', () => api.setCrowd(k, c.valueAsNumber / 100)); return c; });
    const settings = el('div', 'th-page', null,
      group('Graphics', el('div', 'th-rate', null, el('p', '', null, el('b', '', null, this.fps.node), ' FPS'), this.count), field('Quality', seg('Quality', this.quality), this.level.node), ...(fastChip() ? [el('p', 'th-note', null, FASTER)] : []), ...this.rays),
      group('People and vehicles', this.many, ...MANY.map(([, t], i) => el('label', 'th-volume th-many', null, el('span', '', null, t), this.crowd[i]!, el('output', '', null, this.much[i]!.node)))),
      group('Sound', this.sound, this.music, el('label', 'th-volume', null, el('span', '', null, 'Volume'), this.volume, el('output', '', null, this.loud.node))), group('Display', this.mini, this.whole));
    const pad = padSwitches(api); pad.classList.add('th-group'); settings.append(pad); // only seen once there is a controller

    this.pages = [world, settings]; this.tabs = PAGES.map(([p, t]) => pick(t, () => this.turn(p))); this.scroll = el('div', 'th-pages', null, ...this.pages, made());
    this.root = el('section', 'th-panel', { role: 'dialog', 'aria-label': 'Menu', 'aria-hidden': 'true' }, el('div', 'th-menu', null, el('header', 'th-menu-top', null, el('h1', '', null, 'Menu'), shut), quick, seg('Page', this.tabs, 'th-tabs'), this.scroll));
    this.root.inert = true; this.turn('world'); api.on('change', () => { this.stale = true; });
  }

  turn(p: Page): void { this.side = p; PAGES.forEach(([k], i) => { mark(this.tabs[i]!, 'aria-pressed', k === p); const s = this.pages[i]!; s.classList.toggle('is-off', k !== p); s.inert = k !== p; }); this.scroll.scrollTop = 0; this.stale = true; this.due = 0; }
  /** The next page, for a controller: its first control has the focus then. */ page(d: number): void { const n = PAGES.length, i = PAGES.findIndex(([k]) => k === this.side); this.turn(PAGES[(i + d + n) % n]![0]); this.first(); }
  private first(): void { (this.side === 'world' ? this.time.slider : this.count).focus({ preventScroll: true }); }

  /** A colour chosen for the evening is shown at once, whatever the hour was. */
  private toSunset(): void { const set = this.time.times.set, h = this.api.state.env.hour; if (h < set - DUSK[0] || h > set + DUSK[1]) this.api.setHour(set); }

  /** It opens on the page that was used last; `page` asks for a certain one. */
  show(on: boolean, page: Page = this.side): void {
    if (on && page !== this.side) this.turn(page); if (on === this.open) return;
    this.open = on; this.root.classList.toggle('is-open', on); this.root.setAttribute('aria-hidden', String(!on)); this.root.inert = !on;
    if (on) { this.back = document.activeElement; this.scroll.scrollTop = 0; this.due = 0; this.stale = true; this.first(); } else if (this.back instanceof HTMLElement && this.back !== document.body) this.back.focus({ preventScroll: true });
  }
  setMini(on: boolean): void { mark(this.mini, 'aria-checked', on); }
  setCount(on: boolean): void { mark(this.count, 'aria-checked', on); }

  frame(s: HudState, now: number): void {
    if (!this.open) return; if (this.side === 'world') this.time.frame(s.env.hour, s.env.day);
    if (now > this.due) { this.due = now + 500; this.stale = true; if (this.side === 'world') this.sky.set(`${WEATHER_LABEL[s.weather]}, ${degrees(s.env.temperature)}`); else this.fps.set(s.fps > 0 ? String(Math.round(s.fps)) : '–'); }
    if (this.stale) { this.stale = false; this.sync(s); }
  }

  private sync(s: HudState): void {
    MODES.forEach(([k], i) => mark(this.modes[i]!, 'aria-pressed', k === s.mode)); RATES.forEach(([r], i) => mark(this.rates[i]!, 'aria-pressed', r === s.clockRate));
    for (const [k, b] of this.weather) mark(b, 'aria-pressed', k === s.weather); mark(this.auto, 'aria-checked', s.autoWeather);
    SEASONS.forEach(([k], i) => mark(this.seasons[i]!, 'aria-pressed', k === s.env.season)); // snow in July moves the city to winter, so always read it back
    EVENINGS.forEach(([k], i) => mark(this.evenings[i]!, 'aria-pressed', k === (s.env.mood ?? 'auto')));
    QUALITY.forEach(([q], i) => mark(this.quality[i]!, 'aria-pressed', q === s.quality)); this.level.set(s.quality === 'auto' ? `Auto: ${QUALITY.find(([q]) => q === s.level)?.[1] ?? ''}` : ''); RAYS.forEach(([r], i) => mark(this.rays[i]!, 'aria-checked', s.rt[r]));
    mark(this.sound, 'aria-checked', !s.muted); mark(this.music, 'aria-checked', jukebox.on); this.volume.parentElement!.classList.toggle('is-mute', s.muted); mark(this.whole, 'aria-checked', full.on);
    mark(this.many, 'aria-checked', s.crowd.auto); MANY.forEach(([k], i) => { const q = Math.round(s.crowd[k] * 100), c = this.crowd[i]!; this.much[i]!.set(`${q}%`); if (c.valueAsNumber !== q) c.value = String(q); c.style.setProperty('--v', `${(q / Number(c.max)) * 100}%`); c.parentElement!.classList.toggle('is-mute', s.crowd.auto); });
    const v = Math.round(s.volume * 100); if (v !== this.vol) { this.vol = v; this.loud.set(`${v}%`); if (this.volume.valueAsNumber !== v) this.volume.value = String(v); this.volume.style.setProperty('--v', `${v}%`); }
  }

  /** Arrow keys walk between the controls by where they are on the screen; Space presses. Returns true when a control used the key. */
  key(e: Press): boolean {
    const a = document.activeElement as HTMLElement | null, dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0, dy = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (a === this.time.slider && this.time.key(e)) return true;
    if (a === this.volume && dx) { this.api.setVolume(Math.max(0, Math.min(1, this.api.state.volume + dx * 0.05))); this.stale = true; return true; }
    const j = dx ? this.crowd.findIndex((c) => c === a) : -1; if (j >= 0) { const [k] = MANY[j]!, C = this.api.state.crowd; this.api.setCrowd(k, Math.max(0, Math.min(C.most, C[k] + dx * 0.1))); this.stale = true; return true; }
    if (e.key === ' ' && a instanceof HTMLButtonElement && this.root.contains(a)) { if (!e.repeat) a.click(); return true; }
    if (!dx && !dy) return false; if (!a || !this.root.contains(a)) { this.first(); return true; }
    const from = a.getBoundingClientRect(), slider = a === this.time.slider, fx = slider ? this.time.x : from.left + from.width / 2, fy = from.top + from.height / 2; let best: HTMLElement | null = null, cost = Infinity;
    for (const c of this.root.querySelectorAll<HTMLElement>('button,input')) {
      if (c === a || c.closest('[inert]')) continue; const r = c.getBoundingClientRect(); if (!r.width) continue;
      const X = c === this.time.slider ? this.time.x : Math.max(r.left, Math.min(r.right, fx)), Y = r.top + r.height / 2, ahead = dx ? (dx > 0 ? r.left - from.right : from.left - r.right) + 2 : dy * (Y - fy), side = dx ? Math.abs(Y - fy) : Math.abs(X - fx);
      if (ahead <= (dx ? -2 : 6) || (dx && side > Math.max(r.height, from.height) * 0.75)) continue; const k = ahead + side * (dx ? 3.2 : 0.6); if (k < cost) { cost = k; best = c; }
    }
    best?.focus(); best?.scrollIntoView({ block: 'nearest' }); return true;
  }
}
