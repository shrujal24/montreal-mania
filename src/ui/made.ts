/** Whose work this is and where its source lies: in the corner of the start screen, with the sources of the map in the list of controls, and at the end of the menu. CREDITS.md begins with the same names. */
import { el } from './dom.ts';

const to = (href: string, name: string, label?: string): HTMLElement => el('a', '', { href, target: '_blank', rel: 'noopener', 'aria-label': label }, name), bar = (): HTMLElement => el('i', '', { 'aria-hidden': 'true' });
/** Where the source of this version lies. */
const SOURCE: string = 'https://github.com/shrujal24/montreal-simulator';
export const made = (cls = ''): HTMLElement => el('p', `th-made ${cls}`.trim(), null, el('span', '', null, 'Based on ', to('https://github.com/hhaidar/toronto-simulator', 'Toronto by Houssam Haidar', 'Toronto by Houssam Haidar, the original simulator')), bar(), el('span', '', null, to('https://haidar.io', 'Houssam'), ' · ', to('https://formandelement.com', 'f+e')), ...(SOURCE ? [bar(), el('span', '', null, to(SOURCE, 'GitHub', 'Source of the Montréal version on GitHub'))] : []));
