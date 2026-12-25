/** How busy the city is: by hour, by weekday, by weather and by kind of place. All curves are 24 hourly values, interpolated. */
import { clamp01, lerp, smooth } from './util.ts';
import { evening } from './purpose.ts';
import type { Ctx } from './ctx.ts';
import { VT } from './types.ts';

export const at24 = (c: readonly number[], h: number): number => { const i = Math.floor(h) % 24; return lerp(c[i]!, c[(i + 1) % 24]!, h - Math.floor(h)); };

/** Cars. */
export const TRAFFIC = [0.24, 0.16, 0.11, 0.08, 0.08, 0.16, 0.42, 0.8, 1, 0.92, 0.8, 0.8, 0.84, 0.84, 0.86, 0.95, 1, 1, 0.95, 0.8, 0.66, 0.56, 0.48, 0.36] as const;
/** On Saturdays nobody has to be anywhere by nine, but from noon to midnight everybody is out; Sundays start late and end early. */
const SATURDAY = [0.42, 0.36, 0.3, 0.18, 0.09, 0.1, 0.17, 0.28, 0.4, 0.54, 0.67, 0.78, 0.86, 0.88, 0.86, 0.85, 0.85, 0.86, 0.88, 0.86, 0.78, 0.72, 0.68, 0.6] as const;
const SUNDAY = [0.5, 0.42, 0.32, 0.2, 0.1, 0.09, 0.12, 0.18, 0.27, 0.4, 0.53, 0.63, 0.7, 0.72, 0.72, 0.71, 0.7, 0.68, 0.62, 0.54, 0.46, 0.38, 0.3, 0.24] as const;
/** Cars at this hour of this weekday. */
export function cars(c: Ctx): number {
  const h = c.hour, w = c.weekday; if (c.date < 0) return at24(TRAFFIC, h); if (w === 6) return at24(SATURDAY, h); if (w === 0) return at24(SUNDAY, h);
  return at24(TRAFFIC, h) * (w === 1 ? 0.95 : 1) + (w === 5 ? 0.16 * bump(h, 13, 15, 18.5, 24) : 0);
}
const bump = (h: number, a: number, b: number, c: number, d: number): number => smooth(a, b, h) * (1 - smooth(c, d, h));
/** How much of the worst traffic of the week belongs to this hour: Monday to Friday before nine and after four, on Fridays from early afternoon until eight, with a lull in between. Weekends have shoppers at noon and theatres and clubs at night. */
export function rush(w: number, h: number): number {
  if (w === 0) return 0.17 * bump(h, 11, 13, 17, 19.5); if (w === 6) return Math.max(0.45 * bump(h, 10.5, 12.5, 16.5, 18), 0.5 * bump(h, 17.8, 19.3, 23, 24));
  const friday = w === 5, monday = w === 1, lull = 0.16 * bump(h, 6.5, 8, 19, 21.5), morning = bump(h, 6.9, 8, 9, 9.9) * (monday ? 0.6 : friday ? 0.75 : 0.9), evening = friday ? bump(h, 13.7, 15.4, 18.7, 20.2) : bump(h, 15, 16.4, 18, 19.1) * (monday ? 0.68 : 0.92);
  return Math.max(lull, morning, evening, friday ? 0.4 * bump(h, 20, 21.5, 23.2, 24) : 0);
}
/** Which way most people drive: -1 into the city in the morning, 1 out of it in the evening, 0 either way. */
export function tide(w: number, h: number): number { return w === 0 || w === 6 ? 0 : (w === 5 ? bump(h, 12.5, 15, 19, 21) : bump(h, 14, 16, 18.5, 20.5)) - bump(h, 5.5, 7.2, 9.3, 11.5); }

/** Streets that lead to the Gardiner and to Lake Shore, and those on which people drive west in the evening. */
const TO_RAMPS = /^(Spadina|Jarvis|Lower Jarvis|University|York|Bay|Lower Simcoe|Simcoe|Bathurst|Strachan|Rees|Blue Jays|Yonge)\b/, WEST = /^(Queen|King|Dundas|Richmond|Adelaide|Front|Wellington|Lake Shore|Gardiner)\b/;
/** The middle of the offices, King and Bay, and where the Gardiner runs, metres. */ const CORE_X = -40, CORE_Z = -150, RAMPS_Z = 380;
/** 1: people who drive home go this way, -1: this is the way to work, for a stretch of street at x, z in direction dx, dz. */
export function homeward(name: string, x: number, z: number, dx: number, dz: number): number {
  const rx = x - CORE_X, rz = z - CORE_Z, r = Math.sqrt(rx * rx + rz * rz) || 1, out = ((dx * rx + dz * rz) / r) * Math.min(1, r / 350);
  if (TO_RAMPS.test(name) && Math.abs(dz) > 0.7) return Math.sign(dz) * Math.sign(RAMPS_Z - z); // (from the lake one drives north to the ramps)
  return WEST.test(name) && dx < -0.7 && x < 300 ? Math.max(0.75, out) : WEST.test(name) && dx > 0.7 && x < -200 ? Math.min(-0.75, out) : out;
}
/** Shopping by day and theatres, stadium and clubs by night: how much of a weekend's traffic jams a street gets, and of the late ones on Friday. */
export function fun(name: string, x: number, z: number, h: number): number {
  if (h > 5 && h < 17.8) return /^(Queen Street West|Yonge|Dundas|Spadina|Kensington|Queens Quay|Front Street East|Jarvis|Bay|Ossington)/.test(name) ? 1.5 : 0.4;
  return /^(King Street West|Queen Street West|Adelaide Street West|Richmond Street West|Blue Jays|Peter|John|Ossington|Yonge|Bathurst|Spadina)/.test(name) && x < 220 && z < 250 ? 1.6 : 0.35;
}

/** Cyclists on their way to work, and vans on their rounds. */
export const commuters = (c: Ctx): number => (c.date >= 0 && (c.weekday === 0 || c.weekday === 6) ? 0.62 : 1); export const rounds = (c: Ctx): number => (c.date < 0 ? 1 : c.weekday === 0 ? 0.3 : c.weekday === 6 ? 0.7 : 1);
/** Cyclists: to work and back with some couriers late at night, and for fun along the lake. */
export const RIDES = {
  street: [0.2, 0.13, 0.08, 0.05, 0.05, 0.12, 0.36, 0.78, 1, 0.76, 0.5, 0.52, 0.66, 0.6, 0.54, 0.62, 0.86, 1, 0.9, 0.7, 0.54, 0.44, 0.36, 0.28],
  leisure: [0.03, 0.02, 0.01, 0.01, 0.02, 0.12, 0.34, 0.6, 0.66, 0.6, 0.66, 0.78, 0.88, 0.92, 0.94, 0.95, 0.98, 1, 1, 0.86, 0.56, 0.28, 0.12, 0.06],
} as const;
/** People, by what draws them. */
export const CROWD = {
  office: [0.02, 0.01, 0.01, 0.01, 0.02, 0.06, 0.24, 0.72, 1, 0.7, 0.45, 0.6, 1, 0.9, 0.55, 0.6, 0.85, 1, 0.65, 0.34, 0.2, 0.14, 0.09, 0.05],
  retail: [0.06, 0.03, 0.02, 0.01, 0.01, 0.03, 0.08, 0.2, 0.34, 0.46, 0.62, 0.78, 0.92, 0.95, 0.95, 0.95, 1, 1, 1, 0.92, 0.78, 0.55, 0.34, 0.16],
  night: [0.5, 0.42, 0.3, 0.1, 0.04, 0.03, 0.06, 0.14, 0.24, 0.3, 0.36, 0.5, 0.66, 0.62, 0.52, 0.52, 0.6, 0.74, 0.9, 1, 1, 0.95, 0.84, 0.66],
  home: [0.05, 0.03, 0.02, 0.02, 0.03, 0.09, 0.3, 0.62, 0.7, 0.5, 0.42, 0.44, 0.5, 0.48, 0.48, 0.56, 0.72, 0.9, 0.9, 0.72, 0.5, 0.34, 0.2, 0.1],
  /** around bars and clubs, on top of everything else */
  late: [1, 0.96, 0.8, 0.34, 0.06, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.02, 0.07, 0.16, 0.28, 0.42, 0.62, 0.85, 1],
  /** runners: before work and after it */
  run: [0.03, 0.01, 0.002, 0.002, 0.05, 0.45, 0.95, 1, 0.8, 0.55, 0.4, 0.34, 0.44, 0.36, 0.28, 0.34, 0.56, 0.9, 1, 0.82, 0.54, 0.3, 0.16, 0.08],
  leisure: [0.05, 0.03, 0.01, 0.01, 0.02, 0.12, 0.26, 0.34, 0.4, 0.5, 0.62, 0.78, 0.92, 1, 1, 0.98, 0.96, 0.95, 0.92, 0.82, 0.58, 0.32, 0.18, 0.09],
  /** a university: lectures from eight until six, evening courses, the library until late */
  campus: [0.06, 0.03, 0.02, 0.01, 0.01, 0.04, 0.12, 0.4, 0.8, 0.95, 0.92, 1, 1, 1, 0.95, 0.96, 0.94, 0.9, 0.72, 0.52, 0.42, 0.32, 0.2, 0.1],
} as const;
export type Pull = keyof typeof CROWD | /** offices by day, theatres and restaurants in the evening */ 'stage';
/**
 * How many people there are now, by what draws them, and the only place that knows what the weekday does to it: few come to the offices at weekends, and those as late as to the shops; on Mondays and
 * Fridays some stay at home; Saturday is for the shops, both days for the lake and the parks; on Fridays and Saturdays the bars are full, on Thursdays nearly, on other nights less so.
 */
export function crowdOn(pull: Pull, c: Ctx): number {
  if (pull === 'stage') return Math.max(crowdOn('office', c), crowdOn('night', c)); const h = c.hour, much = at24(CROWD[pull], h); if (c.date < 0) return much; const w = evening(c.weekday, h), off = w === 0 || w === 6;
  switch (pull) {
    case 'office': return off ? Math.min(much, 0.4 * at24(CROWD.retail, h)) : much * (w === 1 || w === 5 ? 0.88 : 1);
    case 'retail': return much * (w === 6 ? 1.15 : w === 0 ? 0.95 : 0.93); case 'home': return off ? much * 0.85 : much; case 'run': return off ? much * 1.15 : much; case 'leisure': return much * (off ? 1.25 : 0.9);
    case 'campus': return much * (off ? 0.34 : w === 5 ? 0.85 : 1) * (c.day > 120 && c.day < 246 ? 0.6 : 1); // (lectures end in April and begin again in September)
    case 'night': case 'late': return w > 4 ? much : much * (1 - (w === 4 ? 0.1 : 0.25) * smooth(18, 21, h < 5 ? h + 24 : h));
  }
}

/** Walking the dog. */
export const DOGS = [0.06, 0.03, 0.02, 0.02, 0.05, 0.25, 0.75, 1, 0.8, 0.5, 0.36, 0.34, 0.4, 0.36, 0.32, 0.42, 0.72, 1, 1, 0.92, 0.8, 0.6, 0.32, 0.14] as const;

/** Share of people who go out in this weather. */
export function outdoors(c: Ctx): number {
  const cold = clamp01((2 - c.temp) / 22), heat = clamp01((c.temp - 31) / 10);
  return (1 - 0.42 * c.rain) * (1 - 0.3 * c.storm) * (1 - 0.5 * c.snow) * (1 - 0.32 * cold) * (1 - 0.15 * heat) * (1 - 0.12 * clamp01((c.wind - 9) / 12));
}
/** Share of cyclists who ride in this weather. */
export const bikers = (c: Ctx): number => Math.max(0.07, 1 - 0.72 * c.rain - 0.55 * c.snow - 0.72 * c.snowCover) * Math.min(1, Math.max(0.2, (c.temp + 9) / 22));
/** Share of traffic left in bad weather. */
export const onRoads = (c: Ctx): number => (1 - 0.18 * c.storm) * (1 - 0.3 * c.snow) * (1 - 0.22 * c.snowCover);

/** Cars per metre of lane at the busiest hour, by street class id (lanes.ts). */
export const CAR_DENSITY = [0, 0.002, 0.007, 0.016, 0.024, 0.028, 0.021] as const;

/** How many more taxis than elsewhere drive on a street: most around the station, many where offices, shops and theatres are. */
export const taxiPlace = (street: string): number => (/^(Front|Bay|York) /.test(street) ? 1 : /^(University|King|Queen|Yonge|Wellington|Adelaide|Richmond|Lower Simcoe|Simcoe|Bremner|John|Blue Jays|Queens Quay|Dundas|Peter) /.test(street) ? 0.45 : 0);

/**
 * Cumulative-weight vehicle mix; `r` uniform 0..1. One private car in ten is electric: of the cars registered in the city it is one in 24 with plug-ins (Ontario
 * open data, September 2026), but those who drive for a living downtown changed over first. The two shapes are the most common ones of the province.
 */
export function pickCar(r: number, hour: number, taxis: number): number {
  const day = hour > 6.5 && hour < 18 ? 1 : hour > 5 && hour < 21 ? 0.4 : 0.08, late = hour > 21 || hour < 4 ? 1 : 0;
  const w0 = 24, w1 = 12, w2 = 29.5, wS = 3.2, wX = 4.3, wF = 2.6, wG = 1.8, w3 = 9 + 10 * late + 17 * taxis, w4 = 5, w5 = 3 + 6 * day, w6 = 4.5 * day, w7 = 0.9 + 0.5 * late, w8 = 0.6, w9 = 0.4;
  let q = r * (w0 + w1 + w2 + wS + wX + wF + wG + w3 + w4 + w5 + w6 + w7 + w8 + w9);
  if ((q -= w0) < 0) return VT.Sedan;
  if ((q -= w1) < 0) return VT.Hatch;
  if ((q -= w2) < 0) return VT.Suv;
  if ((q -= wS) < 0) return VT.Electric;
  if ((q -= wX) < 0) return VT.Crossover;
  if ((q -= wF) < 0) return VT.Fastback;
  if ((q -= wG) < 0) return VT.Wagon;
  if ((q -= w3) < 0) return VT.Taxi;
  if ((q -= w4) < 0) return VT.Pickup;
  if ((q -= w5) < 0) return VT.Van;
  if ((q -= w6) < 0) return VT.BoxTruck;
  if ((q -= w7) < 0) return VT.Police;
  if ((q -= w8) < 0) return VT.Ambulance;
  return VT.FireEngine;
}
