/** The running application: owns the loop and implements everything the HUD can ask for. */
import { easy } from '../shared/easy.ts';
import type { Mood, SeasonId, WeatherKind } from '../shared/env.ts';
import type { HoldKey, HudState, MoveMode, Place, QualityId, RtFeature, SimApi, Stand } from '../ui/api.ts';
import type { Engine } from './engine.ts';
import { Crowding, MOST } from './crowding.ts';
import { Director } from './director.ts';
import { goOver } from './again.ts';
import { PLACES, shortName, Whereabouts, type Spot } from './places.ts';
import { Player } from './player.ts';
import { Quality, guess } from './quality.ts';
import { Tour } from './tour.ts';
import { fetchCity, World } from './world.ts';
import { createSoundscape, type SoundLike } from './sound.ts';
import { jukebox } from '../audio/jukebox.ts';
import { sceneAhead } from '../render/ahead.ts';
import { standAt } from '../render/late.ts';
import type { Visitor } from '../sim/metro-trains.ts';
import { Pad } from './pad.ts';
import { Driving } from '../drive/driving.ts';
import { Touch } from './touch.ts';
import { K } from '../world/ground.ts';
import { DECK } from '../shared/cn-deck.ts';
import { wayOn } from '../shared/joints.ts';

/** Where the ladder begins on a phone or tablet: at the bottom. The browser does not tell an old phone from a strong tablet, and a picture that gets sharper is nicer than one that stutters. */
const POCKET = 0;

export class Simulation implements SimApi {
  readonly state: HudState; readonly places = PLACES;
  readonly director = new Director(); readonly quality = new Quality(); readonly tour = new Tour();
  world!: World; player!: Player; where!: Whereabouts; /** At the wheel of a car, or on a bike. */ drive!: Driving;
  /** Rendered frames since the world became visible. */ frames = 0;
  /** Set for tests: keep the internal resolution where it is. */ fixedScale = 0;
  hud: { frame(): void } | null = null;
  readonly touch: Touch; readonly pad = new Pad(() => { this.touch.away(); void this.sound?.resume(); });
  private sound: SoundLike | null = null;
  private readonly listeners: (() => void)[] = [];
  private last = 0; private before: { x: number; y: number; z: number; yaw: number; pitch: number } | null = null;
  private cpu = 0; private fps = 60; /** Factor on the distances of all levels of detail, on its way to the one the quality asks for. */ private lod = 1;

  /** `mapData` may be on its way already: the start screen draws its plan from it. */
  constructor(readonly engine: Engine, private readonly canvas: HTMLCanvasElement, readonly mapData = fetchCity()) {
    this.touch = new Touch(canvas, () => void this.sound?.resume()); // a call or another app may have silenced it
    this.state = {
      env: this.director.env, weather: this.director.weather, autoWeather: true, clockRate: 20, mode: 'walk', x: PLACES[0]!.x, y: 0, z: PLACES[0]!.z, yaw: PLACES[0]!.yaw, street: '', nearby: '', prompt: '', quality: 'auto', level: 'balanced',
      rt: { reflections: true, shadows: true, gi: true, volumetrics: true }, fps: 0, gpuMs: 0, cpuMs: 0, renderW: 0, renderH: 0, counts: { people: 0, vehicles: 0, triangles: 0, drawCalls: 0 }, crowd: { auto: true, people: 1, vehicles: 1, most: MOST },
      loading: 0, loadingLabel: 'Reading the map', ready: false, locked: false, drag: false, touch: this.touch, pad: this.pad, muted: false, volume: 0.7, photo: false, drive: null,
    };
    let ever = false; const drag = (on: boolean) => { this.state.drag = on; if (this.player) this.player.drag = on; };
    document.addEventListener('pointerlockchange', () => { this.state.locked = document.pointerLockElement === canvas; if (this.state.locked) { ever = true; drag(false); } });
    document.addEventListener('pointerlockerror', () => { if (!ever) drag(true); }); // right after Esc a browser only wants a pause; but if it never worked, it never will
    try { const v = Number(localStorage.getItem('to.volume')); if (v > 0 && v <= 1) this.state.volume = v; const q = localStorage.getItem('to.quality') as QualityId | null; if (q && ['auto', 'performance', 'balanced', 'ultra'].includes(q)) { this.state.quality = q; this.quality.set(q); } } catch { /* private window */ }
    if (easy()) { this.crowding.begin(0.5); this.state.rt.gi = this.state.rt.reflections = false; } const many = /^(auto|own)@([\d.]+),([\d.]+)$/.exec(this.recall('to.crowd') ?? ''); if (many?.[1] === 'auto') this.crowding.begin(Number(many[2])); else if (many) { this.crowding.set('people', Number(many[2])); this.crowding.set('vehicles', Number(many[3])); } this.crowded();
    // where the ladder of picture settings begins: what held last time in a window of this size, or a guess by the graphics chip
    // (a much lower one may only mean that the machine was busy that day: then it is measured anew behind the loading screen)
    const rung = /^(\d+)@(\d+)$/.exec(this.recall('to.level') ?? ''), here = this.windowPixels(), hope = Math.min(this.touch.on ? POCKET : 4, guess(engine.chip.vendor, engine.chip.kind, this.touch.on)); this.known = !!rung && Math.abs(Math.log(Number(rung[2]) / here)) < 0.25 && Number(rung[1]) >= hope - 2;
    this.quality.window = here; this.quality.begin(this.known ? Number(rung![1]) : hope); this.proven = this.known ? Number(rung![1]) : -1;
    engine.setPixels(this.quality.canvas);
  }
  /** The ladder began where it held last time. */ private known = false; private proven = -1;
  private windowPixels(): number { return innerWidth * innerHeight * devicePixelRatio ** 2; }
  private recall(key: string): string | null { try { return localStorage.getItem(key); } catch { return null; /* private window */ } }

  async load(start: Spot, onProgress?: (f: number, label: string) => void): Promise<void> {
    { const q = this.wish ?? start; standAt(q.x, q.z, q.y ?? (q.deck ? 300 : 0)); }
    this.world = await World.load(this.engine, this.mapData, (f, label) => { this.state.loading = Math.min(0.99, f); this.state.loadingLabel = label; onProgress?.(f, label); });
    const w = this.world; this.player = new Player(this.canvas, w.lift, this.touch, this.pad); w.lift.cut = () => w.renderer.cut(); if (w.tower) w.tower.cut = w.lift.cut;
    this.drive = new Driving({ collider: w.collider, docked: w.docked, interior: w.interior, finest: w.finest, sim: w.sim, cut: (k) => w.renderer.cut(k), loose: w.knocked }, this.player);
    this.where = new Whereabouts(w.streets, w.buildings, w.plans.filter((q) => q.name).map(({ name, x, z }) => ({ name, x, z, r: 35 })));
    { const p = this.player, at = { x: 0, y: 0, z: 0, yaw: 0 }; w.carry = (dt) => { if (!p.carry(dt)) return null; p.apply(this.engine.camera); const c = this.engine.camera.getPosition(); at.x = c.x; at.y = c.y; at.z = c.z; at.yaw = p.yaw; return at; };
      const who: Visitor = { get x() { return p.x; }, get z() { return p.z; }, get feet() { return p.feet; }, get aboard() { return p.aboard; }, put: (x, y, z) => { p.set(x, y, z); w.renderer.cut(0.4); }, nudge: (x, z) => p.nudge(x, z) }; if (w.metro) w.metro.who = () => (p.mode === 'walk' ? who : null); }
    this.arrive(this.wish ?? start); await w.objects.stock(this.player.x, this.player.z); this.sound = createSoundscape(); this.sound?.setVolume(this.state.volume);
    const app = this.engine.app; (this.engine.device.gpuProfiler as { enabled: boolean }).enabled = true;
    // one step of the world decides what there is to draw; then everything waits until the programs for it are compiled
    { const p = this.player, cam = this.engine.camera; p.apply(cam); const c = cam.getPosition(); w.sim?.dose(...this.crowding.dose, false); await w.people(this.director.env, { x: c.x, y: c.y, z: c.z, yaw: p.yaw, pitch: p.pitch, walking: p.mode === 'walk' }); }
    let waiting = true; app.on('update', (dt: number) => { if (waiting && this.frames) this.hud?.frame(); else this.frame(dt); });
    app.autoRender = false; const first = new Promise<void>((done) => { app.once('frameend', () => done()); }); app.start(); await first; await Promise.all([sceneAhead(app, this.engine.camera.camera!, (f) => { this.state.loading = 0.93 + 0.06 * f; }), this.engine.compiled()]);
    app.autoRender = true; await new Promise<void>((done) => { app.once('frameend', () => done()); }); waiting = false; this.frames = 0;
    // give clouds and exposure a moment to settle before anybody sees them, and on a first visit the picture settings too
    await new Promise<void>((done) => { const wait = () => (this.frames > (this.known || this.fixedScale || easy() ? 11 : 36) && !this.world.metro?.busy ? done() : requestAnimationFrame(wait)); wait(); });
    await this.steady();
    if (this.world.sim) this.world.sim.onChange = () => this.world.renderer.cut(0.5);
    this.world.late.reveal(); this.state.loading = 1; this.state.ready = true; this.changed(); void this.world.openStairs();
  }

  /** Whoever enters must be able to walk at once. The graphics chip is still busy after the page itself is done, with programs and pictures, and then a picture takes a second: so this waits until some have come one after the other as they should, though never long. */
  private async steady(): Promise<void> {
    await (this.engine.device as unknown as { wgpu: GPUDevice }).wgpu.queue.onSubmittedWorkDone(); const end = performance.now() + (easy() ? 900 : 4000);
    await new Promise<void>((done) => { let last = performance.now(), best = Infinity, even = 0; const next = () => { const t = performance.now(), took = t - last; last = t; best = Math.min(best, took); even = took < Math.max(50, best * 2) ? even + 1 : 0; if (even > 9 || t > end) done(); else requestAnimationFrame(next); }; requestAnimationFrame(next); });
  }

  // --- the loop -----------------------------------------------------------------------------------------------------
  private frame(raw: number): void {
    const t0 = performance.now(), now = this.engine.stamp() || t0, interval = this.last ? now - this.last : 16.7; this.last = now; const s = this.state, w = this.world, p = this.player, cam = this.engine.camera, dt = Math.min(raw, 0.1), live = s.photo ? 0 : dt;
    if (live) this.director.update(live);
    p.frozen = s.photo; this.hands(p); p.update(dt); const D = this.drive; if (live) D.update(live, this.director.env); /* (in photo mode everything stands still) */ let yaw = p.yaw, pitch = p.pitch;
    if (p.mode === 'tour') { if (this.tour.update(live)) w.renderer.cut(0.7); this.tour.apply(cam); yaw = this.tour.yaw; pitch = this.tour.pitch; } else p.apply(cam); D.apply(cam, dt);
    const c = cam.getPosition(), env = this.director.env, prof = this.engine.device.gpuProfiler as unknown as { _frameTime?: number };
    if (!this.fixedScale) { this.quality.window = this.windowPixels(); if (this.quality.update(prof._frameTime ?? 0, interval, dt, this.cpu)) { this.engine.setDivisor(this.quality.divisor); this.engine.setPixels(this.quality.canvas); } w.renderer.scale = this.quality.scale; w.renderer.base = this.quality.pixels; w.renderer.output = this.quality.output;
      if (this.quality.id === 'auto' && this.quality.proven >= 0 && this.quality.proven !== this.proven) { this.proven = this.quality.proven; this.save('to.level', `${this.proven}@${Math.round(this.quality.window)}`); }
    }
    if (live) this.crowds(dt, interval);
    const tower = w.tower; if (tower) { tower.update(live, env.time, p, c, this.touch.on, w.renderer.planes); p.deed = tower.deed; }
    w.lift.update(live, env, p, this.touch.on); p.deed = w.lift.deed ?? tower?.deed ?? null; const own = D.own, way = !p.deed && (own || p.mode === 'walk') && !s.photo && p.feet > -0.6 ? wayOn(p.x, p.z, own?.yaw ?? p.yaw) : null; if (way) p.deed = () => goOver(this, way.joint.to, { ...PLACES[0]!, x: way.x, z: way.z, yaw: own?.yaw ?? p.yaw, pitch: own ? 0 : p.pitch, car: D.ridden ?? undefined }); if (p.mode === 'walk') { p.apply(cam); D.apply(cam, 0); yaw = p.yaw; pitch = p.pitch; }
    if (p.mode === 'walk' && live) { D.look(live); p.deedAs = way ? 'way' : 'lift'; if (!p.deed && D.deed && (D.prompt || !this.touch.on)) { /* (the jump button of a phone only becomes another one where the screen says so) */ p.deed = D.deed; p.deedAs = D.near!; } }
    w.update(env, live, { x: c.x, y: c.y, z: c.z, yaw, pitch, walking: p.mode === 'walk' && !s.photo, driving: D.on }, (this.lod += Math.abs(this.quality.lod - this.lod) < 0.004 ? this.quality.lod - this.lod : (this.quality.lod - this.lod) * Math.min(1, dt * 0.8))); standAt(c.x, c.z, c.y); w.late.update(dt);

    // what the HUD shows
    s.weather = this.director.weather; s.autoWeather = this.director.auto; s.clockRate = this.director.clockRate; s.mode = p.mode; s.x = c.x; s.y = p.mode === 'walk' ? p.y : c.y; s.z = c.z; s.yaw = yaw;
    this.where.update(c.x, c.z, dt); s.street = this.where.street; s.nearby = this.where.nearby; if (w.collider.sky && (D.on || p.mode === 'walk')) { const y = D.own?.y ?? p.feet; if (w.collider.sky.up(p.x, p.z, y) && Math.abs(y) > 1.5) [s.street, s.nearby] = [shortName(w.collider.sky.name(p.x, p.z, y)) || 'Gardiner ramp', '']; } const deep = w.metro?.text(); if (deep) [s.street, s.nearby] = deep; s.prompt = w.lift.prompt || tower?.prompt || (way ? `${way.joint.on}: ${this.touch.on ? 'touch the button' : 'press E'}` : '') || (p.mode === 'walk' ? D.prompt : ''); s.drive = D.on ? D.dash : null; if (w.interior && D.on) { w.interior.night = env.night; w.interior.street = s.street; } if (w.lift.name) [s.street, s.nearby] = ['', w.lift.name]; if (tower?.name) { s.nearby = tower.name; if (tower.zone === 'top') s.street = ''; }
    this.fps += (1000 / Math.max(1, interval) - this.fps) * 0.05; s.fps = this.fps; s.gpuMs = this.quality.gpuMs; s.level = this.quality.level; [s.renderW, s.renderH] = w.renderer.renderSize; const k = w.counts(); s.counts.people = k.people; s.counts.vehicles = k.vehicles; s.counts.triangles = k.triangles; s.counts.drawCalls = k.draws;
    this.sound?.update(dt, w, { x: c.x, y: c.y, z: c.z, yaw, speed: D.on ? (D.dash.bike ? D.dash.kmh / 3.6 : 0) : p.speed, dist: p.dist, mode: p.mode, running: p.running, airborne: p.airborne, footing: p.footing, drive: D.on || D.knocks.length ? D.dash : null }, env, s.photo); if (D.knocks.length > 6) D.knocks.length = 0; // (without sound nobody takes them away)
    if (this.walked) { jukebox.play(D.on ? 'cruise' : p.mode === 'walk' ? 'stroll' : 'theme'); jukebox.yield(this.sound?.party ?? 0); }
    this.hud?.frame(); this.frames++; const ms = performance.now() - t0; this.cpu += (ms - this.cpu) * 0.05; s.cpuMs = this.cpu;
  }

  /** The buttons of a controller that belong to the walker; all others are menus and belong to the HUD. And what the hands feel. */
  private hands(p: Player): void {
    const c = this.pad; c.poll(); if (!c.on) return; if (c.fresh.length) void this.sound?.resume();
    if (!c.menu && !this.state.photo) { if (c.fresh.includes('south')) p.hold('Space', true); if (c.fresh.includes('west') && !p.act() && p.mode === 'drive') p.hold('KeyE', true); } if (c.freed.includes('south')) p.hold('Space', false);
    if (p.thud > 2) c.rumble(Math.min(1, (p.thud - 1.6) / 7), 0.25, 70 + p.thud * 14); else if (p.hauledUp) c.rumble(0.12, 0.3, 80); else if (p.tremble) c.rumble(0, 0.28 * p.tremble, 220); p.thud = 0; p.hauledUp = false;
  }

  // --- things the HUD can ask for -----------------------------------------------------------------------------------
  private changed(): void { for (const f of this.listeners) f(); }
  on(_: 'change', cb: () => void): void { this.listeners.push(cb); }
  /** Somebody is in the city, and the music goes by what they do there. */ private walked = false;
  enter(): void {
    if (!this.walked && this.state.ready) { this.walked = true; jukebox.cue('arrive'); jukebox.outside(); }
    void this.sound?.resume(); this.canvas.focus();
    if (this.player?.mode !== 'tour' && !this.touch.on && !this.pad.on && !this.state.drag && matchMedia('(any-pointer: fine)').matches) { if (!this.canvas.requestPointerLock) { this.state.drag = true; if (this.player) this.player.drag = true; return; } void Promise.resolve(this.canvas.requestPointerLock()).catch(() => { /* the browser wants a pause after Esc; the next click works */ }); }
  }
  setHour(h: number): void {
    const d = Math.abs(((h - this.director.env.hour + 36) % 24) - 12), r = this.world?.renderer; if (d > 0.7) r?.cut(); else r?.hurry(); // a leap is a cut, a dragged sun is not
    this.director.setHour(h); this.changed();
  }
  setClockRate(r: number): void { this.director.clockRate = Math.max(0, r); this.changed(); }
  setWeather(k: WeatherKind | 'auto'): void { this.director.setWeather(k); this.changed(); }
  setSeason(s: SeasonId): void { if (s !== this.director.env.season) { this.world?.renderer.cut(0.6); this.director.setSeason(s); this.director.anyDay(); } this.changed(); }
  setMood(m: Mood | 'auto'): void { this.world?.renderer.cut(0.6); this.director.setMood(m); this.changed(); }
  setMode(m: MoveMode): void {
    const p = this.player; if (!p || m === p.mode || m === 'drive') return; const got = this.drive.on ? this.drive.eject() : null; /* where somebody stands who has just got out */ if (got) this.world.renderer.cut();
    if (m === 'tour') { this.before = p.mode === 'walk' ? { x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch } : got ? { ...got, yaw: p.yaw, pitch: 0 } : null; { const d = this.deep(); if (d && this.before) this.before = { ...this.before, ...d, y: d.level! }; } p.setMode('tour'); this.tour.start(); if (document.pointerLockElement) document.exitPointerLock(); this.world.renderer.cut(); }
    else if (p.mode === 'tour') {
      if (m === 'walk') { const b = this.before; this.world.tower?.arrive(b && this.world.tower.hosts(b.x, b.y, b.z) ? b : null); p.setMode('walk'); if (b) p.teleport(b.x, b.z, b.yaw, b.pitch, b.y); else p.teleport(this.tour.x, this.tour.z, this.tour.yaw); this.world.renderer.cut(); }
      else { const t = this.tour; p.setMode('fly'); p.place(t.x, t.y, t.z, t.yaw, t.pitch); }
    } else if (m === 'fly' && this.deep()) { const h = this.world.heightAt(p.x, p.z); p.setMode('fly'); p.place(p.x, Math.max(9, h + 3), p.z, p.yaw, Math.min(0, p.pitch)); this.world.renderer.cut(); } // from the subway one comes up over the roofs
    else { if (got) p.set(got.x, got.y, got.z); if (got || m === 'fly') p.lift(); else if (this.world.tower?.hosts(p.x, p.y - 1, p.z)) this.world.tower.arrive({ x: p.x, y: p.y - 1, z: p.z }); /* somebody flew in there */ p.setMode(m); }
    this.changed();
  }
  hold(key: HoldKey, on: boolean): void { this.player?.hold(key, on); }
  setQuality(q: QualityId): void { this.world?.renderer.cut(); this.state.quality = q; this.quality.set(q); this.engine.setDivisor(this.quality.divisor); this.engine.setPixels(this.quality.canvas); this.save('to.quality', q); this.changed(); }
  setRt(f: RtFeature, on: boolean): void { this.state.rt[f] = on; if (this.world) this.world.renderer.rt[f] = on; this.changed(); }
  setVolume(v: number): void { this.state.volume = Math.min(1, Math.max(0, v)); if (v > 0) this.state.muted = false; this.sound?.setVolume(this.state.muted ? 0 : this.state.volume); jukebox.level(this.state.volume, this.state.muted); this.save('to.volume', String(this.state.volume)); this.changed(); }
  toggleMute(): void { this.state.muted = !this.state.muted; jukebox.level(this.state.volume, this.state.muted); this.sound?.setVolume(this.state.muted ? 0 : this.state.volume); this.changed(); }
  goTo(id: string): void { const q = PLACES.find((x) => x.id === id); if (!q || !this.player) return; this.drive.eject(); if (this.player.mode === 'tour') this.player.setMode('walk'); this.arrive(q); this.world.renderer.cut(); this.changed(); }
  /** Chosen on the start screen while the city was still being built. */ private wish: Stand | null = null;
  travel(q: Stand): void { if (!this.player) { this.wish = q; standAt(q.x, q.z, q.y ?? (q.deck ? 300 : 0)); return; } this.drive.eject(); if (this.player.mode === 'tour') this.player.setMode('walk'); this.arrive(q); if (q.car) this.drive.resume(q.car); this.world.renderer.cut(); this.changed(); }
  cross(area: string, place?: Place): void { goOver(this, area, place, place?.id); }
  /** Metres of free view from a spot before something solid stands in the way, up to 24. */
  ahead(x: number, z: number, yaw: number): number { const c = this.world?.collider, hx = -Math.sin(yaw), hz = -Math.cos(yaw); if (c) for (let t = 1; t < 24; t += 0.5) if (c.blocked(x + hx * t, z + hz * t, 0.1)) return t; return 24; }
  stands(x: number, z: number): boolean { const c = this.world?.collider; if (!c) return true; const k = c.surface(x, z); return k !== K.Road && k !== K.Track && k !== K.Pool && c.ground(x, z) > -1 && !c.blocked(x, z, 0.45); }
  /** Whoever is in the subway: where to put them when they come again. */
  deep(): Partial<Spot> | null { const p = this.player, m = this.world?.metro, w = p?.mode === 'walk' && p.feet < -0.6 ? m?.who?.() : null; return w && m!.inside(p.x, p.feet + 1.6, p.z) ? m!.again(w, p.yaw, p.pitch) : null; }
  /** `deck`: on their feet up in the CN Tower, see tower.ts. `level`: height of a floor in the subway; an id such as metro.queen.1 is one of its platforms, see app/metro.ts. */
  arrive(q: Stand & { deck?: boolean; level?: number; id?: string }): void { const p = this.player; if (q.fair) { this.director.fairDay(); this.world.renderer.cut(0.6); } if (q.id?.startsWith('metro.')) q = this.world.metro?.spot(q.id) ?? q; this.world.tower?.arrive(q.deck ? { x: q.x, y: q.y ?? DECK, z: q.z } : null); if (q.deck) { p.setMode('walk'); p.teleport(q.x, q.z, q.yaw, q.pitch ?? 0, q.y ?? DECK); } else if (q.y !== undefined) { p.setMode('fly'); p.place(q.x, q.y, q.z, q.yaw, q.pitch ?? 0); } else { p.setMode('walk'); p.teleport(q.x, q.z, q.yaw, q.pitch ?? 0, q.fair ? 0 : q.level); /* (the cars parked there leave with the first frame: no need to look for a free spot) */ } }
  setPhoto(on: boolean): void { this.state.photo = on; this.changed(); }
  capture(): void {
    // the WebGPU canvas is only readable in the same task as the frame that drew it
    this.engine.app.once('frameend', () => this.canvas.toBlob((b) => {
      if (!b) return; const d = new Date(), z = (n: number) => String(n).padStart(2, '0'), name = `montreal-mania-${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.png`;
      const save = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000); };
      // on an iPhone a download ends up among the files; its share sheet can put a picture where the pictures are
      const files = [new File([b], name, { type: 'image/png' })]; if (this.touch.on && /apple/i.test(navigator.vendor) && navigator.canShare?.({ files })) navigator.share({ files }).catch((e: unknown) => { if ((e as DOMException).name !== 'AbortError') save(); }); else save();
    }, 'image/png'));
  }
  /** How many people and vehicles are out, see crowding.ts. */ private readonly crowding = new Crowding(); /** Seconds until a new choice is carried out: a control that is being dragged would exchange everybody ten times. */ private recrowd = 0;
  private crowded(): void { const c = this.crowding, s = this.state.crowd; s.auto = c.auto; s.people = c.level('people'); s.vehicles = c.level('vehicles'); }
  private chosen(): void { this.crowded(); this.recrowd = 0.4; this.save('to.crowd', `${this.crowding.auto ? 'auto' : 'own'}@${this.crowding.level('people')},${this.crowding.level('vehicles')}`); this.changed(); }
  setCrowd(k: 'people' | 'vehicles', share: number): void { this.crowding.set(k, share); this.chosen(); }
  setCrowdAuto(on: boolean): void { this.crowding.auto = on; if (!on) this.crowding.wish.people = this.crowding.wish.vehicles = this.crowding.room; this.chosen(); }
  private crowds(dt: number, interval: number): void {
    const sim = this.world.sim, c = this.crowding, q = this.quality; if (!sim) return;
    if (this.recrowd > 0) { if ((this.recrowd -= dt) <= 0) sim.dose(...c.dose, true); return; }
    if (!this.fixedScale && c.update(dt, this.cpu, interval, q.goal, q.bottom, q.fine)) { sim.dose(...c.dose, false); this.crowded(); this.save('to.crowd', `auto@${c.room},${c.room}`); this.changed(); }
  }
  private save(k: string, v: string): void { try { localStorage.setItem(k, v); } catch { /* private window */ } }
}
