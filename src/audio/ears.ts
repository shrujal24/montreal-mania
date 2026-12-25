/** Listens to the simulated city on behalf of the soundscape: turns the world around you into an AudioFrame, without allocating. */
import type { StreetsFile } from '../shared/city-types.ts';
import { smoothstep, type EnvState } from '../shared/env.ts';
import { ELECTRIC, DIMS, VFLAG, VT, type PedState, type VehicleState } from '../sim/types.ts';
import { isMine, isOwn, looksOf } from '../sim/own.ts';
import { SPARE } from '../sim/spare.ts';
import type { MoveMode } from '../ui/api.ts';
import { K } from '../world/ground.ts';
import type { AudioFrame, AudioVehicle, SirenKind } from './scene.ts';
import { Space, type Around } from './space.ts';
import { guestsAt, SPOT_REACH, type Spot } from './spots.ts';
import { guestsOf, VENUE_REACH, type Venue } from './venues.ts';

/** The parts of the traffic simulation that can be heard. */
export interface Audible { readonly vehicles: VehicleState; readonly peds: PedState; readonly events: { kind: string; x: number; z: number }[]; walkAt(node: number, edge: number): 0 | 1 | 2; /** Doors that stand open for somebody, see sim/entries.ts. */ readonly entries?: Leaves | null }
interface Leaves { readonly n: number; readonly door: ArrayLike<number>; readonly left: ArrayLike<number>; readonly right: ArrayLike<number>; readonly doors: { readonly n: number; readonly x: ArrayLike<number>; readonly z: ArrayLike<number> } }
/** You: position of the eyes, heading, and how you move. */
export interface Walker { x: number; y: number; z: number; yaw: number; speed: number; dist: number; mode: MoveMode; running: boolean; airborne: boolean; footing: 'car' | 'thing' | null }

/** What the ears know of the city's shape. */
export interface Shape { heightAt(x: number, z: number): number }

/** Sounds whose way to you is watched, and how far away a guitar counts. */ const WATCH = 14, MUSIC = 75;
const REACH = 280, /** a siren carries further */ SIREN = 420, SLOTS = 4096, NOTHING: AudioFrame['events'] = [];
/** Types of vehicles by their names, so that fire trucks and supercars sound as soon as there are any. */
const named = (re: RegExp): ReadonlySet<number> => new Set(Object.entries(VT).filter(([k]) => re.test(k)).map(([, v]) => v)), FIRE = named(/fire/i), SPORT = named(/super|exotic/i);
type Crossing = { x: number; z: number; axis: 'ns' | 'ew'; node: number; edge: number };

export class Ears {
  private readonly frame: AudioFrame; private readonly pool: AudioVehicle[] = []; private readonly walking: Crossing[] = [];
  private readonly shore: number[] = []; private readonly crossings: Crossing[] = [];
  /** Clock time at which a vehicle was last seen moving, by hashed id: parked cars are silent, cars at a red light idle. */ private readonly moved = new Float32Array(SLOTS).fill(-1e6);
  private readonly call: { x: number; z: number; extra?: number; kind: SirenKind } = { x: 0, z: 0, kind: 'police' }; private callId = -1; private t = 0; private wait = 0; private px = NaN; private pz = 0;
  private readonly space: Space | null; private readonly around: Around = { closed: 0, deep: 0, roof: 0, walls: [99, 99, 99, 99] };
  /** Detour of every sound around corners by id, as last seen; whose turn it is; doors nearby. */ private readonly extra = new Map<number, number>(); private readonly watch: number[] = []; private turn = 0; private due = 0; private readonly doors: Venue[] = []; private readonly heard: AudioFrame['events'] = []; private readonly close: Spot[] = []; private readonly player = { x: 0, z: 0, extra: 0 };

  /** `kindAt` is GroundData.kindAt. */
  constructor(streets: StreetsFile, private readonly kindAt: (x: number, z: number) => number, private readonly venues: readonly Venue[] = [], shape?: Shape, private readonly spots: readonly Spot[] = []) {
    this.space = shape ? new Space(shape.heightAt, streets.decks) : null;
    // (all of them: with a gap in the shore half of the west end lay in the lake)
    for (const p of streets.lake) for (const r of [p.outer, ...(p.holes ?? [])]) for (let i = 0; i < r.length; i += 2) {
      const j = (i + 2) % r.length, x0 = r[i]!, z0 = r[i + 1]!, x1 = r[j]!, z1 = r[j + 1]!; this.shore.push(x0, z0, x1, z1);
    }
    for (const e of streets.walkEdges) { // about half of the signals speak
      if (e.kind !== 1 || e.node === undefined || e.node < 0 || e.edge === undefined || (e.node * 0.61803) % 1 > 0.55) continue;
      const a = streets.walkNodes[e.a]!, b = streets.walkNodes[e.b]!; this.crossings.push({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, axis: Math.abs(a.x - b.x) > Math.abs(a.z - b.z) ? 'ew' : 'ns', node: e.node, edge: e.edge });
    }
    this.frame = { x: 0, z: 0, yaw: 0, speed: 0, mode: 'walk', surface: 'concrete', env: null as unknown as EnvState, crowd: 0, lake: 0, shore: 1e4, vehicles: [], events: NOTHING, y: 1.7, dist: 0, running: false, airborne: false, crossings: this.walking, venues: this.doors, spots: this.close, ...(this.space ? { around: this.around } : {}), frozen: false };
  }

  /** `more`: what else was heard in this frame, such as somebody coughing. */
  hear(dt: number, me: Walker, env: EnvState, city: Audible | null, frozen = false, more: AudioFrame['events'] = NOTHING): AudioFrame {
    const f = this.frame; f.x = me.x; f.y = me.y; f.z = me.z; f.yaw = me.yaw; f.mode = me.mode; f.env = env; f.dist = me.dist; f.running = me.running; f.airborne = me.airborne; f.frozen = frozen; f.events = this.events(city?.events ?? NOTHING, frozen ? NOTHING : more, city); this.t += dt;
    // on the tour the camera moves by itself
    const own = dt > 0 ? Math.hypot(me.x - this.px, me.z - this.pz) / dt : 0; f.speed = me.mode === 'tour' ? (own < 90 ? own : 0) : me.speed; this.px = me.x; this.pz = me.z;
    this.traffic(city?.vehicles ?? null); this.corners(dt); if (city?.entries) this.leaves(city.entries);
    if ((this.wait -= dt) <= 0) { this.wait = 0.2; this.space?.look(me.x, me.y, me.z, this.around); f.surface = me.footing === 'car' ? 'metal' : me.footing ? 'wood' : this.surface(me.x, me.z, env.snowCover); f.lake = this.water(me.x, me.z); this.people(city, dt); this.signals(city); }
    return f;
  }

  /** Sounds behind a corner: every quarter of a second the ones that matter are chosen, and every sixtieth one of them is looked at. */
  private corners(dt: number): void {
    const f = this.frame, v = f.vehicles, w = this.watch, s = this.space; if (!s) return;
    if ((this.due -= dt) <= 0) {
      this.due = 0.25; w.length = 0; const rank = (q: AudioVehicle) => (q.id === this.callId ? 1e9 : (q.kind === 'car' ? 1 : 6) / ((q.x - f.x) ** 2 + (q.z - f.z) ** 2 + 20)), list = v.length > WATCH ? v.slice().sort((a, b) => rank(b) - rank(a)) : v; for (let i = 0; i < list.length && i < WATCH; i++) w.push(list[i]!.id!); if (this.extra.size > 600) this.extra.clear();
      this.doors.length = 0; for (const q of this.venues) { const far = q.kind === 'roof' ? VENUE_REACH.roof : VENUE_REACH.street; if (Math.abs(q.x - f.x) < far && Math.abs(q.z - f.z) < far) { q.extra = this.way(q.x, (q.y ?? 0) + 1.6, q.z); this.doors.push(q); } }
      this.places();
    }
    for (let k = Math.max(1, Math.round(dt * 60)); k > 0 && w.length; k--) { const id = w[(this.turn = (this.turn + 1) % w.length)]!; for (const q of v) if (q.id === id) { this.extra.set(id, this.way(q.x, q.y!, q.z)); break; } }
    for (const q of v) q.extra = this.extra.get(q.id!) ?? 1; if (f.siren) this.call.extra = this.extra.get(this.callId) ?? 1;
  }
  /** How far the doors of clubs and bars nearby stand open: the music comes out with whoever goes in. */
  private leaves(e: Leaves): void {
    for (const q of this.doors) { if (q.kind === 'roof' || q.kind === 'patio') continue; if (q.door === undefined) { let best = 2.2; q.door = -1; for (let d = 0; d < e.doors.n; d++) { const r = Math.hypot(e.doors.x[d]! - q.x, e.doors.z[d]! - q.z); if (r < best) { best = r; q.door = d; } } } if (q.door < 0) continue; q.ajar = 0; for (let k = 0; k < e.n; k++) if (e.door[k] === q.door) q.ajar = Math.min(1, e.left[k]! + e.right[k]!); }
  }
  /** The nearest spot of each kind that can be heard at all; of the sites the two nearest, because not all of them are at work. */
  private places(): void {
    const f = this.frame, near = this.close; near.length = 0; const far = (p: Spot): number => Math.hypot(p.x - f.x, p.z - f.z);
    for (const p of this.spots) { const d = far(p); if (d > SPOT_REACH[p.kind]) continue; let n = 0, last = -1; near.forEach((q, i) => { if (q.kind === p.kind) { n++; if (last < 0 || far(q) > far(near[last]!)) last = i; } }); if (n < (p.kind === 'site' ? 4 : 1)) near.push(p); else if (d < far(near[last]!)) near[last] = p; }
    near.sort((a, b) => far(a) - far(b)); for (const p of near) p.extra = this.way(p.x, p.y, p.z);
  }
  private way(x: number, y: number, z: number): number { const f = this.frame; return this.space?.detour(f.x, f.y!, f.z, x, y, z) ?? 0; }
  private events(list: AudioFrame['events'], more: AudioFrame['events'], city: Audible | null): AudioFrame['events'] {
    if (!list.length && !more.length) return NOTHING; const h = this.heard, f = this.frame; h.length = 0;
    const add = (e: AudioFrame['events'][number], reach: number): void => { if (Math.hypot(e.x - f.x, e.z - f.z) > reach) return; const near = h.find((q) => Math.abs(q.x - e.x) + Math.abs(q.z - e.z) < 6); h.push({ kind: e.kind === 'bell' && this.train(city?.vehicles, e.x, e.z) ? 'trainbell' : e.kind, x: e.x, z: e.z, extra: near ? near.extra! : this.way(e.x, 1.5, e.z), ...(e.voice === undefined ? {} : { voice: e.voice }) }); }; // (a flock takes off from one place)
    for (const e of list) add(e, 420); for (const e of more) add(e, 14); return h;
  }
  /** Is it a train that rings there, and not a streetcar? */
  private train(s: VehicleState | undefined, x: number, z: number): boolean { if (s) for (let i = 0; i < s.count; i++) { const t = s.type[i]!; if ((t === VT.Loco || t === VT.Coach || (t >= VT.CabCar && t <= VT.AirportMid)) && Math.hypot(s.x[i]! - x, s.z[i]! - z) < 16) return true; } return false; }

  private surface(x: number, z: number, snow: number): AudioFrame['surface'] {
    const k = this.kindAt(x, z), road = k === K.Road || k === K.Lot || k === K.Ballast; // ploughs keep the carriageway clear for longer
    if (snow > (k === K.Grass ? 0.2 : road ? 0.8 : 0.42)) return 'snow'; return k === K.Ballast ? 'gravel' : road ? 'asphalt' : k === K.Grass || k === K.Sand ? 'grass' : k === K.Board ? 'wood' : k === K.Plaza || k === K.Quay ? 'stone' : 'concrete';
  }
  private water(x: number, z: number): number {
    const s = this.shore; let best = 1e9, inside = false;
    for (let i = 0; i < s.length; i += 4) { const x0 = s[i]!, z0 = s[i + 1]!, x1 = s[i + 2]!, z1 = s[i + 3]!, ex = x1 - x0, ez = z1 - z0, t = Math.max(0, Math.min(1, ((x - x0) * ex + (z - z0) * ez) / (ex * ex + ez * ez || 1))); best = Math.min(best, (x0 + t * ex - x) ** 2 + (z0 + t * ez - z) ** 2); if (z0 > z !== z1 > z && x < (ex * (z - z0)) / ez + x0) inside = !inside; }
    const d = inside ? 0 : Math.sqrt(best); this.frame.shore = d; return 1 - smoothstep(10, 170, d);
  }
  private people(city: Audible | null, dt: number): void {
    const p = city?.peds, f = this.frame; let n = 0, song = -1, near = MUSIC; if (p) for (let i = 0; i < p.count; i++) { const d = Math.hypot(p.x[i]! - f.x, p.z[i]! - f.z); if (d < 34) n += 1 - d / 34; if (d < near && p.action[i] === SPARE.Guitar) { near = d; song = i; } }
    if (song < 0) f.guitar = null; else { const q = this.player; q.x = p!.x[song]!; q.z = p!.z[song]!; q.extra = this.way(q.x, 1.2, q.z); f.guitar = q; }
    for (const q of this.close) if (q.kind === 'patio') { const d = Math.hypot(q.x - f.x, q.z - f.z); if (d < 26) n += Math.min(9, 0.22 * guestsAt(q, f.env)) * (1 - d / 26); } // (guests at tables are not among the walkers)
    f.terrace = 0; for (const q of this.doors) if (q.kind === 'roof') { const d = Math.hypot(q.x - f.x, q.z - f.z), up = Math.abs(f.y! - q.y! - 1.7), here = (1 - smoothstep(q.size!, 1.6 * q.size! + 4, d)) * (1 - smoothstep(2.5, 6, up)); if (here > 0) { const g = guestsOf(q, f.env); n += Math.min(16, 0.4 * g * q.seats!) * here; if (g > 0) f.terrace = Math.max(f.terrace, here); } }
    f.crowd += (1 - Math.exp(-n / 9) - f.crowd) * Math.min(1, 0.35 + dt);
  }
  private signals(city: Audible | null): void { const f = this.frame, w = this.walking; w.length = 0; if (city) for (const c of this.crossings) if (Math.abs(c.x - f.x) < 60 && Math.abs(c.z - f.z) < 60 && city.walkAt(c.node, c.edge) === 2) w.push(c); }

  private traffic(s: VehicleState | null): void {
    const f = this.frame, out = f.vehicles; f.siren = null; let near = SIREN, n = 0, best = 0, bx = 0, bz = 0, by = 0, bv = 0;
    const put = (kind: AudioVehicle['kind'], id: number, x: number, y: number, z: number, speed: number) => { const v = (this.pool[n] ??= { x: 0, z: 0, speed: 0, kind: 'car', id: 0, y: 0 }); v.kind = kind; v.id = id; v.x = x; v.y = y + 0.6; v.z = z; v.speed = speed; out[n++] = v; };
    /** Nearest point of a long vehicle, looking at one of its sections. */
    const along = (i: number) => { const st = s!, half = DIMS[st.type[i]!]!.length / 2, a = -Math.sin(st.yaw[i]!), b = -Math.cos(st.yaw[i]!), t = Math.max(-half, Math.min(half, (f.x - st.x[i]!) * a + (f.z - st.z[i]!) * b)), x = st.x[i]! + a * t, z = st.z[i]! + b * t, q = (x - f.x) ** 2 + (z - f.z) ** 2; if (q < best) { best = q; bx = x; bz = z; by = st.y[i]!; bv = Math.abs(st.speed[i]!); } };
    if (s) {
      let rail = -1; const R2 = REACH * REACH;
      for (let i = 0; i < s.count; i++) {
        const t = s.type[i]!; if (isOwn(s.id[i]!) && (isMine(s.id[i]!) || s.flags[i]! & VFLAG.Empty)) continue; // (what the visitor drives has a voice of its own, drive.ts)
        if (s.flags[i]! & VFLAG.Siren) { const d = Math.hypot(s.x[i]! - f.x, s.z[i]! - f.z); if (d < near) { near = d; this.call.x = s.x[i]!; this.call.z = s.z[i]!; this.callId = s.id[i]!; this.call.kind = FIRE.has(t) ? 'fire' : t === VT.Ambulance ? 'ambulance' : 'police'; f.siren = this.call; } }
        if (t === VT.TramFront) { const id = s.id[i]! >>> 3; best = R2; const from = best; for (along(i); i + 1 < s.count && (s.type[i + 1] === VT.TramMid || s.type[i + 1] === VT.TramRear); ) along(++i); if (best < from) put('streetcar', id, bx, by, bz, bv); continue; }
        if (t === VT.Loco || t === VT.Coach || (t >= VT.CabCar && t <= VT.AirportMid)) { if (rail < 0) rail = i; continue; }
        if (t > VT.Bus && t !== VT.Police && t !== VT.Ambulance && !FIRE.has(t) && !SPORT.has(t) && t !== VT.Chauffeur && t !== VT.TallHatch && t !== VT.Wagon && !(ELECTRIC.has(t) && Math.abs(s.speed[i]!) > 7)) continue; // bicycles, boats and aircraft keep quiet, and electric cars until their tyres are heard
        const id = looksOf(s.id[i]!), v = Math.abs(s.speed[i]!), slot = id % SLOTS; if (v > 0.3) this.moved[slot] = this.t; else if (this.t - this.moved[slot]! > 100) continue;
        const x = s.x[i]!, z = s.z[i]!; if ((x - f.x) ** 2 + (z - f.z) ** 2 < 150 * 150) { put(t === VT.Bus || t === VT.BoxTruck || FIRE.has(t) ? 'bus' : 'car', id, x, s.y[i]!, z, v); if (SPORT.size) out[n - 1]!.sport = SPORT.has(t); }
      }
      if (rail >= 0) { best = R2; for (let i = rail; i < s.count; i++) if (s.type[i] === VT.Loco || s.type[i] === VT.Coach || (s.type[i]! >= VT.CabCar && s.type[i]! <= VT.AirportMid)) along(i); if (best < R2) put('train', 1, bx, by, bz, bv); }
    }
    out.length = n;
  }
}
