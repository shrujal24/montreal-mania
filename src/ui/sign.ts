/**
 * The street sign. Its outline is the city's old enamel blade: a blue crown that carries the landmark or the neighbourhood, the street, below it the street that crosses here,
 * and a tab with the hour and the weather. It is one object with one axis. Every text is set by the edges of its letters, not by its box: a box has air on both sides that differs
 * from letter to letter, and a raised "ST W" pulls it out of the middle. The letters are measured on a canvas, so nothing here reads the layout of the page.
 */
import { el, reducedMotion, Txt } from './dom.ts';
import { splitStreet } from './format.ts';

const NS = 'http://www.w3.org/2000/svg', FACE = '"TO Sign",system-ui,-apple-system,"Segoe UI",sans-serif';
const f = (v: number) => Math.round(v * 100) / 100, ease = (t: number) => 1 - (1 - t) ** 3;
const node = <K extends keyof SVGElementTagNameMap>(tag: K, cls = ''): SVGElementTagNameMap[K] => { const e = document.createElementNS(NS, tag); if (cls) e.setAttribute('class', cls); return e; };

/** Outline with ogee shoulders. y = 0 is the top of the crown; the body starts at `ch`. */
export function signPath(w: number, h: number, r: number, cw: number, ch: number, tw: number, th: number): string {
  const cx = w / 2, top = ch, bot = ch + h, cs = Math.min(ch * 1.25, (w - cw) / 2 - r), ts = Math.min(th * 1.05, (w - tw) / 2 - r);
  const crown = ch > 0.4
    ? `H${f(cx - cw / 2 - cs)}c${f(cs * 0.5)} 0 ${f(cs * 0.5)} ${f(-ch)} ${f(cs)} ${f(-ch)}h${f(cw)}c${f(cs * 0.5)} 0 ${f(cs * 0.5)} ${f(ch)} ${f(cs)} ${f(ch)}` : '';
  const tab = th > 0.4
    ? `H${f(cx + tw / 2 + ts)}c${f(-ts * 0.5)} 0 ${f(-ts * 0.5)} ${f(th)} ${f(-ts)} ${f(th)}h${f(-tw)}c${f(-ts * 0.5)} 0 ${f(-ts * 0.5)} ${f(-th)} ${f(-ts)} ${f(-th)}` : '';
  return `M${f(r)} ${f(top)}${crown}H${f(w - r)}a${f(r)} ${f(r)} 0 0 1 ${f(r)} ${f(r)}V${f(bot - r)}a${f(r)} ${f(r)} 0 0 1 ${f(-r)} ${f(r)}${tab}H${f(r)}a${f(r)} ${f(r)} 0 0 1 ${f(-r)} ${f(-r)}V${f(top + r)}a${f(r)} ${f(r)} 0 0 1 ${f(r)} ${f(-r)}z`;
}

/** One piece of text: size and extra room between the letters in pixels; `gap` = free space before it, from ink to ink; `hung` = as high as the capitals beside it, like the small letters on a blade. */
interface Run { t: string; px: number; weight: number; track?: number; gap?: number; hung?: boolean }

/** Where the ink of a text begins and ends, counted from the point where it is set. */
class Ruler {
  private readonly g = ((g) => { g.fontKerning = 'normal'; return g; })(el('canvas').getContext('2d')!); /* 'auto' forgets the pairs across a space, the page does not */ private readonly seen = new Map<string, readonly [l: number, r: number]>(); private readonly tall = new Map<number, number>();
  ink(a: Run): readonly [l: number, r: number] {
    const key = `${a.weight} ${a.px} ${a.t}`; let v = this.seen.get(key); if (v) return v; if (this.seen.size > 300) this.seen.clear();
    this.g.font = `${a.weight} ${a.px}px ${FACE}`; const m = this.g.measureText(a.t); this.seen.set(key, (v = [-m.actualBoundingBoxLeft, m.actualBoundingBoxRight + (a.track ?? 0) * (a.t.length - 1)])); return v;
  }
  /** Height of the capitals. */
  cap(px: number, weight: number): number { let c = this.tall.get(weight); if (c === undefined) { this.g.font = `${weight} 200px ${FACE}`; this.tall.set(weight, (c = this.g.measureText('H').actualBoundingBoxAscent / 200)); } return c * px; }
  /** After the fonts have arrived nothing measured before counts. */ forget(): void { this.seen.clear(); this.tall.clear(); }
}

/** One line of the sign. Its origin lies on the axis, halfway up the capitals. */
class Line {
  readonly root = node('g'); private now = node('g'); private key = '';
  constructor(cls: string, private readonly ruler: Ruler) { this.root.setAttribute('class', cls); this.root.append(this.now); }
  /** Width from ink to ink. */
  width(runs: readonly Run[]): number { return runs.reduce((w, a, i) => { const [l, r] = this.ruler.ink(a); return w + r - l + (i ? (a.gap ?? 0) : 0); }, 0); }
  /** `slide`: the old words leave upwards while the new ones come. */
  set(runs: readonly Run[], slide: boolean): void {
    const cap = runs[0] ? this.ruler.cap(runs[0].px, runs[0].weight) : 0, key = runs.map((a) => `${a.t}/${a.px}/${a.gap}`).join('|'); if (key === this.key) return; this.key = key;
    let x = -this.width(runs) / 2; const next = node('g'), old = this.now;
    runs.forEach((a, i) => {
      const [l, r] = this.ruler.ink(a), t = node('text'); if (i) x += a.gap ?? 0; t.setAttribute('x', f(x - l).toString()); t.setAttribute('y', f(cap / 2 - (a.hung ? cap - this.ruler.cap(a.px, a.weight) : 0)).toString());
      t.style.cssText = `font-size:${a.px}px;font-weight:${a.weight};letter-spacing:${a.track ?? 0}px`; t.textContent = a.t; next.append(t); x += r - l;
    });
    this.now = next; this.root.append(next); if (!slide || !old.childNodes.length) { old.remove(); return; }
    const still = reducedMotion(), go = (e: SVGGElement, frames: Keyframe[], duration: number, delay: number) => e.animate(frames, { duration, delay, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' }), y = `${f(cap * 0.7)}px`;
    go(old, still ? [{ opacity: 1 }, { opacity: 0 }] : [{ transform: 'translateY(0)', opacity: 1 }, { transform: `translateY(-${y})`, opacity: 0 }], 180, 0).onfinish = () => old.remove();
    const come = go(next, still ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: `translateY(${y})`, opacity: 0 }, { transform: 'translateY(0)', opacity: 1 }], 300, 110); come.onfinish = () => come.cancel();
  }
  at(x: number, y: number): void { this.root.setAttribute('transform', `translate(${f(x)} ${f(y)})`); }
}

/** Heights of the parts and sizes of the text, in em of the sign. */
const NAME = 2.05, SMALL = 0.48, CROSS = 1.2, HEAD = 0.84, FOOT = 0.94, H_NAME = 3.2, H_CROSS = 2.05, H_CROWN = 1.02, H_TAB = 1.66, SIDE = 1.45, ROUND = 0.5;
/** Nothing on it is smaller than this, in pixels. */ const LEAST = 11;

export class Sign {
  readonly root: HTMLElement; private readonly svg = node('svg'); private readonly face = node('path', 'th-face'); private readonly rim = node('path', 'th-rim'); private readonly clip = node('path'); private readonly blue = node('rect', 'th-crownfill'); private readonly split = node('path', 'th-split');
  private readonly ruler = new Ruler(); private readonly crown = new Line('th-crown', this.ruler); private readonly name = new Line('th-name', this.ruler); private readonly cross = new Line('th-cross', this.ruler); private readonly tab = new Line('th-tab', this.ruler);
  private readonly spoken = new Txt('');
  /** Width, crown (height, width), height of the second street, width of the tab: from, to, now. */
  private readonly from = [0, 0, 0, 0, 0]; private readonly to = [0, 0, 0, 0, 0]; private readonly now = [0, 0, 0, 0, 0]; private t = 1; private em = 0; private room = Infinity;
  private street = '\0'; private near = '\0'; private lead = ''; private second = ''; private digits = ''; private ap = ''; private sky = ''; private temp = ''; private up = ''; private dirty = false; private live = false;

  constructor() {
    const defs = node('defs'), c = node('clipPath'), inside = node('g'); c.id = 'th-sign-clip'; c.append(this.clip); defs.append(c); inside.setAttribute('clip-path', 'url(#th-sign-clip)'); inside.append(this.blue);
    this.svg.setAttribute('aria-hidden', 'true'); this.svg.append(defs, this.face, inside, this.split, this.rim, this.crown.root, this.name.root, this.cross.root, this.tab.root);
    this.root = el('div', 'th-sign', { role: 'status', 'aria-label': 'Where you are' }, this.svg, el('span', 'th-live', null, this.spoken.node));
  }

  /** "King St W & Bay St". The street you were already on stays the large one, so turning a corner never swaps the two. */
  setPlace(street: string, near: string): boolean {
    if (!street) { street = near; near = ''; } // away from every street the landmark itself is the place
    if (street === this.street && near === this.near) return false;
    if (street !== this.street) {
      this.street = street; const cut = street.indexOf(' & '); let a = cut < 0 ? street : street.slice(0, cut), b = cut < 0 ? '' : street.slice(cut + 3);
      if (b && b === this.lead) { const t = a; a = b; b = t; } this.lead = a; this.second = b;
    }
    this.near = near; this.spoken.set([street || 'Montréal', near].filter(Boolean).join(', ')); this.dirty = true; return true;
  }
  /** The words on it, for the slim one that fingers get (compass.ts): the street, the one that crosses, the landmark, the height. */ get words(): readonly [string, string, string, string] { return [this.lead || 'Montréal', this.second, this.near, this.up]; }
  setTime(digits: string, ap: string): void { if (digits !== this.digits || ap !== this.ap) { this.digits = digits; this.ap = ap; this.dirty = true; } }
  setWeather(label: string, temp: string): void { if (label !== this.sky || temp !== this.temp) { this.sky = label; this.temp = temp; this.dirty = true; } }
  /** Metres above the ground for whoever is in the air, otherwise -1. */
  setUp(m: number): void { const t = m < 0 ? '' : `${Math.round(m)} m up`; if (t !== this.up) { this.up = t; this.dirty = true; } }

  /** Everything anew, after a change of size or once the fonts have arrived. `em` = its size of text, `room` = how wide it may get, both in pixels. */
  refit(em: number, room: number): void { this.em = em; this.room = room; this.ruler.forget(); this.fit(false); this.live = true; this.dirty = false; }

  /** Lays out the words (after a change, never per frame) and starts moving towards the new outline. */
  private fit(animate: boolean): void {
    const e = this.em; if (!e) return; const px = (k: number) => f(Math.max(LEAST, k * e)), street = (full: string, size: number, track: number): Run[] => { const s = splitStreet(full), p = f(size); return [{ t: s.name.toUpperCase(), px: p, weight: 700, track: p * track }, ...(s.suffix ? [{ t: s.suffix.toUpperCase(), px: f(Math.max(LEAST * 0.86, p * SMALL)), weight: 700, track: p * SMALL * 0.03, gap: p * 0.2, hung: true }] : [])]; };
    /** Long names get smaller letters until they fit. */ const within = (make: (k: number) => Run[], line: Line, free: number): Run[] => { let r = make(1); for (let k = 1; k > 0.5 && line.width(r) > free; ) r = make((k = Math.max(0.5, Math.min(k - 0.02, (k * free) / line.width(r))))); return r; };
    const W = this.room, ch = this.near ? Math.round(e * H_CROWN) : 0, side = 2 * SIDE * e, lean = 2 * (H_CROWN * 1.25 + ROUND + 0.35) * e;
    const name = within((k) => street(this.lead || 'Montréal', NAME * e * k, 0.02), this.name, W - side), cross = this.second ? within((k) => street(this.second, Math.max(LEAST, CROSS * e) * k, 0.03), this.cross, W - side) : [];
    const head = this.near ? within((k) => { const p = f(px(HEAD) * k); return [{ t: this.near.toUpperCase(), px: p, weight: 700, track: p * 0.07 }]; }, this.crown, W - lean) : [], foot = px(FOOT), small = f(foot * 0.86), wide = foot * 0.85;
    const tab: Run[] = [...(this.up ? [{ t: this.up, px: foot, weight: 700 }] : []), { t: this.digits, px: foot, weight: 600, gap: wide }, { t: this.ap, px: small, weight: 600, gap: foot * 0.24 }, { t: this.sky, px: foot, weight: 600, gap: wide }, { t: this.temp, px: foot, weight: 600, gap: foot * 0.42 }].filter((a) => a.t);
    const slide = animate && this.live; this.name.set(name, slide); if (cross.length) this.cross.set(cross, slide && this.now[3]! > 1); if (head.length) this.crown.set(head, slide && this.now[1]! > 1); this.tab.set(tab, false);
    const crownW = this.crown.width(head), step = Math.max(4, Math.round(e / 2)), tabW = Math.ceil(this.tab.width(tab) / step) * step; // the tab does not twitch with every minute
    const w = Math.min(W, 2 * Math.ceil(Math.max(this.name.width(name) + side, this.cross.width(cross) + side, head.length ? crownW + lean : 0, tabW + 2 * (H_TAB * 1.05 + ROUND + 0.2) * e, 11 * e) / 2)), to = [w, ch, head.length ? crownW + e * 0.7 : Math.max(this.now[2]!, e * 4), cross.length ? Math.round(e * H_CROSS) : 0, tabW + e * 0.4];
    this.root.classList.toggle('has-crown', !!ch); this.root.classList.toggle('has-cross', !!cross.length); if (this.t >= 1 && to.every((v, i) => v === this.now[i])) return;
    this.from.splice(0, 5, ...this.now); this.to.splice(0, 5, ...to); if (!animate || !this.now[0] || reducedMotion()) { this.t = 1; this.now.splice(0, 5, ...to); this.draw(); } else this.t = 0;
  }

  step(dt: number): void {
    if (this.dirty) { this.dirty = false; this.fit(this.live); } if (this.t >= 1) return;
    this.t = Math.min(1, this.t + dt / 0.45); const k = ease(this.t); for (let i = 0; i < 5; i++) this.now[i] = this.from[i]! + (this.to[i]! - this.from[i]!) * k; this.draw();
  }

  /** The outer edge of the rim is the edge of the picture, so it stands as far from the edge of the screen as everything else. */
  private draw(): void {
    const e = this.em, [w, ch, cw, cross, tw] = this.now as [number, number, number, number, number], main = Math.round(e * H_NAME), th = Math.round(e * H_TAB), h = ch + main + cross, W = w, H = ch + h + th, cx = w / 2, top = 2 * ch, d = signPath(w - 2, h - 2, e * ROUND, cw, ch, tw, th);
    this.svg.setAttribute('width', f(W).toString()); this.svg.setAttribute('height', f(H).toString()); this.svg.setAttribute('viewBox', `-1 -1 ${f(W)} ${f(H)}`); for (const p of [this.face, this.clip, this.rim]) p.setAttribute('d', d);
    this.blue.setAttribute('x', '-1'); this.blue.setAttribute('y', '-1'); this.blue.setAttribute('width', f(W).toString()); this.blue.setAttribute('height', ch > 0.4 ? f(top + 1).toString() : '0');
    const y = top + main - 1; this.split.setAttribute('d', cross > 0.4 ? `M${f(e * 1.1)} ${f(y)}H${f(w - 2 - e * 1.1)}` : ''); const x = cx - 1;
    this.crown.at(x, ch - 0.5); this.name.at(x, top + main / 2 - 1); this.cross.at(x, y + cross * 0.47); this.tab.at(x, y + cross + th * 0.46);
  }
}
