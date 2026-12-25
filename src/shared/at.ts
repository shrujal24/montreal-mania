import { ask } from './ask.ts';
import { FILES } from './files.ts';
import { DOWNTOWN, LAND_FINE, LAND_NOW, SHEET } from './sheets.ts';

/** Where the app's files are: next to the page. So dist/ works in any folder of a server. */
let page = typeof document === 'undefined' ? '' : document.baseURI;
/** All of these are baked for one sheet of the map, only the catalogue of paintings is not. Sheets other than downtown have a folder of their own. */
const BAKED = /^\/data\/(?!art\.)([a-z]+(?:-\d+)?\.(?:json|png|bin))$/;
export const dataPath = (path: string): string => (SHEET.folder ? path.replace(BAKED, `/data/${SHEET.folder}$1`) : path);
/** What a file is called in a finished build: a new content has a new name, so a browser may keep what it has for good. */
export const marked = (path: string, mark: string): string => `f/${path.replace(/(\.\w+)$/, `.${mark}$1`)}`;
/** Full address of a file of the app, as in at('/data/streets.json'): first the folder of the sheet, then the mark. Workers learn from theirs which sheet and which land is meant, before anything in them is worked out; it stands behind a #, so that a browser takes the same file for every sheet. */
export const at = (path: string): string => { const p = dataPath(path).replace(/^\//, ''), mark = FILES[p]; return new URL((mark ? marked(p, mark) : p) + (!path.startsWith('/workers/') ? '' : !DOWNTOWN ? `#sheet=${SHEET.id}` : LAND_FINE !== (LAND_NOW === 'fine') ? `#land=${LAND_FINE ? 'fine' : 'old'}` : ''), page).href; };
/** A worker has no page of its own and is told by whoever starts it. */
export const pageIs = (address: string): void => { page = address; };
/** Path of the small copy of a picture, which stands in until there is time for the large one (render/late.ts). Null when there is none, as while developing. */
export const smallOf = (path: string): string | null => (FILES[`small${path}`] ? `/small${path}` : null);
/** Address of the small copy of a large file of the map (shared/columns.ts). Null when there is none, as while developing. */
export function packedOf(path: string): string | null { const name = `packed${dataPath(path).replace(/json$/, 'bin')}`, m = FILES[name]; return m ? new URL(marked(name, m), page).href : null; }
let lost = (): void => {};
/** Addresses of the pieces that a large picture was cut into (tools/lib/small.ts), row by row; null for a piece of a single colour, which has no file. Null when the picture is not cut, as while developing. */
export function cutOf(path: string): (string | null)[] | null {
  const name = `cut${path}`, m = FILES[name]; if (!m) return null; const own = marked(name, m.slice(0, 8)).replace(/\.\w+$/, ''), has = (k: number): boolean => ((parseInt(m[8 + (k >> 2)]!, 16) >> (k & 3)) & 1) === 1;
  return Array.from({ length: (m.length - 8) * 4 }, (_, k) => (has(k) ? new URL(`${own}/${k}.webp`, page).href : null));
}
/** What to do when a file is gone that belongs to this version. */
export const onLost = (f: () => void): void => { lost = f; };
export const missing = (): void => lost();
/** Fetches a file of the app, for whatever comes long after the first picture: by then a new version may have been published, and the files of the old one are gone. */
export const fetchFile = async (path: string): Promise<Response> => { const r = await ask(at(path)); if (r.status === 404) lost(); return r; };
