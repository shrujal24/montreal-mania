/**
 * What workers would build anew at every visit and what always comes out the same: walls, ground, landmarks, what rays can hit, trees, vehicles, lanes. tools/lib/bake.ts lets a finished build do that
 * work once and keeps the results; here they are fetched instead. On a small laptop that is twenty seconds of all it has. Whatever is missing or does not arrive is built as before, and on a slow line all of it: that is fifty megabytes.
 */
import { at } from '../shared/at.ts';
import { LEAN } from '../shared/device.ts';
import { FILES } from '../shared/files.ts';
import { hire } from '../shared/room.ts';
import { LAND_FINE, SHEET, SHEETS } from '../shared/sheets.ts';

/** What is worth its place on the line: the rest takes a moment to build and many megabytes to send. The ones that others wait for come first. */
export const CRATES = ['site', 'city', 'bvh', 'top', 'trees', 'map', 'vehicles-0', 'vehicles-1', 'vehicles-2'] as const;
/** While baking: hears of every result before anybody uses it. */ export const BAKING = (globalThis as { __bake?: (name: string, value: unknown) => void }).__bake;
const net = (globalThis.navigator as { connection?: { effectiveType?: string; saveData?: boolean } } | undefined)?.connection, slow = !!net?.saveData || /[23]g/.test(net?.effectiveType ?? ''); // (how fast the line really is shows on the way: workers/crate.ts)
const plain = !slow && !LEAN && !BAKING && SHEET.id === SHEETS.montreal.id && LAND_FINE && typeof location !== 'undefined' && !new URLSearchParams(location.search).has('metro');
export const isBaked = (name: string): boolean => plain && !!FILES[`baked/${name}.bin`];

/** Each is opened by a worker of its own, beside the others. */
export function baked<T>(name: string): Promise<T> {
  return new Promise<T>((ok, no) => {
    const w = hire(at('/workers/crate.js'), { type: 'module' });
    w.onmessage = ({ data: d }: MessageEvent<{ value?: unknown; error?: string }>) => { w.terminate(); if (d.error) no(new Error(d.error)); else ok(d.value as T); };
    w.onerror = (e) => { w.terminate(); no(new Error(`crate worker: ${e.message}`)); }; w.postMessage({ url: at(`/baked/${name}.bin`) });
  });
}
/** The baked result, or else what `work` makes. */
export const bakedOr = <T>(name: string, work: () => Promise<T>): Promise<T> => (isBaked(name) ? baked<T>(name).catch((err: unknown) => { console.warn(`${name} is built here:`, err); return work(); }) : work().then((v) => { BAKING?.(name, v); return v; }));
