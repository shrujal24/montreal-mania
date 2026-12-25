/**
 * The window in the card: what one will see from the chosen spot. Long before the city stands, a well-known place shows a picture that was taken in this city
 * (tools/place-pictures.ts), and any other spot a drawing (sketch.ts); then the city itself lies over it, live. That is the same picture that is about to fill the screen, made small by the browser, and on the way in the window simply opens.
 */
import { at as file } from '../shared/at.ts';
import type { Stand } from './api.ts';
import { el, reducedMotion } from './dom.ts';
import type { Sketch } from './sketch.ts';

const OPENING = 820;
/** Half the height of those pictures at a distance of one: the camera sees 62 degrees from top to bottom. */ const TALL = Math.tan((31 * Math.PI) / 180);
export class Lens {
  private readonly view = document.getElementById('view'); private on = false; private live = false; /** On its way to being the whole screen. */ private opening = 0; private readonly paper = el('canvas', '', { 'aria-hidden': 'true' });
  private readonly photo = el('img', '', { alt: '', 'aria-hidden': 'true', draggable: 'false' }); private id = ''; /** Whether it is anything like the summer afternoon on those pictures. */ private bright = true;
  private sketch: Sketch | null = null; private at: Stand | null = null; private night = false; /** Which part of the whole picture the window shows, and how small. */ private cut = { k: 0, x: 0, y: 0, w: 0, h: 0, W: 1, H: 1 };
  /** `fov` = degrees from the top of the screen to the bottom, as the city will be seen. */
  constructor(private readonly frame: HTMLElement, private readonly fov: () => number) { frame.prepend(this.paper, this.photo); this.photo.addEventListener('load', () => { this.frameUp(); this.reveal(); }); }

  /** `live` = the city can be seen from the chosen spot, and nothing lies over the window. */
  show(live: boolean): void {
    const v = this.view; if (!v || live === this.live) return; this.live = live; const s = v.style;
    if (live && !this.on) { this.on = true; s.zIndex = '1'; s.pointerEvents = 'none'; s.transformOrigin = '0 0'; s.opacity = '0'; this.place(); void v.offsetWidth; }
    if (this.on) { s.transition = `opacity ${live ? '.4s' : '.1s'}`; s.opacity = live ? '1' : '0'; }
  }
  /** The city fills the whole screen again at once: the start buttons lie over it. */
  away(): void { const v = this.view; if (!v || !this.on || this.opening) return; for (const p of ['z-index', 'pointer-events', 'transform-origin', 'opacity', 'transition', 'transform', 'clip-path']) v.style.removeProperty(p); this.on = this.live = false; }
  setSketch(s: Sketch | null): void { this.sketch = s; this.draw(); }
  setNight(n: boolean): void { if (n !== this.night) { this.night = n; this.draw(); } }
  /** `id` = the well-known place that is. Without `at` it lies in another part of the city: then there is only its picture. */
  look(at: Stand | null, id = ''): void { this.at = at; if (!at) this.paper.width = this.paper.height = 0; this.draw(); this.reveal(); if (id === this.id) return; this.id = id; this.photo.classList.remove('is-there'); if (id) this.photo.src = file(`/assets/places/${id}.avif`); else this.photo.removeAttribute('src'); }
  setBright(on: boolean): void { if (on !== this.bright) { this.bright = on; this.reveal(); } }
  private reveal(): void { const p = this.photo; p.classList.toggle('is-there', (this.bright || !this.at) && !!this.id && p.complete && p.naturalWidth > 0); }
  /** As large as the city itself will be in this window, and never smaller than the window. */
  private frameUp(): void {
    const { k, x, y, w, h, W, H } = this.cut, p = this.photo, a = p.naturalWidth / (p.naturalHeight || 1); if (!k || !a) return; const cx = (W / 2 - x) * k, cy = (H / 2 - y) * k, high = Math.max((H * k * TALL) / Math.tan((this.fov() * Math.PI) / 360), 2 * Math.max(cy, h - cy), (2 * Math.max(cx, w - cx)) / a);
    p.style.cssText = `width:${(high * a).toFixed(1)}px;height:${high.toFixed(1)}px;left:${(cx - (high * a) / 2).toFixed(1)}px;top:${(cy - high / 2).toFixed(1)}px`;
  }
  /** Nothing is shown in this window for a while. */
  rest(): void { this.sketch = this.at = null; this.id = ''; this.photo.removeAttribute('src'); this.photo.classList.remove('is-there'); this.paper.width = this.paper.height = 0; }

  /** Fit both pictures into the window. Measures the page, so only after the page has changed. */
  place(): void {
    if (this.opening) return; // (whoever measures the page now must not make it small again)
    const v = this.view, e = this.frame, W = innerWidth, H = innerHeight, w0 = e.clientWidth, h0 = e.clientHeight, was = this.cut; if (w0 < 8 || h0 < 8) { if (v && this.on) v.style.clipPath = 'inset(50%)'; return; }
    const k = Math.max(w0 / W, h0 / H), w = w0 / k, h = h0 / k, x = (W - w) / 2, y = (H - h) * 0.47; this.cut = { k, x, y, w: w0, h: h0, W, H }; if (was.w !== w0 || was.h !== h0 || was.W !== W || was.H !== H) { this.draw(); this.frameUp(); } if (!v || !this.on) return;
    const r = e.getBoundingClientRect(), rim = e.clientLeft, round = Math.max(0, parseFloat(getComputedStyle(e).borderRadius) - rim) / k;
    v.style.transform = `translate(${(r.left + rim - x * k).toFixed(2)}px,${(r.top + rim - y * k).toFixed(2)}px) scale(${k.toFixed(5)})`; v.style.clipPath = `inset(${y.toFixed(1)}px ${(W - w - x).toFixed(1)}px ${(H - h - y).toFixed(1)}px ${x.toFixed(1)}px round ${round.toFixed(1)}px)`;
  }
  private draw(): void {
    const { k, x, y, w, h, W, H } = this.cut, c = this.paper; if (!this.sketch || !this.at || !k) return; const p = Math.min(2, devicePixelRatio || 1); c.width = Math.round(w * p); c.height = Math.round(h * p);
    this.sketch.draw(c.getContext('2d', { alpha: false })!, c.width, c.height, ((H / 2) * k * p) / Math.tan((this.fov() * Math.PI) / 360), (W / 2 - x) * k * p, (H / 2 - y) * k * p, this.at, this.night);
  }

  /** The window opens until it is the whole screen. Calls back when it is out of the way, and says whether it was seen to open. */
  open(done: (seen: boolean) => void): void {
    const v = this.view; if (this.opening) return; const end = () => { clearTimeout(this.opening); this.opening = 0; removeEventListener('resize', end); if (v) for (const p of ['z-index', 'pointer-events', 'transform-origin', 'opacity', 'transition', 'transform', 'clip-path']) v.style.removeProperty(p); this.on = this.live = false; done(seen); }; let seen = false;
    if (!v || !this.on || !this.live || reducedMotion()) { end(); return; }
    v.style.transition = `transform ${OPENING}ms cubic-bezier(.5,0,.1,1), clip-path ${OPENING}ms cubic-bezier(.5,0,.1,1)`; v.style.transform = 'none'; v.style.clipPath = 'inset(0px 0px 0px 0px round 0px)'; seen = true; this.opening = window.setTimeout(end, OPENING + 40); addEventListener('resize', end); // (a window of another size has nothing to open to)
  }
}
