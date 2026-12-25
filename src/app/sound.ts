/** Connects the world to the soundscape. */
import type { EnvState } from '../shared/env.ts';
import type { MoveMode } from '../ui/api.ts';
import type { AtWheel } from '../audio/drive.ts';
import { Ears } from '../audio/ears.ts';
import { Soundscape } from '../audio/soundscape.ts';
import { findSpots, type Spot } from '../audio/spots.ts';
import { findVenues } from '../audio/venues.ts';
import type { World } from './world.ts';

export interface Listener { x: number; y: number; z: number; yaw: number; speed: number; dist: number; mode: MoveMode; running: boolean; airborne: boolean; /** on a car, or on something in the street */ footing: 'car' | 'thing' | null; /** at the wheel */ drive?: AtWheel | null }
export interface SoundLike { /** How much of what can be heard is music that plays close by, 0 to 1. */ readonly party: number; resume(): Promise<void>; setVolume(v: number): void; update(dt: number, w: World, me: Listener, env: EnvState, frozen: boolean): void }

/** Null when the browser cannot play it: the city then simply stays silent. */
export function createSoundscape(): SoundLike | null {
  try {
    const s = new Soundscape(); let ears: Ears | null = null, spots: Spot[] = [], dug = false;
    return {
      get party() { return s.party; }, resume: () => s.resume(), setVolume: (v) => s.setVolume(v),
      update(dt, w, me, env, frozen) { ears ??= new Ears(w.streets, w.ground.kindAt, findVenues(w.buildings, w.patios?.file), w, (spots = findSpots(w.streets, w.patios?.file, w.heightAt, w.metro?.doors))); const works = w.sim?.works; if (!dug && works?.sites.length) { dug = true; for (const q of works.sites) if (q.dig) spots.push({ kind: 'site', x: q.dig.x, z: q.dig.z, y: 1.2, size: 1, seed: 0.5, busy: () => works.busy(q) }); }
        const f = ears.hear(dt, me, env, w.sim, frozen, w.crowd?.gestures.habits.heard); f.drive = me.drive ?? null; f.rotor = w.chopper?.heard(me, w.heightAt, dt) ?? null; f.fair = w.fair?.heard(me) ?? null; if (f.fair) { f.crowd = Math.max(f.crowd, f.fair.crowd); } f.metro = w.lift.heard(me) ?? w.tower?.heard(me) ?? w.metro?.heard(me) ?? null; if (f.metro && f.metro.deep > 0.6) f.surface = f.metro.ride ? 'metal' : f.metro.lift ? 'wood' : 'stone'; s.update(dt, f); },
    };
  } catch (err) { console.warn('no sound:', err); return null; }
}
