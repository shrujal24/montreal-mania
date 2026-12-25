/** Keeps the right number of moving vehicles in the right places: warm start, streaming in and out, vehicle mix. */
import { CONN, F, LANE, type Net } from './lanes.ts';
import type { Ctx } from './ctx.ts';
import { streetPull, type Far } from './far.ts';
import type { Traffic } from './traffic.ts';
import { CAR_DENSITY, RIDES, at24, bikers, cars, commuters, homeward, onRoads, pickCar, taxiPlace } from './demand.ts';
import { enough, rare } from './rare.ts';
import { older } from './older.ts';
import { DIMS, VT } from './types.ts';
import { Rand, clamp, hypot, smooth } from './util.ts';

/** Streaming radius for vehicles. */
export const CAR_RADIUS = 500;

export class Flow {
  /** Vehicles wanted per lane at the moment. */ readonly want: Float32Array;
  private readonly raw: Float32Array; /** See homeward. */ private readonly lean: Float32Array;
  private readonly demand: Float32Array;
  private readonly lanes: Int32Array;
  private readonly active: Int32Array; private activeN = 0;
  private readonly next: Int32Array; private nextN = 0; private cursor = 0; private sum = 0; private bikeSum = 0;
  private carScale = 0; private bikeScale = 0;
  private readonly rnd: Rand; /** See taxiPlace, per street. */ private readonly taxis: Float32Array;
  /** Room for moving vehicles, set from outside each frame. */ budget = 180;
  buses = 0; bikes = 0; /** With far there are never more bicycles than this. */ private bikeMost = 1e9;

  /** With `far`, cars come from there and go back there (far.ts), and only bicycles are streamed here. */
  constructor(readonly net: Net, readonly ctx: Ctx, readonly tr: Traffic, seed: number, private readonly far: Far | null = null) {
    this.rnd = new Rand(seed ^ 0x51ed27); this.taxis = Float32Array.from(net.streets.edges, (e) => taxiPlace(e.name));
    this.want = new Float32Array(net.n); this.raw = new Float32Array(net.n); this.demand = new Float32Array(net.n); this.lean = new Float32Array(net.n);
    const ids: number[] = [];
    for (let i = 0; i < net.n; i++) {
      if (net.kind[i] !== LANE || net.flag[i]! & (F.Trap | F.Rail) || net.len[i]! < 9) continue;
      const e = net.streets.edges[net.edge[i]!]!, cls = CLS[e.cls]!;
      if (net.flag[i]! & F.Bike) this.demand[i] = (e.bike ? 0.046 : cls === 3 || cls === 4 ? 0.0085 : 0.005) * (cls >= 2 ? 1 : 0); // (they choose the streets with lanes of their own)
      else if (!far) this.demand[i] = CAR_DENSITY[cls]! * streetPull(e.name) * (net.flag[i]! & F.Elevated && e.fwd + e.back === 1 ? 0.5 : 1);
      if (this.demand[i]! > 0) ids.push(i); if (!(net.flag[i]! & F.Bike)) { const h = net.heading(i, net.len[i]! / 2); this.lean[i] = homeward(e.name, net.cx[i]!, net.cz[i]!, h[0], h[1]); }
    }
    this.lanes = Int32Array.from(ids); this.active = new Int32Array(ids.length); this.next = new Int32Array(ids.length);
  }

  /** Attractiveness of a lane from where the camera stands: near or in view counts, hidden far streets do not. */
  private weigh(l: number): number {
    const n = this.net, c = this.ctx, dx = n.cx[l]! - c.cx, dz = n.cz[l]! - c.cz, d = Math.sqrt(dx * dx + dz * dz), near = Math.max(0, d - n.cr[l]!);
    if (near > CAR_RADIUS) return 0;
    const fall = 1 - smooth(CAR_RADIUS - 70, CAR_RADIUS + 20, d);
    let w = near < 90 ? 1 : 0.16 + 0.84 * Math.exp(-((near - 90) * (near - 90)) / (110 * 110));
    if (near >= 90 && c.high < 1) {
      // long views down a street: judge by three points of the lane
      const o = n.p0[l]!, m = n.pn[l]!; let seen = 0;
      for (let k = 0; k < 3; k++) { const i = o + ((m - 1) * (k * 2 + 1) / 6 | 0); if (c.inSight(n.X[i]!, n.Z[i]!)) seen++; }
      if (seen) w = Math.max(w, 0.55 + 0.15 * seen);
    }
    return Math.max(w, c.high * 0.9) * fall;
  }

  /** Re-weigh a slice of the lanes; a complete pass also re-normalises the totals. */
  private refresh(count: number): void {
    const n = this.lanes.length;
    for (let q = 0; q < count; q++) {
      const l = this.lanes[this.cursor]!, bike = (this.net.flag[l]! & F.Bike) !== 0, g = this.weigh(l), pull = bike ? 1 : clamp(1 + 0.5 * this.lean[l]! * this.ctx.tide, 0.4, 1.6), w = (bike ? g * g : g) * this.demand[l]! * this.net.len[l]! * (bike ? +!this.tr.side.closed?.[this.net.edge[l]!] : pull * this.tr.press[l]! * this.tr.side.share(this.net.edge[l]!)); if (!bike) this.tr.need[l] = pull; // (a bicycle is only seen from nearby)
      this.raw[l] = w;
      if (w > 1e-4) { this.next[this.nextN++] = l; if (bike) this.bikeSum += w; else this.sum += w; }
      if (++this.cursor < n) continue;
      const c = this.ctx, hourly = cars(c) * onRoads(c) * c.busy, bikeN = Math.min(this.budget * 0.44, this.bikeSum * at24(RIDES.street, c.hour) * bikers(c) * commuters(c) * c.busy), carN = Math.min(this.budget - bikeN * 0.6, this.sum * hourly); if (this.far) this.bikeMost = Math.min(bikeN, this.budget * 0.31);
      this.carScale = this.sum > 0 ? carN / this.sum : 0; this.bikeScale = this.bikeSum > 0 ? bikeN / this.bikeSum : 0;
      for (let i = 0; i < this.nextN; i++) this.active[i] = this.next[i]!;
      this.activeN = this.nextN;
      this.nextN = 0; this.cursor = 0; this.sum = 0; this.bikeSum = 0;
    }
  }
  private target(l: number): number { return this.far && !(this.net.flag[l]! & F.Bike) ? this.far.most(l) : this.net.flag[l]! & F.Bike ? this.raw[l]! * this.bikeScale : Math.min(this.raw[l]! * this.carScale, this.net.len[l]! / 8); }

  /** Empty the streets and fill them again with traffic that looks as if it had been running for hours. */
  fill(first?: () => void): void {
    const tr = this.tr;
    for (let v = 0; v < tr.hi; v++) if (tr.alive[v] && tr.tram[v]! < 0) tr.kill(v);
    this.buses = this.bikes = 0; first?.();
    this.cursor = 0; this.nextN = 0; this.sum = 0; this.bikeSum = 0;
    this.refresh(this.lanes.length);
    for (let i = 0; i < this.activeN; i++) {
      const l = this.active[i]!, len = this.net.len[l]!, n = Math.min(Math.floor(this.target(l) + this.rnd.next()), Math.floor(len / (tr.press[l]! > 1.5 ? 9 : 13)));
      for (let k = 0; k < n; k++) this.add(l, ((k + this.rnd.range(0.15, 0.85)) * len) / n, false);
    }
  }

  private add(l: number, s: number, checkSight: boolean): boolean {
    const n = this.net, tr = this.tr, c = this.ctx, r = this.rnd, bike = (n.flag[l]! & F.Bike) !== 0, e = n.edge[l]!, st = n.streets.edges[e]!;
    let type: number;
    if (bike) type = VT.Cyclist;
    else {
      type = pickCar(r.next(), c.hour, this.taxis[e]!);
      if (tr.busEdge[e] && n.right[l]! < 0 && this.buses < 6 && r.next() < 0.16 * (c.hour > 5.5 && c.hour < 25 ? 1 : 0.2)) type = VT.Bus;
      if (n.flag[l]! & F.Elevated && (type === VT.Police || type === VT.Taxi) && r.next() < 0.6) type = VT.Suv;
      if ((type === VT.BoxTruck || type === VT.Bus || type === VT.FireEngine) && n.len[l]! < 24) type = VT.Van; type = tr.side.kind(e, type, r.next());
      if (type === VT.Fastback && enough(type, tr)) type = VT.Crossover;
      type = rare(older(type, tr.nextId), tr, c, n.streets.edges[e]!.name, n.cx[l]!, n.cz[l]!);
    }
    const len = DIMS[type]!.length;
    s = clamp(s, len + 0.6, n.len[l]! - 1.5);
    if (s <= len + 0.5) return false; const shut = tr.shutAt[l]!; if (shut > 0 && s > shut - (tr.shutTo[l]! > shut ? 50 : 18) && s - len < Math.max(shut + 24, tr.shutTo[l]! + 6)) return false; // (whoever begins right behind a closed place would stay there)
    if (checkSight) {
      tr.sample(l, s - len / 2);
      const x = tr.P[0]!, z = tr.P[2]!, d = hypot(x - c.x, z - c.z);
      const edgeOfWorld = (n.flag[l]! & F.Entry) !== 0 && s < len + 14 && d > 55;
      if (!edgeOfWorld && !c.hidden(x, z, 45, this.far && !bike ? 900 : 430)) return false;
    }
    if (tr.own?.list.length) { tr.sample(l, s - len / 2); for (const o of tr.own.list) if (hypot(o.x - tr.P[0]!, o.z - tr.P[2]!) < o.hl + len / 2 + 4 && Math.abs(o.y - tr.P[1]!) < 2.5) return false; } // (what the visitor drives, or has left there, is in no lane)
    // keep clear of the neighbours
    let b = -1, a = tr.elRear[l]!;
    while (a >= 0 && tr.odo[tr.enV[a]!]! - tr.enBase[a]! < s) { b = a; a = tr.enAhead[a]!; }
    const lim = n.V[n.p0[l]! + Math.min(n.pn[l]! - 1, Math.round(s / n.ds[l]!))]!;
    let v = Math.min(lim, n.limit[l]!) * r.range(0.6, 0.9) * (bike ? 0.5 : 1);
    if (a >= 0) { const w = tr.enV[a]!, g = tr.odo[w]! - tr.enBase[a]! - tr.len[w]! - s; if (g < 5) return false; v = Math.min(v, Math.max(0, (g - 3) / 1.5)); }
    if (b >= 0) { const w = tr.enV[b]!, g = s - len - (tr.odo[w]! - tr.enBase[b]!); if (g < 4 + tr.vel[w]! * 1.1) return false; }
    // and of those beside: cars and cyclists share the width of the street
    const P = n.beside[l]!; if (P >= 0) for (let e = tr.elRear[P]!; e >= 0; e = tr.enAhead[e]!) { const w = tr.enV[e]!, f = n.across(P, l, tr.odo[w]! - tr.enBase[e]!); if (f > s - len - 3 - tr.vel[w]! * 1.2 && f - tr.len[w]! < s + 4 + v && n.besideGap[l]! < (DIMS[type]!.width + tr.wid[w]!) / 2 + 0.55) return false; }
    // stoppable before the end of the lane
    v = Math.min(v, Math.sqrt(2 * 2 * Math.max(0, n.len[l]! - s - 1)));
    const id = tr.spawn(type, l, s, v);
    if (id < 0) return false;
    if (type === VT.Bus) this.buses++;
    if (bike) this.bikes++;
    return true;
  }
  /** Called for every vehicle that leaves the simulation. */
  forget(v: number): void { const t = this.tr.type[v]; if (t === VT.Bus) this.buses--; else if (t === VT.Cyclist) this.bikes--; }

  update(): void {
    const tr = this.tr, c = this.ctx, n = this.net, r = this.rnd;
    this.refresh(Math.ceil(this.lanes.length / 40));
    // out: far away, or too many of us here
    const f = c.frame, seen = this.far ? 900 : 430; // (with far cars are drawn much further out)
    for (let v = f % 30; v < tr.hi; v += 30) {
      if (!tr.alive[v] || tr.tram[v]! >= 0 || tr.duo[v]) continue;
      const x = tr.x[v]!, z = tr.z[v]!, d = hypot(x - c.cx, z - c.cz), el = tr.el[v]!; if ((tr.warn[v] || v === tr.urgent) && d < CAR_RADIUS + 25) continue; // (they are there for a reason)
      if (tr.route[v * 4]! < 0 && tr.wait[v]! > 4 && d > 25 && c.hidden(x, z, 25, seen)) { this.remove(v); continue; } // end of a cul-de-sac
      if (n.kind[el] === CONN && tr.wait[v]! > 16 && d > 30 && c.hidden(x, z, 30, seen)) { this.remove(v); continue; } // before a junction locks up
      if (d < 60) { if (tr.wait[v]! > 170 && c.hidden(x, z, 30, seen)) this.remove(v); continue; }
      const l = n.kind[el] === CONN ? n.to[el]! : el, over = tr.elN[l]! - this.target(l), ours = !this.far || tr.type[v] === VT.Cyclist;
      const gone = ours && d > CAR_RADIUS + 25, spare = over > 1.2 && r.next() < 0.25 * Math.min(1, over - 1), stale = tr.wait[v]! > 150;
      if ((gone || spare || stale) && c.hidden(x, z, 55, gone ? 470 : seen)) this.remove(v);
    }
    // in: with far, what the streets around the camera lack, because others wait elsewhere
    if (this.far && tr.count - tr.trams < this.budget + 12 + this.bikes * 0.4) for (let q = 0, L = this.far.close; q < 4 && L.length; q++) { const l = L[r.int(L.length)]!, most = this.far.most(l), lack = most - tr.elN[l]!; if (lack > 0 && this.far.owner[l] === 2 && n.len[l]! > 9 && r.next() < lack * 1.5 * Math.min(1, most) * clamp(this.far.closeLack * 5, 0, 1) && !this.queued(l)) this.add(l, r.range(0, n.len[l]!), true); }
    if (!this.activeN) return; const moving = tr.count - tr.trams, tries = moving < this.budget * 0.7 ? 10 : 4;
    for (let q = 0; q < tries; q++) {
      const l = this.active[r.int(this.activeN)]!, bike = (n.flag[l]! & F.Bike) !== 0;
      if (tr.count - tr.trams >= this.budget + 12 + this.bikes * 0.4 || this.bikes >= this.bikeMost) break;
      const lack = this.target(l) - tr.elN[l]!;
      if (lack <= 0 || r.next() > lack * 1.5 * (bike ? 1 : tr.side.share(n.edge[l]!))) continue; // (a quiet lane is empty most of the time, and stays so for a while)
      if (!bike && this.queued(l)) continue;
      this.add(l, r.range(0, n.len[l]!), true);
    }
  }
  private queued(l: number): boolean {
    // do not feed a street that is already standing still
    const tr = this.tr; let still = 0, m = 0;
    for (let e = tr.elRear[l]!; e >= 0; e = tr.enAhead[e]!) { m++; if (tr.vel[tr.enV[e]!]! < 0.5) still++; }
    return m > 0 && still * 7.5 > this.net.len[l]! * (tr.press[l]! > 1.5 ? 0.85 : 0.55);
  }
  /** One more on a lane that leads to a jam. For it somebody goes elsewhere, where nobody looks, so that there are never more on the road than without jams. */
  feed(l: number): boolean {
    const tr = this.tr, c = this.ctx, n = this.net, r = this.rnd, most = this.budget + 12 + this.bikes * 0.4; if (this.far && this.far.owner[l] !== 2) return false; // (far.ts sees to its own lanes)
    if (tr.elN[l]! + 1 > this.target(l) || tr.count - tr.trams > most + 4 || this.queued(l) || !this.add(l, r.range(0, n.len[l]!), true)) return false;
    for (let q = 0; q < 24 && tr.count - tr.trams > most; q++) {
      const v = r.int(tr.hi); if (!tr.alive[v] || tr.tram[v]! >= 0 || tr.warn[v] || v === tr.urgent || tr.type[v] === VT.Bus || tr.type[v] === VT.Cyclist) continue; const el = tr.el[v]!, to = n.kind[el] === CONN ? n.to[el]! : el, x = tr.x[v]!, z = tr.z[v]!;
      if (tr.press[to]! > 1.2 || hypot(x - c.cx, z - c.cz) < 110 || !c.hidden(x, z, 55, 430)) continue; this.remove(v);
    }
    return true;
  }
  remove(v: number): void { this.forget(v); this.tr.kill(v); }
}

const CLS: Record<string, number> = { pedestrian: 0, service: 1, residential: 2, tertiary: 3, secondary: 4, primary: 5, motorway: 6 };
