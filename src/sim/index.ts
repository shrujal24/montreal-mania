/**
 * The living city: traffic, streetcars, trains and people around the camera.
 * Pure computation: no rendering, no DOM, deterministic for a seed, and no allocation once running.
 */
import { easy } from '../shared/easy.ts';
import type { StreetsFile } from '../shared/city-types.ts';
import { FairDays } from './fairdays.ts';
import { atOnce, inTurns } from '../shared/breathe.ts';
import type { EnvState } from '../shared/env.ts';
import { Buses } from './buses.ts';
import { Ctx } from './ctx.ts';
import { Deliveries } from './deliver.ts';
import { Entries } from './entries.ts';
import { Far } from './far.ts';
import { Fares } from './fares.ts';
import { Flow } from './flow.ts';
import { GreatHall } from './greathall.ts';
import { Platforms } from './platforms.ts';
import { Jams } from './jams.ts';
import { Kerb } from './kerb.ts';
import { Net } from './lanes.ts';
import { Heaps } from './heaps.ts';
import { Nights } from './nights.ts';
import type { Scolding } from './alarm.ts';
import { Owned, type Own } from './own.ts';
import { Parked } from './parked.ts';
import { Takeover } from './takeover.ts';
import { Peds } from './peds.ts';
import { Roadway } from './roadway.ts';
import type { Prebuilt } from './prebuilt.ts';
import { Signals } from './signals.ts';
import { Eateries } from './eateries.ts';
import { Stalls } from './stalls.ts';
import { Traffic } from './traffic.ts';
import { Patrol } from './patrol.ts';
import { Yield } from './yield.ts';
import { Trail } from './trail.ts';
import { Trams, SECTIONS } from './trams.ts';
import { Trains } from './trains.ts';
import { railRoutes, tramRoutes } from './tracks.ts';
import { throughRails } from '../shared/rail.ts';
import { BELOW, LIGHT, SEATED, SEATS, VFLAG, VT, makePedState, makeVehicleState, type PedState, type SimCamera, type SimEvent, type VehicleState } from './types.ts';
import { Mask, hypot, clamp } from './util.ts';
import { Visits, type Stair } from './visits.ts';
import { Walk } from './walk.ts';
import { Wildlife } from './wildlife.ts';
import { RUG } from './spare.ts';
import { Works, type WorksWish } from './works.ts';

export type { PedState, SimCamera, SimEvent, SimEventKind, VehicleState } from './types.ts';
export { ACT, DIMS, LIGHT, PFLAG, VFLAG, VT } from './types.ts';

/** Longest step the models are tuned for; slower frames are split. */
const MAX_STEP = (): number => (easy() ? 1 / 18 : 1 / 30); // (a small computer that draws 25 pictures a second must not work out the city twice for each of them: that made it slower still)

export interface SimOptions { seed: number; maxVehicles: number; maxPeds: number; /** Room for this many times as many of both, for a visitor who wants more (see dose); 1 without it. */ most?: number; /** Outlines of buildings, for people to walk around. */ solid?: readonly number[][]; /** Lanes and footpaths from a worker, see prebuilt.ts; without them they are laid out here. */ made?: Prebuilt | null; /** Works in the street; without it there are none. */ works?: WorksWish | null }
type SimParts = ReturnType<(typeof CitySim)['parts']> extends Generator<unknown, infer R> ? R : never;

export class CitySim {
  readonly vehicles: VehicleState; readonly peds: PedState; /** Hot dog carts, their vendors and customers. */ readonly stalls: Stalls; /** Lines, counters and tables of well-known places to eat. */ readonly eateries: Eateries;
  /** One-shot happenings since the last update. */ readonly events: SimEvent[];
  // parts, public for tests and debugging
  readonly ctx: Ctx; readonly net: Net; readonly sig: Signals; readonly traffic: Traffic; readonly flow: Flow; /** Everybody who drives beyond the streets around the camera. */ readonly far: Far; readonly patrol: Patrol; readonly yields: Yield; readonly trams: Trams; readonly trains: Trains; readonly buses: Buses; readonly jams: Jams; readonly kerb: Kerb | null; readonly loads: Deliveries | null; readonly fares: Fares | null; /** Shop doors that stand open for somebody, and people who go in and out. */ readonly entries: Entries | null; readonly visits: Visits | null; /** People in the hall of the station. */ readonly hall: GreatHall; /** Those who wait for a train behind it. */ readonly platforms: Platforms; /** Lines and crowds outside clubs. */ readonly nights: Nights | null; /** What dogs leave behind. */ readonly heaps: Heaps; readonly parked: Parked; readonly trail: Trail; readonly walk: Walk; readonly folk: Peds; /** Works in the street. */ readonly works: Works | null; readonly wild: Wildlife;
  /** What the visitor drives, and what they left somewhere. */ readonly own: Owned; /** How cars change hands. */ readonly takeover: Takeover;
  private started = false; private refill = true;
  /** The hour the people outside belong to, the hour of the last frame, and for how long the clock has run evenly. */ private crowdHour = -1; private lastHour = -1; private even = 0; /** Called before everybody is exchanged because the clock was moved. */ onChange: (() => void) | null = null; private lastX = 0; private lastZ = 0;
  /** Blankets on the grass (RUG in spare.ts), and whether somebody is on one. */ get rugs(): Float32Array { return this.folk.posts.rugs; } onRug(k: number): boolean { return this.folk.held(this.rugs[k * RUG.size + 5]!, this.rugs[k * RUG.size + 6]!); }
  /** The Exhibition in late August. */ readonly fair: FairDays; private readonly maxVehicles: number; private readonly maxPeds: number; private readonly most: number; private share = 1; /** The hour that the far traffic was last put in order for. */ private farHour = -1;

  /** Its parts take some hundred milliseconds together, so they are put together one after the other. */
  private static *parts(streets: StreetsFile, opts: SimOptions) {
    const { seed, made, most = 1 } = opts, many = Math.ceil(opts.maxVehicles * most), road = made?.road ?? new Mask(0.5); if (!made) for (const p of streets.road) road.fill(p);
    const routes = made?.trams ?? tramRoutes(streets), net = made?.net ?? new Net(streets, road, routes), sig = new Signals(streets, net, seed); yield; const ctx = new Ctx(streets, road); yield;
    const traffic = new Traffic(net, sig, ctx, Math.max(16, many), seed); yield;
    const far = new Far(net, sig, ctx, traffic, seed); yield; const flow = new Flow(net, ctx, traffic, seed, far); far.onBus = (by) => { flow.buses += by; }; yield;
    const trams = new Trams(net, sig, ctx, traffic, routes, Math.min(16, Math.floor((opts.maxVehicles * 0.16) / SECTIONS)), seed); far.dug = traffic.shutTo; trams.far = far; far.table = trams; yield;
    const buses = new Buses(net, ctx, traffic, seed), jams = new Jams(net, ctx, traffic, flow, seed); jams.onLane = (l) => far.call(l); yield; const kerb = made?.bays ? new Kerb(net, ctx, traffic, made.bays, seed) : null; yield; const parked = new Parked(net, ctx, many, seed, made?.bays?.keep, made?.doors); yield;
    const trains = new Trains(streets, ctx, made?.rails ?? railRoutes({ ...streets, rail: throughRails(streets) }), opts.maxVehicles >= 240 ? 8 : 5, seed); yield;
    const walk = made?.walk ?? new Walk(streets, net, sig, opts.solid), works = opts.works ? new Works(opts.works, streets, net, walk, ctx, traffic, parked, opts.solid ?? [], made ?? null) : null; jams.works = works; yield; const folk = new Peds(walk, sig, ctx, traffic, trams, Math.ceil(opts.maxPeds * most), seed, made?.posts); yield;
    const entries = made?.doors ? new Entries(made.doors) : null; if (made?.doors) { traffic.side.learn(streets, made.doors); yield; folk.roadway = new Roadway(walk, traffic, kerb, parked); yield; } const loads = kerb && entries ? new Deliveries(kerb, entries, folk, ctx, seed) : null, fares = kerb ? new Fares(kerb, entries, folk, ctx, seed) : null; yield; const visits = entries ? new Visits(entries, folk, ctx, streets, seed) : null; yield;
    const nights = entries && folk.posts.clubs.length ? new Nights(folk.posts.clubs, entries, folk, ctx, seed) : null; yield;
    const stalls = new Stalls(streets, folk, ctx, seed), eateries = new Eateries(folk, ctx, seed); yield; const hall = new GreatHall(folk, ctx, seed), platforms = new Platforms(folk, ctx, trains, seed); yield;
    const wild = new Wildlife(streets, ctx, opts.solid ?? [], seed, false); yield* wild.lay(streets, opts.solid ?? [], seed); const heaps = new Heaps(folk, made?.doors ?? null, ctx); wild.dogs.heaps = heaps; yield;
    const yields = new Yield(net, ctx, traffic), patrol = new Patrol(net, ctx, traffic, flow, seed); yield;
    return { net, sig, ctx, traffic, far, flow, trams, buses, jams, kerb, parked, trains, walk, works, folk, entries, loads, fares, visits, nights, stalls, eateries, hall, platforms, wild, heaps, yields, patrol, trail: new Trail(streets, net, sig, ctx, traffic, seed) };
  }
  /** The same as `new CitySim`, but lets the browser draw and react in between. */
  static async create(streets: StreetsFile, opts: SimOptions): Promise<CitySim> { return new CitySim(streets, opts, await inTurns(CitySim.parts(streets, opts))); }

  constructor(streets: StreetsFile, opts: SimOptions, parts: SimParts = atOnce(CitySim['parts'](streets, opts))) {
    const { ctx, traffic } = parts; this.maxVehicles = opts.maxVehicles; this.maxPeds = opts.maxPeds; this.most = opts.most ?? 1; this.vehicles = makeVehicleState(Math.ceil(opts.maxVehicles * this.most)); this.peds = makePedState(Math.ceil(opts.maxPeds * this.most) + SEATS + BELOW); parts.folk.room = opts.maxPeds;
    this.net = parts.net; this.sig = parts.sig; this.ctx = ctx; this.events = ctx.events; this.traffic = traffic; this.far = parts.far; this.flow = parts.flow; this.trams = parts.trams; this.buses = parts.buses; this.jams = parts.jams; this.kerb = parts.kerb; this.parked = parts.parked; this.trains = parts.trains; this.walk = parts.walk; this.works = parts.works; this.folk = parts.folk;
    this.entries = parts.entries; this.loads = parts.loads; this.fares = parts.fares; this.visits = parts.visits; this.nights = parts.nights; this.stalls = parts.stalls; this.eateries = parts.eateries; this.hall = parts.hall; this.platforms = parts.platforms; this.wild = parts.wild; this.heaps = parts.heaps; this.yields = parts.yields; this.patrol = parts.patrol; this.trail = parts.trail;
    this.own = new Owned(ctx, parts.parked); traffic.own = this.own; parts.folk.own = this.own; parts.trail.own = this.own;
    this.takeover = new Takeover(traffic, parts.flow, ctx, this.own, parts.folk, parts.parked, parts.kerb);
    traffic.onExit = (v) => { if (traffic.tram[v]! >= 0) this.trams.exit(v); else this.flow.remove(v); };
    ctx.clock = 1000 + (opts.seed % 97) * 7; this.fair = new FairDays(streets, traffic.side, parts.walk);
  }

  /** Light shown to traffic arriving at `node` through `edge`: 0 red, 1 amber, 2 green, 3 green that flashes quickly while the other side still has red. */
  signalAt(node: number, edge: number): 0 | 1 | 2 | 3 { const e = this.sig.endOf(node, edge); return e < 0 ? 2 : this.sig.arrow(e) ? 3 : this.sig.light(e); }
  /** Pedestrian head for crossing `edge` at `node`: 0 don't walk, 1 flashing, 2 walk. */
  walkAt(node: number, edge: number): 0 | 1 | 2 { const e = this.sig.endOf(node, edge); return e < 0 ? 2 : this.sig.walk(e); }
  /** Seconds shown on the pedestrian countdown, 0 when it is dark. */
  countdown(node: number, edge: number): number { const e = this.sig.endOf(node, edge); return e < 0 ? 0 : this.sig.countdown(e); }

  /** Player on foot: traffic brakes, people walk around. Pass far-away coordinates to switch it off. */
  /** Bridges under which the streetcars' wire hangs lower, from extras.json. */
  /** Who stays out of bars and liquor stores, asked before the simulation sends somebody in. */
  get abstains(): ((id: number) => boolean) | null { return this.folk.abstains; } set abstains(ask) { this.folk.abstains = ask; }
  /** People who tell the visitor off for how they drive. */ get scolding(): readonly Scolding[] { return this.folk.alarm.scolding; }
  /** The visitor's car has run into this one. */ offend(id: number): void { const t = this.traffic; for (let v = 0; v < t.hi; v++) if (t.alive[v] && t.id[v] === id) { t.slight(v); return; } }
  lowWires(low: readonly (readonly number[])[]): void { this.trams.low = low; }
  /** What lies in people's way, see Peds.lying. */ strew(list: readonly number[]): void { this.folk.lying = list; }
  /** Chairs that were knocked over, or stand again. */ seats(x: number, z: number, r: number, gone: boolean): void { this.folk.seats(x, z, r, gone); }
  /** Stairs that people go down and come up. */ stairs(list: readonly Stair[]): void { this.visits?.open(list); }
  /** Somebody who stands in traffic hands over the wheel: their vehicle leaves the lanes and belongs to the visitor. */
  relieve(id: number): Own | null { return this.takeover.relieve(id); }
  setPlayer(x: number, z: number, high = false): void { this.ctx.px = x; this.ctx.pz = z; this.ctx.playerHigh = high; this.ctx.playerOn = Math.abs(x) < 1e5 && Math.abs(z) < 1e5; }

  update(dt: number, cam: SimCamera, env: EnvState): void {
    const c = this.ctx, jump = hypot(cam.x - this.lastX, cam.z - this.lastZ);
    this.lastX = cam.x; this.lastZ = cam.z;
    if (dt > 0) {
      // a clock that runs brings new people by itself; one that was set needs others at once
      const by = (h: number, from: number): number => ((h - from + 36) % 24) - 12, step = this.lastHour < 0 ? 0 : by(env.hour, this.lastHour); this.lastHour = env.hour; this.even = Math.abs(step) > 0.03 ? 0 : this.even + dt;
      if (this.crowdHour < 0) this.crowdHour = env.hour; const gap = by(env.hour, this.crowdHour), slow = dt / 50; this.crowdHour = (this.crowdHour + (Math.abs(gap) < slow ? gap : Math.sign(gap) * slow) + 24) % 24;
      if (this.started && Math.abs(gap) > 0.7 && (Math.abs(step) > 0.7 || this.even > 0.35)) { this.onChange?.(); this.started = false; }
    }
    this.fair.update(env); if (!this.started || jump > 90) { atOnce(this.warm(cam, env)); this.started = true; this.crowdHour = env.hour; }
    const steps = Math.min(6, Math.max(1, Math.ceil(dt / MAX_STEP() - 1e-6))), h = Math.min(dt, 0.2) / steps;
    c.begin(h, cam, env);
    for (let i = 0; i < steps; i++) { if (i) c.step(h); this.step(h); }
    this.pack();
    this.wild.update(h * steps, this.peds, this.vehicles); this.heaps.update(h * steps);
  }
  private step(dt: number): void {
    this.sig.tick(this.ctx.clock); this.traffic.side.tick(this.ctx.hour); this.own.update(dt); this.takeover.update(dt);
    this.buses.update(dt); this.jams.update(dt); this.yields.update(); this.traffic.update(dt); this.kerb?.update(dt); this.trams.update(dt); this.trains.update(dt); this.flow.update(); this.far.bikes = this.flow.bikes; this.far.update(dt); this.patrol.update(); this.trail.update(dt, this.peds); this.folk.flapN = 0; this.loads?.update(dt); this.fares?.update(dt); this.visits?.update(dt); this.nights?.update(dt); this.stalls.update(dt); this.eateries.update(dt); this.hall.update(dt); this.platforms.update(dt); this.entries?.update(dt); this.works?.update(dt); this.folk.update(dt);
  }
  /** Fills the surroundings of the place where the visitor will begin, in stretches, so that the first frame does not have to. Nothing else may ask for a step meanwhile. */
  async prepare(cam: SimCamera, env: EnvState): Promise<void> { this.fair.update(env); this.lastX = cam.x; this.lastZ = cam.z; await inTurns(this.warm(cam, env)); this.started = true; this.crowdHour = env.hour; }
  /** Fill the surroundings at once, with everybody already on their way. */
  private *warm(cam: SimCamera, env: EnvState): Generator<undefined, void> {
    const c = this.ctx, SECONDS = 24, h = 0.1;
    c.begin(0, cam, env); c.quiet = true; this.traffic.side.tick(c.hour); this.works?.begin(this.folk); yield; this.works?.close(); this.flow.budget = this.far.budget = this.moving(); this.far.gather(); this.trams.giveBack(); yield; const h0 = this.farHour; if (h0 < 0 || Math.abs(((c.hour - h0 + 36) % 24) - 12) > 0.4) { yield* this.far.filling(h0 < 0 ? 60 : 25); this.farHour = c.hour; } yield;
    c.clock -= SECONDS; this.far.shift(-SECONDS); this.sig.tick(c.clock);
    this.trams.fill(); yield; this.flow.fill(() => { this.far.resettle(); this.jams.fill(); }); yield; this.patrol.reset(); this.kerb?.fill(); this.trains.fill(); this.trail.fill(); this.hall.expect(); this.platforms.expect(); this.nights?.prepare(); yield; this.folk.fill(); yield; this.nights?.fill(); this.stalls.fill(); this.eateries.fill(); this.loads?.fill(); this.fares?.fill(); this.visits?.fill(); this.hall.fill(); this.platforms.fill(); this.works?.fill(); yield;
    for (let t = 0; t < SECONDS; t += h) { c.step(h); this.step(h); yield; }
    this.refill = true; this.wild.fill();
    c.quiet = false; c.events.length = 0;
  }
  /** Share of the vehicle budget for moving cars; the rest is for streetcars, trains, bicycles and whatever is parked. */
  private moving(): number { return Math.floor(this.maxVehicles * 0.452 * this.share); }
  /**
   * How many are out: `busy` and `folks` times as many vehicles and people as usual want to be in the streets, and there is room for `cars` and `people` times as many as usual. Where they do
   * not all fit, the streets close by are full and those further away get emptier. With `now` everybody is exchanged at once; otherwise they come and go where nobody looks.
   */
  dose(busy: number, folks: number, cars: number, people: number, now: boolean): void {
    const fit = (q: number): number => clamp(q, 0, this.most); this.ctx.busy = busy; this.ctx.folks = folks; this.share = fit(cars); this.folk.room = Math.round(this.maxPeds * fit(people)); this.flow.budget = this.far.budget = this.moving();
    if (now && this.started) { this.onChange?.(); this.started = false; this.farHour = -1; }
  }

  private pack(): void {
    const o = this.vehicles, tr = this.traffic, c = this.ctx, max = o.x.length, usual = Math.floor(this.maxVehicles * this.share);
    o.rock.fill(0); o.roll.fill(0); o.flags.fill(0); let n = this.own.write(o, this.trams.write(o, 0), max);
    for (let v = 0; v < tr.hi && n < max; v++) {
      if (!tr.alive[v] || tr.tram[v]! >= 0) continue;
      o.id[n] = tr.id[v]!; const t = (o.type[n] = tr.type[v]!); o.x[n] = tr.x[v]!; o.y[n] = tr.y[v]!; o.z[n] = tr.z[v]!; o.yaw[n] = tr.yaw[v]!; o.pitch[n] = tr.pitch[v]!; o.rock[n] = tr.rock[v]!; o.roll[n] = tr.roll[v]!; o.speed[n] = tr.vel[v]!; o.dist[n] = tr.dist[v]!; o.steer[n] = tr.steer[v]!; o.tint[n] = tr.tint[v]!;
      let l = tr.blink[v]! | (tr.brakeT[v]! > 0 ? LIGHT.Brake : 0); if (c.dim > 0.12 + tr.lampAt[v]! * 0.5) l |= LIGHT.Head | (t === VT.Bus ? LIGHT.Interior : 0); if (tr.flashes(v)) l ^= LIGHT.Head;
      if (tr.duo[v]) o.flags[n] = VFLAG.Patrol; if (tr.came[v]) l |= LIGHT.Known;
      l |= tr.warn[v]!; if (v === tr.urgent) { l |= LIGHT.Beacon | LIGHT.Head; o.flags[n] = VFLAG.Siren; }
      if (t === VT.Taxi) { if (!tr.hired[v]) l |= LIGHT.Sign; else o.flags[n] = SEATED[tr.hired[v]!]!; }
      o.lights[n] = l; n++;
    }
    n = this.trail.write(o, this.trains.write(o, n, max), max); if (this.kerb) n = this.kerb.write(o, n, max); if (this.works) n = this.works.write(o, n, max);
    this.parked.update(Math.max(0, usual - n), this.refill); this.refill = false;
    o.count = this.parked.write(o, n, max); this.folk.write(this.peds);
  }
}
