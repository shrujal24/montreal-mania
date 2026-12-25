/**
 * What the city is built from, before anything else is on the line: all workers and all numbers they work with. The page only fetches it; whoever needs a file finds it in the browser's cache
 * or waits for the same one. In a finished build index.html asks for these files even before main.js has been read, which takes most of a second (tools/build.ts).
 */
import { askAhead } from '../shared/ask.ts';
import { at, packedOf } from '../shared/at.ts';
import { fetchBundles, nearly } from '../shared/bundle.ts';
import { hold } from '../shared/line.ts';
import { DOWNTOWN } from '../shared/sheets.ts';
import { LAND_PATH } from '../shared/rise.ts';
import { CRATES, isBaked } from './baked.ts';
import { ALL_YARDS } from '../world/yards.ts';

/** How the workers of a computer are called, see app/jobs.ts. */ const COMPUTER = '?device=computer'; /** The painted walls of Kensington Market. */ const MARKET = DOWNTOWN ? ['/data/murals.json', '/data/market-art.json'] : [];
/** Asked for by the page itself, beside main.js. The list of the rooms is small, but the programs for the graphics chip cannot be compiled without it, and that takes longest of all. Nothing large may be here: it would share the line with main.js, and until that is here nothing begins. */
export const EARLY = ['/textures/rooms/rooms.json'] as const;
/** The first of `FIRST`, the plan of the streets and houses: phones ask for it as well as soon as main.js is here. */ export const PLAN = 2;
/** So many are fetched before all others: the plan and what is so small that it makes no difference. */ export const SOONER = DOWNTOWN ? 11 : 9;
/** Paths, and what follows them in the address: the map, which the start screen draws, small ones that somebody waits for, such as the picture on the start screen, then the workers and the map. */
export const FIRST: readonly (readonly [path: string, more?: string])[] = [
  ['/data/streets.json'], ['/data/buildings.json'], ...['/textures/rooms/rooms.json', '/textures/manifest.json', '/assets/people/people.json', '/assets/people/wear.json', '/data/parks.json', '/data/art.json', ...MARKET, '/assets/places/notredame.avif'].map((f) => [f] as const),
  ['/workers/site.js', COMPUTER], ['/workers/build.js', COMPUTER], ['/workers/extras.js'], ['/workers/land.js'], ['/workers/nature.js'], ...['/data/homes.json', '/data/parking.json', '/data/horizon.json', LAND_PATH, '/data/metro.json'].map((f) => [f] as const), ...ALL_YARDS.map((f) => [f] as const),
  ...['extras', 'signs', 'roadsigns', 'patios', 'fences', 'harbour', 'ways'].map((n) => [`/data/${n}.json`] as const), ['/data/town.bin'], ['/data/harbour.png'],
];
/** The rest of what the first picture needs: the small copies of the pictures and the few that have none, signs first. Without them the page cannot go on building. */ const PICTURES = ['signs', 'plain', 'small'] as const;
/**
 * Not on phones: they would hold all of it twice for a moment. Most hosts share the line among all that is asked for, whatever its order, and three large files beside the map would make it late by
 * seconds. So the pictures are asked for when four files of the map are missing: that much is on its way while the question travels, and the line never falls idle. People are the largest part and
 * come last, asked for by their worker while there is still a moment's worth of pictures to come.
 */
export function fetchFirst(): void {
  const all = CRATES.every(isBaked) ? [...FIRST.slice(0, SOONER), ['/workers/crate.js'] as const, ...FIRST.slice(SOONER).filter(([p]) => p !== '/workers/site.js')] : FIRST; // (see app/baked.ts; the crates themselves are asked for by those who open them, and can stop when the line is slow)
  let missing = all.length, soon!: () => void; const almost = new Promise<void>((ok) => { soon = ok; });
  const get = (list: typeof FIRST): Promise<unknown> => Promise.allSettled(list.map(async ([p, more = '']) => { try { await askAhead((packedOf(p) ?? at(p)).split('#')[0] + more); } finally { if (--missing <= 4) soon(); } })), plan = get(all.slice(0, SOONER)), map = plan.then(() => get(all.slice(SOONER)));
  fetchBundles(PICTURES, almost); hold(plan, map, nearly(PICTURES, 1.5e6));
}
