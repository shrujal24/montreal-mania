/**
 * The plan of the city, to be taken in hand: dragged, thrown, zoomed with a wheel, two fingers, buttons or keys. The drawing comes in tiles, painted one by one
 * in whatever time a frame has left; moving the plan only moves finished pictures, so it follows the hand even while the city is being built next to it.
 * A click says where. On top lie the well-known places, the pole with a street sign that marks the chosen spot, and you.
 */
import { GEO, WORLD } from '../shared/geo-ref.ts';
import type { Place, Stand } from './api.ts';
import { MAP_DAY, MAP_NIGHT, type CityMap } from './citymap.ts';
import { el, Flag, reducedMotion, svg, Txt } from './dom.ts';
import { splitStreet } from './format.ts';
import { ICON } from './icons.ts';
import { drawLabels, layInSteps, type Placed } from './labels.ts';

/** What lights up on the map when it is chosen: the course of a street, or the outlines of a building or a park, metres. */
export interface Shape { line?: readonly (readonly number[])[]; area?: readonly (readonly number[])[] }
/** What the plan tells whoever shows it. */
export interface PlanEvents { /** Somebody chose a point; `close` = metres that a fingertip covers. */ pick(x: number, z: number, close: number): void; place(id: string): void; /** The name of what the mouse points at. */ name(x: number, z: number, close: number): string }
/** How much of the window is covered on each side, CSS pixels. */
export interface Covered { l: number; t: number; r: number; b: number }

/** How far the grid of streets is turned away from the compass, degrees, and where that puts true north. */ const TURN = Math.abs(GEO.gridNorthBearing), TRUE = GEO.gridNorthBearing < 0 ? 'right' : 'left';
/** Walking pace, metres per minute. */ const PACE = 80; /** The table around the sheet, as a share of it. */ const RIM = 0.03; /** Pixels per metre, as a share of the size of the letters, from where on there is room for names in the middle of the city. */ const ROOMY = 0.0175;
const MAX = 6, /** ms of a frame for painting: while the map moves, and at rest */ BUSY = 5, REST = 11;
/** One drawing of the plan at one size, as far as it is done. */
interface Layer { s: number; /** device pixels per CSS pixel */ dpr: number; e: HTMLElement; tiles: Map<number, HTMLCanvasElement>; names: Placed[] | null; /** the names are still finding their places */ laying: Generator<void, Placed[]> | null; /** all that the window shows has been painted */ full: boolean }
interface Mark { place: Place; x: number; z: number; /** beyond the sheet, shown at its edge */ beyond: boolean; e: HTMLButtonElement; w: number; side: string; /** where its name stands, pixels from the dot */ box: readonly number[]; /** too close to a better known one at this scale */ gone: boolean }
/** A phone or a tablet has little memory, and needs all of it for the city: nothing is painted there that nobody sees. */ const HAND = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
/** Zooming about a point: that point of the world stays under that point of the window. */ interface Anchor { px: number; py: number; x: number; z: number }
const onSheet = (v: number, lo: number, hi: number): number => Math.max(lo + 60, Math.min(hi - 60, v)), clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
const moved = (e: HTMLElement | SVGElement, x: number, y: number, more = ''): void => { e.style.transform = `translate(${x}px,${y}px)${more}`; };

export class PlanView {
  readonly root: HTMLElement; /** Buttons and scale, for the corner of the window. */ readonly tools: HTMLElement;
  scale = 0.4; cx = 0; cz = 0;
  private readonly sheet = el('div', 'th-sheet'); private readonly stage = el('div', 'th-stage', null, this.sheet); private readonly over = el('div', 'th-over'); private readonly markLayer = el('div', 'th-marks');
  private readonly pin = el('div', 'th-pin', { 'aria-hidden': 'true' }); private readonly blades = el('div', 'th-blades'); private readonly cone = el('i', 'th-cone');
  private readonly you = svg('<svg viewBox="-100 -100 200 200"><path d="M0 0L-52 -66A84 84 0 0 1 52 -66z" class="th-you-view"/><path d="M0 -15L10.5 10.5L0 5L-10.5 10.5z" class="th-you-arrow"/></svg>', 'th-you'); private readonly ring = el('div', 'th-ring', null, el('span', '', null, '5 min on foot'));
  private readonly lit = svg(`<svg><clipPath id="th-edge"><rect x="${WORLD.minX}" y="${WORLD.minZ}" width="${WORLD.sizeX}" height="${WORLD.sizeZ}"/></clipPath><g clip-path="url(#th-edge)"><path class="th-lit-line"/><path class="th-lit-area"/></g></svg>`, 'th-lit'); private readonly litAll = this.lit.querySelector('g')!; private readonly litLine = this.lit.querySelector<SVGPathElement>('.th-lit-line')!; private readonly litArea = this.lit.querySelector<SVGPathElement>('.th-lit-area')!;
  private readonly cross = svg('<svg viewBox="-20 -20 40 40"><path d="M-14 0H-5M5 0H14M0 -14V-5M0 5V14"/><circle r="1.6"/></svg>', 'th-cross-hair'); private readonly tip = el('div', 'th-pointed', { 'aria-hidden': 'true' }); private readonly tipText = new Txt('');
  private readonly plus: HTMLButtonElement; private readonly minus: HTMLButtonElement;
  private map: CityMap | null = null; private night = false; private w = 1; private h = 1; private dpr = 1; private em = 15; private covered: Covered = { l: 0, t: 0, r: 0, b: 0 }; private mx = 0; private my = 0; private min = 0.2;
  /** The whole city, always there; the last sharp drawing; the one in work. */ private base: Layer | null = null; private old: Layer | null = null; private top: Layer | null = null; private oldUntil = 0;
  private marks: Mark[] = []; private readonly boxes: number[] = []; private target: { x: number; z: number; yaw: number } | null = null;
  private tx = 0; private tz = 0; private ts = 0.4; private gliding = false; private ease = 13; private anchor: Anchor | null = null; /** thrown, metres per second */ private vx = 0; private vz = 0;
  private dirty = true; private calm = 0; private open = false; private meX = NaN; private meZ = NaN; private meYaw = NaN; private showsYou = false; private numbered = false;
  private readonly dragging: Flag; private readonly drawn: Flag; private pointed: { x: number; y: number } | null = null; private seen = '';

  constructor(private readonly on: PlanEvents, label: string) {
    this.pin.append(this.cone, el('i', 'th-foot'), el('i', 'th-post'), this.blades); this.tip.append(this.tipText.node); this.ring.style.display = 'none'; this.pin.hidden = true; this.you.style.display = 'none';
    this.over.append(this.ring, this.markLayer, this.you, this.pin);
    this.root = el('div', 'th-plan', { tabindex: 0, role: 'application', 'aria-label': label, 'aria-roledescription': 'map' }, this.stage, this.lit, this.over, this.cross, this.tip);
    const button = (icon: string, t: string, k: number) => { const b = el('button', '', { type: 'button', 'aria-label': t, title: t }, svg(icon)); b.addEventListener('click', () => this.zoom(k)); return b; };
    this.plus = button(ICON.plus, 'Zoom in', 1.7); this.minus = button(ICON.minus, 'Zoom out', 1 / 1.7);
    this.tools = el('div', 'th-tools', null, el('div', 'th-north', { role: 'img', 'aria-label': `Up is Montréal north. True north is ${TURN} degrees to the ${TRUE}.`, title: `Up is Montréal north, the way the streets run. True north is ${TURN}° to the ${TRUE}.` }, svg(ICON.north)), el('div', 'th-zoom', { role: 'group', 'aria-label': 'Zoom' }, this.plus, this.minus));
    this.dragging = new Flag(this.root, 'is-dragging'); this.drawn = new Flag(this.root, 'is-drawn'); this.listen();
  }

  // --- what it shows ------------------------------------------------------------------------------------------------
  setMap(m: CityMap): void { this.map = m; this.wipe(); }
  /** Other names stand on the map now. The old drawing stays until the new one is done. */ renamed(): void { this.retire(); this.dirty = true; }
  setNight(n: boolean): void { if (n === this.night) return; this.night = n; this.wipe(); }
  setPlaces(list: readonly Place[]): void {
    if (this.marks.length === list.length) return; this.marks = list.map((place, i) => {
      const e = el('button', 'th-mark', { type: 'button', tabindex: -1, 'aria-label': place.name }, el('b', '', null, i < 9 ? String(i + 1) : ''), el('span', '', null, place.name)), [px, pz] = place.pin ?? [place.x, place.z], z = onSheet(pz, WORLD.minZ, WORLD.maxZ);
      return { place, x: onSheet(px, WORLD.minX, WORLD.maxX), z, beyond: z !== pz, e, w: 0, side: '', box: [], gone: false };
    }); this.markLayer.replaceChildren(...this.marks.map((m) => m.e)); this.dirty = true;
  }
  /** Numbers on the places, for whoever has the keys to go with them. */ setNumbers(on: boolean): void { if (on !== this.numbered) { this.numbered = on; this.root.classList.toggle('has-numbers', on); } }
  /** The pole with the street signs. `id` = the well-known place it stands at, whose own name then steps aside. */
  setPin(at: Stand | null, signs: readonly string[] = [], id = '', shape?: Shape): void {
    const path = (l: readonly (readonly number[])[] | undefined, end: string) => (l ?? []).map((p) => { let d = `M${p[0]!.toFixed(1)} ${p[1]!.toFixed(1)}`; for (let i = 2; i < p.length; i += 2) d += `L${p[i]!.toFixed(1)} ${p[i + 1]!.toFixed(1)}`; return d + end; }).join(''); this.litLine.setAttribute('d', path(shape?.line, '')); this.litArea.setAttribute('d', path(shape?.area, 'z')); this.lit.classList.toggle('is-on', !!at && !!shape);
    const was = this.target; this.target = at ? { x: onSheet(at.x, WORLD.minX, WORLD.maxX), z: onSheet(at.z, WORLD.minZ, WORLD.maxZ), yaw: at.yaw } : null; this.pin.hidden = !at; const new_ = !was || !at || Math.hypot(was.x - at.x, was.z - at.z) > 1; if (!was || !at || Math.hypot(was.x - at.x, was.z - at.z) > 25) this.held = !!at; for (const m of this.marks) m.e.classList.toggle('is-chosen', m.place.id === id && !!at); if (!at) return;
    this.blades.replaceChildren(...signs.map((s) => { const n = splitStreet(s); return el('span', '', null, n.name, n.suffix ? el('sup', '', null, n.suffix) : null); })); this.cone.style.transform = `rotate(${(-at.yaw).toFixed(3)}rad)`; this.dirty = true; this.pinW = this.blades.offsetWidth / 2; this.pinH = this.blades.offsetHeight + this.em * 1.8; this.dodge();
    if (new_ && !reducedMotion()) this.pin.animate([{ opacity: 0, translate: '0 -1.1em' }, { opacity: 1, translate: '0 0' }], { duration: 260, easing: 'cubic-bezier(.2,.9,.3,1.25)' });
  }
  setYou(on: boolean): void { this.showsYou = on; this.you.style.display = on ? '' : 'none'; if (!on) this.ring.style.display = 'none'; this.meX = NaN; }

  // --- size and view ------------------------------------------------------------------------------------------------
  resize(w: number, h: number, dpr: number, em: number, covered: Covered): void {
    const new_ = w !== this.w || h !== this.h || dpr !== this.dpr || em !== this.em; this.w = w; this.h = h; this.em = em; this.dpr = Math.min(dpr, HAND || w * h > 3e6 ? 2 : 3); this.cover(covered); if (!new_) return;
    this.min = Math.min((w - this.covered.l - this.covered.r) / (WORLD.sizeX * (1 + RIM * 2)), (h - this.covered.t - this.covered.b) / (WORLD.sizeZ * (1 + RIM * 2))); this.scale = clamp(this.scale, this.min, MAX); this.ts = this.scale; this.gliding = false; for (const m of this.marks) m.w = 0; this.ringW = 0; this.wipe(); this.clamp();
  }
  /** Something else opened or closed over the plan: what was in the middle of the free part stays there. */
  cover(c: Covered): void { this.covered = c; this.mx = (c.l + this.w - c.r) / 2; this.my = (c.t + this.h - c.b) / 2; this.dirty = true; }
  show(on: boolean): void { this.open = on; if (on) { this.dirty = true; this.meX = NaN; } else { this.vx = this.vz = 0; this.gliding = false; this.point(null); } }
  /** Look at a point, so many metres of the city from edge to edge of the free part. */
  view(x: number, z: number, metres: number): void { const w = this.w - this.covered.l - this.covered.r, h = this.h - this.covered.t - this.covered.b; this.scale = this.ts = clamp(Math.min(w, h) / metres, this.min, MAX); this.cx = this.tx = x; this.cz = this.tz = z; this.gliding = false; this.vx = this.vz = 0; this.clamp(); this.dirty = true; }
  /** The first look at the city: from edge to edge of the window if its names have room then, or else as much around this point as can be read. */
  first(x: number, z: number): void {
    const w = this.w - this.covered.l - this.covered.r, h = this.h - this.covered.t - this.covered.b, inside = (v: number, lo: number, hi: number, before: number, after: number): number => (hi - lo < (before + after) / this.scale ? v : clamp(v, lo + before / this.scale, hi - after / this.scale));
    this.view(x, z, Math.min(w, h) / Math.max(this.min, this.em * ROOMY, Math.min(h / WORLD.sizeZ, (w * 2.2) / WORLD.sizeX))); this.cx = this.tx = inside(this.cx, WORLD.minX, WORLD.maxX, this.mx, this.w - this.mx); this.cz = this.tz = inside(this.cz, WORLD.minZ, WORLD.maxZ, this.my, this.h - this.my);
  }
  /** Glide there, and closer if the plan is seen from too far away for it. */
  fly(x: number, z: number, atLeast = 0): void { this.anchor = null; this.vx = this.vz = 0; this.tx = onSheet(x, WORLD.minX, WORLD.maxX); this.tz = onSheet(z, WORLD.minZ, WORLD.maxZ); this.ts = clamp(Math.max(this.scale, atLeast), this.min, MAX); this.clampTarget(); if (reducedMotion()) { this.cx = this.tx; this.cz = this.tz; this.scale = this.ts; this.dirty = true; } else { this.ease = 6.5; this.gliding = true; } }
  /** Into view, if it is not. */
  reveal(x: number, z: number): void { const X = this.mx + (x - this.cx) * this.scale, Y = this.my + (z - this.cz) * this.scale, m = this.em * 4.5, c = this.covered; if (X < c.l + m || X > this.w - c.r - m || Y < c.t + m * 1.3 || Y > this.h - c.b - m * 0.6) this.fly(x, z); }
  /** Closer or farther, about a point of the window; without one about what was chosen, until somebody has moved the map, and from then on about its middle. */
  zoom(k: number, px?: number, py?: number): void {
    const s = clamp((this.gliding ? this.ts : this.scale) * k, this.min, MAX), t = this.target; if (px !== undefined) this.held = false; else if (this.held && t) { this.fly(t.x, t.z); this.ts = s; this.clampTarget(); if (reducedMotion()) { this.cx = this.tx; this.cz = this.tz; this.scale = s; this.clamp(); } this.ease = 13; return; } px ??= this.mx; py ??= this.my;
    this.anchor = { px, py, x: this.cx + (px - this.mx) / this.scale, z: this.cz + (py - this.my) / this.scale }; this.vx = this.vz = 0; this.ts = s; this.ease = 13; this.gliding = true;
  }
  private held = false;
  /** Pushed by the stick of a controller: so many pixels, and so much closer. */
  drift(dx: number, dy: number, k = 1): void { this.gliding = this.held = false; this.anchor = null; this.vx = this.vz = 0; this.scale = this.ts = clamp(this.scale * k, this.min, MAX); this.cx += dx / this.scale; this.cz += dy / this.scale; this.clamp(); this.dirty = true; }
  /** Says what lies under the cross in the middle. */ aim(): void { this.pointed = { x: this.mx, y: this.my }; } /** Picks it. */ take(): void { this.on.pick(this.cx, this.cz, 7 / this.scale); }
  private pan(dx: number, dy: number): void { this.held = false; if (!this.gliding || this.anchor) { this.tx = this.cx; this.tz = this.cz; this.ts = this.scale; this.anchor = null; } this.tx += dx / this.scale; this.tz += dy / this.scale; this.clampTarget(); this.ease = 13; this.gliding = true; }
  private clampTarget(): void { const c = [this.cx, this.cz, this.scale] as const; this.cx = this.tx; this.cz = this.tz; this.scale = this.ts; this.clamp(); this.tx = this.cx; this.tz = this.cz; [this.cx, this.cz, this.scale] = c; }
  /** The sheet always reaches the middle of the free part, and covers all of it once it is large enough. */
  private clamp(): void {
    const c = this.covered, w = (this.w - c.l - c.r) / this.scale / 2, h = (this.h - c.t - c.b) / this.scale / 2, lim = (v: number, lo: number, hi: number, half: number, rim: number): number => (hi - lo + rim * 2 < half * 2 ? (lo + hi) / 2 : clamp(v, lo - rim + half, hi + rim - half)), rim = Math.min(40 / this.scale, Math.min(WORLD.sizeX, WORLD.sizeZ) * RIM);
    this.cx = lim(this.cx, WORLD.minX, WORLD.maxX, w, rim); this.cz = lim(this.cz, WORLD.minZ, WORLD.maxZ, h, rim);
  }

  // --- every frame while it is open ---------------------------------------------------------------------------------
  frame(dt: number, me?: { x: number; z: number; yaw: number }): void {
    if (!this.open || !this.map) return; const now = performance.now();
    if (this.gliding) {
      const k = 1 - Math.exp(-dt * this.ease), A = this.anchor; this.scale *= (this.ts / this.scale) ** k; let done = Math.abs(this.ts / this.scale - 1) < 0.0015; if (done) this.scale = this.ts;
      if (A) { this.cx = A.x - (A.px - this.mx) / this.scale; this.cz = A.z - (A.py - this.my) / this.scale; this.clamp(); } else { this.cx += (this.tx - this.cx) * k; this.cz += (this.tz - this.cz) * k; if (Math.hypot(this.tx - this.cx, this.tz - this.cz) * this.scale > 0.4) done = false; if (done) { this.cx = this.tx; this.cz = this.tz; } }
      if (done) { this.gliding = false; this.anchor = null; } this.dirty = true;
    } else if (this.vx || this.vz) { const k = Math.exp(-dt * 4.6); this.cx += this.vx * dt; this.cz += this.vz * dt; this.vx *= k; this.vz *= k; if (Math.hypot(this.vx, this.vz) * this.scale < 9) this.vx = this.vz = 0; this.clamp(); this.dirty = true; }
    if (this.dirty) { this.dirty = false; this.calm = now; this.lay(); }
    if (me && this.showsYou && !(Math.abs(me.x - this.meX) < 0.15 && Math.abs(me.z - this.meZ) < 0.15 && Math.abs(me.yaw - this.meYaw) < 0.005)) this.placeYou(me.x, me.z, me.yaw);
    this.work(now); if (this.pointed && !this.dragging.value) { const p = this.pointed; this.pointed = null; this.name(p.x, p.y); }
  }

  /** Put everything where it belongs for the present view. Nothing is measured here and nothing painted. */
  private lay(): void {
    const { scale: s, dpr } = this, snap = (v: number) => Math.round(v * dpr) / dpr, X = this.mx + (WORLD.minX - this.cx) * s, Y = this.my + (WORLD.minZ - this.cz) * s;
    for (const l of [this.base, this.old, this.top]) if (l) { const k = s / l.s, one = Math.abs(k - 1) < 1e-6; l.e.style.transform = one ? `translate(${snap(X)}px,${snap(Y)}px)` : `translate(${X.toFixed(2)}px,${Y.toFixed(2)}px) scale(${k.toFixed(5)})`; }
    moved(this.over, snap(this.mx - this.cx * s), snap(this.my - this.cz * s)); moved(this.lit, snap(this.mx - this.cx * s), snap(this.my - this.cz * s)); if (s !== this.placed) { this.placed = s; this.litAll.setAttribute('transform', `scale(${s.toFixed(5)})`); this.litLine.style.strokeWidth = `${Math.max(7 / s, 14)}`; this.litArea.style.strokeWidth = `${1.6 / s}`; this.sheet.style.width = `${WORLD.sizeX * s}px`; this.sheet.style.height = `${WORLD.sizeZ * s}px`; for (const m of this.marks) moved(m.e, Math.round(m.x * s), Math.round(m.z * s)); this.meX = NaN; this.plus.disabled = s >= MAX * 0.999; this.minus.disabled = s <= this.min * 1.001; }
    moved(this.sheet, snap(X), snap(Y)); if (this.target) moved(this.pin, Math.round(this.target.x * s), Math.round(this.target.z * s));
  }
  private placed = NaN;
  private placeYou(x: number, z: number, yaw: number): void {
    this.meX = x; this.meZ = z; this.meYaw = yaw; const away = x < WORLD.minX || x > WORLD.maxX || z < WORLD.minZ || z > WORLD.maxZ, X = (away ? onSheet(x, WORLD.minX, WORLD.maxX) : x) * this.scale, Y = (away ? onSheet(z, WORLD.minZ, WORLD.maxZ) : z) * this.scale;
    moved(this.you, +X.toFixed(1), +Y.toFixed(1), ` rotate(${(-yaw).toFixed(3)}rad)`); moved(this.ring, +X.toFixed(1), +Y.toFixed(1)); const r = PACE * 5 * this.scale; this.ring.style.setProperty('--r', `${r.toFixed(1)}px`); this.ring.style.display = r > 40 && !away ? '' : 'none'; const names = this.top?.names; if (r > 40 && names && (names !== this.ringOf || Math.hypot(x - this.ringX, z - this.ringZ) > 15)) { this.ringOf = names; this.ringX = x; this.ringZ = z; const a = this.gap(names, x, z, r); (this.ring.firstElementChild as HTMLElement).style.transform = `translate(-50%,-50%) translate(${(Math.sin(a) * r).toFixed(1)}px,${(-Math.cos(a) * r).toFixed(1)}px)`; }
  }
  private ringOf: readonly Placed[] | null = null; private ringX = 0; private ringZ = 0; private ringW = 0; private ringH = 0;
  /** Where on the circle its label covers no name, or the fewest: the angle from the top, as near to the top as it goes. */
  private gap(names: readonly Placed[], x: number, z: number, r: number): number {
    const s = this.scale, e = this.ring.firstElementChild as HTMLElement, c = this.covered, X0 = this.mx + (x - this.cx) * s, Y0 = this.my + (z - this.cz) * s, near = names.filter((n) => Math.abs(Math.hypot(n.x - x, n.z - z) * s - r) < 140); if (!this.ringW) { this.ringW = e.offsetWidth / 2 + 5; this.ringH = e.offsetHeight / 2 + 4; }
    const W = this.ringW, H = this.ringH; let best = 0, least = Infinity;
    for (const a of [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.2, -1.2, 1.5, -1.5, 1.8, -1.8, 2.2, -2.2, 2.7, -2.7, Math.PI]) {
      const X = Math.sin(a) * r, Y = -Math.cos(a) * r; if (X0 + X - W < c.l || X0 + X + W > this.w - c.r || Y0 + Y - H < c.t || Y0 + Y + H > this.h - c.b) continue; let hits = 0;
      for (const m of this.marks) { if (m.gone) continue; const mx = (m.x - x) * s, my = (m.z - z) * s, b = m.box; if ((Math.abs(mx - X) < W + this.em && Math.abs(my - Y) < H + this.em) || (b.length && mx + b[0]! < X + W && mx + b[2]! > X - W && my + b[1]! < Y + H && my + b[3]! > Y - H)) hits += 2; }
      for (const n of near) { const half = Math.max(...(n.lines ?? [n.text]).map((t) => t.length)) * n.size * 0.32, k = Math.max(1, Math.ceil(half / n.size)), ux = Math.cos(n.angle), uy = Math.sin(n.angle), nx = (n.x - x) * s - X, ny = (n.z - z) * s - Y; for (let i = -k; i <= k; i++) if (Math.abs(nx + (ux * half * i) / k) < W + n.size * 0.5 && Math.abs(ny + (uy * half * i) / k) < H + n.size * 0.6) { hits++; break; } }
      if (hits < least) { least = hits; best = a; if (!hits) break; }
    } return best;
  }

  // --- the drawing --------------------------------------------------------------------------------------------------
  private wipe(): void { for (const l of [this.base, this.old, this.top]) this.free(l); this.base = this.old = this.top = null; this.dirty = true; this.drawn.set(false); }
  /** An empty canvas gives its memory back at once, not when somebody cleans up. */
  private free(l: Layer | null): void { if (l) { for (const c of l.tiles.values()) c.width = c.height = 0; l.tiles.clear(); l.e.remove(); } }
  /** Nobody will look at the map for a while: let go of all that was painted. It takes a moment to paint it again. */
  rest(): void { if (!this.open) this.wipe(); }
  private layer(s: number, dpr = this.dpr): Layer { const e = el('div', 'th-layer'); this.stage.append(e); return { s, dpr, e, tiles: new Map(), names: null, laying: null, full: false }; }
  /** Side of a tile in CSS pixels. */ private get side(): number { return this.dpr > 1.4 ? 256 : 384; }
  /** Tiles of a layer that the window shows, nearest to the middle first. */
  private wanted(l: Layer, more: number): number[] {
    const t = this.side / l.s, W = Math.ceil(WORLD.sizeX / t), H = Math.ceil(WORLD.sizeZ / t), lim = (v: number, n: number) => clamp(Math.floor(v), 0, n - 1), x0 = this.cx - (this.mx + more) / this.scale - WORLD.minX, z0 = this.cz - (this.my + more) / this.scale - WORLD.minZ, x1 = x0 + (this.w + more * 2) / this.scale, z1 = z0 + (this.h + more * 2) / this.scale, out: [number, number][] = []; if (x1 < 0 || z1 < 0 || x0 > WORLD.sizeX || z0 > WORLD.sizeZ) return [];
    const mx = (this.cx - WORLD.minX) / t - 0.5, mz = (this.cz - WORLD.minZ) / t - 0.5; for (let k = lim(z0 / t, H); k <= lim(z1 / t, H); k++) for (let i = lim(x0 / t, W); i <= lim(x1 / t, W); i++) out.push([Math.hypot(i - mx, k - mz), i + k * 4096]); return out.sort((a, b) => a[0] - b[0]).map((q) => q[1]);
  }
  private paint(l: Layer, id: number, names: boolean): void {
    const i = id % 4096, k = (id - i) / 4096, { side } = this, { dpr } = l, N = Math.ceil(side * dpr), t = side / l.s, c = el('canvas'), g = c.getContext('2d', { alpha: false, willReadFrequently: true })!; c.width = c.height = N; // painted by the processor: while loading the graphics chip has its hands full, and every fill of a path would wait for it
    const ink = this.night ? MAP_NIGHT : MAP_DAY, x0 = WORLD.minX + i * t, z0 = WORLD.minZ + k * t; this.map!.paint(g, x0, z0, N, N, l.s * dpr, dpr, ink); const half = N / dpr / 2 / l.s; if (names) drawLabels(g, l.names!, x0 + half, z0 + half, l.s, N / dpr, N / dpr, dpr, ink); g.getImageData(0, 0, 1, 1); // the paths are filled now and not when the frame is put together, or the clock in `work` would not see what a tile costs
    c.style.cssText = `left:${i * side}px;top:${k * side}px;width:${N / dpr}px;height:${N / dpr}px`; l.e.append(c); l.tiles.set(id, c);
  }
  /** The drawing on top goes below and stays there until the next one is done; one that never got done makes way for the one below it. */
  private retire(): void { const t = this.top; this.top = null; if (!t) return; if (t.full || !this.old) { this.free(this.old); this.old = t; } else this.free(t); this.oldUntil = Infinity; }
  /** Paint what is missing, as far as the time goes. */
  private work(now: number): void {
    const moving = this.gliding || this.dragging.value || this.vx !== 0 || this.vz !== 0, limit = now + (moving ? BUSY : REST); let top = this.top; const k = top ? this.scale / top.s : 0;
    if (!top || k > 2.2 || k < 0.45 || (!moving && Math.abs(k - 1) > 1e-6 && now - this.calm > 90)) { // drawn anew for this size; the last drawing lies underneath until that is done
      this.retire(); top = this.top = this.layer(this.scale); this.arrange(this.scale); top.laying = layInSteps(this.map!, this.scale, this.em, [...this.boxes]); this.lay();
    }
    while (top.laying) { const r = top.laying.next(); if (r.done) { top.names = r.value; top.laying = null; this.meX = NaN; } else if (performance.now() > limit) return; } // the last drawing stays until all of them are written
    this.tidy(top); let done = true; for (const id of this.wanted(top, 0)) if (!top.tiles.has(id)) { if (performance.now() > limit) { done = false; break; } this.paint(top, id, true); }
    if (!done) return; top.full = true; this.drawn.set(true); if (this.old && this.oldUntil === Infinity) this.oldUntil = now + 260; if (this.old && now > this.oldUntil) { this.free(this.old); this.old = null; } if (moving && performance.now() > now + 2) return;
    if (!this.base) { this.base = this.layer(this.min, 1); this.stage.prepend(this.base.e); this.lay(); }
    const t = this.side / this.base.s, W = Math.ceil(WORLD.sizeX / t), H = Math.ceil(WORLD.sizeZ / t); if (this.base.tiles.size < W * H) { for (let z = 0; z < H; z++) for (let i = 0; i < W; i++) if (!this.base.tiles.has(i + z * 4096)) { if (performance.now() > limit) return; this.paint(this.base, i + z * 4096, false); } return; }
    if (moving || HAND) return; for (const id of this.wanted(top, this.side)) if (!top.tiles.has(id)) { if (performance.now() > limit) return; this.paint(top, id, true); } // a rim to drag in
  }
  /** What has been dragged far out of sight. */
  private tidy(l: Layer): void { if (l.tiles.size < (HAND ? 30 : 90)) return; const keep = new Set(this.wanted(l, this.side)); for (const [id, c] of l.tiles) if (!keep.has(id)) { c.width = c.height = 0; c.remove(); l.tiles.delete(id); } }

  /** Which side of its dot the name of a place stands on. Where there is no room, the dot stays alone and tells its name when it is pointed at; and where two dots would lie on each other, the second one waits until somebody looks closer. */
  private arrange(s: number): void {
    const b = this.boxes, e = this.em, R = e * 0.62, H = e * 0.72, D = e * (this.numbered ? 1.6 : 0.95), shown: Mark[] = []; b.length = 0; for (const m of this.marks) if (!m.w) m.w = (m.e.lastElementChild as HTMLElement).offsetWidth;
    for (const m of this.marks) { const gone = shown.some((o) => Math.hypot(o.x - m.x, o.z - m.z) * s < D); if (gone !== m.gone) { m.gone = gone; m.e.classList.toggle('is-gone', gone); } if (gone) m.box = []; else { shown.push(m); b.push(m.x * s - R, m.z * s - R, m.x * s + R, m.z * s + R); } }
    const clash = (q: readonly number[], self: number) => { for (let i = 0; i < b.length; i += 4) if (i !== self * 4 && q[0]! < b[i + 2]! && q[2]! > b[i]! && q[1]! < b[i + 3]! && q[3]! > b[i + 1]!) return true; return false; };
    shown.forEach((m, i) => {
      const X = m.x * s, Y = m.z * s, W = m.w + e * 0.35, at = (o: string): number[] => (o === 'r' ? [X + R, Y - H, X + R + W, Y + H] : o === 'l' ? [X - R - W, Y - H, X - R, Y + H] : o === 't' ? [X - W / 2, Y - R - 2 * H, X + W / 2, Y - R] : [X - W / 2, Y + R, X + W / 2, Y + R + 2 * H]);
      const side = (m.beyond ? ['l', 'r', 't', 'b'] : ['r', 'l', 't', 'b']).find((o) => { const q = at(o); return q[0]! > WORLD.minX * s && q[2]! < WORLD.maxX * s && q[1]! > WORLD.minZ * s && q[3]! < WORLD.maxZ * s && !clash(q, i); }) ?? 'x'; m.box = side === 'x' ? [] : at(side).map((v, k) => v - (k % 2 ? Y : X)); if (side !== 'x') b.push(...at(side)); if (side !== m.side) { m.side = side; m.e.dataset.side = side; }
    }); this.dodge();
  }

  private pinW = 0; private pinH = 0;
  /** A name does not run through the pole with the signs. */
  private dodge(): void {
    const p = this.target, s = this.scale, e = this.em; for (const m of this.marks) { const [a, b, c, d] = m.box as [number, number, number, number]; let on = false; if (p && m.box.length) { const X = (m.x - p.x) * s, Z = (m.z - p.z) * s, hit = (w: number, z0: number, z1: number) => X + a < w && X + c > -w && Z + b < z1 && Z + d > z0; on = hit(this.pinW, -this.pinH, -e * 1.7) || hit(e * 0.5, -e * 1.8, e * 0.5); } m.e.classList.toggle('is-under', on); }
  }

  // --- hands --------------------------------------------------------------------------------------------------------
  /** Returns true when the plan used the key. Arrows only while the plan itself is in focus. */
  key(e: KeyboardEvent): boolean {
    const k = e.key; if (k === '+' || k === '=') { this.zoom(1.5); return true; } if (k === '-' || k === '_') { this.zoom(1 / 1.5); return true; } if (document.activeElement !== this.root) return false;
    const step = Math.min(this.w, this.h) * 0.16, d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[k]; if (d) { this.pan(d[0]!, d[1]!); return true; }
    if (k === 'Enter' || k === ' ') { this.on.pick(this.cx, this.cz, 5 / this.scale); return true; } return false;
  }
  private world(px: number, py: number): [number, number] { return [this.cx + (px - this.mx) / this.scale, this.cz + (py - this.my) / this.scale]; }
  private point(p: { x: number; y: number } | null): void { this.pointed = p; if (!p) { this.tipText.set(''); this.tip.classList.remove('is-on'); this.seen = ''; } }
  private name(px: number, py: number): void { const [x, z] = this.world(px, py), out = x < WORLD.minX || x > WORLD.maxX || z < WORLD.minZ || z > WORLD.maxZ, t = out ? '' : this.on.name(x, z, 7 / this.scale); if (t !== this.seen) { this.seen = t; if (t) this.tipText.set(t); this.tip.classList.toggle('is-on', !!t); } if (t) moved(this.tip, px, py); }

  private listen(): void {
    const at = new Map<number, { x: number; y: number }>(), r = this.root; let id = -1, lx = 0, ly = 0, sx = 0, sy = 0, far = false, mark: Mark | null = null, span = 0, s0 = 1, wx = 0, wz = 0, tapAt = 0, tapX = 0, tapY = 0; const trail: [t: number, x: number, y: number][] = [];
    const mid = () => { const [a, b] = [...at.values()] as [{ x: number; y: number }, { x: number; y: number }]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(12, Math.hypot(a.x - b.x, a.y - b.y)) }; };
    r.addEventListener('pointerdown', (e) => {
      if (e.button) return; mark = this.marks.find((m) => m.e.contains(e.target as Node)) ?? null; at.set(e.pointerId, { x: e.clientX, y: e.clientY }); r.setPointerCapture(e.pointerId); this.gliding = false; this.anchor = null; this.vx = this.vz = 0; this.point(null);
      if (at.size > 1) { far = true; if (at.size === 2) { const m = mid(); span = m.d; s0 = this.scale; [wx, wz] = this.world(m.x, m.y); } return; } // the points of the plan under two fingers stay under them
      id = e.pointerId; lx = sx = e.clientX; ly = sy = e.clientY; far = false; trail.length = 0;
    });
    r.addEventListener('pointermove', (e) => {
      const p = at.get(e.pointerId); if (!p) { if (e.pointerType === 'mouse') { const over = e.target !== r && this.markLayer.contains(e.target as Node); if (over) this.point(null); else this.pointed = { x: e.clientX, y: e.clientY }; } return; } p.x = e.clientX; p.y = e.clientY;
      if (at.size === 2) { const m = mid(); this.scale = clamp((s0 * m.d) / span, this.min, MAX); this.cx = wx - (m.x - this.mx) / this.scale; this.cz = wz - (m.y - this.my) / this.scale; this.clamp(); this.held = false; this.dirty = true; this.dragging.set(true); return; }
      if (e.pointerId !== id) return; if (!far) { if (Math.hypot(e.clientX - sx, e.clientY - sy) < (e.pointerType === 'mouse' ? 4 : 9)) return; far = true; this.held = false; lx = e.clientX; ly = e.clientY; this.dragging.set(true); }
      this.cx -= (e.clientX - lx) / this.scale; this.cz -= (e.clientY - ly) / this.scale; lx = e.clientX; ly = e.clientY; trail.push([e.timeStamp, lx, ly]); if (trail.length > 8) trail.shift(); this.clamp(); this.dirty = true;
    });
    const up = (e: PointerEvent) => {
      if (!at.delete(e.pointerId)) return; if (at.size === 1) { const [[k, p]] = [...at] as [[number, { x: number; y: number }]]; id = k; lx = p.x; ly = p.y; trail.length = 0; return; } // the finger that stays goes on drawing the plan along
      if (at.size || e.pointerId !== id) return; id = -1; this.dragging.set(false); this.dirty = true;
      if (far) { const a = trail.find((q) => e.timeStamp - q[0] < 90), b = trail.at(-1); if (e.type === 'pointerup' && a && b && b[0] - a[0] > 12 && e.timeStamp - b[0] < 60 && !reducedMotion()) { const k = 1000 / (b[0] - a[0]) / this.scale; this.vx = (a[1] - b[1]) * k; this.vz = (a[2] - b[2]) * k; } return; }
      if (e.type !== 'pointerup') return; if (mark) { this.on.place(mark.place.id); return; }
      const again = e.timeStamp - tapAt < 320 && Math.hypot(e.clientX - tapX, e.clientY - tapY) < 22; tapAt = again ? 0 : e.timeStamp; tapX = e.clientX; tapY = e.clientY; if (again) { this.zoom(2, e.clientX, e.clientY); return; } // twice at the same spot: closer
      const [x, z] = this.world(e.clientX, e.clientY); if (x > WORLD.minX - 60 && x < WORLD.maxX + 60 && z > WORLD.minZ - 60 && z < WORLD.maxZ + 60) this.on.pick(x, z, (e.pointerType === 'mouse' ? 6 : 14) / this.scale);
    };
    r.addEventListener('pointerup', up); r.addEventListener('pointercancel', up); r.addEventListener('pointerleave', () => this.point(null));
    r.addEventListener('click', (e) => { const m = this.marks.find((q) => q.e.contains(e.target as Node)); if (m && !e.detail) this.on.place(m.place.id); }); // a screen reader only clicks
    r.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : e.deltaMode ? 0.05 : 0.0022)), e.clientX, e.clientY); }, { passive: false });
    r.addEventListener('contextmenu', (e) => e.preventDefault());
  }
}
