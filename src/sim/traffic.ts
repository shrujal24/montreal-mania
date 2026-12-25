/**
 * Road users that follow elements (see lanes.ts): cars, trucks, buses, bikes and streetcars.
 *
 * Bookkeeping: every element keeps an ordered list of ENTRIES, one for each vehicle whose body touches it. A vehicle
 * enters an element with its front bumper and its entry stays until the rear bumper has left, so whoever comes behind,
 * from the side or out of another lane sees the tail of a long vehicle too. Positions are odometer values; an entry
 * stores the odometer reading at the start of its element and never needs updating.
 *
 * Longitudinal motion is IIDM car-following (Treiber/Kesting). Right of way at junctions is settled by plan(), which
 * runs at 15 Hz per vehicle and yields a single number: the odometer reading at which to stand still, or "go".
 *
 * Driving: what the driver wants (`ask`) reaches the wheels through a foot that needs time (`acc`), the front wheels turn
 * at a limited rate and steer the front axle along the path, the rear axle is towed, and the body dips and leans on springs.
 */
import { angry, burst, DARING, ONE_IN, temper } from './temper.ts';
import { AMBER, GREEN, type Signals } from './signals.ts';
import { CF, CONN, F, LANE, RULE, TURN, type Net } from './lanes.ts';
import type { Ctx } from './ctx.ts';
import type { Own, Owned } from './own.ts';
import { SideStreets } from './side.ts';
import { DIMS, LIGHT, VT } from './types.ts';
import { Rand, clamp, clamp01, hypot, wrap } from './util.ts';

const INF = 1e9;
/** Braking (m/s²) because of the visitor from which on a driver feels cut off. */ const SHARP = -3.3;
/** Elements planned ahead per vehicle. */ export const RT = 4;
const RANK_CLEAR = 90, RANK_GREEN = 60, RANK_BEG = 68, RANK_RTOR = 10;

/** How a kind of vehicle drives. Accelerations in m/s², jerk in m/s³, angles in radians. */
interface Ride {
  /** Index into Traffic.bends. */ bend: number; /** Sideways acceleration its driver accepts. */ side: number; /** Braking towards a bend. */ ease: number;
  /** Jerk: gas, brake, and letting go of the brake. */ gas: number; brake: number; release: number; /** Speed from which the engine power, not the grip, limits acceleration. */ power: number;
  /** Steering: lock of the front wheels, sideways acceleration that nobody steers beyond, and how a driver gets back onto the path: 1/s when fast, within so many metres when slow. */ lock: number; grip: number; keen: number; near: number;
  /** Body: dip and lean per m/s², spring (2πf)², damper. */ dip: number; lean: number; k: number; c: number;
}
const CAR: Ride = { bend: 0, side: 2.3, ease: 1.6, gas: 2.6, brake: 5, release: 5, power: 8.5, lock: 0.7, grip: 3.3, keen: 2.6, near: 1.3, dip: 0.0058, lean: 0.0076, k: 74, c: 5.6 };
const LOW: Ride = { ...CAR, side: 2.6, gas: 3.4, power: 13, grip: 4, dip: 0.0032, lean: 0.0034, k: 110, c: 9 };
const TALL: Ride = { ...CAR, side: 2.1, gas: 2.2, power: 7.5, lock: 0.78, grip: 3, dip: 0.0066, lean: 0.0098, k: 60, c: 4.8 };
const HEAVY: Ride = { bend: 1, side: 1.15, ease: 1, gas: 1.1, brake: 3, release: 2.6, power: 5.5, lock: 0.95, grip: 1.8, keen: 1.7, near: 2.2, dip: 0.0082, lean: 0.0125, k: 40, c: 3.4 };
const BIKE: Ride = { bend: 2, side: 1.7, ease: 1.1, gas: 1.6, brake: 5, release: 5, power: 4, lock: 0.8, grip: 2.7, keen: 4, near: 0.7, dip: 0, lean: 0.1, k: 90, c: 15 };
/** One of these for every entry of VEHICLE_IDS. */
/** How far the front wheels turn, radians. */ export const lockOf = (type: number): number => RIDES[type]!.lock;
const RIDES: readonly Ride[] = [CAR, CAR, TALL, CAR, TALL, TALL, HEAVY, HEAVY, HEAVY, HEAVY, HEAVY, TALL, TALL, BIKE, HEAVY, HEAVY, HEAVY, HEAVY, HEAVY, CAR, TALL, LOW, HEAVY, HEAVY, HEAVY, LOW, LOW, HEAVY, TALL, /* TallHatch */ CAR, /* Wagon */ TALL];

/** Speed that every sample of the network allows a ride: its bends at the accepted sideways acceleration, reached by gentle braking. */
function bendSpeeds(n: Net, R: Ride, floor: number, win: number): Float32Array {
  const V = new Float32Array(n.V.length); for (let e = 0; e < n.n; e++) bendsOf(n, e, V, n.p0[e]!, n.limit[e]!, R, floor, win); return V;
}
/** The same for one lane or connector, written into V from q on. */
function bendsOf(n: Net, e: number, V: Float32Array, q: number, lim: number, R: { side: number; ease: number }, floor: number, win: number): void {
  const { X, Z } = n, at = n.p0[e]!, m = n.pn[e]!, ds = n.ds[e]!, K = Math.max(1, Math.round(win / Math.max(0.2, ds)));
  for (let i = 0; i < m; i++) {
    V[q + i] = lim; const a = at + Math.max(0, i - K), b = at + Math.min(m - 1, i + K), c = at + i; if (a === c || b === c) continue;
    const ux = X[c]! - X[a]!, uz = Z[c]! - Z[a]!, wx = X[b]! - X[c]!, wz = Z[b]! - Z[c]!, turn = Math.abs(ux * wz - uz * wx); // sin of the angle × both lengths
    if (turn < 1e-6) continue;
    const lu = hypot(ux, uz), lw = hypot(wx, wz), k = Math.abs(Math.atan2(turn, ux * wx + uz * wz)) / Math.max(0.2, (lu + lw) / 2);
    if (k > 0.001) V[q + i] = Math.min(lim, Math.max(floor, Math.sqrt(R.side / k)));
  }
  for (let i = m - 2; i >= 0; i--) V[q + i] = Math.min(V[q + i]!, Math.sqrt(V[q + i + 1]! ** 2 + 2 * R.ease * ds));
}

/** People on each crosswalk, rebuilt every frame by the pedestrian side. */
export class CrossLoad {
  static readonly MAX = 40;
  readonly n: Uint8Array; readonly u: Float32Array; readonly v: Float32Array;
  /** Someone is standing at the kerb of an unsignalled crossing and wants to go: steps for which that still holds. */ readonly claim: Uint8Array;
  /** Without lights people and cars take turns: until when the next gap belongs to a car that has waited long, and from when on that may happen again. */ readonly turn: Float64Array; readonly next: Float64Array;
  constructor(crossings: number) { this.turn = new Float64Array(crossings); this.next = new Float64Array(crossings); this.n = new Uint8Array(crossings); this.u = new Float32Array(crossings * CrossLoad.MAX); this.v = new Float32Array(crossings * CrossLoad.MAX); this.claim = new Uint8Array(crossings); }
  /** Start of a step: nobody is on the crossings yet, and older wishes fade unless they are repeated. */
  clear(): void { this.n.fill(0); const c = this.claim; for (let i = 0; i < c.length; i++) if (c[i]) c[i] = c[i]! - 1; }
  /** People think only every few steps, so a wish outlasts the pause between two thoughts. */
  ask(q: number): void { this.claim[q] = 12; }
  /** A car has waited long enough at crossing q: whoever is still at the kerb lets it through. */
  yield(q: number, now: number): void { if (now < this.next[q]!) return; this.turn[q] = now + 6; this.next[q] = now + 15; this.claim[q] = 0; }
  add(q: number, u: number, v: number): void { const k = this.n[q]!; if (k >= CrossLoad.MAX) return; const i = q * CrossLoad.MAX + k; this.u[i] = u; this.v[i] = v; this.n[q] = k + 1; }
}

export class Traffic {
  readonly cap: number;
  /** Slots in use are below this index. */ hi = 0;
  count = 0; /** Streetcars among them. */ trams = 0; /** Emergency vehicle on a call, or -1. */ urgent = -1;
  /** For it (yield.ts): 1 over to the right and slowly, 2 stop there; how far to the right; odometer reading before which to stop, because it is on my half of the road. */ readonly give: Uint8Array; readonly shift: Float32Array; readonly halt: Float64Array;
  /** How far to the left it has to be to pass those who stand aside, and whether it is beside one. */ dodge = INF; passing = false; /** Hook: v has to let it cross before taking connector c. */ heeds: ((v: number, c: number) => boolean) | null = null; /** Hook: rear bumper and speed of the last one on a lane that the coarse simulation looks after (far.ts), null if there is nobody. */ tail: ((l: number) => readonly number[] | null) | null = null;
  readonly alive: Uint8Array; readonly id: Uint32Array; readonly type: Uint8Array; readonly tint: Float32Array; /** Drove in from the far simulation (far.ts), so it has been seen before. */ readonly came: Uint8Array;
  // --- motion along the path
  readonly el: Int32Array; readonly odo: Float64Array; readonly base: Float64Array;
  readonly vel: Float32Array; /** Acceleration of the vehicle; `ask` is what its driver wants. */ readonly acc: Float32Array; readonly ask: Float32Array;
  readonly len: Float32Array; readonly wid: Float32Array; readonly wb: Float32Array; readonly oh: Float32Array;
  // --- driver
  readonly T: Float32Array; readonly s0: Float32Array; readonly amax: Float32Array; readonly bcom: Float32Array; readonly pace: Float32Array; /** 0 bold … 1 timid */ readonly care: Float32Array; /** An angry one, see temper.ts. */ readonly hot: Uint8Array; private readonly rage: Float32Array; /** Seconds for which it still resents what the visitor did, when that was, and how far ahead they are now. */ readonly sore: Float32Array; private readonly hurt: Float32Array; private readonly them: Float32Array; private readonly horn: Float32Array; private readonly honks: Uint8Array; private readonly fits: Uint8Array; /** One car in so many is driven by an angry one. */ oneIn = ONE_IN;
  // --- plan
  readonly route: Int32Array; readonly want: Int32Array; readonly hold: Float64Array; readonly commit: Int32Array; readonly goT: Float64Array; readonly halted: Uint8Array; readonly haltT: Float64Array;
  /** Police on bicycles (patrol.ts): 1 the one in front, 2 the one who follows. */ readonly duo: Uint8Array; /** Which way the one in front took, per lane. */ readonly chose = new Map<number, number>(); /** Metres from each lane to where their round leads; empty: wherever they like. */ readonly way = new Map<number, number>();
  readonly wait: Float32Array; readonly wake: Float64Array; readonly laneT: Float64Array;
  // --- sideways
  readonly latA: Float32Array; readonly latS: Float64Array; readonly latD: Float32Array; readonly bias: Float32Array; readonly biasT: Float32Array; readonly ghost: Int32Array;
  /** Vehicle that is too close sideways to be passed: follow it. */ readonly sideLead: Int32Array;
  // --- body
  readonly fx: Float64Array; readonly fz: Float64Array; readonly rx: Float64Array; readonly rz: Float64Array;
  readonly x: Float32Array; readonly y: Float32Array; readonly z: Float32Array; readonly yaw: Float32Array; /** Slope of the road under the axles. */ readonly pitch: Float32Array;
  /** Body on its springs: nose up, and leaning to the right. The wheels do not follow. */ readonly rock: Float32Array; readonly roll: Float32Array; private readonly rockV: Float32Array; private readonly rollV: Float32Array;
  /** How far the front axle is off the path that it should follow, right positive. */ readonly off: Float32Array; /** Direction in which the front axle rolls, and how fast it changes. */ private readonly head: Float64Array; private readonly turn: Float32Array; private readonly odoP: Float64Array;
  readonly steer: Float32Array; readonly dist: Float64Array; readonly brakeT: Float32Array; readonly blink: Uint8Array; readonly lampAt: Float32Array;
  // --- places at the kerb (kerb.ts)
  /** On the way to one: 0 no, 1 still in the lane, 2 swinging over. */ readonly moor: Uint8Array; /** Odometer reading at which the front stands there, how far to the right of the path the place is, and in how many metres to get over. */ readonly berth: Float64Array; readonly aside: Float32Array; readonly curve: Float32Array;
  /** Taxis with passengers: 1 whoever that may be, 2 one, behind on the right, 3 behind the driver. */ readonly hired: Uint8Array;
  /** What stands beside each lane, two numbers per lane, left and right: from and to in arc length, and how far from the lane's path; 0 for nothing. */ readonly byS0: Float32Array; readonly byS1: Float32Array; readonly byOff: Float32Array;
  /** On streets where nobody comes the other way: metres from the path of the leftmost lane to parked cars or the kerb. */ private readonly open: Float32Array;
  // --- stops
  readonly stopAt: Float64Array; readonly stopIdx: Int32Array; readonly dwell: Float32Array; readonly doors: Uint8Array;
  // --- streetcars: route index and position in its element list
  readonly tram: Int16Array; readonly tramPos: Int32Array;

  // --- entries
  readonly enV: Int32Array; readonly enEl: Int32Array; readonly enBase: Float64Array; readonly enAhead: Int32Array; readonly enBehind: Int32Array;
  readonly enOlder: Int32Array; readonly enNewer: Int32Array; readonly enGhost: Uint8Array;
  readonly vNew: Int32Array; readonly vOld: Int32Array;
  readonly elRear: Int32Array; readonly elFront: Int32Array; readonly elN: Uint8Array;
  private readonly enFree: Int32Array; private enFreeN: number;
  private readonly slotFree: Int32Array; private slotFreeN: number;

  /** Extra attractiveness per lane, written by the streaming code. */ readonly need: Float32Array;
  // --- jams, written by jams.ts
  /** How many times as many people as usual want to drive on a lane. */ readonly press: Float32Array;
  /** As fast as it goes on a lane at the moment, m/s, and the number of lanes on which that means anything. */ readonly crawl: Float32Array; /** From here to there. */ readonly crawl0: Float32Array; readonly crawl1: Float32Array; crawls = 0;
  /** People who walk in the road (roadway.ts), x and z, and how many numbers that makes. */ readonly feet = new Float32Array(96); feetN = 0;
  /** Somebody stands in a lane and will for a while: where their rear bumper is, 0 = nobody; where the lane is free again, further on than that if a stretch of it is dug up (works.ts); and the number of such lanes. */ readonly shutAt: Float32Array; readonly shutTo: Float32Array; shuts = 0;
  /** Lamps of those who stand in the way on purpose: hazard lights, a light bar (LIGHT); 0 for everybody else. */ readonly warn: Uint8Array;
  /** Zipper before a closed lane: who lets v in, whom v lets in, and until when. */ readonly host: Int32Array; readonly guest: Int32Array; readonly till: Float64Array; /** Where v would like to get over to: 1 right, -1 left. */ private readonly aim: Int8Array;
  readonly rnd: Rand;
  private seq = 1; nextId = 1;
  /** Path sample: x, y, z, tangent x, tangent z. */ readonly P = new Float64Array(5);
  /** Leader: gap, speed. */ private readonly L = new Float64Array(2); /** The same for everybody, from the last step. */ private readonly gapTo: Float32Array; private readonly leadV: Float32Array;
  readonly load: CrossLoad;
  /** Allowed speed per sample of the network, for cars, heavy vehicles and bikes. */ private readonly bends: readonly Float32Array[];
  /** Hook: fills route[] for streetcars. */ tramRoute: ((v: number) => void) | null = null;
  /** Called when a vehicle reaches the end of the world. */ onExit: ((v: number) => void) | null = null;
  /** Lanes beside a streetcar with open doors: cars wait behind its rear door. Arc length to stop at, 0 = clear. */ readonly doorAt: Float32Array; /** Number of such lanes. */ doorsOpen = 0;

  constructor(readonly net: Net, readonly sig: Signals, readonly ctx: Ctx, cap: number, seed: number) {
    const n = (this.cap = cap), f32 = () => new Float32Array(n), f64 = () => new Float64Array(n), i32 = () => new Int32Array(n), u8 = () => new Uint8Array(n);
    this.rnd = new Rand(seed);
    this.alive = u8(); this.came = u8(); this.id = new Uint32Array(n); this.type = u8(); this.tint = f32();
    this.el = i32().fill(-1); this.odo = f64(); this.base = f64(); this.vel = f32(); this.acc = f32(); this.ask = f32(); this.len = f32(); this.wid = f32(); this.wb = f32(); this.oh = f32();
    this.T = f32(); this.s0 = f32(); this.amax = f32(); this.bcom = f32(); this.pace = f32(); this.care = f32(); this.hot = new Uint8Array(n); this.rage = f32(); this.sore = f32(); this.hurt = f32(); this.them = f32(); this.horn = f32(); this.honks = new Uint8Array(n); this.fits = new Uint8Array(n);
    this.route = new Int32Array(n * RT).fill(-1); this.want = i32().fill(-1); this.hold = f64(); this.commit = i32(); this.goT = f64(); this.halted = u8(); this.haltT = f64(); this.wait = f32(); this.duo = u8(); this.wake = f64(); this.laneT = f64();
    this.latA = f32(); this.latS = f64(); this.latD = f32(); this.bias = f32(); this.biasT = f32(); this.ghost = i32().fill(-1); this.sideLead = i32().fill(-1);
    this.fx = f64(); this.fz = f64(); this.rx = f64(); this.rz = f64(); this.x = f32(); this.y = f32(); this.z = f32(); this.yaw = f32(); this.pitch = f32(); this.rock = f32(); this.rockV = f32(); this.roll = f32(); this.rollV = f32(); this.off = f32(); this.head = f64(); this.turn = f32(); this.odoP = f64();
    this.steer = f32(); this.dist = f64(); this.brakeT = f32(); this.blink = u8(); this.lampAt = f32();
    this.moor = u8(); this.berth = f64(); this.aside = f32(); this.curve = f32(); this.hired = u8(); this.byS0 = new Float32Array(net.n * 2); this.byS1 = new Float32Array(net.n * 2); this.byOff = new Float32Array(net.n * 2); this.open = new Float32Array(net.n).fill(1e9);
    for (let i = 0; i < net.nLanes; i++) {
      const e = net.streets.edges[net.edge[i]!]!, q = net.layouts[net.edge[i]!]!, h = e.width / 2; if (net.kind[i] !== LANE || net.flag[i]! & F.Bike || net.left[i]! >= 0 || (e.fwd > 0 && e.back > 0)) continue;
      this.open[i] = e.fwd > 0 ? q.fwd[q.fwd.length - 1]! - Math.max(-h, q.bikeF < 0 ? q.bikeF + 0.85 : -h, Number.isNaN(q.parkL) ? -h : q.parkL + 1) : Math.min(h, q.bikeB > 0 ? q.bikeB - 0.85 : h, Number.isNaN(q.parkR) ? h : q.parkR - 1) - q.back[q.back.length - 1]!;
    }
    this.give = u8(); this.shift = f32(); this.halt = f64().fill(INF); this.stopAt = f64(); this.stopIdx = i32().fill(-1); this.dwell = f32(); this.doors = u8();
    this.tram = new Int16Array(n).fill(-1); this.tramPos = i32();
    const m = n * 7;
    this.enV = new Int32Array(m); this.enEl = new Int32Array(m); this.enBase = new Float64Array(m); this.enAhead = new Int32Array(m); this.enBehind = new Int32Array(m); this.enOlder = new Int32Array(m); this.enNewer = new Int32Array(m); this.enGhost = new Uint8Array(m);
    this.vNew = i32().fill(-1); this.vOld = i32().fill(-1);
    this.elRear = new Int32Array(net.n).fill(-1); this.elFront = new Int32Array(net.n).fill(-1); this.elN = new Uint8Array(net.n);
    this.enFree = new Int32Array(m); this.enFreeN = m; for (let i = 0; i < m; i++) this.enFree[i] = m - 1 - i;
    this.slotFree = i32(); this.slotFreeN = n; for (let i = 0; i < n; i++) this.slotFree[i] = n - 1 - i;
    this.side = new SideStreets(net); this.need = new Float32Array(net.n).fill(1); this.press = new Float32Array(net.n).fill(1); this.crawl = new Float32Array(net.n).fill(INF); this.crawl0 = new Float32Array(net.n); this.crawl1 = new Float32Array(net.n); this.shutAt = new Float32Array(net.n); this.shutTo = new Float32Array(net.n); this.warn = u8(); this.host = i32().fill(-1); this.guest = i32().fill(-1); this.till = f64(); this.aim = new Int8Array(n);
    this.bends = [bendSpeeds(net, CAR, 2, 2), bendSpeeds(net, HEAVY, 1.7, 3), bendSpeeds(net, BIKE, 1.4, 1.1)];
    this.load = new CrossLoad(net.crossings.length);
    this.gapTo = f32().fill(INF); this.leadV = f32(); this.doorAt = new Float32Array(net.n); this.why = new Uint8Array(n); this.whom = i32().fill(-1);
  }

  // ------------------------------------------------------------------------------------------------ entries

  private link(en: number, el: number, s: number): void {
    const { enAhead, enBehind, enV, enBase, odo } = this;
    let b = -1, a = this.elRear[el]!;
    while (a >= 0 && odo[enV[a]!]! - enBase[a]! < s) { b = a; a = enAhead[a]!; }
    enAhead[en] = a; enBehind[en] = b;
    if (a >= 0) enBehind[a] = en; else this.elFront[el] = en;
    if (b >= 0) enAhead[b] = en; else this.elRear[el] = en;
    this.elN[el] = this.elN[el]! + 1;
  }
  /** The shadow that a lane change leaves behind passes others in the lane it is leaving: keep the list in order. */
  private tidy(en: number): void {
    const { enAhead, enBehind, enV, enBase, odo } = this, a = enAhead[en]!, s = odo[enV[en]!]! - enBase[en]!; if (a < 0 || odo[enV[a]!]! - enBase[a]! >= s) return;
    const el = this.enEl[en]!, b = enBehind[en]!; enBehind[a] = b; if (b >= 0) enAhead[b] = a; else this.elRear[el] = a;
    this.elN[el] = this.elN[el]! - 1; this.link(en, el, s);
  }
  /** The front of v reaches an element whose start is at odometer `base`. */
  private enter(v: number, el: number, base: number): void {
    const en = this.enFree[--this.enFreeN]!;
    this.enV[en] = v; this.enEl[en] = el; this.enBase[en] = base; this.enGhost[en] = 0;
    const old = this.vNew[v]!;
    this.enOlder[en] = old; this.enNewer[en] = -1;
    if (old >= 0) this.enNewer[old] = en; else this.vOld[v] = en;
    this.vNew[v] = en; this.el[v] = el; this.base[v] = base;
    this.link(en, el, this.odo[v]! - base);
  }
  private drop(en: number): void {
    const el = this.enEl[en]!, a = this.enAhead[en]!, b = this.enBehind[en]!, v = this.enV[en]!;
    if (a >= 0) this.enBehind[a] = b; else this.elFront[el] = b;
    if (b >= 0) this.enAhead[b] = a; else this.elRear[el] = a;
    this.elN[el] = this.elN[el]! - 1;
    const o = this.enOlder[en]!, w = this.enNewer[en]!;
    if (o >= 0) this.enNewer[o] = w; else this.vOld[v] = w;
    if (w >= 0) this.enOlder[w] = o; else this.vNew[v] = o;
    if (this.ghost[v] === en) this.ghost[v] = -1;
    this.enFree[this.enFreeN++] = en;
  }

  // ------------------------------------------------------------------------------------------------ life cycle

  /** Put a vehicle on an element with its front bumper at s. Returns its slot or -1. */
  spawn(type: number, el: number, s: number, speed: number, length = 0, line = -1, pos = 0, duo = 0): number {
    if (!this.slotFreeN || this.enFreeN < 8 || (this.urgent >= 0 && this.spared(el)) || (this.own?.list.length && this.covers(el, s, length || DIMS[type]!.length, DIMS[type]!.width))) return -1;
    const v = this.slotFree[--this.slotFreeN]!, d = DIMS[type]!, r = this.rnd;
    this.tram[v] = line; this.tramPos[v] = pos; if (line >= 0) this.trams++;
    if (v >= this.hi) this.hi = v + 1;
    this.count++; this.alive[v] = 1; this.came[v] = 0; this.id[v] = this.nextId++; this.type[v] = type; this.tint[v] = r.next();
    this.len[v] = length || d.length; this.wid[v] = d.width; this.wb[v] = d.wheelbase; this.oh[v] = d.overhang;
    const heavy = type === VT.Bus || type === VT.BoxTruck || type === VT.FireEngine || type === VT.TramFront, bike = type === VT.Cyclist;
    this.care[v] = r.next();
    this.T[v] = bike ? 1 : r.range(1.05, 1.7) + (heavy ? 0.3 : 0); this.s0[v] = bike ? 1 : r.range(1.7, 2.9);
    this.amax[v] = bike ? 1 : heavy ? r.range(0.9, 1.15) : r.range(1.5, 2.3) * (RIDES[type] === TALL ? 0.88 : 1); this.bcom[v] = heavy ? 1.4 : r.range(1.8, 2.3);
    this.pace[v] = bike ? r.range(0.42, 0.66) : heavy ? r.range(0.8, 0.92) : r.range(0.84, 1.02);
    this.odo[v] = s; this.odoP[v] = s; this.vel[v] = speed; this.acc[v] = 0; this.ask[v] = 0; this.hold[v] = INF; this.commit[v] = 0; this.halted[v] = 0; this.haltT[v] = 0; this.wait[v] = 0; this.gapTo[v] = INF; this.leadV[v] = 0; this.wake[v] = 0; this.laneT[v] = this.ctx.clock + r.range(0, 2);
    this.latA[v] = 0; this.latS[v] = 0; this.latD[v] = 1; this.bias[v] = this.biasT[v] = this.home(v); this.ghost[v] = -1; this.sideLead[v] = -1;
    this.rock[v] = 0; this.rockV[v] = 0; this.roll[v] = 0; this.rollV[v] = 0; this.off[v] = 0; this.turn[v] = 0; this.steer[v] = 0; this.dist[v] = r.range(0, 5); this.brakeT[v] = 0; this.blink[v] = 0; this.lampAt[v] = r.next();
    this.warn[v] = 0; this.host[v] = this.guest[v] = -1; this.aim[v] = 0; this.moor[v] = 0; this.berth[v] = INF; this.hired[v] = (this.id[v]! * 0.61803) % 1 < 0.4 ? 0 : 1; this.stopAt[v] = INF; this.stopIdx[v] = -1; this.dwell[v] = 0; this.doors[v] = 0; this.want[v] = -1; this.vNew[v] = this.vOld[v] = -1;
    this.duo[v] = duo; if (duo) { this.care[v] = 0.75; this.pace[v] = duo > 1 ? 0.46 : 0.4; this.T[v] = duo > 1 ? 0.5 : 1; this.s0[v] = duo > 1 ? 1.1 : 1; } // easy-going, and close together
    this.sore[v] = 0; this.hurt[v] = -99; this.them[v] = INF; this.honks[v] = this.fits[v] = 0; this.horn[v] = 0; this.hot[v] = line < 0 && !duo && angry(this.id[v]!, type, this.oneIn) ? 1 : 0; if (this.hot[v]) { const q = temper(this.id[v]!); this.care[v] = 0; this.pace[v] = q.pace; this.T[v] = q.T; this.s0[v] = q.s0; this.amax[v] = q.amax; this.bcom[v] = q.bcom; this.rage[v] = this.horn[v] = this.honks[v] = this.fits[v] = 0; }
    this.enter(v, el, 0);
    this.fillRoute(v, 0);
    this.settle(v);
    return v;
  }
  /** Does something of the visitor's stand there (own.ts)? */
  private covers(el: number, s: number, len: number, wide: number): boolean { for (let m = 0.4; m < len; m += 1) { this.sample(el, Math.max(0, s - m)); if (this.own!.near(this.P[0]!, this.P[2]!, this.P[1]!, 4) < wide / 2 + 0.3) return true; } return false; }
  /** Where in the lane this driver likes to be: wide vehicles leave room at the kerb. */
  private home(v: number): number {
    const q = this.care[v]! - 0.5; if (this.tram[v]! >= 0) return 0;
    return this.type[v] === VT.Cyclist ? q * 0.2 : this.wid[v]! > 2.3 ? -0.26 + q * 0.1 : q * 0.3 - 0.05;
  }
  /** Place both axles on the path, as after driving straight up to here. */
  settle(v: number): void {
    const f = this.odo[v]! - this.oh[v]!;
    const o = this.lateral(v, f), P = this.P;
    this.pathAt(v, f - this.wb[v]!); this.rx[v] = P[0]! - P[4]! * o; this.rz[v] = P[2]! + P[3]! * o;
    this.pathAt(v, f); this.fx[v] = P[0]! - P[4]! * o; this.fz[v] = P[2]! + P[3]! * o;
    this.pose(v, 0);
  }
  /** Make for a place at the kerb: the front bumper comes to rest `ahead` metres from here, `off` to the right of the path. */
  moorAt(v: number, ahead: number, off: number, curve: number): void { this.moor[v] = 1; this.berth[v] = this.stopAt[v] = this.odo[v]! + ahead; this.aside[v] = off; this.curve[v] = curve; this.want[v] = -1; }
  unmoor(v: number): void { this.moor[v] = 0; this.berth[v] = this.stopAt[v] = INF; }
  /** Out of a place at the kerb into the lane beside it, from where v really stands: both axles, and how far to the right of the path that is. */
  leave(v: number, off: number, curve: number, fx: number, fz: number, rx: number, rz: number, steer: number): void {
    this.latA[v] = off - this.bias[v]!; this.latS[v] = this.odo[v]! - this.oh[v]!; this.latD[v] = curve; this.pose(v, 0); this.fx[v] = fx; this.fz[v] = fz; this.rx[v] = rx; this.rz[v] = rz; const yaw = (this.yaw[v] = Math.atan2(rx - fx, rz - fz)), back = this.len[v]! / 2 - this.oh[v]!;
    this.x[v] = fx + Math.sin(yaw) * back; this.z[v] = fz + Math.cos(yaw) * back; this.steer[v] = steer; this.head[v] = yaw + steer;
  }
  /** The lane beside E, on the right or the left, that something still stands in whose corner is `far` metres to that side of the middle of E, or −1. */
  half(E: number, right: boolean, far: number): number { const n = this.net, N = right ? n.right[E]! : n.left[E]!; return N >= 0 && !(n.flag[N]! & F.Bike) && far > n.laneW[E]! / 2 + 0.15 ? N : -1; }
  /** Can somebody come to stand there, front bumper at s of lane E, without those who come along lane N beside it having to brake hard? */
  lets(E: number, N: number, s: number, len: number, V: number, easy: number): boolean { const at = this.level(E, N, s) - len; for (let e = this.elRear[N]!; e >= 0; e = this.enAhead[e]!) { const w = this.enV[e]!, U = this.vel[w]!, g = at - this.odo[w]! + this.enBase[e]!; if (g < 0) return true; if (U > 0.3 && g < 1 + (Math.max(0, U - V) * 1.4 + Math.max(0, (U * U - V * V) / 5)) * easy) return false; } return true; }
  /** v, just put into its lane, still stands half in lane N: whoever comes along there sees it, as after a change of lanes, until its tail has left. */
  shade(v: number, N: number): void { const real = this.vNew[v]!, s = this.level(this.el[v]!, N, this.odo[v]! - this.base[v]!), en = this.enFree[--this.enFreeN]!; this.enV[en] = v; this.enEl[en] = N; this.enBase[en] = this.odo[v]! - s; this.enGhost[en] = 1; this.enOlder[en] = -1; this.enNewer[en] = real; this.enOlder[real] = en; this.vOld[v] = en; this.ghost[v] = en; this.link(en, N, s); }
  /** Is a bicycle on the strip next to lane E between two places, or there in a moment? */
  bikeBeside(E: number, s0: number, s1: number, time: number, /** Those who stand there do not count. */ moving = false): boolean {
    const n = this.net, P = n.beside[E]!; if (P < 0) return false;
    for (let e = this.elRear[P]!; e >= 0; e = this.enAhead[e]!) { const w = this.enV[e]!; if (this.enGhost[e]) continue; const f = n.across(P, E, this.odo[w]! - this.enBase[e]!); if (f - this.len[w]! < s1 && f + this.vel[w]! * time > s0 && (!moving || this.vel[w]! > 0.3)) return true; }
    return false;
  }
  /** Time to swing over to the kerb? With a bicycle in the way, rather drive on. */
  private mooring(v: number): void {
    if (this.moor[v] !== 1) return; const left = this.berth[v]! - this.odo[v]!, D = this.curve[v]!, E = this.el[v]!, s = this.odo[v]! - this.base[v]!; if (left > D + 1) return;
    if (left < 0.8 * D || (this.aside[v]! > 0 && this.bikeBeside(E, s - this.len[v]! - 1.5, s + left + 2, 3))) { this.unmoor(v); return; }
    this.latA[v] = this.bias[v]! - this.aside[v]!; this.latS[v] = this.odo[v]! - this.oh[v]!; this.latD[v] = left - 1; this.bias[v] = this.biasT[v] = this.aside[v]!; this.moor[v] = 2;
  }
  kill(v: number): void {
    while (this.vNew[v]! >= 0) this.drop(this.vNew[v]!);
    if (this.tram[v]! >= 0) { this.trams--; this.tram[v] = -1; }
    this.alive[v] = 0; this.el[v] = -1; this.count--; if (this.urgent === v) this.urgent = -1; this.slotFree[this.slotFreeN++] = v;
    while (this.hi > 0 && !this.alive[this.hi - 1]) this.hi--;
  }

  // ------------------------------------------------------------------------------------------------ geometry

  /** Point, height and direction on an element; extrapolates straight past its ends. */
  sample(el: number, s: number): void {
    const n = this.net, o = n.p0[el]!, m = n.pn[el]!, f = s / n.ds[el]!, X = n.X, Y = n.Y, Z = n.Z, P = this.P;
    let i = Math.floor(f); if (i < 0) i = 0; else if (i > m - 2) i = m - 2;
    const t = f - i, a = o + i, b = a + 1, x0 = X[a]!, z0 = Z[a]!, x1 = X[b]!, z1 = Z[b]!, dx = x1 - x0, dz = z1 - z0;
    P[0] = x0 + dx * t; P[1] = Y[a]! + (Y[b]! - Y[a]!) * (t < 0 ? 0 : t > 1 ? 1 : t); P[2] = z0 + dz * t;
    // directions are blended across the vertices so that sideways offsets do not jump
    let ax = dx, az = dz, bx = dx, bz = dz;
    if (i > 0) { ax += x0 - X[a - 1]!; az += z0 - Z[a - 1]!; }
    if (i < m - 2) { bx += X[b + 1]! - x1; bz += Z[b + 1]! - z1; }
    const la = Math.sqrt(ax * ax + az * az) || 1, lb = Math.sqrt(bx * bx + bz * bz) || 1, q = t < 0 ? 0 : t > 1 ? 1 : t;
    const tx = (ax / la) * (1 - q) + (bx / lb) * q, tz = (az / la) * (1 - q) + (bz / lb) * q, l = Math.sqrt(tx * tx + tz * tz) || 1;
    P[3] = tx / l; P[4] = tz / l;
  }
  /** Point on v's path at an odometer reading, walking back through the elements its body still covers. */
  pathAt(v: number, at: number): void {
    let en = this.vNew[v]!;
    while (at < this.enBase[en]!) {
      let o = this.enOlder[en]!;
      while (o >= 0 && this.enGhost[o]) o = this.enOlder[o]!;
      if (o < 0) break;
      en = o;
    }
    this.sample(this.enEl[en]!, at - this.enBase[en]!);
  }
  /** Sideways displacement from the lane centre, right positive. */
  lateral(v: number, at: number): number {
    const a = this.latA[v]!;
    if (a === 0) return this.bias[v]!;
    const t = clamp01((at - this.latS[v]!) / this.latD[v]!);
    return this.bias[v]! + a * (1 - t * t * t * (t * (t * 6 - 15) + 10));
  }

  // ------------------------------------------------------------------------------------------------ route

  private turnWeight(v: number, c: number): number {
    const n = this.net, t = n.to[c]!, turn = n.turn[c]!, e = n.edge[t]!;
    if ((n.flag[c]! | n.flag[t]!) & F.Rail) return 0;
    if (n.flag[t]! & F.Trap) return 1e-7;
    const cls = CLASS_PULL[CLASSES[n.streets.edges[e]!.cls]!]!;
    let w = (turn === TURN.Straight ? 1 : turn === TURN.Right ? 0.2 : 0.15) * cls * this.need[t]! * this.press[t]! * this.side.pull(e, this.type[v]!);
    // a single lane that leaves the wide street of its own name is a shortcut for a few: most people stay on the street
    const a = n.from[c]!; if (turn === TURN.Straight && n.cnt[t] === 1 && n.cnt[a]! > 1) { const E = n.streets.edges, here = E[n.edge[a]!]!, there = E[e]!; if (here.name && here.name === there.name && there.cls !== 'motorway') w *= 0.2; }
    // from the lane with the tracks, where everybody behind and the streetcar would have to wait, hardly anybody turns left while it is busy (at many of these corners it is not allowed then)
    if (turn === TURN.Left && n.flag[a]! & F.Tram && n.rule[a] === RULE.Signal && this.ctx.peak && this.type[v] !== VT.Bus) w *= 0.2;
    if (this.type[v] === VT.Bus) w *= this.busEdge[e] ? (turn === TURN.Straight ? 400 : 8) : 0.02;
    else if (this.type[v] === VT.Cyclist && n.streets.edges[e]!.bike) w *= 3; // they like a lane of their own
    if (this.shuts && this.shutAt[t]! > 0) w *= this.type[v] === VT.Cyclist ? 0.03 : 0.5; // (that one ends soon)
    return w + 1e-6;
  }
  /** Who drives in side streets. */ readonly side: SideStreets;
  /** Streets with bus stops. */ busEdge: Uint8Array = new Uint8Array(1);

  /** Choose where to go at the end of `lane`; may prefer a movement that needs another lane first (want). */
  private chooseTurn(v: number, lane: number): number {
    const n = this.net, r = this.rnd;
    let total = 0, pick = -1, best = -1, bw = 0;
    for (let k = n.outS[lane]!; k < n.outS[lane + 1]!; k++) {
      const c = n.outL[k]!, w = this.turnWeight(v, c);
      total += w; if (r.next() * total < w) pick = c;
      if (w > bw) { bw = w; best = c; }
    }
    this.want[v] = -1; const duo = this.duo[v]!;
    if (duo) { if (duo > 1) return this.chose.get(lane) ?? pick; let c = pick >= 0 ? pick : best, near = this.way.get(lane) ?? 1e9; for (let k = n.outS[lane]!; k < n.outS[lane + 1]!; k++) { const d = this.way.get(n.to[n.outL[k]!]!) ?? 1e9; if (d < near) { near = d; c = n.outL[k]!; } } this.chose.set(lane, c); return c; }
    if (n.flag[lane]! & F.Bike) return pick;
    // movements offered only by the other lanes of this street
    let m = lane; while (n.right[m]! >= 0) m = n.right[m]!;
    for (; m >= 0; m = n.left[m]!) {
      if (m === lane) continue;
      for (let k = n.outS[m]!; k < n.outS[m + 1]!; k++) {
        const c = n.outL[k]!, e = n.edge[n.to[c]!]!; let dup = false;
        for (let q = n.outS[lane]!; q < n.outS[lane + 1]! && !dup; q++) dup = n.edge[n.to[n.outL[q]!]!]! === e;
        if (dup) continue;
        const w = this.turnWeight(v, c); total += w; if (r.next() * total < w) pick = c;
      }
    }
    if (pick >= 0 && n.from[pick] !== lane) { this.want[v] = n.from[pick]!; return best; }
    return pick;
  }
  /** Keep RT elements planned. `from` = first slot that needs filling. */
  fillRoute(v: number, from: number): void {
    if (this.tram[v]! >= 0) { this.tramRoute!(v); return; }
    const n = this.net, R = this.route, o = v * RT, want = this.want[v]!;
    for (let k = from; k < RT; k++) {
      const p = k ? R[o + k - 1]! : this.el[v]!;
      if (p < 0) { R[o + k] = -1; continue; }
      if (n.kind[p] === CONN) R[o + k] = n.to[p]!;
      else { const w0 = this.want[v]!; R[o + k] = this.chooseTurn(v, p); if (k > 0) this.want[v] = w0; }
    }
    if (from > 0) this.want[v] = want;
  }

  // ------------------------------------------------------------------------------------------------ planning at junctions

  /** Seconds to cover d metres from speed v with acceleration a up to vm. */
  private reach(d: number, v: number, a: number, vm: number): number {
    if (d <= 0) return 0;
    if (v >= vm) return d / Math.max(0.5, v);
    const dA = (vm * vm - v * v) / (2 * a);
    return d < dA ? (Math.sqrt(v * v + 2 * a * d) - v) / a : (vm - v) / a + (d - dA) / vm;
  }

  /** Speed of v half way along connector c. */
  private bendMid(v: number, c: number): number { const n = this.net; return this.bends[RIDES[this.type[v]!]!.bend]![n.p0[c]! + (n.pn[c]! >> 1)]!; }
  /** Speed that the road allows v at arc length s of element E. */
  /** What an angry one dares, lane by lane, as he comes along. */ private readonly dares = new Map<number, Float32Array>();
  private dare(E: number): Float32Array { let V = this.dares.get(E); if (!V) { V = new Float32Array(this.net.pn[E]!); bendsOf(this.net, E, V, 0, this.net.limit[E]! * 1.6, DARING, 1.9, 1.5); this.dares.set(E, V); } return V; }
  private bendAt(v: number, E: number, s: number): number { const n = this.net; if (this.hot[v]) return this.dare(E)[s <= 0 ? 0 : Math.min(n.pn[E]! - 1, Math.round(s / n.ds[E]!))]!; return this.bends[RIDES[this.type[v]!]!.bend]![n.p0[E]! + (s <= 0 ? 0 : Math.min(n.pn[E]! - 1, Math.round(s / n.ds[E]!)))]!; }

  /** Right of way of vehicle w that is on, or about to enter, connector o. -1 = it is not coming. */
  private rankOf(w: number, o: number): number {
    const n = this.net, inside = n.kind[this.el[w]!] === CONN;
    if (n.rule[o] === RULE.Signal) {
      const g = this.sig.light(n.leg[o]!);
      if (g === GREEN) return this.missed(w) ? RANK_BEG : RANK_GREEN + (n.turn[o] === TURN.Straight ? 6 : n.turn[o] === TURN.Right ? 4 : this.sig.arrow(n.leg[o]!) ? 12 : 0);
      if (inside) return RANK_CLEAR;
      return this.commit[w] ? RANK_GREEN + 10 : -1;
    }
    if (inside) return RANK_CLEAR;
    if ((n.rule[o] === RULE.Stop || n.rule[o] === RULE.AllWay) && !this.halted[w]) return this.commit[w] ? RANK_CLEAR : -1;
    return this.begged(w) ? RANK_BEG : n.prio[o]!;
  }

  /**
   * How far along connector c may v go before someone else's path has to be kept free? sF = v's front relative to the
   * start of c (negative while still in the lane). `solidOnly` = v has the right of way settled and only avoids bodies.
   */
  private conflicts(v: number, c: number, sF: number, rank: number, solidOnly: boolean): number {
    const n = this.net, len = this.len[v]!, vv = this.vel[v]!, a = this.amax[v]! * 0.9, vm = Math.max(3, this.bendMid(v, c)), slow = vv < 2 ? 0.35 : 0;
    const nerve = Math.max(0, 1 - this.wait[v]! / 40), margin = (0.35 + 0.8 * this.care[v]! + this.ctx.slick * 0.8) * nerve + 0.25;
    let lim = INF;
    for (let k = n.cfS[c]!, ke = n.cfS[c + 1]!; k < ke; k++) {
      const kind = n.cfK[k]!; if (kind === CF.Diverge) continue;
      const a0 = n.cfA0[k]!; if (a0 >= lim) break; // sorted by a0
      const o = n.cfO[k]!, fl = n.from[o]!;
      if (this.elN[o] === 0 && this.elN[fl] === 0) continue;
      const a1 = n.cfA1[k]!, b0 = n.cfB0[k]!, b1 = n.cfB1[k]!;
      if (sF - len > a1 || sF > a0 - 0.25) continue; // already past, or already in it: keep going
      const tIn = this.reach(a0 - sF, vv, a, vm), tOut = this.reach(a1 + len - sF, vv, a, vm) + slow;
      // bodies on the other path
      for (let e = this.elRear[o]!; e >= 0; e = this.enAhead[e]!) {
        const w = this.enV[e]!; if (w === v || this.sideLead[w] === v) continue;
        const f = this.odo[w]! - this.enBase[e]!, r = f - this.len[w]!, vw = this.vel[w]!;
        if (r > b1) continue;
        if (kind === CF.Merge && vw < 0.5 && this.commit[v] && sF >= a0 - 1 && f <= b0 - 0.25 && n.len[c]! - sF < n.len[o]! - f) continue; // it stands there to follow me through, see siblings()
        if (f > b0 - 0.4) {
          if (kind === CF.Merge && n.len[o]! - f < n.len[c]! - sF) continue; // follow it through, see leader()
          if (vw > 0.8 && (b1 - r) / vw + 0.3 < tIn) continue;
          if (this.wait[v]! > 24 && this.wait[w]! > 10 && this.el[v] === c && (this.id[v]! < this.id[w]! || this.wait[v]! > 40)) continue; // locked together: squeeze past
          lim = Math.min(lim, a0); this.whom[v] = w; break;
        }
        if (solidOnly && this.commit[w] === 0) continue;
        const cw = this.commit[w]!, mine = this.commit[v]!;
        if (cw ? mine && mine < cw : this.rankOf(w, o) <= rank) continue;
        const aw = this.amax[w]!, vmw = Math.max(3, this.bendMid(w, o));
        if (cw === 0 && this.hold[w]! < this.enBase[e]! + b0) continue; // it is standing back itself
        if (this.boxed(w, b0 - f)) continue;
        if (this.reach(b0 - f, vw, aw, vmw) < tOut + margin && this.reach(b1 + this.len[w]! - f, vw, aw, vmw) > tIn - margin) { lim = Math.min(lim, a0); this.whom[v] = w; break; }
      }
      if (lim <= a0 || solidOnly) continue;
      // traffic still in the lane that feeds the other path
      let seen = 0;
      for (let e = this.elFront[fl]!; e >= 0 && seen < 5; e = this.enBehind[e]!) {
        const w = this.enV[e]!; if (w === v || this.el[w] !== fl || this.enGhost[e] || this.sideLead[w] === v) continue;
        seen++;
        const f = this.odo[w]! - this.enBase[e]!, dl = n.len[fl]! - f;
        if (dl > 75) break;
        const cw = this.commit[w]!, still = !cw && this.vel[w]! < 0.3;
        if (still && this.sideLead[w]! >= 0) break;
        if (this.route[w * RT] !== o) { if (still) break; continue; }
        const rw = this.rankOf(w, o); if (rw < 0) { if (still) break; continue; }
        if (!cw) {
          if (rw < rank || (rw === rank && !this.before(w, v))) { if (still) break; continue; }
          if (this.hold[w]! < this.base[w]! + n.len[fl]! + b0 - 0.5) { if (n.rule[o] === RULE.Signal ? rw === RANK_BEG && rank < rw && (this.why[w]! < 4 || this.why[w] === 7) && this.sig.greenFor(n.leg[o]!) < 3 : rw === rank && n.rule[o] === RULE.AllWay && this.wait[v]! < 12) { lim = Math.min(lim, a0); this.whom[v] = w; break; } if (still) break; continue; }
        } else if (this.commit[v] && this.commit[v]! < cw) continue;
        const vw = this.vel[w]!, vmw = Math.max(3, n.V[n.p0[o]!]!), extra = kind === CF.Merge ? 0.9 : 0;
        const wIn = this.reach(dl + b0, vw, this.amax[w]!, vmw);
        if (wIn < tOut + margin + extra && this.reach(dl + b1 + this.len[w]!, vw, this.amax[w]!, vmw) > tIn - margin) { lim = Math.min(lim, a0); this.whom[v] = w; break; }
      }
    }
    return lim;
  }
  /** Whoever has stood at the line of a side street for so long is let in by those on the main road who can still stop comfortably; a streetcar, which needs 30 m at once, much sooner. */
  private begged(w: number): boolean { return this.halted[w] === 1 && this.wait[w]! > (this.tram[w]! >= 0 ? 8 : 34 + 14 * this.care[w]!) && this.vel[w]! < 2.5; }
  /** Whoever wanted to turn and has stood at the line through a whole cycle is let go first by those who have not entered yet, or new cyclists and cars come before it at every green: they give it three seconds (see conflicts). */
  private missed(w: number): boolean { return this.halted[w] === 1 && this.wait[w]! > 70 + 20 * this.care[w]! && this.vel[w]! < 2.5 && this.type[w] !== VT.Cyclist; }
  /**
   * w stands and does not come within the next `d` metres, whatever it is allowed to do: because of somebody who stands in front of it, or because it waits for people or for others itself.
   * Without this, two who turn left from opposite sides, each with somebody behind who wants to go straight on, wait for one another for ever; so do a cyclist on a crossing, a car that
   * goes first, and whoever is on foot between them.
   */
  private boxed(w: number, d: number): boolean { return this.vel[w]! < 0.3 && ((this.leadV[w]! < 0.3 && this.gapTo[w]! < d + 1) || (this.wait[w]! > 1.5 && this.hold[w]! - this.odo[w]! < d)); }
  /** Tie-break between equals: who stopped first, then who is nearer, then the older vehicle. */
  private before(w: number, v: number): boolean {
    if (this.halted[w] && this.halted[v]) return this.haltT[w]! < this.haltT[v]! || (this.haltT[w] === this.haltT[v] && this.id[w]! < this.id[v]!);
    if (this.halted[w] !== this.halted[v]) return this.halted[w] === 1;
    return this.id[w]! < this.id[v]!;
  }

  /** First place on element `el` where v must wait for people, as arc length, or INF. sF = front of v on el. */
  private people(v: number, el: number, sF: number): number {
    const n = this.net, L = this.load, vv = this.vel[v]!, hw = this.wid[v]! / 2 + (this.type[v] === VT.Cyclist ? 0.36 : 0.55), a = this.amax[v]!;
    for (let k = n.xhS[el]!, ke = n.xhS[el + 1]!; k < ke; k++) {
      const q = n.xhC[k]!, m = L.n[q]!; if (!m && !L.claim[q]) continue;
      const s0 = n.xh0[k]!, s1 = n.xh1[k]!; if (sF > s0 + 0.4) continue; // on it already: clear it
      if (s0 - sF > 45) break;
      if (this.wait[v]! > 8 && s0 - sF < 26 && this.vel[v]! < 0.5) L.yield(q, this.ctx.clock);
      const vm = Math.max(3, n.V[n.p0[el]!]!), tIn = this.reach(s0 - sF, vv, a, vm), tOut = this.reach(s1 + this.len[v]! - sF, vv, a, vm), u = n.xhU[k]!;
      if (L.claim[q] && s0 - sF > (vv * vv) / 5 + 1.5) return s0 - 1.2;
      const nose = sF > s0 - 0.35 ? this.wid[v]! / 2 + 0.15 : INF; // over the stripes: people stop beside it and wait for it to go on, see scan() in peds.ts
      for (let i = q * CrossLoad.MAX, ie = i + m; i < ie; i++) {
        const pv = L.v[i]!, sp = Math.abs(pv), rel = pv >= 0 ? u - L.u[i]! : L.u[i]! - u;
        if (rel < -hw || (sp < 0.2 && Math.abs(rel) > nose)) continue; // already past my side, or waiting for me
        if (rel <= hw + 0.4) { if (sp < 0.2 || (rel + hw) / sp > tIn - 0.4) return s0 - 1; continue; }
        if (sp < 0.2) continue;
        if ((rel - hw) / sp < tOut + 0.7 && (rel + hw) / sp > tIn - 0.5) return s0 - 1;
      }
    }
    return INF;
  }

  /** Metres that v leaves free for somebody who has long been waiting for a place in the same street, from connector o: or a stream that always comes first fills it every time. */
  private kept(v: number, o: number): number {
    const n = this.net, fl = n.from[o]!; let e = this.elFront[fl]!; while (e >= 0 && this.el[this.enV[e]!] !== fl) e = this.enBehind[e]!; if (e < 0) return 0;
    const w = this.enV[e]!; if (w === v || this.commit[w] || this.route[w * RT] !== o || !this.begged(w) || this.wait[w]! < this.wait[v]! + 12 || (n.rule[fl] === RULE.Signal && this.sig.light(n.leg[fl]!) !== GREEN)) return 0;
    return this.len[w]! + 2.5;
  }
  /** Is there room for all of v on the far side of the junction? */
  private room(v: number, c: number): boolean {
    const n = this.net, t = n.to[c]!;
    if (n.flag[t]! & F.Exit && n.len[t]! < 30) return true;
    let need = this.len[v]! + this.s0[v]! * 0.6;
    for (let k = n.inS[t]!; k < n.inS[t + 1]!; k++) {
      const o = n.inL[k]!; if (o !== c && !(n.flag[o]! & F.Bike)) need += this.kept(v, o); if (!this.elN[o]) continue;
      for (let e = this.elRear[o]!; e >= 0; e = this.enAhead[e]!) { const w = this.enV[e]!; if (w !== v && this.el[w] === o) need += this.len[w]! + 1.8; }
    }
    const r = this.elRear[t]!;
    if (r >= 0) {
      const w = this.enV[r]!, back = this.odo[w]! - this.enBase[r]! - this.len[w]!, vw = this.vel[w]!;
      if (back + (vw > 1.2 ? vw * 2.2 : 0) < need) return false;
    }
    const q = this.tail?.(t); if (q && q[0]! + (q[1]! > 1.2 ? q[1]! * 2.2 : 0) < need) return false;
    if (n.len[t]! < need && !(n.flag[t]! & F.Exit)) {
      // a stub between two junctions: only go if the next one can be taken in the same move
      const c2 = this.route[v * RT + 2]!;
      if (c2 >= 0 && n.kind[c2] === CONN) {
        if (n.rule[t] === RULE.Signal && this.sig.light(n.leg[t]!) !== GREEN) return false;
        const t2 = n.to[c2]!, r2 = this.elRear[t2]!;
        if (r2 >= 0) { const w = this.enV[r2]!; if (this.odo[w]! - this.enBase[r2]! - this.len[w]! + n.len[t]! + this.vel[w]! * 2 < need) return false; }
      }
    }
    return true;
  }

  /** Development aid: why v is standing and for whom (see dev/). */ readonly why: Uint8Array; readonly whom: Int32Array;
  /** Red lights and stop signs at the end of short streets beyond the next junction. */
  private beyond(v: number, V: number): number {
    const n = this.net, o = v * RT, look = 18 + (V * V) / 3.2; let at = this.base[v]! + n.len[this.el[v]!]!;
    for (let k = 0; k < RT; k++) {
      const R = this.route[o + k]!; if (R < 0 || at - this.odo[v]! > look) break;
      at += n.len[R]!;
      if (n.kind[R] !== LANE || at - this.odo[v]! > look) continue;
      const r = n.rule[R]!;
      if (r === RULE.Stop || r === RULE.AllWay || (r === RULE.Signal && this.sig.light(n.leg[R]!) !== GREEN)) return at - 0.35 - 0.9 * this.care[v]!;
    }
    return INF;
  }
  /** Where to wait for a chance to get over if the lane is closed ahead: so far behind whoever stands there that one can still pull out. Who is past that place, or too fast for it, drives up to them, or up to the first barrel. */
  private short(v: number, V: number): number {
    const n = this.net; let at = this.base[v]!, el = this.el[v]!;
    for (let k = 0; k < 3 && el >= 0; k++) { const q = this.shutAt[el]!; if (q > 0) { const stop = at + q - 13.5 - 1.5 * this.care[v]!, left = stop - this.odo[v]!; return left > (V * V) / 4.6 - 1.5 ? Math.max(stop, this.odo[v]!) : this.shutTo[el]! > q && at + q > this.odo[v]! ? Math.max(at + q - 1, this.odo[v]!) : INF; } at += n.len[el]!; el = this.route[v * RT + k]!; }
    return INF;
  }
  /** Decide where v has to stand still. */
  private plan(v: number): void {
    const n = this.net, E = this.el[v]!, s = this.odo[v]! - this.base[v]!, V = this.vel[v]!, base = this.base[v]!;
    let hold = n.kind[E] === CONN || n.len[E]! < 60 ? this.beyond(v, V) : INF;
    const p = n.xhS[E] === n.xhS[E + 1] ? INF : this.people(v, E, s);
    if (p < INF) { hold = Math.min(hold, base + Math.max(p, s)); if (p - s < 12) this.ring(v); }
    if (this.shuts && !this.warn[v]) hold = Math.min(hold, this.short(v, V));
    if (n.kind[E] === CONN) {
      if (!this.commit[v]) {
        const rank = this.rankOf(v, E);
        let lim = this.conflicts(v, E, s, rank, false);
        if (p < lim && this.wait[v]! < 6) lim = p; // after a while: up to the crosswalk at the far side, or those behind me stand on the near one for ever
        const w = n.waitS[E]!; this.why[v] = lim < INF ? 1 : 0;
        if (lim < INF && s <= Math.max(w, 0) + 0.6) hold = Math.min(hold, base + Math.max(w, s));
        else this.commit[v] = this.seq++;
      }
      if (this.commit[v]) { const lim = this.conflicts(v, E, s, RANK_CLEAR, true); this.why[v] = lim < INF ? 2 : 0; if (lim < INF) hold = Math.min(hold, base + Math.max(s, lim - 0.5)); }
      this.hold[v] = hold;
      return;
    }
    const c = this.route[v * RT]!, len = n.len[E]!, d = len - s;
    if (c < 0) { this.hold[v] = n.flag[E]! & F.Exit ? hold : Math.min(hold, base + len - 1); return; }
    const rule = n.rule[E]!, grip = 1 - 0.45 * this.ctx.slick;
    if (d > Math.max(16, (V * V) / (3.4 * grip) + 14)) { this.commit[v] = 0; this.hold[v] = hold; return; }
    const line = base + len - 0.35 - 0.9 * this.care[v]!, late = this.commit[v]! > 0 && (V * V) / 7 + 0.15 * V > line - this.odo[v]!; // too late to change one's mind
    if (d < 3.4 && V < 0.35 && !this.halted[v]) { this.halted[v] = 1; this.haltT[v] = this.ctx.clock; }
    let rank: number = rule !== RULE.Signal && this.begged(v) ? RANK_BEG : n.prio[c]!, go = true;
    if (rule === RULE.Signal) {
      const g = this.sig.light(n.leg[E]!);
      if (g === GREEN) rank = this.rankOf(v, c);
      else {
        const stopNow = (V * V) / (2 * (g === AMBER ? 2.7 * (1 - 0.2 * this.ctx.slick) : 5 * grip)) + (g === AMBER ? 0.2 * V : 0) + 0.4, turn = n.turn[c]!;
        if (g === AMBER) { if (d > stopNow && !(turn === TURN.Left && this.halted[v] && d < 3.5)) go = false; rank = RANK_GREEN + 10; }
        else if (d <= stopNow && V > 2) rank = RANK_GREEN + 10; // caught in the dilemma zone
        else if (v === this.urgent && this.wait[v]! + this.ctx.clock - this.haltT[v]! > 1 && (this.halted[v] || V < 4.5)) rank = RANK_RTOR + 1; // lights and siren: slowly, and only when everybody lets it through
        else if (turn === TURN.Right && this.halted[v] && this.ctx.clock - this.haltT[v]! > 1.2 + this.care[v]! && !(n.flag[c]! & (F.NoRtor | F.Bike)) && this.len[v]! < 7) rank = RANK_RTOR;
        else go = false;
      }
    } else if (rule === RULE.Stop || rule === RULE.AllWay) { if (!this.halted[v] || this.ctx.clock - this.haltT[v]! < 0.5 + 0.7 * this.care[v]!) go = false; }
    this.why[v] = go ? 0 : 3; if (go && !late && this.urgent >= 0 && this.heeds?.(v, c)) { go = false; this.why[v] = 8; }
    if (go && n.turn[c] === TURN.Right && this.squeezed(v, E)) { go = false; this.why[v] = 6; }
    if (go) { if (!this.first(v)) { go = false; this.why[v] = 4; } else if (!this.room(v, c)) { go = false; this.why[v] = 5; } else if (!this.clearStart(v, c)) { go = false; this.why[v] = 6; } if (late && V > 2.5) go = true; }
    if (!go) { this.commit[v] = 0; this.hold[v] = Math.min(hold, line); return; }
    let lim = this.conflicts(v, c, -d, rank, false);
    const w = this.people(v, c, -d), turn = n.turn[c]!;
    if (w < INF && w + d < 12) this.ring(v);
    if (w < 6) lim = 0; // someone right in front of the bumper
    else if (w < INF) { if (turn === TURN.Right) hold = Math.min(hold, base + len + w); else lim = Math.min(lim, w); }
    if (this.commit[v] && V < 0.15 && this.ctx.clock - this.goT[v]! > 3) { this.commit[v] = 0; this.hold[v] = Math.min(hold, line); return; } // boxed in: let others go
    if (lim === INF) { if (!this.commit[v]) { this.commit[v] = this.seq++; this.goT[v] = this.ctx.clock; } }
    else if (late && V > 2.5 && w >= 6 && lim > 1) { this.why[v] = 7; hold = Math.min(hold, base + len + lim - 0.5); } // rolls on and waits further in
    else { this.why[v] = 7; this.commit[v] = 0; hold = Math.min(hold, n.waitS[c]! > 0 && lim > n.waitS[c]! ? base + len + n.waitS[c]! : line); }
    this.hold[v] = hold;
  }
  /** A cyclist waits at the line in the corner I would cut across. */
  private squeezed(v: number, E: number): boolean {
    const n = this.net, b = n.beside[E]!; if (b < 0 || this.wait[v]! > 25 || this.type[v] === VT.Cyclist || n.besideGap[E]! > 2.6) return false;
    for (let e = this.elFront[b]!; e >= 0; e = this.enBehind[e]!) { const w = this.enV[e]!; if (this.el[w] !== b) continue; const d = n.len[b]! - (this.odo[w]! - this.enBase[e]!); return d < 5 + this.vel[w]! * 1.5; }
    return false;
  }
  /** Nobody of my own lane is still between me and the line. */
  private first(v: number): boolean {
    let a = this.enAhead[this.vNew[v]!]!; const q = this.sideLead[v]!; if (v === this.urgent) while (a >= 0 && this.passes(v, this.enV[a]!)) a = this.enAhead[a]!;
    if (q >= 0 && this.alive[q] && !this.commit[q]) return false;
    if (a < 0) return true;
    const w = this.enV[a]!;
    return this.el[w] !== this.el[v] || this.commit[w] !== 0;
  }
  /** Do not roll into the junction just to stand on the crosswalk behind someone. */
  private clearStart(v: number, c: number): boolean {
    const n = this.net, x = n.xhS[c]!, zebra = x < n.xhS[c + 1]! && n.xh0[x]! < 5 ? n.xh1[x]! : 0, need = this.len[v]! + zebra + 0.8;
    if (this.tailOn(c, INF) < need) return false;
    for (let k = n.cfS[c]!; k < n.cfS[c + 1]!; k++) if (n.cfK[k] === CF.Diverge && this.elN[n.cfO[k]!]! && this.tailOn(n.cfO[k]!, n.cfB1[k]!) < Math.min(need, n.cfA1[k]!)) return false;
    return true;
  }
  /** Rear bumper of the last slow vehicle on a connector, if it is before `before`. */
  private tailOn(c: number, before: number): number {
    const e = this.elRear[c]!; if (e < 0) return INF;
    const w = this.enV[e]!, r = this.odo[w]! - this.enBase[e]! - this.len[w]!;
    return this.vel[w]! < 2.4 && r < before ? r : INF;
  }

  // ------------------------------------------------------------------------------------------------ car following

  private closer(gap: number, w: number): void { if (gap < this.L[0]!) { this.L[0] = gap; this.L[1] = this.vel[w]!; } }

  /** Vehicles that share the first or the last metres of connector c with v. sc = front of v relative to c. */
  private siblings(v: number, c: number, sc: number): void {
    const n = this.net;
    for (let k = n.cfS[c]!, ke = n.cfS[c + 1]!; k < ke; k++) {
      const kind = n.cfK[k]!; if (kind === CF.Cross) continue;
      const o = n.cfO[k]!; if (!this.elN[o]) continue;
      if (kind === CF.Diverge) {
        const lim = n.cfB1[k]!; if (sc > n.cfA1[k]!) continue;
        for (let e = this.elRear[o]!; e >= 0; e = this.enAhead[e]!) {
          const w = this.enV[e]!; if (w === v) continue;
          const f = this.odo[w]! - this.enBase[e]!, r = f - this.len[w]!;
          if (r > lim) break;
          if (f > sc) this.closer(r - sc, w);
        }
      } else {
        const dv = n.len[c]! - sc, a0 = n.cfA0[k]!, b0 = n.cfB0[k]!, inside = sc > a0 - 0.25;
        for (let e = this.elRear[o]!; e >= 0; e = this.enAhead[e]!) {
          const w = this.enV[e]!; if (w === v) continue;
          const f = this.odo[w]! - this.enBase[e]!, dw = n.len[o]! - f;
          if (dw >= dv || f < b0 - (inside ? 0.25 : 1) || !this.commit[w]) continue;
          this.closer(Math.max(dv - dw - this.len[w]!, a0 - sc - 0.5), w);
        }
      }
    }
  }
  private leader(v: number): void {
    const n = this.net, E = this.el[v]!, s = this.odo[v]! - this.base[v]!, V = this.vel[v]!, L = this.L;
    L[0] = INF; L[1] = 0;
    for (let a = this.enAhead[this.vNew[v]!]!; a >= 0; a = this.enAhead[a]!) { const w = this.enV[a]!; if (w === v || (v === this.urgent && this.passes(v, w))) continue; const d = this.odo[w]! - this.enBase[a]! - this.len[w]! - s; this.closer(v === this.urgent && this.give[w] ? this.pullOut(v, d) : d, w); const q = this.enAhead[a]!; if (!this.enGhost[a] && (q < 0 || !this.enGhost[q])) break; }
    // a lane change in progress: mind the old lane as well
    const g = this.ghost[v]!;
    if (g >= 0 && this.wait[v]! < 6) { const a = this.enAhead[g]!; if (a >= 0 && this.enV[a] !== v) { const w = this.enV[a]!, d = this.odo[w]! - this.enBase[a]! - this.len[w]! - (this.odo[v]! - this.enBase[g]!); if (this.latA[v] !== 0 && Math.abs(this.latA[v]!) - Math.abs(this.lateral(v, this.odo[v]! + Math.max(0, d)) - this.bias[v]!) < (this.wid[v]! + this.wid[w]!) / 2 + 0.35) this.closer(d, w); } }
    const sl = this.sideLead[v]!;
    if (sl >= 0 && this.alive[sl]) {
      const on = this.el[sl]!, N = this.route[v * RT]!;
      if (on === n.beside[E] || on === n.right[E]) this.closer(this.sideS(sl, E) - this.len[sl]! - s + 0.4, sl); else if (N >= 0 && on === n.beside[N]) this.closer(n.len[E]! - s + this.sideS(sl, N) - this.len[sl]! + 0.4, sl);
    }
    const q = this.guest[v]!; if (q >= 0) { if (this.host[q] !== v || this.ctx.clock > this.till[q]! || (this.el[q] !== n.left[E] && this.el[q] !== n.right[E])) this.guest[v] = -1; else this.closer(this.sideS(q, E) - this.len[q]! - s - 1.3, q); }
    let dist = n.len[E]! - s;
    const look = 14 + V * 2.2 + (V * V) / 4;
    if (n.kind[E] === CONN) this.siblings(v, E, s);
    for (let k = 0; k < RT && dist < look && dist < L[0]!; k++) {
      const R = this.route[v * RT + k]!; if (R < 0) break;
      if (n.kind[R] === CONN) this.siblings(v, R, -dist);
      let e = this.elRear[R]!; if (v === this.urgent) while (e >= 0 && this.passes(v, this.enV[e]!)) e = this.enAhead[e]!;
      if (e >= 0) { const w = this.enV[e]!; if (w !== v) { this.closer(dist + this.odo[w]! - this.enBase[e]! - this.len[w]!, w); break; } }
      dist += n.len[R]!;
    }
  }

  /** Lanes in which nobody new sets off, because the one on call may be on that half of the road. */
  spared(el: number): boolean { const n = this.net, E = this.el[this.urgent]!, R = this.route[this.urgent * RT]!; return el === n.opp[n.kind[E] === CONN ? n.from[E]! : E] || (R >= 0 && el === n.opp[n.kind[R] === CONN ? n.to[R]! : R]); }
  /** The gap that u behind somebody who stands aside may use: it keeps enough to steer out past them, the less the further it is over already. */
  private pullOut(u: number, d: number): number { return Math.max(Math.min(d, 1.6), d - (this.dodge < -0.4 ? Math.max(0, this.bias[u]! - this.dodge) / 0.36 : 4.5)); }
  /** Does w stand so far aside, or is it so far over in the lane to the right, that the one on call gets past? */
  private passes(u: number, w: number): boolean {
    const n = this.net, E = this.el[u]!, W = this.el[w]!, R = n.right[E]!; if (this.vel[w]! > 2.2 || (W === E ? !this.give[w] : W !== R || R < 0)) return false;
    return Math.min(this.lateral(w, this.odo[w]!), this.lateral(w, this.odo[w]! - this.len[w]!)) + (W === E ? 0 : (n.laneW[E]! + n.laneW[R]!) / 2) - this.lateral(u, this.odo[u]!) > (this.wid[u]! + this.wid[w]!) / 2 + 0.15 + (W === E ? 0 : Math.abs(Math.sin(this.yaw[w]! - this.yaw[u]!)) * this.len[w]! * 0.5);
  }
  /** Front of w (on the parallel lane) in arc length of lane E. */
  private sideS(w: number, E: number): number { return this.net.across(this.el[w]!, E, this.odo[w]! - this.base[w]!); }
  /** Cars and kerb cyclists share the road: cars swing out to pass, whoever does not fit waits behind. */
  private abreast(v: number): void {
    const n = this.net, E = this.el[v]!, P = n.beside[E]!;
    this.sideLead[v] = -1; if (this.moor[v] === 2 || this.warn[v]) return; const bike = this.type[v] === VT.Cyclist;
    if (P < 0) { if (n.kind[E] === LANE) this.biasT[v] = this.past(v, E, n.right[E]! < 0 ? this.home(v) : this.beyondMe(v, E, n.right[E]!)); if (!bike) this.around(v, E); return; }
    const gap = n.besideGap[E]!, hw = this.wid[v]! / 2; if (bike && this.crossed(v, E, P, gap)) return;
    if (gap - hw - 0.3 > 0.95) { this.biasT[v] = this.past(v, E, this.home(v)); if (!bike) this.around(v, E); return; }
    const s = this.odo[v]! - this.base[v]!, V = this.vel[v]!, look = 6 + V * 3.1; let shift = this.home(v);
    for (let e = this.elRear[P]!; e >= 0; e = this.enAhead[e]!) {
      const w = this.enV[e]!; if (this.enGhost[e]) continue;
      const f = this.sideS(w, E), r = f - this.len[w]!;
      if (this.el[w] !== P || f < s - this.len[v]! - 1) continue;
      if (r > s + look) break;
      if (bike) {
        const tight = 0.42 - (gap + this.bias[v]! - this.bias[w]! - this.wid[w]! / 2 - 0.3); if (tight > 0 && r < s + 0.5) shift = Math.max(shift, Math.min(0.24, this.bias[v]! + tight));
        // a wide vehicle ahead leaves no gap at the kerb
        if (r > s - 0.8 && gap + this.bias[v]! - this.bias[w]! - this.wid[w]! / 2 - 0.3 < 0.12 && this.vel[w]! < V + 0.5) { this.sideLead[v] = w; break; }
      } else {
        const need = hw + 0.3 + 0.55 - gap - this.bias[w]!, own = Math.max(0, n.laneW[E]! / 2 - hw - 0.04); let room = Math.min(0.95, own + 0.4, Math.max(0, this.aisle(v, E, -1)));
        if (need > own && (n.kind[E] === CONN || (n.opp[E]! >= 0 && this.oncoming(E, s, V)) || (n.left[E]! >= 0 && this.bias[v]! > -own - 0.1 && this.flanked(v, E, s, V)))) room = own;
        if (need <= room + 0.12) { shift = Math.min(shift, -Math.max(0, need)); if (this.late(v, need, r - s, w)) { this.sideLead[v] = w; break; } }
        else { shift = Math.min(shift, -Math.max(0, room)); if (r > s - 0.6 && this.vel[w]! < V + 1) { this.sideLead[v] = w; break; } }
      }
    }
    this.biasT[v] = this.past(v, E, shift); if (!bike && this.sideLead[v]! < 0) this.around(v, E);
  }
  /** Would v be beside cyclist w, d metres ahead, before it has moved `need` metres to the left? */
  private late(v: number, need: number, d: number, w: number): boolean { const miss = need + this.bias[v]! - 0.12; return miss > 0 && d > -0.6 && d - 1.2 < (miss / 0.55) * (this.vel[v]! - this.vel[w]!); }
  /** Cyclists just after the junction ahead of v: move over in time or stay behind. */
  private around(v: number, E: number): void {
    const n = this.net, N = this.route[v * RT]!; if (N < 0 || n.kind[N] !== LANE || n.flag[N]! & F.Bike) return; const P = n.beside[N]!, left = n.len[E]! - this.odo[v]! + this.base[v]!, V = this.vel[v]!, look = 4 + V * 2.6; if (P < 0 || left > look) return;
    const hw = this.wid[v]! / 2, own = Math.max(0, n.laneW[N]! / 2 - hw - 0.04);
    for (let e = this.elRear[P]!; e >= 0; e = this.enAhead[e]!) {
      const w = this.enV[e]!; if (this.enGhost[e] || this.el[w] !== P) continue; const d = left + this.sideS(w, N) - this.len[w]!; if (d > look) return;
      const need = hw + 0.85 - n.besideGap[N]! - this.bias[w]!; if (need > 0 && n.kind[E] === CONN) this.biasT[v] = Math.min(this.biasT[v]!, -Math.min(need, own)); if (this.late(v, need, d, w)) { this.sideLead[v] = w; return; }
    }
  }
  /** Somebody on the way to or from the kerb is right across cyclist v's strip: wait behind. */
  private crossed(v: number, E: number, P: number, gap: number): boolean {
    const s = this.odo[v]! - this.base[v]!, look = 6 + this.vel[v]! * 3.1;
    for (let e = this.elRear[P]!; e >= 0; e = this.enAhead[e]!) {
      const w = this.enV[e]!; if (this.enGhost[e] || this.el[w] !== P || (this.moor[w] !== 2 && this.latA[w]! < 0.5)) continue; const r = this.sideS(w, E) - this.len[w]!; if (r < s - 1) continue; if (r > s + look) return false;
      const a = this.lateral(w, this.odo[w]!), b = this.lateral(w, this.odo[w]! - this.len[w]!), hw = this.wid[w]! / 2; if (Math.max(a, b) + hw > gap - 0.5 && (this.moor[w] !== 2 || Math.min(a, b) - hw < gap + 0.5)) { this.sideLead[v] = w; this.biasT[v] = this.past(v, E, this.home(v)); return true; }
    }
    return false;
  }
  /** Keep a hand's breadth from whatever stands beside the lane, wherever else in it I would rather be. */
  private past(v: number, E: number, shift: number): number { return Math.min(this.aisle(v, E, 1), Math.max(-this.aisle(v, E, -1), shift)); }
  /** How far v can move to one side (1 right, -1 left) of its path. Cyclists mind what stands beside the lane that their strip belongs to. */
  aisle(v: number, E: number, side: 1 | -1): number {
    if (this.tram[v]! >= 0) return INF; const n = this.net, P = n.beside[E]!, strip = P >= 0 && (n.flag[E]! & F.Bike) !== 0, L = strip ? P : E, k = L * 2 + (side > 0 ? 1 : 0), o = this.byOff[k]!, hw = this.wid[v]! / 2, all = side < 0 && !strip ? Math.max(0, this.open[E]! - 0.25 - hw) : INF; if (o === 0) return all;
    const at = this.odo[v]! - this.base[v]!, s = strip ? n.across(E, L, at) : at; if (s < this.byS0[k]! - 12 - this.vel[v]! * 2.5 || s - this.len[v]! > this.byS1[k]!) return all;
    return Math.min(all, o - (strip ? side * n.besideGap[E]! + 0.24 : 0.34) - hw);
  }

  /** Where to keep in the lane with someone in the lane to the right who swings out around a cyclist or stands half way between the lanes: left of them, or else behind. */
  private beyondMe(v: number, E: number, R: number): number {
    const n = this.net, s = this.odo[v]! - this.base[v]!, V = this.vel[v]!, hw = this.wid[v]! / 2, gap = (n.laneW[E]! + n.laneW[R]!) / 2 - hw - (this.tram[v]! >= 0 ? 0.03 : 0.2), own = Math.max(0, n.laneW[E]! / 2 - hw - 0.04); let shift = this.home(v);
    for (let e = this.elRear[R]!; e >= 0; e = this.enAhead[e]!) {
      const w = this.enV[e]!; if (this.enGhost[e] || this.el[w] !== R) continue;
      const f = this.sideS(w, E), r = f - this.len[w]!; if (f < s - 1) continue; if (r > s + 5 + V * 2.4) break;
      const most = gap + Math.min(this.lateral(w, this.odo[w]!), this.lateral(w, this.odo[w]! - this.len[w]!)) - this.wid[w]! / 2; // so far to the right is free
      if (most >= shift) continue;
      if (most > -own - 0.05) shift = most; else { shift = Math.min(shift, -own); if (r > s - 0.5) { this.sideLead[v] = w; break; } }
    }
    return shift;
  }
  /** Somebody is beside me in the lane to the left, or will be in a moment. */
  private flanked(v: number, E: number, s: number, V: number): boolean {
    const n = this.net, L = n.left[E]!;
    for (let e = this.elRear[L]!; e >= 0; e = this.enAhead[e]!) { const w = this.enV[e]!, f = n.across(L, E, this.odo[w]! - this.enBase[e]!); if (f - this.len[w]! > s + 5 + V) break; if (f > s - this.len[v]! - 3 - Math.max(0, this.vel[w]! - V) * 2.5) return true; }
    return false;
  }

  /** Someone is coming the other way within the time it takes to pass a cyclist. */
  private oncoming(E: number, s: number, V: number): boolean {
    const n = this.net, o = n.opp[E]!, at = n.len[o]! * (1 - s / Math.max(1, n.len[E]!));
    for (let e = this.elRear[o]!; e >= 0; e = this.enAhead[e]!) { const w = this.enV[e]!, f = this.odo[w]! - this.enBase[e]!, d = at - f; if (d > -this.len[w]! - 6 && d < 12 + (V + this.vel[w]!) * 2.6) return true; }
    return false;
  }

  /** Improved IDM: free acceleration a0 combined with the interaction term for a gap. */
  private iidm(v: number, V: number, v0: number, gap: number, vl: number, T: number, s0: number): number {
    const a = this.amax[v]!, b = this.bcom[v]!;
    const q = V / Math.max(0.1, v0), free = V <= v0 ? a * (1 - q * q * q * q) : Math.max(-3.2, (v0 - V) * 1.9);
    if (gap > 160) return free;
    const want = s0 + Math.max(0, V * T + (V * (V - vl)) / (2 * Math.sqrt(a * b))), z = want / Math.max(0.05, gap);
    if (z >= 1) return Math.min(free, a * (1 - z * z));
    return V <= v0 && free > 0.01 ? free * (1 - Math.pow(z, (2 * a) / free)) : free;
  }

  /** Nobody brakes much harder than the situation asks for: at most a third more than would just suffice to stop `room` ahead, or behind someone at speed vl. */
  private enough(v: number, a: number, V: number, vl: number, room: number): number {
    const b = this.bcom[v]!; if (a >= -b) return a;
    const d = Math.max(0.15, room), u = Math.max(0, V - vl);
    return Math.max(a, -Math.max(b, 1.35 * Math.max((u * u) / (2 * d), (V * V) / (2 * d + (vl * vl) / 3.5))));
  }
  /** Come to rest `gap` ahead: car following until walking pace, then even braking that ends there, instead of creeping for ever. */
  private rest(v: number, V: number, v0: number, gap: number, T: number, s0: number): number {
    const a = this.iidm(v, V, v0, gap, 0, T, s0); if (V > 1.6 || V < 0.02 || gap > s0 + 2.5) return a;
    const even = -(V * V) / (2 * Math.max(0.04, gap - s0)); if (even > -0.3) return a;
    const w = clamp01((1.6 - V) / 0.5); return a * (1 - w) + Math.max(-4, even) * w;
  }

  /** Speed that a queue allows at arc length s of lane el, or before it. */
  private slowed(el: number, s: number): number { const c = this.crawl[el]!; if (c >= INF || s > this.crawl1[el]!) return INF; const d = this.crawl0[el]! - s; return d > 0 ? Math.sqrt(c * c + 3 * d) : c; }
  private accelerate(v: number): void {
    const n = this.net, E = this.el[v]!, s = this.odo[v]! - this.base[v]!, V = this.vel[v]!, slick = this.ctx.slick, ride = RIDES[this.type[v]!]!, ahead = V * 0.55;
    // speed the road allows: under the car, half a second ahead because the foot lags behind, and at the start of what comes next
    let lim = Math.min(this.bendAt(v, E, s - this.oh[v]! - this.wb[v]! * 0.5), this.bendAt(v, E, s), this.bendAt(v, E, s + ahead)), d = n.len[E]! - s;
    for (let k = 0; k < RT && d < 80; k++) { const R = this.route[v * RT + k]!; if (R < 0) break; const q = this.crawls && this.tram[v]! < 0 && v !== this.urgent ? Math.min(this.slowed(R, -d), this.bendAt(v, R, ahead - d)) : this.bendAt(v, R, ahead - d); if (q < lim) lim = Math.min(lim, Math.sqrt(q * q + 2 * ride.ease * Math.max(0, d - ahead))); d += n.len[R]!; }
    if (this.crawls && this.tram[v]! < 0 && v !== this.urgent) lim = Math.min(lim, this.slowed(E, s));
    if (this.moor[v]) lim = Math.min(lim, Math.sqrt(4.3 * 4.3 + 2 * 1.3 * Math.max(0, this.berth[v]! - this.curve[v]! - 1 - this.odo[v]!)));
    const lock = Math.abs(this.steer[v]!); if (lock > 0.05) lim = Math.min(lim, Math.max(1.6, Math.sqrt((1.2 * ride.side * this.wb[v]!) / Math.tan(lock)))); // and no faster than the front wheels are turned
    let v0 = Math.min(lim, n.limit[E]! * this.pace[v]!) * (1 - 0.32 * slick);
    if (this.type[v] === VT.Cyclist) v0 = Math.min(v0, 11.1 * this.pace[v]!);
    if (this.give[v]) v0 = Math.min(v0, this.give[v] === 2 ? 0.01 : 4); else if (v === this.urgent && this.dodge < -0.4) v0 = Math.min(v0, this.bias[v]! - this.dodge > 0.12 ? 3 : 6.5);
    this.leader(v);
    const T = this.T[v]! * (1 + 0.6 * slick), gap = this.L[0]!;
    const vl = this.L[1]!, s0 = this.s0[v]!; this.gapTo[v] = gap; this.leadV[v] = vl; let a = this.enough(v, vl < 0.15 ? this.rest(v, V, v0, gap, T, s0) : this.iidm(v, V, v0, gap, vl, T, s0), V, vl, gap - s0 * 0.5);
    const h = Math.min(this.hold[v]!, this.stopAt[v]!, this.halt[v]!) - this.odo[v]!;
    if (h < 120) a = Math.min(a, h < 0.6 && V < 2.6 ? Math.max(-3, this.rest(v, V, v0, h, 0.7, 0.1)) : this.enough(v, this.rest(v, V, v0, h, 0.7, 0.1), V, 0, h - 0.05)); // rolled over the line: no need to slam on the brakes
    if (this.doorsOpen && this.tram[v]! < 0) { const g = this.doorGap(v, V); if (g < 60) a = Math.min(a, this.enough(v, this.rest(v, V, v0, g, 0.75, 0.2), V, 0, g - 0.1)); }
    if (this.ctx.playerOn && this.ctx.playerHigh === this.y[v]! > 2.4) { const g = this.playerGap(v, V); if (g < 90) { if (g < 12) this.ring(v); a = Math.min(a, this.enough(v, this.rest(v, V, v0, g, 0.8, 1.6), V, 0, g - 0.8)); if (g < 9 && V < 0.4 && this.wait[v]! > 2.5 + 4 * this.care[v]! && this.type[v] !== VT.Cyclist) this.hoot(v); } }
    this.them[v] = INF; if (this.own?.list.length) for (const o of this.own.list) { const g = this.ownGap(v, V, o); if (g >= 90) continue; const u = this.ownV, cross = this.sore[v]! > 0; if (u < 0.3 && g < 12) this.ring(v); const b = this.enough(v, u < 0.15 ? this.rest(v, V, v0, g, 0.9, 1.7) : this.iidm(v, V, v0, g, u, cross ? T * 0.6 : T, cross ? Math.min(s0, 1.4) : s0), V, u, g - 0.8); a = Math.min(a, b); if (o.mine) { this.them[v] = Math.min(this.them[v]!, g); if (V > 3.5 && b < SHARP && hypot(o.vx, o.vz) > 0.8) this.slight(v); } if (o.driven && g < 9 && V < 0.4 && u < 0.4 && this.wait[v]! > 3 + 6 * this.care[v]! && this.type[v] !== VT.Cyclist) this.hoot(v); }
    if (this.feetN && this.side.shops[n.edge[E]!]! > 0) { let g = INF; for (let k = 0; k < this.feetN; k += 2) g = Math.min(g, this.playerGap(v, V, this.feet[k]!, this.feet[k + 1]!)); if (g < 90) { if (g < 8) this.ring(v); a = Math.min(a, this.enough(v, this.rest(v, V, v0, g, 0.8, 1.6), V, 0, g - 0.8)); } }
    if (v === this.held && this.id[v] === this.heldId) a = Math.min(a, V < 0.05 ? 0 : -5.6); // the visitor waves at it
    if (V < 0.05) {
      // people take a moment before they move off
      if (a <= 0) this.wake[v] = this.ctx.clock + 0.15 + 0.75 * this.care[v]!;
      else if (this.ctx.clock < this.wake[v]!) a = 0;
    }
    this.ask[v] = clamp(a, -7.5 * (1 - 0.35 * slick), this.amax[v]! * (1 - 0.35 * slick) * Math.min(1, ride.power / Math.max(1, V)));
  }

  /** Who stops for the visitor, and its number (takeover.ts); -1 = nobody. */ held = -1; heldId = 0;
  /** The visitor's vehicles, see own.ts. */ own: Owned | null = null; /** How fast the one that `ownGap` found goes the same way, m/s. */ private ownV = 0;
  /** Free path length in front of v up to a vehicle of the visitor: where it stands, or where it will be by then if it comes across. */
  private ownGap(v: number, V: number, o: Own): number {
    const look = Math.min(60, 10 + V * 1.8 + (V * V) / 6), dx = o.x - this.fx[v]!, dz = o.z - this.fz[v]!, fast = hypot(o.vx, o.vz), far = look + o.hl + 4 + fast * 2; if (dx * dx + dz * dz > far * far) return INF;
    const hw = this.wid[v]! / 2 + 0.3, n = this.net, q = this.own!; let el = this.el[v]!, s = this.odo[v]! - this.base[v]!, k = 0;
    for (let d = 0; d < look; d += 1.2) {
      while (s > n.len[el]! && k < RT) { s -= n.len[el]!; const R = this.route[v * RT + k++]!; if (R < 0) return INF; el = R; }
      this.sample(el, s); const l = this.lateral(v, this.odo[v]! + d), hx = this.P[3]!, hz = this.P[4]!, x = this.P[0]! - hz * l, z = this.P[2]! + hx * l, along = o.vx * hx + o.vz * hz;
      if (Math.abs(this.P[1]! - o.y) > 2.5) { s += 1.2; continue; } // (one of the two is up on the expressway)
      if (q.apart(o, x, z) < hw) { this.ownV = Math.max(0, along); const g = d - 0.6; /* (whoever comes up to one that was left in the road stops early: its driver will want to turn) */ return Math.max(0.05, o.mine || !o.from ? g : Math.max(g - 5, Math.min(g, (V * V) / 5))); }
      if (o.driven && fast > 2 && along < 0.5 * fast && d > 2 && q.apart(o, x, z, Math.min(2.2, d / Math.max(3, V))) < hw + 0.3) { this.ownV = 0; return Math.max(0.05, d - 1.5); }
      s += 1.2;
    }
    return INF;
  }
  private hooted = 0;
  /** The visitor cut it off, or ran into it: the horn at once, headlights that flash, and it stays on their bumper and does not forget for a while. The timid ones get over it sooner. */
  slight(v: number): void {
    const c = this.ctx; if (this.tram[v]! >= 0) { if (c.clock > this.hooted) this.hoot(v); return; } if (this.sore[v]! > 0 && c.clock - this.hurt[v]! < 3.5) { this.sore[v] = Math.max(this.sore[v]!, 8); return; }
    this.sore[v] = 11 + 15 * (1 - this.care[v]!); this.hurt[v] = c.clock; this.rage[v] = 0; if (this.type[v] === VT.Cyclist) { c.ring(this.x[v]!, this.z[v]!, 0); return; } this.honks[v] = 2 + ((this.id[v]! >>> 3) % 3); this.horn[v] = c.clock + 0.12 + 0.3 * this.care[v]!;
  }
  /** Headlights that flash: three times, right after it happened. */ flashes(v: number): boolean { if (this.sore[v]! <= 0 || this.type[v] === VT.Cyclist) return false; const t = this.ctx.clock - this.hurt[v]! - 0.25; return t > 0 && t < 1.05 && (t / 0.35) % 1 < 0.5; }
  /** Who still resents them: a burst of honks now and then while they are in front. */
  private sulk(v: number, dt: number): void {
    const c = this.ctx; this.sore[v] = this.sore[v]! - dt; if (this.hot[v] || this.type[v] === VT.Cyclist) return; if (this.honks[v]! > 0) { if (c.clock < this.horn[v]!) return; if (hypot(this.x[v]! - c.x, this.z[v]! - c.z) < 170) c.emit('horn', this.x[v]!, this.z[v]!); this.hooted = c.clock + 1; this.honks[v] = this.honks[v]! - 1; this.horn[v] = c.clock + (this.id[v]! & 4 ? 0.3 : 0.44); return; }
    this.rage[v] = this.them[v]! < 22 ? this.rage[v]! + dt : 0; if (this.rage[v]! > 3.5 + 5 * this.care[v]! + (this.fits[v]! % 3)) { this.rage[v] = 0; this.fits[v] = (this.fits[v]! + 1) % 40; this.honks[v] = 1 + (this.fits[v]! % 3); }
  }
  /** A short honk (streetcars ring their gong instead); never more than one at a time. */
  private hoot(v: number): void {
    const c = this.ctx; if (c.clock < this.hooted) return; this.hooted = c.clock + 2.5 + 6 * this.care[v]!;
    if (hypot(this.x[v]! - c.x, this.z[v]! - c.z) < 140) c.emit(this.tram[v]! >= 0 ? 'bell' : 'horn', this.x[v]!, this.z[v]!);
  }
  /** An angry one behind somebody who is in the way: a burst of honks, a pause, the next. Not while the light is red. */
  private fume(v: number, dt: number): void {
    const c = this.ctx, id = this.id[v]!; if (this.honks[v]! > 0) { if (c.clock < this.horn[v]!) return; const q = burst(id, this.fits[v]!); if (hypot(this.x[v]! - c.x, this.z[v]! - c.z) < 170) c.emit('horn', this.x[v]!, this.z[v]!); this.hooted = c.clock + 2; this.horn[v] = c.clock + (--this.honks[v]! ? q.gap : q.rest); return; }
    const V = this.vel[v]!, free = this.gapTo[v]! > 7 + V * 1.3 || this.leadV[v]! > 0.7 * this.pace[v]! * this.net.limit[this.el[v]!]!, red = this.hold[v]! - this.odo[v]! < 60;
    this.rage[v] = free || red ? Math.max(0, this.rage[v]! - dt) : this.rage[v]! + dt; if (this.rage[v]! > 0.9 && c.clock > this.horn[v]!) { this.fits[v] = (this.fits[v]! + 1) % 40; this.honks[v] = burst(id, this.fits[v]!).honks; this.rage[v] = 0; }
  }
  /** Somebody on foot is in a cyclist's way. Not everybody rings. */
  private ring(v: number): void { if (this.type[v] === VT.Cyclist && this.vel[v]! > 1.5 && this.care[v]! < 0.6) this.ctx.ring(this.x[v]!, this.z[v]!, 9 + 26 * this.care[v]!); }
  /** Distance to the rear door of a streetcar that is letting people on and off in the lane to the left. */
  private doorGap(v: number, V: number): number {
    const n = this.net; let el = this.el[v]!, d = -(this.odo[v]! - this.base[v]!), k = 0;
    for (;;) {
      const at = this.doorAt[el]!; if (at > 0) { const g = d + at; if (g > (V > 3 ? (V * V) / 9 - 1 : -2.5)) return Math.max(0.02, g); }
      d += n.len[el]!; if (d > 45 || k >= RT) return INF;
      el = this.route[v * RT + k++]!; if (el < 0) return INF;
    }
  }
  /** Free path length in front of v up to somebody on foot, first of all the player. */
  private playerGap(v: number, V: number, px = this.ctx.px, pz = this.ctx.pz): number {
    const look = Math.min(45, 9 + V * 1.4 + (V * V) / 6), dx = px - this.fx[v]!, dz = pz - this.fz[v]!;
    if (dx * dx + dz * dz > (look + 6) * (look + 6)) return INF;
    const hw = this.wid[v]! / 2 + 0.55, n = this.net;
    let el = this.el[v]!, s = this.odo[v]! - this.base[v]!, k = 0;
    for (let d = 0; d < look; d += 1) {
      while (s > n.len[el]! && k < RT) { s -= n.len[el]!; const R = this.route[v * RT + k++]!; if (R < 0) return INF; el = R; }
      this.sample(el, s);
      const ox = px - this.P[0]!, oz = pz - this.P[2]!, fwd = ox * this.P[3]! + oz * this.P[4]!, side = -ox * this.P[4]! + oz * this.P[3]! - this.lateral(v, this.odo[v]! + d);
      if (fwd > -0.6 && fwd < 0.9 && Math.abs(side) < hw) return Math.max(0.05, d + fwd - 0.5);
      s += 1;
    }
    return INF;
  }

  // ------------------------------------------------------------------------------------------------ lane changes

  private considerLane(v: number): void {
    const n = this.net, E = this.el[v]!; this.aim[v] = 0; if (this.shuts && this.type[v] === VT.Cyclist) { this.roundWorks(v, E); return; }
    if (this.warn[v] || n.kind[E] !== LANE || this.latA[v] !== 0 || this.moor[v] || this.tram[v]! >= 0 || n.cnt[E]! < 2 || n.flag[E]! & F.Bike || (this.give[v] && (n.right[E]! < 0 || this.el[this.urgent] !== E))) return;
    const s = this.odo[v]! - this.base[v]!, V = this.vel[v]!, rem = n.len[E]! - s, want = this.want[v]!;
    let to = -1, must = false, tight = false; const shut = this.shuts ? this.shutAt[E]! - s : 0;
    if (shut > 0 && shut < 40 + V * 9) { to = this.wayOut(v, E, s); must = tight = to >= 0; if (tight) this.aim[v] = to === n.right[E] ? 1 : -1; }
    else if (this.urgent >= 0 && (v === this.urgent ? V < 4 && this.dodge >= INF && this.gapTo[v]! < 12 : this.chased(v, E, s))) { to = this.wayOut(v, E, s); must = tight = to >= 0; }
    else if (want >= 0) { to = n.idx[want]! > n.idx[E]! ? n.left[E]! : n.right[E]!; must = true; if (rem < 14) { this.want[v] = -1; return; } if (this.shuts && to >= 0 && this.shutTo[to]! > s - 6) return; }
    else {
      if (rem < 22 + V * 1.5 || this.type[v] === VT.Bus) return;
      // stuck behind something slow: is the lane next door moving?
      this.leader(v);
      const gap = this.L[0]!, vl = this.L[1]!, v0 = n.limit[E]! * this.pace[v]!;
      const call = v === this.urgent; if (call ? n.left[E]! < 0 : gap > 12 + V * 3 || vl > v0 * 0.6) return; // on call: always as far to the left as possible
      let best = call ? 5 + V : gap + 9 + 6 * this.care[v]!;
      for (let q = 0; q < (call ? 1 : 2); q++) { const m = q ? n.right[E]! : n.left[E]!; if (m < 0 || (this.shuts && this.shutTo[m]! > s - 6)) continue; const g = this.spaceAhead(m, n.across(E, m, s), v); if (g > best && this.sameWay(v, m)) { best = g; to = m; } }
    }
    if (to < 0 || (V < 1 && !must) || (V < 0.4 && !tight)) return; if (tight) this.laneT[v] = this.ctx.clock + 0.25;
    if (must) this.leader(v);
    // room to swing out: until the front reaches the vehicle ahead it has to be clear of it
    const s2 = this.level(E, to, s), P = this.P, wide = Math.max(1, Math.abs((this.X0 - P[0]!) * P[4]! - (this.Z0 - P[2]!) * P[3]!)), near = tight && V < 2.5 && this.len[v]! < 6.2 && this.gapTo[v]! < 13, whole = near ? 10 : this.swing(v, to, wide), D = shut > 0 && this.shutTo[E]! > this.shutAt[E]! ? Math.min(whole, Math.max(10, V * 1.7, shut + 6)) : whole /* (done before the barrels) */, way = D * clamp(0.5 + (((this.wid[v]! + 1.95) / 2 + 0.55) / wide - 0.5) * 0.55, 0.3, 1);
    if (this.L[0]! < 1.5 + V * 0.3 + way * (1 - clamp01(this.L[1]! / Math.max(V, 0.5))) || rem < D * 0.9) return;
    if (s2 > this.len[v]! * 0.5 && s2 < n.len[to]! - 8 && this.gapIn(v, to, s2, D * 0.7)) { this.host[v] = -1; this.aim[v] = 0; this.changeLane(v, to, D); } else if (tight) this.plead(v, to, s2);
  }
  /** Cyclists whose strip along the curb is dug up ride round that in the next lane but one, and go back behind it. */
  private roundWorks(v: number, E: number): void {
    const n = this.net, s = this.odo[v]! - this.base[v]!, V = this.vel[v]!, strip = (n.flag[E]! & F.Bike) !== 0; if (n.kind[E] !== LANE || this.latA[v] !== 0 || this.moor[v]) return; let K = strip ? n.beside[E]! : E, to = -1;
    if (strip) { if (K < 0 || !(this.shutAt[E]! > s) || this.shutAt[E]! - s > 38) return; to = n.left[K]!; } else { while (n.right[K]! >= 0) K = n.right[K]!; to = n.beside[K]!; if (to < 0 || (this.shutAt[to]! > 0 && s - this.len[v]! < this.shutTo[to]! + 3)) return; }
    if (to < 0 || n.len[E]! - s < 16) return; this.laneT[v] = this.ctx.clock + 0.25; const s2 = this.level(E, to, s), k = n.across(E, K, s); this.leader(v); if (s2 < 3 || s2 > n.len[to]! - 12 || this.L[0]! < 3 + V) return;
    if (this.gapIn(v, to, s2, 0) && (K === E || this.gapIn(v, K, k, 0))) { this.host[v] = -1; this.changeLane(v, to, Math.max(9, V * 2.4)); } else if (strip) this.plead(v, to, s2);
  }
  /** Lane el is closed from `from` to `to`, and open again. */
  shut(el: number, from: number, to = from): void { if (this.shutAt[el] === 0) this.shuts++; this.shutAt[el] = Math.max(0.5, from); this.shutTo[el] = Math.max(0.5, to); }
  reopen(el: number): void { if (this.shutAt[el]! > 0) this.shuts--; this.shutAt[el] = this.shutTo[el] = 0; }
  /** The lane beside a closed one that v can get over to; the emptier one if there are two. */
  private wayOut(v: number, E: number, s: number): number {
    const n = this.net, l = n.left[E]!, r = n.right[E]!, a = l >= 0 && !(this.shuts && this.shutTo[l]! > s - 6), b = r >= 0 && !(this.shuts && this.shutTo[r]! > s - 6); if (!a || !b) return a ? l : b ? r : -1;
    if (this.host[v]! >= 0) { const on = this.el[this.host[v]!]!; if (on === l || on === r) return on; } return this.spaceAhead(l, n.across(E, l, s), v) >= this.spaceAhead(r, n.across(E, r, s), v) ? l : r;
  }
  /** Lights and siren come up behind v in its lane. */
  private chased(v: number, E: number, s: number): boolean { const u = this.urgent; if (this.el[u] !== E || this.type[v] === VT.Cyclist) return false; const d = s - this.len[v]! - (this.odo[u]! - this.base[u]!); return d > -1 && d < 55; }
  /** Who drives behind the gap that v needs lets v in: one at a time, so that the two lanes take turns. */
  private plead(v: number, to: number, s: number): void {
    const c = this.ctx, h = this.host[v]!; if (h >= 0 && this.guest[h] === v && c.clock < this.till[v]!) return; this.host[v] = -1; const back = s - this.len[v]!; let b = -1;
    for (let e = this.elRear[to]!; e >= 0; e = this.enAhead[e]!) { const w = this.enV[e]!, f = this.odo[w]! - this.enBase[e]!; if (f > back - 1.5) break; if (this.el[w] === to && !this.enGhost[e] && back - f > (this.vel[w]! * this.vel[w]!) / 3.4 + 1.5) b = w; }
    if (b < 0 || this.tram[b]! >= 0 || this.warn[b] || b === this.urgent || this.guest[b]! >= 0 || this.host[b]! >= 0) return; this.host[v] = b; this.guest[b] = v; this.till[v] = c.clock + 9; if (this.wait[v]! > 14 && this.care[v]! < 0.4) this.hoot(v);
  }
  /** Place on the lane next door that is exactly beside place s of lane E. Leaves that point in P and the one on E in X0, Z0. */
  private level(E: number, to: number, s: number): number {
    const P = this.P; this.sample(E, s); const x = (this.X0 = P[0]!), z = (this.Z0 = P[2]!); let q = this.net.across(E, to, s);
    for (let k = 0; k < 4; k++) { this.sample(to, q); q += (x - P[0]!) * P[3]! + (z - P[2]!) * P[4]!; }
    this.sample(to, q); return q;
  }
  private X0 = 0; private Z0 = 0;
  private spaceAhead(lane: number, s: number, v: number): number {
    for (let e = this.elRear[lane]!; e >= 0; e = this.enAhead[e]!) { const w = this.enV[e]!, f = this.odo[w]! - this.enBase[e]!; if (w !== v && f > s) return f - this.len[w]! - s + this.vel[w]! * 1.5; }
    return Math.min(80, this.net.len[lane]! - s + 10);
  }
  /** Can the planned movement still be made from lane m? */
  private sameWay(v: number, m: number): boolean {
    const n = this.net, c = this.route[v * RT]!; if (c < 0) return true;
    const e = n.edge[n.to[c]!]!;
    for (let k = n.outS[m]!; k < n.outS[m + 1]!; k++) if (n.edge[n.to[n.outL[k]!]!] === e) return true;
    return false;
  }
  /** Is there a gap beside v, and behind the vehicle ahead enough `room` not to come to rest across two lanes? */
  private gapIn(v: number, lane: number, s: number, room: number): boolean {
    const V = this.vel[v]!, len = this.len[v]!; let b = -1, a = this.elRear[lane]!;
    while (a >= 0 && this.odo[this.enV[a]!]! - this.enBase[a]! < s) { b = a; a = this.enAhead[a]!; }
    if (a >= 0) { const w = this.enV[a]!, g = this.odo[w]! - this.enBase[a]! - this.len[w]! - s; if (g + this.vel[w]! * 3 < room) return false; if (g < 2 + V * 0.35 + Math.max(0, V - this.vel[w]!) * 1.6) return false; }
    if (b >= 0) { const w = this.enV[b]!, g = s - len - (this.odo[w]! - this.enBase[b]!), vw = this.vel[w]!; if (g < 2 + vw * 0.45 + Math.max(0, vw - V) * 2.2) return false; }
    else if (s < len + 10) return false; // could be someone turning in behind
    return true;
  }
  /** Metres that v takes to move `wide` metres over to lane `to`; a wide lane takes longer. */
  private swing(v: number, to: number, wide: number): number {
    const T = (RIDES[this.type[v]!] === HEAVY ? 5 : 3.8) * Math.sqrt(Math.max(0.5, wide / 3.5)); return Math.max(14, Math.min(this.net.limit[to]!, this.vel[v]! + this.amax[v]! * 1.6) * T);
  }
  changeLane(v: number, to: number, within = 0): void {
    const n = this.net, E = this.el[v]!, s = this.odo[v]! - this.base[v]!, s2 = this.level(E, to, s);
    this.sample(E, s); const x = this.P[0]!, z = this.P[2]!;
    this.sample(to, s2);
    const off = -(x - this.P[0]!) * this.P[4]! + (z - this.P[2]!) * this.P[3]!;
    const old = this.vNew[v]!;
    this.enGhost[old] = 1; this.ghost[v] = old;
    this.enter(v, to, this.odo[v]! - s2);
    this.latA[v] = off; this.latS[v] = this.odo[v]!; this.latD[v] = within || this.swing(v, to, Math.abs(off));
    this.want[v] = -1; this.commit[v] = 0;
    this.fillRoute(v, 0);
  }

  // ------------------------------------------------------------------------------------------------ stepping

  update(dt: number): void {
    const n = this.net, f = this.ctx.frame, clock = this.ctx.clock;
    for (let v = 0; v < this.hi; v++) {
      if (!this.alive[v]) continue;
      if (((v + f) & 3) === 0) this.plan(v);
      if (((v + f) & 7) === 1) { if (this.tram[v]! < 0) { this.abreast(v); if (this.give[v]) this.biasT[v] = this.past(v, this.el[v]!, this.shift[v]!); else if (v === this.urgent) this.biasT[v] = this.net.kind[this.el[v]!] === CONN ? Math.min(0, this.dodge) : Math.min(this.biasT[v]!, this.dodge); } else { const E = this.el[v]!; this.sideLead[v] = -1; if (n.kind[E] === LANE && n.right[E]! >= 0) this.beyondMe(v, E, n.right[E]!); } }
      if (clock > this.laneT[v]!) { this.laneT[v] = clock + 0.5 + 0.5 * this.care[v]!; this.considerLane(v); }
    }
    for (let v = 0; v < this.hi; v++) if (this.alive[v]) this.accelerate(v);
    for (let v = 0; v < this.hi; v++) {
      if (!this.alive[v]) continue;
      const V = this.vel[v]!, ask = this.ask[v]!, ride = RIDES[this.type[v]!]!;
      // the foot takes its time, but not in an emergency
      let a = this.acc[v]!; a = ask > a ? Math.min(ask, a + (a < 0 ? ride.release : ride.gas) * dt) : Math.max(ask, a - ride.brake * (1 + 2.5 * Math.max(0, -ask - 2.2)) * dt);
      let W = V + a * dt; if (W < 0 || (W < 0.05 && ask <= 0)) { W = 0; a = 0; }
      this.acc[v] = a; const step = (V + W) * 0.5 * dt;
      this.vel[v] = W; this.odo[v] = this.odo[v]! + step;
      if (W < 0.4) { const w = (this.wait[v] = this.wait[v]! + dt); if (w > 28 && w - dt <= 28 && this.care[v]! < 0.3 && this.type[v] !== VT.Cyclist && !this.warn[v]) this.hoot(v); } else if (W > 2.5) this.wait[v] = 0;
      if (this.hot[v]) this.fume(v, dt); if (this.sore[v]! > 0) this.sulk(v, dt);
      if (!this.advance(v)) continue;
      const g = this.ghost[v]!; if (g >= 0) this.tidy(g); if (v === this.urgent) for (let e = this.vOld[v]!; e >= 0; e = this.enNewer[e]!) this.tidy(e); // it passes others within a lane
      if (this.moor[v]) this.mooring(v);
      if (this.latA[v] !== 0) {
        const t = (this.odo[v]! - this.latS[v]!) / this.latD[v]!;
        if (t >= 1) this.latA[v] = 0;
      }
      // the tail swings over last
      if (g >= 0 && this.odo[v]! - this.len[v]! * 0.9 - this.latS[v]! > this.latD[v]! * 0.6) this.drop(g);
      this.signals(v, ask, dt);
      this.pose(v, dt);
    }
    void n;
  }

  /** Move on to the next elements and let go of those the tail has left. False if the vehicle is gone. */
  private advance(v: number): boolean {
    const n = this.net, R = this.route, o = v * RT;
    while (this.odo[v]! - this.base[v]! > n.len[this.el[v]!]!) {
      const E = this.el[v]!, nx = R[o]!;
      if (nx < 0) {
        if (this.onExit) this.onExit(v); else this.kill(v);
        return false;
      }
      this.enter(v, nx, this.base[v]! + n.len[E]!);
      for (let k = 0; k < RT - 1; k++) R[o + k] = R[o + k + 1]!;
      R[o + RT - 1] = -1;
      if (this.tram[v]! >= 0) { this.tramPos[v] = this.tramPos[v]! + 1; this.tramRoute!(v); }
      else if (n.kind[nx] === LANE) {
        // a fresh street: make up our mind about its far end, with time to get into the right lane
        if (n.len[nx]! > 45) this.fillRoute(v, 0); else { this.want[v] = -1; this.fillRoute(v, RT - 1); }
      } else this.fillRoute(v, RT - 1);
      if (n.kind[nx] === LANE) { this.commit[v] = 0; this.halted[v] = 0; }
    }
    for (let e = this.vOld[v]!; e !== this.vNew[v]!;) {
      const next = this.enNewer[e]!;
      if (this.odo[v]! - this.len[v]! - this.enBase[e]! > n.len[this.enEl[e]!]!) { this.drop(e); e = next; } else break;
    }
    return true;
  }

  /** Brake lights and indicators. */
  private signals(v: number, a: number, dt: number): void {
    const n = this.net, V = this.vel[v]!;
    if (a < (this.brakeT[v]! > 0 ? -0.25 : -0.55) || V < 0.08) this.brakeT[v] = 0.3; else this.brakeT[v] = Math.max(0, this.brakeT[v]! - dt);
    let b = 0;
    if (this.type[v] !== VT.Cyclist) {
      const E = this.el[v]!, c = n.kind[E] === CONN ? E : this.route[v * RT]!;
      if (c >= 0 && n.kind[c] === CONN && n.turn[c] !== TURN.Straight && (c === E ? this.odo[v]! - this.base[v]! < n.len[E]! * 0.8 : n.len[E]! - (this.odo[v]! - this.base[v]!) < 32 + V * 2.2)) b = n.turn[c] === TURN.Left ? LIGHT.Left : LIGHT.Right;
      if (this.latA[v]! !== 0 && (this.odo[v]! - this.latS[v]!) / this.latD[v]! < 0.7) b = this.latA[v]! > 0 ? LIGHT.Left : LIGHT.Right;
      else if (this.moor[v] && this.berth[v]! - this.odo[v]! < this.curve[v]! + 26) b = this.aside[v]! > 0 ? LIGHT.Right : LIGHT.Left;
      else if (this.give[v]) b = LIGHT.Right;
      else if (this.aim[v]) b = this.aim[v]! > 0 ? LIGHT.Right : LIGHT.Left;
      else if (this.want[v]! >= 0 && n.kind[E] === LANE && V > 0.5) b = n.idx[this.want[v]!]! > n.idx[E]! ? LIGHT.Left : LIGHT.Right;
    }
    this.blink[v] = b;
  }

  /** Curvature of v's path around an odometer reading, over a stretch of 2 × `far`; left positive. It may reach a little beyond the element that v is on. */
  private bendOf(v: number, at: number, far: number): number {
    const n = this.net, P = this.P, over = at + far - this.base[v]! - n.len[this.el[v]!]!, R = over > 0 ? this.route[v * RT]! : -1;
    if (R >= 0) this.sample(R, over); else this.pathAt(v, at + far); const ax = P[3]!, az = P[4]!; this.pathAt(v, at - far);
    return Math.atan2(P[4]! * ax - P[3]! * az, P[3]! * ax + P[4]! * az) / (2 * far);
  }
  /**
   * The driver steers the front axle along the path: with its curvature, smoothed over half a second, and gently back when the axle is off it.
   * The rear axle is towed, so yaw, off-tracking and the angle of the front wheels fall out of that. Nothing slides, and nothing turns while it stands.
   */
  pose(v: number, dt: number): void {
    const at = this.odo[v]! - this.oh[v]!, wb = this.wb[v]!, P = this.P, V = this.vel[v]!, ride = RIDES[this.type[v]!]!, steers = dt > 0 && this.tram[v]! < 0;
    const db = this.biasT[v]! - this.bias[v]!;
    if (v === this.urgent && V < 0.2 && this.wait[v]! > 6) this.bias[v] = this.bias[v]! + clamp(db, -0.2 * dt, 0.2 * dt); // nose to nose with somebody: the last resort
    let drift = 0; if (db !== 0 && V > 0.2) { const m = (v === this.urgent ? Math.min(1.2, V * 0.4) : Math.min(0.55, V * 0.12)) * dt, q = clamp(db, -m, m); this.bias[v] = this.bias[v]! + q; if (dt > 0) drift = q / (dt * V); }
    const m = this.odo[v]! - this.odoP[v]!, was = this.yaw[v]!, ox = this.fx[v]!, oz = this.fz[v]!, far = Math.max(ride.near * 0.7, V * 0.25); this.odoP[v] = this.odo[v]!;
    const bend = steers && m > 1e-5 ? this.bendOf(v, at, far) : 0, slope = this.latA[v] === 0 ? 0 : (this.lateral(v, at + 0.6) - this.lateral(v, at - 0.6)) / 1.2;
    this.pathAt(v, at);
    const o = this.lateral(v, at), tx = P[3]!, tz = P[4]!, y = P[1]!; let x = P[0]! - tz * o, z = P[2]! + tx * o, e = 0, head = Math.atan2(-tx, -tz) - slope - drift;
    if (steers) { // roll on in the direction the front wheels point; what is left of the way to the path is steered off
      const hd = this.head[v]!, qx = ox - Math.sin(hd) * m, qz = oz - Math.cos(hd) * m, lag = (x - qx) * tx + (z - qz) * tz; e = (qz - z) * tx - (qx - x) * tz;
      if (Math.abs(e) > 4 || Math.abs(lag) > 4) e = 0; else { x = qx + tx * lag * Math.min(1, 4 * dt); z = qz + tz * lag * Math.min(1, 4 * dt); }
      if (m > 1e-5) {
        const w = Math.min(ride.keen, V / ride.near), cap = ride.grip / Math.max(0.5, V), rate = clamp(V * bend - 1.9 * w * wrap(hd - head) + (w * w * e) / Math.max(0.2, V), -cap, cap);
        this.turn[v] = this.turn[v]! + (rate - this.turn[v]!) * Math.min(1, 10 * dt); head = hd + this.turn[v]! * dt;
      } else { this.turn[v] = 0; head = hd; }
    }
    this.off[v] = e; this.fx[v] = x; this.fz[v] = z;
    let dx = x - this.rx[v]!, dz = z - this.rz[v]!; const l = Math.sqrt(dx * dx + dz * dz) || 1; dx /= l; dz /= l;
    this.rx[v] = x - dx * wb; this.rz[v] = z - dz * wb;
    const back = this.len[v]! / 2 - this.oh[v]!;
    this.x[v] = x - dx * back; this.z[v] = z - dz * back;
    const yaw = Math.atan2(-dx, -dz); this.yaw[v] = yaw;
    this.dist[v] = this.dist[v]! + hypot(x - ox, z - oz);
    this.steer[v] = clamp(wrap(head - yaw), -ride.lock, ride.lock); this.head[v] = yaw + this.steer[v]!;
    let yb = y;
    if (y !== 0 || this.net.flag[this.el[v]!]! & F.Elevated) { this.pathAt(v, at - wb); yb = P[1]!; }
    this.y[v] = (y + yb) / 2 + (y - yb) * (back / wb - 0.5) * -1;
    this.pitch[v] = Math.atan2(y - yb, wb);
    if (dt <= 0) return;
    // the body dips and leans on its springs, and trembles a little on the asphalt; a bike leans into the bend instead
    const pull = (V * wrap(yaw - was)) / dt, bike = ride === BIKE, d = this.dist[v]!, q = this.lampAt[v]! * 40, live = bike || !steers ? 0 : Math.min(1, V / 7) * 0.0011;
    const rock = clamp(this.acc[v]! * ride.dip, -0.03, 0.02) + live * Math.sin(d * 0.61 + q) * Math.sin(d * 0.23 + q * 2), roll = (bike ? clamp(-pull * ride.lean, -0.3, 0.3) : clamp(pull * ride.lean, -0.034, 0.034)) + live * Math.sin(d * 0.47 + q * 3) * Math.sin(d * 0.19 + q);
    this.rockV[v] = this.rockV[v]! + ((rock - this.rock[v]!) * ride.k - this.rockV[v]! * ride.c) * dt; this.rock[v] = this.rock[v]! + this.rockV[v]! * dt;
    this.rollV[v] = this.rollV[v]! + ((roll - this.roll[v]!) * ride.k - this.rollV[v]! * ride.c) * dt; this.roll[v] = this.roll[v]! + this.rollV[v]! * dt;
  }
}

const CLASSES: Record<string, number> = { pedestrian: 0, service: 1, residential: 2, tertiary: 3, secondary: 4, primary: 5, motorway: 6 };
/** How much each street class attracts through traffic. */
const CLASS_PULL = [0, 0.015, 0.3, 0.65, 0.9, 1, 1.1];
