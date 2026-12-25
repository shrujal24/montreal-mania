/**
 * Entry point.
 *
 * URL switches, mostly for testing: ?place=<id> (metro.<station>.<track>: on a platform) or ?x&z&yaw&pitch[&y][&level] (y flies, level is a floor below the street), ?hour, ?weather, ?season, ?day (of the year), ?weekday (0 Sunday to 6 Saturday; left out, it is what it is in Toronto), ?date (2027-03-29: decides about the weekday, traffic jams and works in the street), ?mood (golden, hazy, burning, violet: the evening sky),
 * ?clock (sim seconds per second), ?mode, ?ui=0 (no interface, enter at once), ?scale (fixed internal resolution), ?view (debug view 1..8), ?look, ?debug.
 */
import { building, comeBack, cutOff, sendAway, startAnew, untilThen } from './app/again.ts';
import { createEngine, NoWebGpu, sight } from './app/engine.ts';
import { watchChip } from './app/guard.ts';
import { BEYOND, PLACES, type Spot } from './app/places.ts';
import { fetchCity } from './app/world.ts';
import { Simulation } from './app/simulation.ts';
import { lastOne } from './shared/calendar.ts';
import { fetchFirst } from './app/first.ts';
import { unanswered } from './shared/ask.ts';
import { breathe } from './shared/breathe.ts';
import { LEAN } from './shared/device.ts';
import { MOODS, Season, WEATHER_KINDS, type SeasonId } from './shared/env.ts';
import { moving } from './shared/pulse.ts';
import { heavyThings, isGone, whenGone } from './shared/room.ts';
import type { MoveMode, QualityId, RtFeature } from './ui/api.ts';
import { createHud, openStart, showUnsupported } from './ui/hud.ts';
import { jukebox } from './audio/jukebox.ts';

/** A name from the address, or nothing when it is not one we know: a typing mistake must not keep the city from loading. */
const oneOf = <T extends string>(k: string, all: readonly T[]): T | undefined => all.find((v) => v === q.get(k)?.toLowerCase());
/** A phone or a tablet: the most likely to run out of memory. */
const pocket = LEAN;
const q = new URLSearchParams(location.search), num = (k: string, d: number) => { const v = q.get(k), n = v ? Number(v) : NaN; return Number.isFinite(n) ? n : d; }, root = document.getElementById('hud')!;

async function boot(): Promise<void> {
  if (pocket) {
    const stage = cutOff();
    if (stage) { showUnsupported(root, `The page closed during “${stage}”. It may have run out of memory. Close other tabs and apps, then try again.`); return; }
    building('Starting the city');
    addEventListener('pagehide', () => building(false));
  }
  sendAway(); const back = comeBack(), id = q.get('place') ?? '', place = PLACES.find((p) => p.id === id) ?? (id.startsWith('metro.') ? { ...PLACES[0]!, id } : undefined), asked: Spot | undefined = back?.spot ?? (q.has('x') ? { ...(place ?? PLACES[0]!), x: num('x', 0), z: num('z', 0), yaw: num('yaw', 0), pitch: num('pitch', 0), y: q.has('y') ? num('y', 30) : undefined, level: q.has('level') ? num('level', -8) : undefined } : place && { ...place }), start = asked ?? { ...PLACES[0]! };
  if (!navigator.gpu) throw new NoWebGpu('This browser has no WebGPU'); // before it loads a city that it cannot show
  if (!pocket) fetchFirst(); const files = fetchCity(); if (q.get('ui') !== '0') jukebox.start(); if (q.get('ui') !== '0') openStart(root, files, PLACES, asked, () => sight(pocket), BEYOND, !!back?.over); else root.replaceChildren(); // the map stands there before anybody has asked for the graphics chip
  const canvas = document.getElementById('view') as HTMLCanvasElement, engine = await moving(createEngine(canvas, 2.3e6)), sim = new Simulation(engine, canvas, files), W = window as unknown as Record<string, unknown>; W.__sim = sim;
  const chip = (engine.device as unknown as { wgpu: GPUDevice }).wgpu, stayedBlack = watchChip(chip); heavyThings(sim, engine.app, engine.device, engine.camera, chip); void files.then((f) => heavyThings(f), () => {}); whenGone(() => { untilThen(sim); engine.device.fire('destroy'); chip.destroy(); });
  if (q.has('debug')) (await import('./dev/gpu-debug.ts')).traceGpuErrors((engine.device as unknown as { wgpu: GPUDevice }).wgpu);
  if (q.get('ui') !== '0') sim.hud = createHud(root, sim, sim.mapData);
  engine.device.on('devicelost', () => { if (!startAnew(sim)) showUnsupported(root, 'The graphics chip has stopped several times in a row. It often helps to close other tabs and programs first.'); });
  const d = sim.director; const names = Object.keys(Season).map((s) => s.toLowerCase()), named = oneOf('season', names), season = named ? names.indexOf(named) : num('season', -1); if (season in names) d.setSeason(season as SeasonId);
  const weather = oneOf('weather', WEATHER_KINDS); if (weather) d.setWeather(weather, true); if (q.has('hour')) d.setHour(num('hour', 17)); if (q.has('clock')) d.clockRate = num('clock', 60); if (back) { d.setSeason(back.season); d.setWeather(back.weather, true); if (back.auto) d.setWeather('auto'); d.setHour(back.hour); d.clockRate = back.clock ?? d.clockRate; Object.assign(d.env, { day: back.day ?? d.env.day, date: back.date ?? d.env.date, mood: back.mood, draw: back.draw }); }
  else if (q.has('day')) d.env.day = num('day', d.env.day); else if (!['season', 'hour', 'weather', 'clock', 'ui'].some((k) => q.has(k))) d.anyDay(); if (!back && q.has('weekday')) d.env.date = lastOne(num('weekday', 2)); if (!back && q.has('date')) d.env.date = Math.floor(Date.parse(q.get('date')!) / 864e5) || d.env.date; d.env.mood = oneOf('mood', MOODS) ?? d.env.mood; d.settle();
  const quality = oneOf<QualityId>('quality', ['auto', 'performance', 'balanced', 'ultra']); if (quality) sim.setQuality(quality);
  if (q.has('scale')) sim.fixedScale = num('scale', 0.67); // before the first frame, or the ladder acts while nobody looks
  await moving(sim.load(start, pocket ? (_, label) => building(label) : undefined)); building(false); if (back?.muted) sim.toggleMute(); for (const [f, on] of Object.entries(back?.rt ?? {}) as [RtFeature, boolean][]) if (!on) sim.setRt(f, on); void stayedBlack(engine.app, canvas).then((black) => { if (!black || isGone()) return; engine.app.autoRender = false; showUnsupported(root, 'This device couldn\'t draw the picture. An update of the browser often helps, or another device.'); });
  const r = sim.world.renderer; if (sim.fixedScale) r.scale = sim.fixedScale; if (q.has('out')) r.output = num('out', 5.3) * 1e6; r.debugMode = num('view', 0);
  if (q.has('look')) { const l = q.get('look')!.split(',').map(Number); r.look = [l[0]!, l[1]!, l[2]!]; r.saturation = l[3] ?? r.saturation; }
  const mode = back?.mode ?? oneOf<MoveMode>('mode', ['walk', 'fly', 'tour']); if (mode) sim.setMode(mode); if (back?.spot?.car) sim.drive.resume(back.spot.car);

  // hooks for the screenshot and measuring tools
  const prof = engine.device.gpuProfiler as unknown as { _frameTime?: number; passTimings?: Map<string, number> }, passes = new Map<string, number>(); let gpu = 0, n = 0, t0 = performance.now(), slow = 0, last = t0;
  engine.app.on('update', () => { W.__frames = sim.frames; const t = performance.now(); if (sim.frames < 80) { t0 = last = t; return; } gpu += prof._frameTime ?? 0; n++; if (t - last > 17.6) slow++; last = t; prof.passTimings?.forEach((v, k) => passes.set(k, (passes.get(k) ?? 0) + v)); });
  W.__stats = () => ({ gpu: +(gpu / Math.max(1, n)).toFixed(2), cpu: +sim.state.cpuMs.toFixed(2), fps: +((n * 1000) / Math.max(1, performance.now() - t0)).toFixed(1), slow, frames: n, size: r.renderSize, out: r.outputSize, canvas: [engine.device.width, engine.device.height], passes: Object.fromEntries([...passes].map(([k, v]) => [k, +(v / n).toFixed(2)])), load: sim.world.timings, objects: sim.world.objects.stats, relief: sim.world.trim.triangles, counts: sim.state.counts, draws: sim.state.counts.drawCalls });
  W.__sim = sim;
}

breathe().then(boot).catch((e: unknown) => { // (reading this file has taken a while already)
  if (isGone()) return;
  building(false); console.error((e as Error)?.stack ?? e);
  showUnsupported(root, e instanceof NoWebGpu ? undefined : unanswered(e) ? 'Some of the city\'s files did not arrive. The connection may have dropped for a moment.' : 'Something went wrong while building the city. The browser console has the details.');
});
