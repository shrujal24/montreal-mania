/**
 * One plan for two moments. Before the walk it asks where to begin: any point of the city, found by clicking, by name, by chance, or because one was there last time.
 * During the walk (M) the same plan shows where one is and takes one elsewhere. Beside it stands one card, or on a phone a bar at the top and a sheet at the bottom.
 */
import { bestOn } from './start.ts';
import { Season } from '../shared/env.ts';
import { aloft, type HudState, type Place, type SimApi, type Stand } from './api.ts';
import { AREA, AREAS } from './areas.ts';
import type { CityMap, HudMapData } from './citymap.ts';
import { el, Flag, svg, Txt } from './dom.ts';
import { clockText, dateOf, degrees, minuteOf, splitStreet, WEATHER_LABEL } from './format.ts';
import { fold, Gazetteer, type Entry, type Kind, type Target } from './gazetteer.ts';
import { ICON } from './icons.ts';
import { CLOSE } from './labels.ts';
import { Lens } from './lens.ts';
import { isPark, type Park } from './parks.ts';
import { PlanView, type Covered } from './planview.ts';
import { Sketch } from './sketch.ts';
import { lastVisit } from './visit.ts';
import { NAME, WORDMARK } from './wordmark.ts';

export interface AtlasActions { /** Into the city, from the start screen. */ start(): void; /** Elsewhere, during the walk. */ go(t: Target): void; close(): void; controls(): void; /** Time and weather. */ sky(): void; /** For whoever listens to the page. */ tell(text: string): void; /** To another part of the city; without a place its map asks where to begin. */ cross(area: string, place?: Place): void }
/** Metres of the city from edge to edge when the map opens during the walk. */
const WALK = 1350; /** Less room than this ahead, in metres, and one looks at a wall. */ const NEAR = 6;
/** So many well-known places stand on the start screen where none is marked as one of the `first`; the others are on the plan, on M and in the search. */ const FEW = 8;
const MARK: Record<Kind, string> = { place: ICON.sight, street: ICON.street, corner: ICON.corner, station: ICON.station, building: ICON.building, shop: ICON.shop, park: ICON.park, spot: ICON.sight };
interface Row { icon: string; name: string; note: string; pick(): void; /** what the plan shows while the row is only looked at */ x?: number; z?: number }

export class Atlas {
  readonly root: HTMLElement; readonly plan: PlanView; /** Before the walk. */ start = true; open = true;
  private readonly card: HTMLElement; private readonly head: HTMLElement; private readonly body: HTMLElement; private readonly lens: Lens;
  private readonly input: HTMLInputElement; private readonly found = el('ul', 'th-found', { role: 'listbox', id: 'th-found', 'aria-label': 'Found', tabindex: -1 }); private readonly none = el('p', 'th-nothing', { role: 'status' }); private rows: Row[] = []; private at = -1;
  private readonly go: HTMLButtonElement; private readonly lead = new Txt('Visit'); private readonly title = el('b'); private readonly about = new Txt('');
  private readonly step = new Txt('Opening the map'); private readonly percent = new Txt(''); private readonly progress: HTMLElement; private readonly line = new Txt(''); private readonly where = new Txt('');
  private readonly list = el('ul'); private readonly dice: HTMLButtonElement; private readonly again: HTMLButtonElement; private readonly ago = new Txt(''); private readonly now: HTMLButtonElement; private readonly credit = el('p', 'th-credit-line');
  private readonly fReady: Flag; private readonly fFinding: Flag; private readonly fChosen: Flag;
  private api: SimApi | null = null; private names: Gazetteer | null = null; private chosen: Target | null = null; /** Finds the chosen spot once more, now that the city itself can be asked where one can stand. */ private anew: (() => Target) | null = null;
  private readonly last = lastVisit(); private resumed = false; private p = -1; private minute = -1; private sky = ''; private sent = 0; private listed = ''; private size: [number, number, number, number] = [1, 1, 1, 15]; private lost = false;

  constructor(private readonly places: readonly Place[], private readonly act: AtlasActions, asked: Stand | null, fov: () => number, /** Well-known places in other parts of the city: they are on no plan here, but in the list and in the search. */ private readonly beyond: readonly Place[] = []) {
    this.plan = new PlanView({ pick: (x, z, close) => this.pick(x, z, close), place: (id) => { const p = places.find((q) => q.id === id); if (p) this.toPlace(p, 'plan'); }, name: (x, z, close) => this.names?.name(x, z, close) ?? '' }, `Map of Toronto, ${AREA.name}. Arrow keys move it, plus and minus zoom, Enter chooses the middle.`);
    const press = (cls: string, f: () => void, attrs: Record<string, string>, ...kids: (Node | string)[]) => { const b = el('button', cls, { type: 'button', ...attrs }, ...kids); b.addEventListener('click', f); return b; };
    // the top: whose plan this is, or where one is, and the search
    this.input = el('input', '', { type: 'text', role: 'combobox', 'aria-label': 'Search the map', 'aria-expanded': 'false', 'aria-controls': 'th-found', 'aria-autocomplete': 'list', placeholder: 'Street, corner or place', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'search' });
    const clear = press('th-clear', () => { this.input.value = ''; this.search(); this.input.focus(); }, { 'aria-label': 'Clear the search', tabindex: '-1' }, svg(ICON.close)); clear.addEventListener('pointerdown', (e) => e.preventDefault());
    this.head = el('header', 'th-top', null,
      el('div', 'th-title for-start', null, el('h1', 'th-brand', { 'aria-label': NAME }, svg(WORDMARK)), press('th-plain k-controls', () => act.controls(), { 'aria-keyshortcuts': '?' }, svg(ICON.keys, 'k-keys'), svg(ICON.stick, 'k-touch'), 'Controls')),
      el('div', 'th-title for-map', null, el('div', 'th-here', null, el('span', '', null, 'You are at'), el('strong', '', null, this.where.node)), press('th-plain k-keys', () => act.close(), { 'aria-keyshortcuts': 'M', title: 'Back to the street' }, 'Back', el('kbd', '', { 'aria-hidden': 'true' }, 'M'))),
      AREAS.length > 1 ? el('div', 'th-seg th-areas', { role: 'group', 'aria-label': 'Part of the city' }, ...AREAS.map((a) => press('', () => { if (a.id !== AREA.id) act.cross(a.id); }, { 'aria-pressed': String(a.id === AREA.id) }, a.name))) : null,
      el('div', 'th-ask for-start', null, el('h2', '', null, 'Where do you want to start?'), el('p', '', null, el('span', 'k-keys', null, 'Click'), el('span', 'k-touch', null, 'Tap'), ' the map, search, or pick a place below.')),
      el('div', 'th-find', { role: 'search' }, svg(ICON.search), this.input, clear), this.none, this.found);
    // the rest: the window, the button, and what is worth a visit
    const load = el('div', 'th-load', null, el('span', '', null, this.step.node), el('b', '', null, this.percent.node)); this.progress = el('div', 'th-progress', { role: 'progressbar', 'aria-label': 'Building the city', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': 0 }, el('i'));
    const frame = el('div', 'th-lens', null, el('div', 'th-wait for-start', null, load, this.progress)); this.lens = new Lens(frame, fov);
    this.go = press('th-go', () => this.begin(), {}, el('span', 'th-go-lead', null, this.lead.node), this.title, el('span', 'th-go-about', null, this.about.node), svg(ICON.arrow)); this.go.disabled = true; // until the city can be walked in, see `frame`
    this.dice = press('', () => { const n = this.names; if (n) this.choose(this.clear(n.random(Math.random, this.fits)), 'list'); }, {}, svg(ICON.die), el('span', '', null, 'Random place')); this.dice.disabled = true;
    this.again = press('th-again for-start', () => this.resume('list'), {}, svg(ICON.back), el('span', '', null, 'Last location'), el('small', '', null, this.ago.node)); this.again.hidden = !this.last;
    this.now = press('th-now for-start', () => act.sky(), { 'aria-label': 'Change the time and the weather' }, svg(ICON.sky), el('span', '', null, this.line.node), el('u', '', null, 'Change'));
    this.body = el('div', 'th-body', null, el('div', 'th-sights', { role: 'group', 'aria-label': 'Well-known places' }, el('header', '', null, el('h3', '', null, 'Well-known places'), this.dice), this.again, this.list), el('div', 'th-choice', null, frame, this.now, this.go, bestOn()));
    this.card = el('div', 'th-card', null, this.head, this.body);
    this.root = el('section', 'th-atlas is-open is-start', { 'aria-label': 'Where to begin', tabindex: -1 }, this.card, this.plan.root, el('div', 'th-legend', null, this.plan.tools, this.credit)); this.now.disabled = true;
    this.fReady = new Flag(this.root, 'is-ready'); this.fFinding = new Flag(this.root, 'is-finding'); this.fChosen = new Flag(this.root, 'has-chosen');
    this.listen(); this.plan.setPlaces(places.filter((p) => !(p as Stand).deck)); /* the tower has its mark already */ this.plan.show(true); this.fill();
    // where to begin when nobody says anything: where the address says, where one was last time, or in front of the first place
    const known = asked && 'id' in asked ? places.find((q) => q.id === (asked as Place).id && q.x === asked.x && q.z === asked.z) : null, p = places[0];
    if (known) this.toPlace(known, 'quiet'); else if (asked && !asked.car && this.last && asked.y === undefined && Math.hypot(asked.x - this.last.x, asked.z - this.last.z) < 40) this.resume('quiet'); else if (asked) this.choose({ kind: 'spot', at: '', name: 'here', about: '', signs: ['Here'], stand: asked }, 'quiet', () => this.name(asked)); else if (this.last) this.resume('quiet'); else if (p) this.toPlace(p, 'quiet');
  }

  // --- what it is given ---------------------------------------------------------------------------------------------
  connect(api: SimApi): void { this.api = api; this.now.disabled = false; if (this.chosen) this.send(); }
  /** Who drew the streets always stands on the map. The rest of the sentence needs room; it is in the list of controls too. */
  setCredit(t: string): void { const i = t.indexOf('). ') + 2; this.credit.replaceChildren(t.slice(0, i || undefined), i > 1 ? el('span', '', null, t.slice(i)) : ''); }
  setNight(n: boolean): void { this.night = n; if (this.leaving) return; this.plan.setNight(n); if (!this.start || !this.api) this.lens.setNight(n); }
  private night = false; /** The city is opening over the map, which keeps its colours until it is covered. */ private leaving = false;
  /** The drawing at once, the names a moment later. The files stay where they are, the city itself needs them during the walk. */
  setMap(m: CityMap, data: HudMapData, parks: readonly Park[]): void { this.map = m; this.parks = parks; m.parks = this.green(); this.plan.setMap(m); this.data = data; this.learn(); this.lens.setSketch(new Sketch(data.streets, data.buildings)); }
  setParks(l: readonly Park[]): void { this.parks = l; if (this.map) this.map.parks = this.green(); this.plan.renamed(); this.names = null; this.learn(); }
  /** Those that are not on the map already as places worth a visit. */ private green(): Park[] { return this.parks.filter((p) => !this.places.some((q) => isPark(p, q))); }
  private learn(): void {
    const data = this.data; if (!data || this.names) return; setTimeout(() => { if (this.names || !this.open) return;
      this.names = new Gazetteer(data.streets, data.buildings, this.places, this.parks); if (this.map) { Object.assign(this.map, this.names.named()); if (this.plan.scale > CLOSE) this.plan.renamed(); } this.dice.disabled = false; if (this.last) this.ago.set(this.name(this.last).name); if (this.anew && this.chosen) this.choose(this.anew(), 'quiet', this.anew); if (this.fFinding.value) this.search(); // now it has a name, and what belongs to it lights up
    }, 30);
  }
  /** Without the data there is no plan, but every well-known place can still be reached. */
  setLost(): void { this.lost = true; this.root.classList.add('no-plan'); this.none.textContent = ''; }

  resize(w: number, h: number, dpr: number, em: number): void { this.size = [w, h, dpr, em]; if (this.open) this.measure(); }
  /** Reads the layout: only after something changed its size. */
  private measure(first = false): void {
    const [w, h, dpr, em] = this.size, sheet = getComputedStyle(this.root).getPropertyValue('--layout').trim() === 'sheet', a = (sheet ? this.head : this.card).getBoundingClientRect(), b = this.body.getBoundingClientRect(), c: Covered = sheet ? { l: 0, r: 0, t: a.bottom, b: b.height ? h - b.top : 0 } : { l: a.right, r: 0, t: 0, b: 0 };
    this.root.style.setProperty('--below', `${Math.round(c.b)}px`); this.root.style.setProperty('--above', `${Math.round(c.t)}px`); this.plan.resize(w, h, dpr, em, c); this.lens.place(); const s = this.chosen?.stand; if (first || !this.seen) { this.seen = true; if (this.start && s) this.plan.first(s.x, s.z); }
  }
  private seen = false; private data: HudMapData | null = null; private map: CityMap | null = null; private parks: readonly Park[] = []; private forgetting = 0;
  /** While somebody walks, the map takes no memory: what was painted goes, and the names. */
  private forget(): void { this.plan.rest(); this.lens.rest(); this.names = this.chosen = this.anew = null; if (this.map) this.map.houses = this.map.shops = []; this.rows = []; this.found.replaceChildren(); }

  // --- choosing -----------------------------------------------------------------------------------------------------
  private readonly fits = (x: number, z: number): boolean => this.api?.stands(x, z) ?? true;
  /** Nobody arrives with the nose against a wall: turns as little as it takes to have room ahead. */
  private clear(t: Target): Target {
    const a = this.api, s = t.stand; if (!a || t.kind === 'place' || aloft(s) || a.ahead(s.x, s.z, s.yaw) >= NEAR) return t;
    let yaw = s.yaw, most = -99; for (let i = 1; i <= 12; i++) for (const k of i < 12 ? [i, -i] : [i]) { const w = s.yaw + (k * Math.PI) / 12, v = a.ahead(s.x, s.z, w) - i * 1.1; if (v > most) { most = v; yaw = w; } }
    return { ...t, stand: { ...s, yaw, pitch: Math.abs(yaw - s.yaw) > 0.5 ? 0.05 : s.pitch } };
  }
  private pick(x: number, z: number, close: number): void { this.unfind(); const n = this.names, make = (): Target => this.clear(n!.at(x, z, close, this.fits)); if (n) this.choose(make(), 'plan', make); }
  private toPlace(p: Place, how: 'plan' | 'list' | 'quiet'): void { if (this.beyond.includes(p)) { this.choose({ kind: 'place', at: 'at', name: p.name, about: p.blurb, signs: [p.name], stand: { ...p }, id: p.id }, how, undefined, p); return; } const make = (): Target => this.names?.toPlace(p, this.fits) ?? { kind: 'place', at: 'at', name: p.name, about: p.blurb, signs: [p.name], stand: { ...p }, id: p.id }; this.choose(make(), how, make); }
  private name(s: Stand): Target { const n = this.names; if (!n) return { kind: 'spot', at: '', name: 'here', about: '', signs: ['Here'], stand: s }; const up = s.deck && this.places.find((p) => (p as Stand).deck); if (up) return n.toPlace(up); const t = n.here(s.x, s.z, this.fits); return { ...t, stand: s.car || s.y !== undefined || this.fits(s.x, s.z) ? s : t.stand }; }
  private resume(how: 'list' | 'quiet'): void { const s = this.last; if (!s) return; const make = (): Target => (this.names ? { ...this.name(s), about: 'Your last location' } : { kind: 'spot', at: '', name: 'your last location', about: '', signs: ['Last location'], stand: s }); this.choose(make(), how, make); this.resumed = true; this.write(); }
  /** `how`: by a click on the plan, from a list, or without anybody asking. */
  private choose(t: Target, how: 'plan' | 'list' | 'quiet', anew?: () => Target, far: Place | null = null): void {
    this.far = far; this.go.disabled = !far && !this.fReady.value && this.start; const was = this.resumed; this.resumed = how === 'quiet' && was; this.chosen = t; this.strayed = false; this.anew = anew ?? null; const s = t.stand; if (far) this.plan.setPin(null); else this.plan.setPin(s, t.signs, t.id, this.names?.shape(t)); this.lens.look(far ? null : s, t.id); this.fChosen.set(true); this.write(); for (const li of this.list.children) { const b = li.firstElementChild!; if ((b as HTMLElement).dataset.id === t.id) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); }
    if (far) { if (how !== 'quiet') this.act.tell(this.go.textContent ?? ''); return; } if (how === 'list') this.plan.fly(s.x, s.z, this.start ? 0 : 0.55); else if (how === 'plan') this.plan.reveal(s.x, s.z); if (how !== 'quiet') this.act.tell(`${this.go.textContent ?? ''}`); if (this.start) this.send();
  }
  /** The city goes there already, so that the window shows it. Not for every stop on the way through a list. */
  private send(): void { const a = this.api, t = this.chosen; if (!a || !t || !this.start || this.far) return; const s = t.stand, l = this.there; if (l && l.x === s.x && l.z === s.z && l.yaw === s.yaw && l.y === s.y && l.pitch === s.pitch) return; this.there = s; clearTimeout(this.sent); if (!a.state.ready) { a.travel(t.stand); return; } this.lens.show(false); this.sent = window.setTimeout(() => { a.travel(t.stand); this.sent = window.setTimeout(() => { this.sent = 0; }, 170); }, 90); }

  /** Where the city stands already. */ private there: Stand | null = null; /** What is chosen lies in another part of the city. */ private far: Place | null = null;

  /** What the button says. */
  private write(): void {
    const t = this.chosen; if (!t) return; const go = this.start ? (this.resumed ? 'Go on' : 'Visit') : 'Go', at = this.start ? this.resumed && t.at : t.at && 'to'; this.lead.set(this.start && !this.fReady.value && !this.far ? 'Loading the city' : at ? `${go} ${at}` : go);
    const parts = t.kind === 'street' || t.kind === 'corner' ? t.name.split(' & ') : [], nodes = parts.length ? parts.flatMap((p, i) => { const n = splitStreet(p); return [i ? ' & ' : '', n.name, n.suffix ? el('sup', '', null, ` ${n.suffix}`) : ''] as (Node | string)[]; }) : [t.name]; this.title.replaceChildren(...nodes); this.title.classList.toggle('is-long', t.name.length > 25); this.about.set(t.about);
  }
  /** Name of the place that is chosen. */ get goal(): string { return this.chosen?.name || 'Montréal'; }
  /** Takes the place that is chosen: into the city, or during the walk elsewhere. */
  begin(): void {
    const t = this.chosen; if (!t) return; if (this.far) { this.act.cross(this.far.sheet!, this.far); return; } if (!this.start) { this.act.go(t); return; }
    if (!this.api?.state.ready) return; clearTimeout(this.sent); this.api.travel(t.stand); this.act.start(); // (no way in before everything is there: neither the button nor Enter nor a controller)
  }

  // --- searching ----------------------------------------------------------------------------------------------------
  private search(): void {
    const text = this.input.value, q = fold(text); this.root.classList.toggle('has-text', !!text); this.fFinding.set(true); this.input.setAttribute('aria-expanded', 'true'); this.at = -1; this.rows = [];
    if (!q.length) { if (this.last) this.rows.push({ icon: ICON.back, name: 'Last location', note: this.ago.value, pick: () => this.resume('list'), x: this.last.x, z: this.last.z }); if (this.names) this.rows.push({ icon: ICON.die, name: 'Random place', note: 'Anywhere in the city', pick: () => this.choose(this.clear(this.names!.random(Math.random, this.fits)), 'list') }); for (const p of this.places) this.rows.push({ icon: MARK.place, name: p.name, note: p.blurb, pick: () => this.toPlace(p, 'list'), x: p.x, z: p.z }); this.rows.push(...this.beyond.map((p) => this.farRow(p))); }
    else if (this.names) { const n = this.names; for (const e of n.search(text, this.plan.cx, this.plan.cz, 14)) this.rows.push({ icon: MARK[e.kind], name: e.name, note: n.note(e), pick: () => this.toEntry(e), x: e.x, z: e.z }); this.rows.unshift(...this.beyond.filter((p) => { const w = fold([p.name, ...(p.also ?? [])].join(' ')); return q.every((a) => w.some((b) => b.startsWith(a))); }).map((p) => this.farRow(p))); }
    this.none.textContent = this.rows.length ? '' : !this.names ? (this.lost ? 'The map could not be loaded.' : 'Still reading the map …') : text.trim() ? `Nothing here is called “${text.trim()}”. Try a street, a corner like King & Bay, or click the map.` : '';
    this.found.replaceChildren(...this.rows.map((r, i) => { const li = el('li', '', { role: 'option', id: `th-f${i}`, 'aria-selected': 'false' }, svg(r.icon), el('span', '', null, el('b', '', null, ...bold(r.name, q)), el('small', '', null, r.note))); li.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') e.preventDefault(); }); li.addEventListener('click', () => { r.pick(); this.unfind(); }); return li; })); this.found.scrollTop = 0; if (q.length && this.rows.length) this.mark(0);
  }
  private farRow(p: Place): Row { return { icon: MARK.place, name: p.name, note: `${AREAS.find((a) => a.id === p.sheet)?.name ?? ''}. ${p.blurb}`, pick: () => this.toPlace(p, 'list') }; }
  private mark(i: number): void { const old = this.found.children[this.at], now = this.found.children[i]; old?.setAttribute('aria-selected', 'false'); this.at = i; if (now) { now.setAttribute('aria-selected', 'true'); now.scrollIntoView({ block: 'nearest' }); this.input.setAttribute('aria-activedescendant', now.id); } else this.input.removeAttribute('aria-activedescendant'); }
  private toEntry(e: Entry): void { const n = this.names!, make = (): Target => this.clear(n.go(e, this.fits)); this.choose(make(), 'list', make); }
  private unfind(): void { if (!this.fFinding.value) return; this.input.value = ''; this.root.classList.remove('has-text'); this.fFinding.set(false); this.input.setAttribute('aria-expanded', 'false'); this.input.removeAttribute('aria-activedescendant'); this.input.blur(); this.none.textContent = ''; }

  private listen(): void {
    const i = this.input; i.addEventListener('focus', () => this.search()); i.addEventListener('input', () => this.search()); i.addEventListener('blur', () => { setTimeout(() => { if (document.activeElement !== i && !this.found.contains(document.activeElement)) this.unfind(); }, 160); });
    i.addEventListener('keydown', (e) => {
      const n = this.rows.length; if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!n) return; this.mark((this.at + (e.key === 'ArrowDown' ? 1 : -1) + n) % n); const r = this.rows[this.at]!; if (r.x !== undefined) this.plan.fly(r.x, r.z!); }
      else if (e.key === 'Enter') { e.preventDefault(); const r = this.rows[Math.max(0, this.at)]; if (r) { r.pick(); this.unfind(); this.go.focus({ preventScroll: true }); } } else if (e.key === 'Tab') { const r = i.value.trim() ? this.rows[Math.max(0, this.at)] : undefined; if (!e.shiftKey) r?.pick(); this.unfind(); } // takes what is marked and goes on to the button, which is there again
      else if (e.key === 'Escape') { e.preventDefault(); if (i.value) { i.value = ''; this.search(); } else this.unfind(); }
    });
    const v = window.visualViewport; v?.addEventListener('resize', () => { if (v.scale < 1.01) this.root.style.setProperty('--kb', `${Math.max(0, Math.round(innerHeight - v.height))}px`); }); // a phone lays its keyboard over the page: the list ends above it
    const seen = new ResizeObserver(() => { if (this.open) this.measure(); }); seen.observe(this.head); seen.observe(this.body);
  }
  /** Pixels per metre, for whoever measures the zoom. */ get scale(): number { return this.plan.scale; }
  /** Whether somebody is typing: then no key means anything else. */ get typing(): boolean { return document.activeElement === this.input; }
  /** To the search field. */ find(): void { this.input.focus({ preventScroll: true }); }
  /** Returns true when the key was used. */
  key(e: KeyboardEvent): boolean {
    if (this.typing) return false; if (e.key === '/') { this.find(); return true; } if (this.plan.key(e)) return true;
    if (e.key === 'Enter' && this.chosen && !(e.target as Element | null)?.closest?.('button, a, input')) { this.begin(); return true; } return false;
  }

  /** For a controller: moves the map under the cross, takes what is there and then goes there, walks through the well-known places. */
  readonly hand = {
    move: (dx: number, dy: number, k: number): void => { if (!this.open) return; this.plan.drift(dx, dy, k); if (dx || dy) this.strayed = true; }, aim: (): void => this.plan.aim(), press: (): void => { if (this.chosen && !this.strayed) this.begin(); else this.plan.take(); },
    step: (d: number): void => { const l = [...this.places, ...this.beyond], i = l.findIndex((p) => p.id === this.chosen?.id), p = l[(Math.max(i, d > 0 ? -1 : 0) + d + l.length) % l.length]; if (p) this.toPlace(p, 'list'); }, any: (): void => { if (!this.dice.disabled) this.dice.click(); },
  };
  /** The map has been moved since something was chosen on it. */ private strayed = false; /** Something is chosen, and the button goes there. */ get set(): boolean { return !!this.chosen && !this.strayed; }

  /** The well-known places as a list: a few, and during the walk all of them for whoever asks, with the number that jumps there. */
  private fill(): void {
    const few = this.places.filter((p) => p.first).sort((a, b) => +!!(a as Stand).deck - +!!(b as Stand).deck), some = few.length ? [...new Set([this.places[0]!, ...few])] : this.places.slice(0, FEW), rest = !this.start && this.places.length > some.length, list = rest && this.every ? this.places : some;
    const key = `${list.length}${rest}`; if (this.listed === key) return; this.listed = key; const row = (p: Place) => { const n = this.places.indexOf(p) + 1, b = el('button', '', { type: 'button', title: p.blurb, 'data-id': p.id, 'aria-current': this.chosen?.id === p.id ? 'true' : null }, el('i', '', { 'aria-hidden': 'true' }, n > 0 && n < 10 ? String(n) : ''), el('span', '', null, p.name)); b.addEventListener('click', () => this.toPlace(p, 'list')); return el('li', p.name.length > 22 ? 'is-wide' : '', null, b); };
    /** An empty cell where the last row is half full, or something from under the next heading moves up into it. */ const even = (l: readonly HTMLElement[]) => (l.filter((e) => !e.classList.contains('is-wide')).length % 2 ? [...l, el('li', 'th-far', { 'aria-hidden': 'true' }, el('span'))] : l), far = this.beyond.length > 0;
    this.list.replaceChildren(...(far ? even(list.map(row)) : list.map(row))); for (const a of AREAS) { const l = this.beyond.filter((p) => p.sheet === a.id), some = l.filter((p, i) => !i || p.first || (rest && this.every)); if (l.length) this.list.append(el('li', 'is-wide th-part th-far', null, el('span', '', null, a.name)), ...even(some.map((p) => { const r = row(p); r.classList.add('th-far'); return r; }))); } if (!rest) return;
    const more = el('button', 'th-more', { type: 'button', 'aria-expanded': String(this.every) }, el('span', '', null, this.every ? 'Fewer places' : `All ${this.places.length + this.beyond.length} places`)); more.addEventListener('click', () => { this.every = !this.every; this.fill(); (this.list.lastElementChild!.firstElementChild as HTMLElement).focus({ preventScroll: true }); }); this.list.append(el('li', 'is-wide', null, more));
  }
  /** All places, not only a few. */ private every = false;

  // --- during the walk ----------------------------------------------------------------------------------------------
  show(on: boolean): void {
    if (on === this.open || this.start) return; this.open = on; this.root.classList.toggle('is-open', on); this.root.setAttribute('aria-hidden', String(!on)); this.root.inert = !on; const s = this.api?.state;
    clearTimeout(this.forgetting); if (!on) this.forgetting = window.setTimeout(() => this.forget(), 20000); if (on && s) { this.learn(); if (this.data) this.lens.setSketch(new Sketch(this.data.streets, this.data.buildings)); this.chosen = this.far = null; this.listed = ''; this.fill(); this.fChosen.set(false); this.plan.setPin(null); this.here(s); this.plan.setYou(true); this.plan.show(true); this.measure(); this.plan.view(s.x, s.z, WALK); this.root.focus({ preventScroll: true }); } else { this.unfind(); this.plan.show(false); }
  }
  /** Where one is, in words: away from every street the map knows the park or the house. */
  private here(s: HudState): void { const t = s.street || s.nearby; if (t || !this.names) { this.where.set(t || 'Montréal'); this.hereX = NaN; return; } if (Math.hypot(s.x - this.hereX, s.z - this.hereZ) < 6) return; this.hereX = s.x; this.hereZ = s.z; this.where.set(this.names.here(s.x, s.z).name); }
  private hereX = NaN; private hereZ = 0;
  /** Out of the start screen and into the city. */
  leave(): void {
    this.unfind(); this.root.classList.add('is-leaving'); this.root.classList.toggle('keeps-night', this.night); this.root.inert = true; const r = this.root; this.leaving = true;
    this.lens.open((seen) => {
      this.start = false; this.open = false; this.plan.show(false); this.leaving = false; if (seen) { r.style.transition = 'none'; requestAnimationFrame(() => requestAnimationFrame(() => r.style.removeProperty('transition'))); } // (it lies under the city now: nothing to fade)
      r.classList.remove('is-leaving', 'is-open', 'is-start', 'keeps-night'); this.plan.setNight(this.night); this.root.classList.add('is-map'); this.root.setAttribute('aria-hidden', 'true'); this.root.setAttribute('role', 'dialog'); this.root.setAttribute('aria-label', `Map of ${AREA.name}`); this.forget(); });
  }

  /** The start buttons come over this page, with the city behind them. */ aside(): void { this.unfind(); this.lens.away(); }
  /** `covered` = something else lies over the start screen. */
  frame(dt: number, s: HudState | null, covered: boolean): void {
    if (!this.open) return; if (s) this.lens.setBright(s.env.night < 0.2 && s.env.season !== Season.Winter); this.plan.frame(dt, this.start || !s ? undefined : s); if (!this.start) { if (s) this.here(s); return; }
    const p = !s ? 0 : s.ready ? 1 : Math.min(0.99, s.loading); if (s && !s.ready) this.step.set(s.loadingLabel);
    if (Math.abs(p - this.p) > 0.0015 || (p === 1 && this.p !== 1)) { this.p = p; this.progress.style.setProperty('--p', p.toFixed(4)); this.go.style.setProperty('--p', p.toFixed(4)); const pc = Math.floor(p * 100); if (this.percent.set(`${pc}%`)) { this.progress.setAttribute('aria-valuenow', String(pc)); this.progress.setAttribute('aria-valuetext', `${pc}%, ${this.step.value}`); } }
    if (!s) return; const m = minuteOf(s.env.hour); if (m !== this.minute || s.weather !== this.sky) { this.minute = m; this.sky = s.weather; this.lens.setNight(s.env.night > 0.5); this.line.set(`${dateOf(s.env.day)}, ${clockText(m)}. ${WEATHER_LABEL[s.weather]}, ${degrees(s.env.temperature)}`); }
    if (this.fReady.set(s.ready) && s.ready) { const t = this.chosen; if (t && !aloft(t.stand) && this.anew && (!this.fits(t.stand.x, t.stand.z) || (!this.resumed && t.kind !== 'place' && s.ready && this.api!.ahead(t.stand.x, t.stand.z, t.stand.yaw) < NEAR))) this.choose(this.anew(), 'quiet', this.anew); this.go.disabled = false; this.write(); } // only now the city can tell whether there is a bench in the way
    this.lens.show(s.ready && !covered && !this.sent && !this.fFinding.value && !this.far);
  }
}

/** The name with what was typed in it set apart. */
function bold(name: string, q: readonly string[]): (Node | string)[] {
  if (!q.length) return [name]; return name.split(/(\s+)/).map((w) => { const f = fold(w)[0] ?? '', hit = f && q.find((a) => f.startsWith(a) || (a.startsWith(f) && f.length < 5)); if (!hit) return w; const n = Math.min(w.length, hit.length + (w.length - w.replace(/^[^\p{L}\p{N}]+/u, '').length)); return el('mark', '', null, w.slice(0, n), n < w.length ? el('span', '', null, w.slice(n)) : null); });
}
